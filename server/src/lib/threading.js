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
 * Convert basic HTML email bodies to readable plain text when no text/plain part is present.
 * @param {string|null|undefined} html
 * @returns {string}
 */
export function htmlToText(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?])/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Normalize an inbound email payload (supports Mailgun, SendGrid, IMAP, and generic JSON).
 */
export function normalizeInboundPayload(body) {
  const fromParsed = parseEmailAddress(body.from || body.sender || '');
  const messageId  = (body.message_id || body['Message-Id'] || body['Message-ID'] || '').trim() || null;
  const inReplyTo  = (body.in_reply_to || body['In-Reply-To'] || '').trim() || null;
  const references = parseReferences(body.references || body['References']);
  const html       = body.html || body['body-html'] || null;
  const rawText    = (body.text || body['body-plain'] || body['stripped-text'] || '').trim();

  return {
    from:       fromParsed.email,
    fromName:   body.from_name || fromParsed.name,
    to:         (body.to || body.recipient || '').trim().toLowerCase(),
    subject:    (body.subject || '(no subject)').trim(),
    text:       rawText || htmlToText(html),
    html,
    messageId:  messageId || `<generated-${crypto.randomUUID()}@inbound.local>`,
    inReplyTo,
    references,
  };
}
