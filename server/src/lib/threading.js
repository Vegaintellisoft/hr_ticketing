import crypto from 'crypto';

/**
 * Extract [TKT-xxxx] public_ref tag from an email subject.
 * @param {string} subject
 * @returns {string|null}
 */
export function extractTicketRef(subject) {
  if (!subject) return null;
  const match = subject.match(/\[(TKT-\d+)\]/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Parse RFC-2822 References header (space-separated Message-IDs or array) into clean array.
 * @param {string|string[]|null|undefined} raw
 * @returns {string[]}
 */
export function parseReferences(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s).trim()).filter(Boolean);
  }
  return String(raw)
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parse "Display Name <user@example.com>" or "user@example.com" into { email, name }.
 */
export function parseEmailAddress(raw) {
  if (!raw) return { email: '', name: null };
  const str = String(raw).trim();
  const match = str.match(/^(?:"?([^"]*)"?\s*)?<([^<>@\s]+@[^<>@\s]+)>$/);
  if (match) {
    return {
      name:  match[1]?.trim() || null,
      email: match[2].trim().toLowerCase(),
    };
  }
  return { email: str.toLowerCase(), name: null };
}

/**
 * Normalize an inbound email webhook payload (supports Mailgun, SendGrid, and generic JSON).
 */
export function normalizeInboundPayload(body) {
  const fromParsed = parseEmailAddress(body.from || body.sender || '');
  const messageId  = (body.message_id || body['Message-Id'] || body['Message-ID'] || '').trim() || null;
  const inReplyTo  = (body.in_reply_to || body['In-Reply-To'] || '').trim() || null;
  const references = parseReferences(body.references || body['References']);

  return {
    from:       fromParsed.email,
    fromName:   body.from_name || fromParsed.name,
    to:         (body.to || body.recipient || '').trim().toLowerCase(),
    subject:    (body.subject || '(no subject)').trim(),
    text:       (body.text || body['body-plain'] || body['stripped-text'] || '').trim(),
    html:       body.html || body['body-html'] || null,
    messageId:  messageId || `<generated-${crypto.randomUUID()}@inbound.local>`,
    inReplyTo,
    references,
  };
}
