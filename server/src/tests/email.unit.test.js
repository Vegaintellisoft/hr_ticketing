import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractTicketRef, parseReferences, parseEmailAddress, normalizeInboundPayload } from '../lib/threading.js';
import { verifyInboundSignature } from '../lib/webhookAuth.js';
import { sendEmail } from '../lib/email.js';
import { computeBackoffSeconds } from '../features/outbox/outbox.queries.js';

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
});
