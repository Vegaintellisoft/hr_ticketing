import { mapTicket, insertTicket, insertMessage, insertTicketEvent, touchTicketLastMessage, insertAttachment } from '../tickets/tickets.queries.js';

/**
 * Check if an inbound message_id has already been processed (idempotency/dedupe).
 */
export async function messageExistsByMessageId(client, messageId) {
  if (!messageId) return false;
  const { rows } = await client.query(
    'SELECT id FROM messages WHERE message_id = $1 LIMIT 1',
    [messageId]
  );
  return rows.length > 0;
}

/**
 * Find an existing non-closed ticket matching any RFC-2822 Message-ID in In-Reply-To / References.
 * Closed tickets are excluded so follow-up emails on closed threads create a new ticket.
 * @param {object} client
 * @param {string[]} messageIds
 */
export async function findTicketByMessageIds(client, messageIds) {
  if (!messageIds.length) return null;
  const { rows } = await client.query(
    `SELECT t.*
     FROM messages m
     JOIN tickets t ON t.id = m.ticket_id
     WHERE m.message_id = ANY($1::text[])
       AND t.status <> 'closed'
     ORDER BY m.created_at DESC
     LIMIT 1`,
    [messageIds]
  );
  return mapTicket(rows[0]);
}

/**
 * Find an existing non-closed ticket by its public_ref (e.g. TKT-0001).
 */
export async function findTicketByPublicRef(client, publicRef) {
  if (!publicRef) return null;
  const { rows } = await client.query(
    `SELECT * FROM tickets WHERE public_ref = $1 AND status <> 'closed' LIMIT 1`,
    [publicRef]
  );
  return mapTicket(rows[0]);
}

/**
 * Upsert an employee by email (matching email, company_mail_id, or personal_mail_id).
 * New inbound senders not in the Master HR DB are inserted with is_verified = false.
 */
export async function upsertEmployee(client, { email, name = null }) {
  const normalized = String(email || '').trim().toLowerCase();

  // Match verified or existing employees by primary email, company_mail_id, or personal_mail_id
  const { rows: matched } = await client.query(
    `SELECT id, email, name, is_verified
     FROM employees
     WHERE LOWER(email) = $1
        OR LOWER(company_mail_id) = $1
        OR LOWER(personal_mail_id) = $1
     ORDER BY is_verified DESC, created_at ASC
     LIMIT 1`,
    [normalized]
  );

  if (matched[0]) {
    if (!matched[0].name && name) {
      const { rows: [updated] } = await client.query(
        `UPDATE employees SET name = $2, updated_at = now() WHERE id = $1
         RETURNING id, email, name, is_verified`,
        [matched[0].id, name]
      );
      return updated;
    }
    return matched[0];
  }

  const { rows: [emp] } = await client.query(
    `INSERT INTO employees (email, name, is_verified)
     VALUES ($1, $2, false)
     ON CONFLICT (email) DO UPDATE
       SET name = COALESCE(employees.name, EXCLUDED.name),
           updated_at = now()
     RETURNING id, email, name, is_verified`,
    [normalized, name]
  );
  return emp;
}

/**
 * Generate the next sequential public_ref like TKT-0001.
 */
export async function nextTicketPublicRef(client) {
  const { rows: [row] } = await client.query(
    `SELECT 'TKT-' || lpad(nextval('ticket_ref_seq')::text, 4, '0') AS ref`
  );
  return row.ref;
}

export { insertTicket, insertMessage, insertTicketEvent, touchTicketLastMessage, insertAttachment };
