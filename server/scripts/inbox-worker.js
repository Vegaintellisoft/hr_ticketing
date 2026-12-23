import '../src/env.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import logger from '../src/logger.js';
import { handleInboundEmail } from '../src/features/webhooks/webhooks.service.js';
import { htmlToText } from '../src/lib/threading.js';
import { graphFetch, getGraphUserPrefix } from '../src/lib/msGraph.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SYNC_STATE_PATH = resolve(__dirname, '../.inbox-sync-state.json');

const POLL_INTERVAL_MS = 30_000;
const LOOKBACK_DAYS = Number(process.env.INBOX_LOOKBACK_DAYS || 30);
const PAGE_SIZE = 50;
let running = false;

function getSyncStatePath() {
  return process.env.INBOX_SYNC_STATE_PATH || DEFAULT_SYNC_STATE_PATH;
}

export function getDefaultSinceIso(nowMs = Date.now(), days = LOOKBACK_DAYS) {
  return new Date(nowMs - days * 24 * 60 * 60 * 1000).toISOString();
}

export function readSyncState(statePath = getSyncStatePath()) {
  if (!existsSync(statePath)) return null;
  try {
    const raw = readFileSync(statePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed?.lastSyncedAt ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSyncState(state, statePath = getSyncStatePath()) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
}

function buildImapConfig() {
  const host = process.env.IMAP_HOST || 'outlook.office365.com';
  const port = Number(process.env.IMAP_PORT || 993);
  const user = process.env.IMAP_USER;
  const pass = process.env.IMAP_PASSWORD;

  if (!user || !pass) {
    throw new Error('IMAP_USER and IMAP_PASSWORD environment variables must be set');
  }

  return {
    host,
    port,
    secure: port === 993 ? true : process.env.IMAP_SECURE === 'true',
    auth: { user, pass },
    logger: false,
  };
}

/**
 * Parse a fetched IMAP message into the normalized payload expected by handleInboundEmail.
 */
export async function extractEmailPayload(msg) {
  const parsed = await simpleParser(msg.source);

  const fromEntry = parsed.from?.value?.[0] || msg.envelope?.from?.[0] || null;
  const fromEmail = fromEntry?.address ? String(fromEntry.address).trim().toLowerCase() : '';
  const fromName = fromEntry?.name ? String(fromEntry.name).trim() : null;
  const toEntry = parsed.to?.value?.[0] || msg.envelope?.to?.[0] || null;
  const toEmail = toEntry?.address
    ? String(toEntry.address).trim().toLowerCase()
    : (process.env.IMAP_USER || '').toLowerCase();

  const subject = (parsed.subject || msg.envelope?.subject || '(no subject)').trim();
  const text = (parsed.text || '').trim() || htmlToText(parsed.html);
  const html = typeof parsed.html === 'string' ? parsed.html : null;
  const messageId = (parsed.messageId || msg.envelope?.messageId || '').trim() || null;
  const inReplyTo = (parsed.inReplyTo || msg.envelope?.inReplyTo || '').trim() || null;
  const references = parsed.references || null;

  const attachments = (parsed.attachments || [])
    .filter((a) => Buffer.isBuffer(a.content))
    .map((a) => ({
      filename: a.filename || 'attachment',
      contentType: a.contentType || 'application/octet-stream',
      sizeBytes: a.size ?? a.content.length,
      isInline: a.contentDisposition === 'inline',
      content: a.content,
    }));

  return {
    from: fromName ? `"${fromName}" <${fromEmail}>` : fromEmail,
    from_name: fromName,
    to: toEmail,
    subject,
    text,
    html,
    message_id: messageId,
    in_reply_to: inReplyTo,
    references,
    attachments,
  };
}

/**
 * Extract a normalized inbound payload from a Microsoft Graph message object.
 */
export function extractGraphEmailPayload(msg, rawAttachments = []) {
  const fromEmail = msg.from?.emailAddress?.address
    ? String(msg.from.emailAddress.address).trim().toLowerCase()
    : '';
  const fromName = msg.from?.emailAddress?.name
    ? String(msg.from.emailAddress.name).trim()
    : null;
  const toEmail = msg.toRecipients?.[0]?.emailAddress?.address
    ? String(msg.toRecipients[0].emailAddress.address).trim().toLowerCase()
    : (process.env.EMAIL_FROM || process.env.IMAP_USER || '').toLowerCase();

  const headers = msg.internetMessageHeaders || [];
  const getHeader = (name) =>
    headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || null;

  const isHtml = msg.body?.contentType?.toLowerCase() === 'html';
  const rawContent = msg.body?.content || '';
  const text = isHtml ? htmlToText(rawContent) : rawContent.trim();

  const attachments = (rawAttachments || [])
    .filter((att) => att?.contentBytes && (!att['@odata.type'] || att['@odata.type'] === '#microsoft.graph.fileAttachment'))
    .map((att) => ({
      filename: att.name || 'attachment',
      contentType: att.contentType || 'application/octet-stream',
      sizeBytes: att.size ?? Buffer.byteLength(att.contentBytes, 'base64'),
      isInline: Boolean(att.isInline),
      contentBytes: att.contentBytes,
    }));

  return {
    from: fromName ? `"${fromName}" <${fromEmail}>` : fromEmail,
    from_name: fromName,
    to: toEmail,
    subject: (msg.subject || '(no subject)').trim(),
    text,
    html: isHtml ? rawContent : null,
    message_id: msg.internetMessageId || null,
    in_reply_to: getHeader('in-reply-to'),
    references: getHeader('references'),
    attachments,
  };
}

function useMicrosoftGraph() {
  if (process.env.EMAIL_PROVIDER === 'graph') return true;
  if (process.env.EMAIL_PROVIDER === 'imap') return false;
  return Boolean(process.env.AZURE_CLIENT_ID && process.env.AZURE_TENANT_ID);
}

/**
 * Build Microsoft Graph query URL:
 * - Initial sync (no watermark): fetch unread emails from the last 30 days (oldest first).
 * - Subsequent syncs: fetch only unread emails received at/after lastSyncedAt (oldest first).
 */
export function buildGraphMessagesUrl(
  prefix,
  syncState,
  { pageSize = PAGE_SIZE, nowMs = Date.now(), lookbackDays = LOOKBACK_DAYS } = {}
) {
  const select = 'id,subject,from,toRecipients,body,internetMessageId,internetMessageHeaders,receivedDateTime,hasAttachments';
  const since = syncState?.lastSyncedAt || getDefaultSinceIso(nowMs, lookbackDays);
  const filter = encodeURIComponent(`receivedDateTime ge ${since} and isRead eq false`);
  const orderby = encodeURIComponent('receivedDateTime asc');
  return `${prefix}/mailFolders/Inbox/messages?$filter=${filter}&$orderby=${orderby}&$top=${pageSize}&$select=${select}`;
}

/**
 * Poll Microsoft Graph Inbox once:
 * - On first run, imports unread emails from the last 30 days (with pagination) and records a watermark.
 * - On subsequent runs, imports only new unread emails received at/after the watermark.
 */
export async function pollGraphInbox(
  processor = handleInboundEmail,
  {
    fetcher = graphFetch,
    statePath = getSyncStatePath(),
    pageSize = PAGE_SIZE,
    nowMs = Date.now(),
    lookbackDays = LOOKBACK_DAYS,
  } = {}
) {
  const prefix = getGraphUserPrefix();
  const syncState = readSyncState(statePath);
  const isInitialSync = !syncState?.lastSyncedAt;

  let nextUrl = buildGraphMessagesUrl(prefix, syncState, { pageSize, nowMs, lookbackDays });
  let found = 0;
  let processed = 0;
  let created = 0;
  let deduplicated = 0;
  let errors = 0;
  let maxReceivedAt = syncState?.lastSyncedAt || null;

  while (nextUrl) {
    const data = await fetcher(nextUrl);
    const messages = data?.value || [];
    found += messages.length;

    for (const msg of messages) {
      try {
        let rawAttachments = [];
        if (msg.hasAttachments) {
          const attData = await fetcher(`${prefix}/messages/${encodeURIComponent(msg.id)}/attachments`);
          rawAttachments = attData?.value || [];
        }

        const payload = extractGraphEmailPayload(msg, rawAttachments);
        if (!payload.from) {
          logger.warn({ graphId: msg.id }, 'Skipping Graph message without sender address');
          continue;
        }

        const result = await processor(payload);
        await fetcher(`${prefix}/messages/${encodeURIComponent(msg.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ isRead: true }),
        });

        processed++;
        if (result.created) created++;
        if (result.deduplicated) deduplicated++;

        if (msg.receivedDateTime && (!maxReceivedAt || msg.receivedDateTime > maxReceivedAt)) {
          maxReceivedAt = msg.receivedDateTime;
        }

        logger.info(
          {
            graphId: msg.id,
            messageId: payload.message_id,
            from: payload.from,
            receivedDateTime: msg.receivedDateTime ?? null,
            created: Boolean(result.created),
            deduplicated: Boolean(result.deduplicated),
            ticketRef: result.ticket?.publicRef ?? null,
          },
          'Processed unread Graph email'
        );
      } catch (err) {
        errors++;
        logger.error({ graphId: msg.id, err: err.message }, 'Failed to process Graph email');
      }
    }

    nextUrl = data?.['@odata.nextLink'] || null;
  }

  // Persist watermark so older historical unread mail is skipped on future polls
  if (errors === 0) {
    const nextWatermark = maxReceivedAt || new Date(nowMs).toISOString();
    if (isInitialSync || nextWatermark !== syncState?.lastSyncedAt) {
      writeSyncState({ lastSyncedAt: nextWatermark, updatedAt: new Date(nowMs).toISOString() }, statePath);
    }
  }

  return { found, processed, created, deduplicated, errors };
}

/**
 * Poll IMAP INBOX once for unseen emails from the last 30 days (or since last watermark).
 */
export async function pollImapInbox(processor = handleInboundEmail) {
  const client = new ImapFlow(buildImapConfig());
  const syncState = readSyncState();
  const isInitialSync = !syncState?.lastSyncedAt;
  const sinceIso = syncState?.lastSyncedAt || getDefaultSinceIso();
  const sinceMs = Date.parse(sinceIso);
  let processed = 0;
  let created = 0;
  let deduplicated = 0;
  let errors = 0;

  await client.connect();
  let lock;

  try {
    lock = await client.getMailboxLock('INBOX');
    const uids = await client.search({ seen: false, since: new Date(sinceIso) }, { uid: true });

    if (!Array.isArray(uids) || uids.length === 0) {
      if (isInitialSync) {
        writeSyncState({ lastSyncedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      }
      return { found: 0, processed, created, deduplicated, errors };
    }

    for await (const msg of client.fetch(uids, { uid: true, envelope: true, internalDate: true, source: true }, { uid: true })) {
      try {
        // IMAP SINCE is day-granular; enforce exact timestamp cutoff
        if (msg.internalDate && new Date(msg.internalDate).getTime() < sinceMs) {
          continue;
        }

        const payload = await extractEmailPayload(msg);
        if (!payload.from) {
          logger.warn({ uid: msg.uid }, 'Skipping IMAP message without sender address');
          continue;
        }

        const result = await processor(payload);
        await client.messageFlagsAdd(msg.uid, ['\\Seen'], { uid: true });

        processed++;
        if (result.created) created++;
        if (result.deduplicated) deduplicated++;

        logger.info(
          {
            uid: msg.uid,
            messageId: payload.message_id,
            from: payload.from,
            created: Boolean(result.created),
            deduplicated: Boolean(result.deduplicated),
            ticketRef: result.ticket?.publicRef ?? null,
          },
          'Processed unread IMAP email'
        );
      } catch (err) {
        errors++;
        logger.error({ uid: msg.uid, err: err.message }, 'Failed to process IMAP email');
      }
    }

    if (errors === 0) {
      writeSyncState({ lastSyncedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    }

    return { found: uids.length, processed, created, deduplicated, errors };
  } finally {
    if (lock) {
      lock.release();
    }
    await client.logout().catch(() => {});
  }
}

export async function pollInbox(processor = handleInboundEmail) {
  if (useMicrosoftGraph()) {
    return pollGraphInbox(processor);
  }
  return pollImapInbox(processor);
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const stats = await pollInbox();
    if (stats.found > 0) {
      logger.info(stats, 'Inbox poll complete');
    }
  } catch (err) {
    logger.error({ err: err.message }, 'Inbox poll tick error');
  } finally {
    running = false;
  }
}

// Start loop when executed directly or under PM2 (skip when imported by Vitest)
const isMain =
  !process.env.VITEST &&
  (process.argv[1]?.endsWith('inbox-worker.js') ||
    process.env.pm_exec_path?.endsWith('inbox-worker.js'));
if (isMain) {
  const mode = useMicrosoftGraph() ? 'Microsoft Graph' : 'IMAP';
  logger.info(`Inbox worker started (${mode}, 30s interval, ${LOOKBACK_DAYS}-day lookback)`);
  tick();
  setInterval(tick, POLL_INTERVAL_MS);
}
