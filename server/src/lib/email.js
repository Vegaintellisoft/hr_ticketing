import nodemailer from 'nodemailer';
import logger from '../logger.js';
import { graphFetch, getGraphUserPrefix } from './msGraph.js';

let cachedTransporter = null;
let cachedConfigKey = null;

const GRAPH_INLINE_ATT_LIMIT = 3 * 1024 * 1024; // 3 MB
const GRAPH_UPLOAD_CHUNK = 10 * 320 * 1024; // 3.2 MiB (multiple of 320 KiB)

function getSmtpConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true';
  const user = process.env.SMTP_USER || process.env.IMAP_USER || '';
  const pass = process.env.SMTP_PASSWORD || process.env.IMAP_PASSWORD || '';
  return { host, port, secure, user, pass };
}

/**
 * Get or create a Nodemailer SMTP transporter from environment variables.
 */
export function getTransporter() {
  const cfg = getSmtpConfig();
  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}:${cfg.pass}`;

  if (cachedTransporter && cachedConfigKey === key) {
    return cachedTransporter;
  }

  cachedTransporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user && cfg.pass ? { user: cfg.user, pass: cfg.pass } : undefined,
    ...(cfg.port === 587 && !cfg.secure ? { requireTLS: true } : {}),
  });
  cachedConfigKey = key;
  return cachedTransporter;
}

function useMicrosoftGraph() {
  if (process.env.EMAIL_PROVIDER === 'graph') return true;
  if (process.env.EMAIL_PROVIDER === 'smtp') return false;
  return Boolean(process.env.AZURE_CLIENT_ID && process.env.AZURE_TENANT_ID);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function collectCandidateMessageIds(headers = {}) {
  const refsRaw = headers.References || headers.references || '';
  const refList = String(refsRaw).split(/\s+/).map((s) => s.trim()).filter(Boolean);
  const inReplyTo = (headers['In-Reply-To'] || headers['in-reply-to'] || '').trim();

  const seen = new Set();
  const ordered = [];
  for (const id of [inReplyTo, ...refList.reverse()]) {
    if (id && !seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }
  return ordered;
}

async function findGraphMessageByInternetId(prefix, candidateIds, fetcher = graphFetch) {
  for (const internetId of candidateIds) {
    const escaped = internetId.replace(/'/g, "''");
    const filter = encodeURIComponent(`internetMessageId eq '${escaped}'`);
    const url = `${prefix}/messages?$filter=${filter}&$select=id,internetMessageId,subject,conversationId&$top=1`;
    const data = await fetcher(url);
    if (data?.value?.length) {
      return data.value[0];
    }
  }
  return null;
}

function normalizeAttachmentBuffer(att) {
  if (Buffer.isBuffer(att?.content)) return att.content;
  if (typeof att?.contentBytes === 'string') return Buffer.from(att.contentBytes, 'base64');
  if (typeof att?.content === 'string') return Buffer.from(att.content, 'base64');
  return null;
}

async function attachFilesToGraphDraft(prefix, draftId, attachments, fetcher = graphFetch) {
  for (const att of attachments || []) {
    const buf = normalizeAttachmentBuffer(att);
    if (!buf || !buf.length) continue;

    const filename = att.filename || att.name || 'attachment';
    const contentType = att.contentType || 'application/octet-stream';

    if (buf.length < GRAPH_INLINE_ATT_LIMIT) {
      await fetcher(`${prefix}/messages/${encodeURIComponent(draftId)}/attachments`, {
        method: 'POST',
        body: JSON.stringify({
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: filename,
          contentType,
          contentBytes: buf.toString('base64'),
        }),
      });
    } else {
      const session = await fetcher(
        `${prefix}/messages/${encodeURIComponent(draftId)}/attachments/createUploadSession`,
        {
          method: 'POST',
          body: JSON.stringify({
            AttachmentItem: {
              attachmentType: 'file',
              name: filename,
              size: buf.length,
              contentType,
            },
          }),
        }
      );
      const uploadUrl = session?.uploadUrl;
      if (!uploadUrl) {
        throw new Error(`Failed to create Graph upload session for ${filename}`);
      }
      for (let start = 0; start < buf.length; start += GRAPH_UPLOAD_CHUNK) {
        const end = Math.min(start + GRAPH_UPLOAD_CHUNK, buf.length);
        const chunk = buf.subarray(start, end);
        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(chunk.length),
            'Content-Range': `bytes ${start}-${end - 1}/${buf.length}`,
          },
          body: chunk,
        });
        if (!putRes.ok) {
          throw new Error(`Graph attachment upload chunk failed (${putRes.status})`);
        }
      }
    }
  }
}

/**
 * Send an email via Microsoft Graph:
 * - Replies on the existing Outlook thread (`createReply` -> `PATCH` -> attach files -> `send`) when `In-Reply-To`/`References` match an existing mailbox message.
 * - Creates a draft (`POST /messages` -> attach files -> `send`) or calls `/sendMail` for brand-new/manual threads.
 */
export async function sendViaGraph(payload, { fetcher = graphFetch, prefix = getGraphUserPrefix() } = {}) {
  const candidateIds = collectCandidateMessageIds(payload.headers);
  const targetMsg = candidateIds.length
    ? await findGraphMessageByInternetId(prefix, candidateIds, fetcher)
    : null;
  const attachments = payload.attachments || [];

  if (targetMsg) {
    const draft = await fetcher(`${prefix}/messages/${encodeURIComponent(targetMsg.id)}/createReply`, {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const replyHtml = payload.html || `<div style="white-space:pre-wrap;">${escapeHtml(payload.text || '')}</div>`;
    const quotedHtml = draft?.body?.content || '';
    const mergedHtml = quotedHtml ? `${replyHtml}<br>${quotedHtml}` : replyHtml;

    await fetcher(`${prefix}/messages/${encodeURIComponent(draft.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        toRecipients: [{ emailAddress: { address: payload.to } }],
        body: { contentType: 'HTML', content: mergedHtml },
      }),
    });

    if (attachments.length) {
      await attachFilesToGraphDraft(prefix, draft.id, attachments, fetcher);
    }

    await fetcher(`${prefix}/messages/${encodeURIComponent(draft.id)}/send`, {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const providerMessageId = draft?.internetMessageId || null;
    logger.info(
      {
        to: payload.to,
        subject: draft?.subject || payload.subject,
        replyToGraphId: targetMsg.id,
        providerMessageId,
        attachmentsCount: attachments.length,
      },
      'Microsoft Graph threaded reply sent'
    );
    return {
      id: providerMessageId || payload.headers?.['Message-ID'] || `graph-${Date.now()}`,
      providerMessageId,
      provider: 'graph',
      threaded: true,
    };
  }

  // Fallback for new/manual tickets with no original email in Outlook
  const customHeaders = Object.entries(payload.headers || {})
    .filter(([k, v]) => v && /^x-/i.test(k))
    .map(([name, value]) => ({ name, value: String(value) }));

  const message = {
    subject: payload.subject,
    body: {
      contentType: payload.html ? 'HTML' : 'Text',
      content: payload.html || payload.text || '',
    },
    toRecipients: [{ emailAddress: { address: payload.to } }],
    ...(customHeaders.length ? { internetMessageHeaders: customHeaders } : {}),
  };

  if (attachments.length) {
    const draft = await fetcher(`${prefix}/messages`, {
      method: 'POST',
      body: JSON.stringify(message),
    });
    await attachFilesToGraphDraft(prefix, draft.id, attachments, fetcher);
    await fetcher(`${prefix}/messages/${encodeURIComponent(draft.id)}/send`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const providerMessageId = draft?.internetMessageId || null;
    logger.info(
      { to: payload.to, subject: payload.subject, attachmentsCount: attachments.length },
      'Microsoft Graph email with attachments sent'
    );
    return {
      id: providerMessageId || payload.headers?.['Message-ID'] || `graph-${Date.now()}`,
      providerMessageId,
      provider: 'graph',
      threaded: false,
    };
  }

  await fetcher(`${prefix}/sendMail`, {
    method: 'POST',
    body: JSON.stringify({ message, saveToSentItems: true }),
  });

  logger.info(
    { to: payload.to, subject: payload.subject },
    'Microsoft Graph email sent'
  );
  return { id: payload.headers?.['Message-ID'] || `graph-${Date.now()}`, provider: 'graph', threaded: false };
}

/**
 * Send an email via Microsoft Graph (when Azure OAuth2 is configured), Nodemailer SMTP, or log in dev mode.
 * @param {{ from?: string, to: string, subject: string, text: string, html?: string, headers?: Record<string,string>, attachments?: Array<{ filename: string, contentType?: string, content?: Buffer|string, contentBytes?: string }> }} mail
 */
export async function sendEmail(mail) {
  const defaultFrom =
    process.env.EMAIL_FROM ||
    process.env.SMTP_USER ||
    process.env.IMAP_USER ||
    'hr@example.com';

  const from = mail.from || defaultFrom;
  const payload = { ...mail, from };

  if (process.env.EMAIL_DEV_LOG === 'true') {
    logger.info({ email: { ...payload, attachments: (payload.attachments || []).map((a) => a.filename) } }, 'DEV EMAIL (not actually sent)');
    return { id: `dev-${Date.now()}`, provider: 'dev' };
  }

  if (useMicrosoftGraph()) {
    return sendViaGraph(payload);
  }

  if (!process.env.SMTP_HOST) {
    logger.info({ email: { ...payload, attachments: (payload.attachments || []).map((a) => a.filename) } }, 'DEV EMAIL (not actually sent)');
    return { id: `dev-${Date.now()}`, provider: 'dev' };
  }

  const transporter = getTransporter();
  const smtpAttachments = (payload.attachments || [])
    .map((att) => {
      const content = normalizeAttachmentBuffer(att);
      if (!content) return null;
      return {
        filename: att.filename || att.name || 'attachment',
        content,
        contentType: att.contentType || 'application/octet-stream',
      };
    })
    .filter(Boolean);

  const mailOptions = {
    from,
    to: payload.to,
    subject: payload.subject,
    text: payload.text || '',
    ...(payload.html ? { html: payload.html } : {}),
    ...(payload.headers ? { headers: payload.headers } : {}),
    ...(smtpAttachments.length ? { attachments: smtpAttachments } : {}),
  };

  const info = await transporter.sendMail(mailOptions);
  logger.info(
    { messageId: info.messageId, to: payload.to, subject: payload.subject, attachmentsCount: smtpAttachments.length },
    'SMTP email sent'
  );
  return { id: info.messageId, provider: 'smtp', response: info.response };
}
