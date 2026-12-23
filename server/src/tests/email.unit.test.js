import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractTicketRef, parseReferences, parseEmailAddress, normalizeInboundPayload, htmlToText } from '../lib/threading.js';
import { verifyInboundSignature } from '../lib/webhookAuth.js';
import { sendEmail, sendViaGraph } from '../lib/email.js';
import { computeBackoffSeconds } from '../features/outbox/outbox.queries.js';
import { tmpdir } from 'os';
import { join } from 'path';
import { unlinkSync, existsSync } from 'fs';
import {
  extractEmailPayload,
  extractGraphEmailPayload,
  buildGraphMessagesUrl,
  pollGraphInbox,
  readSyncState,
} from '../../scripts/inbox-worker.js';

describe('Threading helpers (Task 28)', () => {
  it('extracts [TKT-xxxx] tag case-insensitively', () => {
    expect(extractTicketRef('Re: [TKT-0042] Payroll issue')).toBe('TKT-0042');
    expect(extractTicketRef('fwd: [tkt-123] hello')).toBe('TKT-123');
    expect(extractTicketRef('Payroll issue')).toBeNull();
  });

  it('parses RFC-2822 References strings and arrays', () => {
    expect(parseReferences('<a@x> <b@x>')).toEqual(['<a@x>', '<b@x>']);
    expect(parseReferences([' <a@x> ', ''])).toEqual(['<a@x>']);
    expect(parseReferences(null)).toEqual([]);
  });

  it('parses email addresses with and without display name', () => {
    expect(parseEmailAddress('Alice Smith <Alice@Example.com>')).toEqual({
      name: 'Alice Smith',
      email: 'alice@example.com',
    });
    expect(parseEmailAddress('bob@example.com')).toEqual({
      name: null,
      email: 'bob@example.com',
    });
  });

  it('normalizes inbound payloads across Mailgun and generic shapes', () => {
    const mailgun = normalizeInboundPayload({
      sender: 'Jane Doe <jane@corp.com>',
      recipient: 'hr@corp.com',
      subject: 'Benefits question',
      'body-plain': 'Hello HR',
      'Message-Id': '<msg-1@corp.com>',
      'In-Reply-To': '<msg-0@corp.com>',
      References: '<msg-0@corp.com>',
    });
    expect(mailgun).toMatchObject({
      from: 'jane@corp.com',
      fromName: 'Jane Doe',
      to: 'hr@corp.com',
      subject: 'Benefits question',
      text: 'Hello HR',
      messageId: '<msg-1@corp.com>',
      inReplyTo: '<msg-0@corp.com>',
      references: ['<msg-0@corp.com>'],
    });
  });
});

describe('Webhook signature verification (Task 27)', () => {
  const prevSecret = process.env.INBOUND_WEBHOOK_SECRET;
  const prevEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.INBOUND_WEBHOOK_SECRET = 'super-secret-key';
    process.env.NODE_ENV = 'test';
  });

  afterEach(() => {
    process.env.INBOUND_WEBHOOK_SECRET = prevSecret;
    process.env.NODE_ENV = prevEnv;
  });

  it('accepts valid HMAC header signature', () => {
    const body = { from: 'a@b.com', subject: 'hi' };
    const rawBody = JSON.stringify(body);
    const sig = crypto.createHmac('sha256', 'super-secret-key').update(rawBody).digest('hex');

    expect(verifyInboundSignature({
      body,
      rawBody,
      headers: { 'x-webhook-signature': `sha256=${sig}` },
    })).toBe(true);
  });

  it('accepts valid Mailgun timestamp+token signature', () => {
    const timestamp = '1700000000';
    const token = 'tok123';
    const signature = crypto
      .createHmac('sha256', 'super-secret-key')
      .update(`${timestamp}${token}`)
      .digest('hex');

    expect(verifyInboundSignature({
      body: { signature: { timestamp, token, signature } },
      headers: {},
    })).toBe(true);
  });

  it('rejects invalid or missing signature with 401', () => {
    expect(() =>
      verifyInboundSignature({
        body: { from: 'a@b.com' },
        rawBody: '{}',
        headers: { 'x-webhook-signature': 'sha256=not-even-hex!' },
      })
    ).toThrow(/Invalid webhook signature/);

    expect(() =>
      verifyInboundSignature({ body: {}, headers: {} })
    ).toThrow(/Missing or invalid webhook signature/);
  });
});

describe('Email dev mode & outbox backoff (Tasks 25, 26, 33)', () => {
  it('logs instead of sending when EMAIL_DEV_LOG=true', async () => {
    const prev = process.env.EMAIL_DEV_LOG;
    process.env.EMAIL_DEV_LOG = 'true';
    const res = await sendEmail({ to: 'emp@corp.com', subject: 'Test', text: 'Body' });
    expect(res.provider).toBe('dev');
    process.env.EMAIL_DEV_LOG = prev;
  });

  it('computes exponential backoff seconds', () => {
    expect(computeBackoffSeconds(1)).toBe(30);
    expect(computeBackoffSeconds(2)).toBe(60);
    expect(computeBackoffSeconds(3)).toBe(120);
    expect(computeBackoffSeconds(4)).toBe(240);
  });

  it('converts HTML-only inbound bodies to plain text', () => {
    const normalized = normalizeInboundPayload({
      from: 'jane@corp.com',
      subject: 'HTML Ticket',
      html: '<p>Hello <b>HR</b>,<br>Please check my PTO.</p>',
    });
    expect(normalized.text).toContain('Hello HR');
    expect(normalized.text).toContain('Please check my PTO.');
    expect(htmlToText('<style>.a{}</style><div>Test &amp; Check</div>')).toBe('Test & Check');
  });

  it('extracts RFC-2822 raw email source for IMAP worker', async () => {
    const rawEmail = [
      'From: "Jane Doe" <jane.doe@example.com>',
      'To: hr@example.com',
      'Subject: Re: [TKT-0007] Payroll question',
      'Message-ID: <imap-msg-1@outlook.com>',
      'In-Reply-To: <orig-msg-0@hr.local>',
      'Content-Type: text/plain; charset="utf-8"',
      '',
      'Checking on my direct deposit.',
    ].join('\r\n');

    const payload = await extractEmailPayload({
      source: Buffer.from(rawEmail, 'utf8'),
      envelope: {},
    });

    expect(payload).toMatchObject({
      from: '"Jane Doe" <jane.doe@example.com>',
      from_name: 'Jane Doe',
      to: 'hr@example.com',
      subject: 'Re: [TKT-0007] Payroll question',
      text: 'Checking on my direct deposit.',
      message_id: '<imap-msg-1@outlook.com>',
      in_reply_to: '<orig-msg-0@hr.local>',
    });
  });

  it('extracts Microsoft Graph unread message payload', () => {
    const payload = extractGraphEmailPayload({
      id: 'AAMk-123',
      subject: 'Benefits Inquiry',
      from: { emailAddress: { address: 'John.Smith@Corp.com', name: 'John Smith' } },
      toRecipients: [{ emailAddress: { address: 'selvakani@vegaintellisoft.com' } }],
      body: { contentType: 'html', content: '<p>Hi HR,<br>Checking dental plan.</p>' },
      internetMessageId: '<graph-1@outlook.com>',
      internetMessageHeaders: [
        { name: 'In-Reply-To', value: '<prev-0@hr.local>' },
        { name: 'References', value: '<prev-0@hr.local>' },
      ],
    });

    expect(payload).toMatchObject({
      from: '"John Smith" <john.smith@corp.com>',
      from_name: 'John Smith',
      to: 'selvakani@vegaintellisoft.com',
      subject: 'Benefits Inquiry',
      text: 'Hi HR,\nChecking dental plan.',
      message_id: '<graph-1@outlook.com>',
      in_reply_to: '<prev-0@hr.local>',
      references: '<prev-0@hr.local>',
    });
  });

  it('extracts Microsoft Graph file attachments cleanly', () => {
    const b64 = Buffer.from('pdf-data').toString('base64');
    const payload = extractGraphEmailPayload(
      {
        id: 'msg-att-1',
        subject: 'Invoice',
        from: { emailAddress: { address: 'emp@corp.com', name: 'Emp' } },
        body: { contentType: 'text', content: 'Attached' },
        internetMessageId: '<att-1@outlook.com>',
      },
      [
        {
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: 'invoice.pdf',
          contentType: 'application/pdf',
          size: 8,
          isInline: false,
          contentBytes: b64,
        },
      ]
    );

    expect(payload.attachments).toHaveLength(1);
    expect(payload.attachments[0]).toMatchObject({
      filename: 'invoice.pdf',
      contentType: 'application/pdf',
      sizeBytes: 8,
      isInline: false,
      contentBytes: b64,
    });
  });

  it('fetches unread emails from last 30 days on initial sync and persists watermark for upcoming mail', async () => {
    const statePath = join(tmpdir(), `inbox-sync-test-${Date.now()}.json`);
    const prevClientSecret = process.env.AZURE_CLIENT_SECRET;
    delete process.env.AZURE_CLIENT_SECRET;

    try {
      const fixedNow = Date.parse('2026-12-01T12:00:00Z');
      const initialUrl = buildGraphMessagesUrl('https://graph.microsoft.com/v1.0/me', null, {
        nowMs: fixedNow,
        lookbackDays: 30,
      });
      expect(decodeURIComponent(initialUrl)).toContain('receivedDateTime ge 2026-11-01T12:00:00.000Z');
      expect(decodeURIComponent(initialUrl)).toContain('receivedDateTime asc');

      const seenSubjects = [];
      const calls = [];
      const fakeFetcher = async (url, opts) => {
        calls.push({ url, opts });
        if (!opts?.method) {
          if (calls.length === 1) {
            return {
              value: [
                {
                  id: 'g-older',
                  subject: 'Older Mail',
                  receivedDateTime: '2026-11-15T09:00:00Z',
                  from: { emailAddress: { address: 'b@corp.com', name: 'B' } },
                  body: { contentType: 'text', content: 'Hi 1' },
                  internetMessageId: '<m1@corp.com>',
                },
                {
                  id: 'g-new',
                  subject: 'Newest Mail',
                  receivedDateTime: '2026-12-01T10:00:00Z',
                  from: { emailAddress: { address: 'a@corp.com', name: 'A' } },
                  body: { contentType: 'text', content: 'Hi 2' },
                  internetMessageId: '<m2@corp.com>',
                },
              ],
            };
          }
          return { value: [] };
        }
        return null;
      };

      const res1 = await pollGraphInbox(
        async (p) => {
          seenSubjects.push(p.subject);
          return { ok: true, created: true, ticket: { publicRef: 'TKT-1' } };
        },
        { fetcher: fakeFetcher, statePath, nowMs: fixedNow, lookbackDays: 30 }
      );

      expect(seenSubjects).toEqual(['Older Mail', 'Newest Mail']);
      expect(res1).toMatchObject({ found: 2, processed: 2, created: 2, errors: 0 });
      expect(readSyncState(statePath)?.lastSyncedAt).toBe('2026-12-01T10:00:00Z');

      // Second poll uses the saved watermark
      await pollGraphInbox(async () => ({ ok: true }), { fetcher: fakeFetcher, statePath, nowMs: fixedNow });
      const secondGetUrl = decodeURIComponent(calls.findLast((c) => !c.opts?.method).url);
      expect(secondGetUrl).toContain('receivedDateTime ge 2026-12-01T10:00:00Z');
      expect(secondGetUrl).toContain('receivedDateTime asc');
    } finally {
      process.env.AZURE_CLIENT_SECRET = prevClientSecret;
      if (existsSync(statePath)) unlinkSync(statePath);
    }
  });

  it('replies on existing Outlook thread via Graph createReply without altering subject', async () => {
    const calls = [];
    const fakeFetcher = async (url, opts) => {
      calls.push({ url, opts });
      if (!opts?.method) {
        return {
          value: [
            {
              id: 'graph-orig-1',
              internetMessageId: '<orig@outlook.com>',
              subject: 'Test',
              conversationId: 'conv-1',
            },
          ],
        };
      }
      if (url.endsWith('/createReply')) {
        return {
          id: 'graph-draft-1',
          internetMessageId: '<reply-1@outlook.com>',
          subject: 'Re: Test',
          body: { contentType: 'HTML', content: '<blockquote>original</blockquote>' },
        };
      }
      return null;
    };

    const res = await sendViaGraph(
      {
        to: 'emp@corp.com',
        subject: 'Re: Test',
        text: 'ok we will fix asap',
        headers: { 'In-Reply-To': '<orig@outlook.com>' },
      },
      { fetcher: fakeFetcher, prefix: 'https://graph.microsoft.com/v1.0/me' }
    );

    expect(res).toMatchObject({
      provider: 'graph',
      threaded: true,
      providerMessageId: '<reply-1@outlook.com>',
    });
    expect(calls.some((c) => c.url.endsWith('/graph-orig-1/createReply'))).toBe(true);
    expect(calls.some((c) => c.url.endsWith('/graph-draft-1/send'))).toBe(true);
    const patchCall = calls.find((c) => c.opts?.method === 'PATCH');
    expect(JSON.parse(patchCall.opts.body).body.content).toContain('ok we will fix asap');
  });

  it('attaches files to Graph reply draft before sending', async () => {
    const calls = [];
    const fakeFetcher = async (url, opts) => {
      calls.push({ url, opts });
      if (!opts?.method) {
        return {
          value: [{ id: 'orig-9', internetMessageId: '<orig-9@outlook.com>', subject: 'Docs' }],
        };
      }
      if (url.endsWith('/createReply')) {
        return {
          id: 'draft-9',
          internetMessageId: '<reply-9@outlook.com>',
          subject: 'Re: Docs',
          body: { contentType: 'HTML', content: '' },
        };
      }
      return null;
    };

    const res = await sendViaGraph(
      {
        to: 'emp@corp.com',
        subject: 'Re: Docs',
        text: 'Attached.',
        headers: { 'In-Reply-To': '<orig-9@outlook.com>' },
        attachments: [
          {
            filename: 'offer.pdf',
            contentType: 'application/pdf',
            content: Buffer.from('pdf-bytes'),
          },
        ],
      },
      { fetcher: fakeFetcher, prefix: 'https://graph.microsoft.com/v1.0/me' }
    );

    expect(res.providerMessageId).toBe('<reply-9@outlook.com>');
    const attCall = calls.find((c) => c.url.endsWith('/draft-9/attachments'));
    expect(attCall).toBeTruthy();
    expect(JSON.parse(attCall.opts.body)).toMatchObject({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: 'offer.pdf',
      contentType: 'application/pdf',
      contentBytes: Buffer.from('pdf-bytes').toString('base64'),
    });
  });
});
