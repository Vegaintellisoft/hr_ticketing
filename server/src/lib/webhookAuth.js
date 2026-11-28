import crypto from 'crypto';
import { UnauthorizedError } from '../errors.js';

/**
 * Verify inbound webhook signature.
 * Supports:
 *  1) Mailgun signature object: body.signature = { timestamp, token, signature }
 *  2) Generic HMAC-SHA256 header: `x-webhook-signature: sha256=<hex>` (or raw `<hex>`) over JSON body or `x-webhook-secret`
 */
export function verifyInboundSignature(req) {
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  if (!secret) {
    // If no secret configured in non-prod test/dev? Better to require it whenever set,
    // and in tests/prod require valid signature when INBOUND_WEBHOOK_SECRET is configured.
    if (process.env.NODE_ENV === 'production') {
      throw new UnauthorizedError('Webhook secret not configured');
    }
    return true;
  }

  // 1) Mailgun style signature
  if (req.body?.signature?.timestamp && req.body?.signature?.token && req.body?.signature?.signature) {
    const { timestamp, token, signature } = req.body.signature;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${timestamp}${token}`)
      .digest('hex');
    if (safeEqualHex(signature, expected)) return true;
    throw new UnauthorizedError('Invalid webhook signature');
  }

  // 2) Generic HMAC header over raw/JSON payload
  const sigHeader = req.headers['x-webhook-signature'];
  if (sigHeader) {
    const provided = String(sigHeader).replace(/^sha256=/i, '');
    const raw = req.rawBody ?? JSON.stringify(req.body ?? {});
    const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    if (safeEqualHex(provided, expected)) return true;
    throw new UnauthorizedError('Invalid webhook signature');
  }

  // 3) Simple shared secret header fallback
  const tokenHeader = req.headers['x-webhook-secret'];
  if (tokenHeader && safeEqualString(String(tokenHeader), secret)) {
    return true;
  }

  throw new UnauthorizedError('Missing or invalid webhook signature');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ba.length === 0 || ba.length !== bb.length || ba.length * 2 !== a.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function safeEqualString(a, b) {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
