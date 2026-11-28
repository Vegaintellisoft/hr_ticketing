import { query } from '../../db.js';

export const MAX_OUTBOX_ATTEMPTS = 5;

export function mapOutboxRow(row) {
  if (!row) return null;
  return {
    id:            row.id,
    payload:       row.payload,
    status:        row.status,
    attempts:      row.attempts,
    nextAttemptAt: row.next_attempt_at,
    error:         row.error ?? null,
    createdAt:     row.created_at,
    updatedAt:     row.updated_at,
  };
}

/**
 * Enqueue an email payload into the transactional outbox.
 * @param {object} client  PG transaction client
 * @param {object} payload
 */
export async function enqueueOutbox(client, payload) {
  const { rows: [row] } = await client.query(
    `INSERT INTO outbox (payload)
     VALUES ($1)
     RETURNING *`,
    [JSON.stringify(payload)]
  );
  return mapOutboxRow(row);
}

/**
 * Pick due pending rows using FOR UPDATE SKIP LOCKED so multiple workers don't collide.
 * @param {object} client
 * @param {number} limit
 */
export async function claimDueOutboxRows(client, limit = 10) {
  const { rows } = await client.query(
    `SELECT *
     FROM outbox
     WHERE status = 'pending' AND next_attempt_at <= now()
     ORDER BY next_attempt_at ASC
     LIMIT $1
     FOR UPDATE SKIP LOCKED`,
    [limit]
  );
  return rows.map(mapOutboxRow);
}

/**
 * Mark an outbox row as sent.
 */
export async function markOutboxSent(client, id) {
  await client.query(
    `UPDATE outbox
     SET status = 'sent', error = NULL, updated_at = now()
     WHERE id = $1`,
    [id]
  );
}

/**
 * Compute exponential backoff delay in seconds (e.g. 30s, 60s, 120s, 240s, 480s).
 */
export function computeBackoffSeconds(attempts) {
  return Math.pow(2, Math.max(0, attempts - 1)) * 30;
}

/**
 * Increment attempts and either schedule retry or mark failed after MAX_OUTBOX_ATTEMPTS.
 */
export async function markOutboxFailure(client, id, currentAttempts, errorMessage) {
  const nextAttempts = currentAttempts + 1;
  const isFinal = nextAttempts >= MAX_OUTBOX_ATTEMPTS;
  const delaySec = computeBackoffSeconds(nextAttempts);

  await client.query(
    `UPDATE outbox
     SET attempts = $2,
         status = $3,
         next_attempt_at = now() + ($4 || ' seconds')::interval,
         error = $5,
         updated_at = now()
     WHERE id = $1`,
    [id, nextAttempts, isFinal ? 'failed' : 'pending', String(delaySec), errorMessage]
  );
  return { attempts: nextAttempts, status: isFinal ? 'failed' : 'pending' };
}

/**
 * List failed outbox entries for admin inspection.
 */
export async function findFailedOutbox(limit = 50) {
  const { rows } = await query(
    `SELECT *
     FROM outbox
     WHERE status = 'failed'
     ORDER BY updated_at DESC
     LIMIT $1`,
    [limit]
  );
  return rows.map(mapOutboxRow);
}
