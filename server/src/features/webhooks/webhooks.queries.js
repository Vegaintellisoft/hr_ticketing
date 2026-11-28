import { mapTicket, insertTicket, insertMessage, insertTicketEvent, touchTicketLastMessage } from '../tickets/tickets.queries.js';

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
 * Find an existing ticket matching any RFC-2822 Message-ID in In-Reply-To / References.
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
     ORDER BY m.created_at DESC
     LIMIT 1`,
    [messageIds]
  );
  return mapTicket(rows[0]);
}

/**
 * Find an existing ticket by its public_ref (e.g. TKT-0001).
 */
export async function findTicketByPublicRef(client, publicRef) {
  if (!publicRef) return null;
  const { rows } = await client.query(
    'SELECT * FROM tickets WHERE public_ref = $1 LIMIT 1',
    [publicRef]
  );
  return mapTicket(rows[0]);
}

/**
 * Upsert an employee by email.
 */
export async function upsertEmployee(client, { email, name = null }) {
  const { rows: [emp] } = await client.query(
    `INSERT INTO employees (email, name)
     VALUES ($1, $2)
     ON CONFLICT (email) DO UPDATE
       SET name = COALESCE(employees.name, EXCLUDED.name),
           updated_at = now()
     RETURNING id, email, name`,
    [email, name]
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

export { insertTicket, insertMessage, insertTicketEvent, touchTicketLastMessage };
