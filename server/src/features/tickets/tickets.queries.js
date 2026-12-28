import { query } from '../../db.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { AppError } from '../../errors.js';

// Whitelist of allowed sort columns → DB column
const SORT_COLUMNS = {
  created_at:      't.created_at',
  last_message_at: 't.last_message_at',
  priority:        't.priority',
  status:          't.status',
  public_ref:      't.public_ref',
};

/**
 * Map a ticket DB row (snake_case) to camelCase JS object.
 */
export function mapTicket(row) {
  if (!row) return null;
  return {
    id:             row.id,
    publicRef:      row.public_ref,
    subject:        row.subject,
    status:         row.status,
    priority:       row.priority,
    requesterId:         row.requester_id ?? null,
    requesterName:       row.requester_name ?? null,
    requesterEmail:      row.requester_email ?? null,
    requesterHrBpMail:   row.requester_hr_bp_mail ?? null,
    requesterIsVerified: row.requester_is_verified !== undefined ? Boolean(row.requester_is_verified) : undefined,
    assigneeId:      row.assignee_id ?? null,
    assigneeName:    row.assignee_name ?? null,
    assigneeEmail:   row.assignee_email ?? null,
    categoryId:      row.category_id ?? null,
    categoryName:    row.category_name ?? null,
    subcategoryId:   row.subcategory_id ?? null,
    subcategoryName: row.subcategory_name ?? null,
    suppressEmail:   Boolean(row.suppress_email),
    resolvedAt:     row.resolved_at ?? null,
    lastMessageAt:  row.last_message_at,
    createdAt:      row.created_at,
    updatedAt:      row.updated_at ?? null,
  };
}

/**
 * Map a message DB row (snake_case) to camelCase JS object.
 */
export function mapMessage(row) {
  if (!row) return null;
  return {
    id:         row.id,
    ticketId:   row.ticket_id,
    direction:  row.direction,
    authorType: row.author_type,
    authorId:   row.author_id ?? null,
    authorName: row.author_name ?? null,
    body:       row.body,
    messageId:  row.message_id ?? null,
    inReplyTo:  row.in_reply_to ?? null,
    references: row.email_references ?? null,
    createdAt:  row.created_at,
  };
}

/**
 * Map a ticket_event DB row (snake_case) to camelCase JS object.
 */
export function mapTicketEvent(row) {
  if (!row) return null;
  return {
    id:        row.id,
    ticketId:  row.ticket_id,
    actorId:   row.actor_id ?? null,
    actorType: row.actor_type,
    actorName: row.actor_name ?? null,
    eventType: row.event_type,
    payload:   row.payload ?? {},
    createdAt: row.created_at,
  };
}

/**
 * Build a scoped ticket list query.
 * If actor lacks ticket.read.all → filter strictly to assignee_id = actorId.
 *
 * @param {{ id: string, permissions: Set<string> }} actor
 * @param {{ status?: string, priority?: string, assignee?: string, q?: string, page?: number, sort?: string }} filters
 * @returns {{ sql: string, params: any[], countSql: string, countParams: any[] }}
 */
export function buildListQuery(actor, filters = {}) {
  const { status, priority, assignee, categoryId, q, page = 1, sort = 'last_message_at' } = filters;

  const sortCol = SORT_COLUMNS[sort] ?? null;
  if (!sortCol) {
    throw new AppError(`Invalid sort column: ${sort}`, 400);
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const params = [];
  const conditions = [];

  // ── Scope filter ─────────────────────────────────────────────
  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  if (!hasReadAll) {
    params.push(actor.id);
    const idParam = `$${params.length}`;
    const actorEmail = (actor.email || '').trim().toLowerCase();
    if (actorEmail) {
      params.push(actorEmail);
      const emailParam = `$${params.length}`;
      conditions.push(`(t.assignee_id = ${idParam} OR LOWER(TRIM(e.responsible_hr_vp_mail)) = ${emailParam})`);
    } else {
      conditions.push(`t.assignee_id = ${idParam}`);
    }
  }

  // ── Optional filters ──────────────────────────────────────────
  if (status)     { params.push(status);     conditions.push(`t.status = $${params.length}`); }
  if (priority)   { params.push(priority);   conditions.push(`t.priority = $${params.length}`); }
  if (assignee)   { params.push(assignee);   conditions.push(`t.assignee_id = $${params.length}`); }
  if (categoryId) { params.push(categoryId); conditions.push(`t.category_id = $${params.length}`); }
  if (q) {
    params.push(`%${q}%`);
    conditions.push(`(t.subject ILIKE $${params.length} OR t.public_ref ILIKE $${params.length})`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  // Pagination
  const limit  = 25;
  const offset = (pageNum - 1) * limit;
  params.push(limit, offset);

  const sql = `
    SELECT
      t.id, t.public_ref, t.subject, t.status, t.priority, t.suppress_email,
      t.created_at, t.updated_at, t.last_message_at, t.resolved_at,
      t.requester_id, t.assignee_id, t.category_id, t.subcategory_id,
      e.name                   AS requester_name, e.email AS requester_email,
      e.is_verified            AS requester_is_verified,
      e.responsible_hr_vp_mail AS requester_hr_bp_mail,
      u.name                   AS assignee_name,
      c.name                   AS category_name,
      sc.name                  AS subcategory_name
    FROM tickets t
    LEFT JOIN employees e             ON e.id = t.requester_id
    LEFT JOIN hr_users  u             ON u.id = t.assignee_id
    LEFT JOIN ticket_categories c     ON c.id = t.category_id
    LEFT JOIN ticket_subcategories sc ON sc.id = t.subcategory_id
    ${where}
    ORDER BY ${sortCol} DESC
    LIMIT $${params.length - 1} OFFSET $${params.length}
  `;

  const countParams = params.slice(0, params.length - 2);
  const countSql = `SELECT COUNT(*) FROM tickets t LEFT JOIN employees e ON e.id = t.requester_id ${where}`;

  return { sql, params, countSql, countParams };
}

/**
 * Find a single ticket with its full details.
 * @param {string} id  UUID
 */
export async function findTicketById(id, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT
       t.id, t.public_ref, t.subject, t.status, t.priority, t.suppress_email,
       t.created_at, t.updated_at, t.last_message_at, t.resolved_at,
       t.requester_id, t.assignee_id, t.category_id, t.subcategory_id,
       e.name                   AS requester_name, e.email AS requester_email,
       e.is_verified            AS requester_is_verified,
       e.responsible_hr_vp_mail AS requester_hr_bp_mail,
       u.name                   AS assignee_name,  u.email AS assignee_email,
       c.name  AS category_name,
       sc.name AS subcategory_name
     FROM tickets t
     LEFT JOIN employees e             ON e.id = t.requester_id
     LEFT JOIN hr_users  u             ON u.id = t.assignee_id
     LEFT JOIN ticket_categories c     ON c.id = t.category_id
     LEFT JOIN ticket_subcategories sc ON sc.id = t.subcategory_id
     WHERE t.id = $1`,
    [id]
  );
  return mapTicket(rows[0]);
}

/**
 * Find messages for a ticket (ordered oldest→newest).
 * @param {string} ticketId
 */
export async function findMessagesByTicketId(ticketId) {
  const { rows } = await query(
    `SELECT
       m.id, m.ticket_id, m.direction, m.author_type, m.author_id,
       m.body, m.created_at, m.message_id, m.in_reply_to, m.email_references,
       COALESCE(u.name, e.name) AS author_name
     FROM messages m
     LEFT JOIN hr_users  u ON u.id = m.author_id AND m.author_type = 'hr'
     LEFT JOIN employees e ON e.id = m.author_id AND m.author_type = 'employee'
     WHERE m.ticket_id = $1
     ORDER BY m.created_at ASC`,
    [ticketId]
  );
  return rows.map(mapMessage);
}

/**
 * Insert a new ticket.
 * @param {object} client  PG client (for transaction)
 * @param {object} data
 */
export async function insertTicket(
  client,
  {
    subject,
    requesterId,
    assigneeId = null,
    priority = 'normal',
    publicRef,
    categoryId = null,
    subcategoryId = null,
    suppressEmail = false,
  }
) {
  const { rows: [ticket] } = await client.query(
    `INSERT INTO tickets (subject, requester_id, assignee_id, priority, public_ref, category_id, subcategory_id, suppress_email)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [subject, requesterId, assigneeId, priority, publicRef, categoryId, subcategoryId, Boolean(suppressEmail)]
  );
  return mapTicket(ticket);
}

/**
 * Insert a message onto a ticket.
 */
export async function insertMessage(
  client,
  { ticketId, direction, authorType, authorId = null, body, messageId = null, inReplyTo = null, references = null }
) {
  const { rows: [msg] } = await client.query(
    `INSERT INTO messages (ticket_id, direction, author_type, author_id, body, message_id, in_reply_to, email_references)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [ticketId, direction, authorType, authorId, body, messageId, inReplyTo, references]
  );
  return mapMessage(msg);
}

/**
 * Update ticket last_message_at timestamp.
 */
export async function touchTicketLastMessage(client, ticketId) {
  await client.query(
    `UPDATE tickets SET last_message_at = now(), updated_at = now() WHERE id = $1`,
    [ticketId]
  );
}

/**
 * Update ticket status and/or priority.
 * @param {object} client  PG client (for transaction)
 * @param {string} id
 * @param {{ status?: string, priority?: string }} updates
 */
export async function updateTicket(client, id, updates) {
  const sets = [];
  const params = [];

  if (updates.status !== undefined) {
    params.push(updates.status);
    sets.push(`status = $${params.length}`);
    if (updates.status === 'resolved') {
      sets.push('resolved_at = now()');
    } else if (updates.status === 'open' || updates.status === 'pending') {
      sets.push('resolved_at = NULL');
    }
  }
  if (updates.priority !== undefined) {
    params.push(updates.priority);
    sets.push(`priority = $${params.length}`);
  }
  if (updates.categoryId !== undefined) {
    params.push(updates.categoryId);
    sets.push(`category_id = $${params.length}`);
  }
  if (updates.subcategoryId !== undefined) {
    params.push(updates.subcategoryId);
    sets.push(`subcategory_id = $${params.length}`);
  }
  sets.push('updated_at = now()');

  params.push(id);
  const { rows: [ticket] } = await client.query(
    `UPDATE tickets SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params
  );
  return mapTicket(ticket);
}

/**
 * Update ticket assignee.
 * @param {object} client
 * @param {string} ticketId
 * @param {string|null} assigneeId
 */
export async function updateTicketAssignee(client, ticketId, assigneeId) {
  const { rows: [ticket] } = await client.query(
    `UPDATE tickets SET assignee_id = $1, updated_at = now() WHERE id = $2 RETURNING *`,
    [assigneeId, ticketId]
  );
  return mapTicket(ticket);
}

/**
 * Insert a ticket_event audit row.
 */
export async function insertTicketEvent(client, { ticketId, actorId = null, actorType = 'hr', eventType, payload }) {
  await client.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, actor_type, event_type, payload)
     VALUES ($1, $2, $3, $4, $5)`,
    [ticketId, actorId, actorType, eventType, JSON.stringify(payload ?? {})]
  );
}

/**
 * Find message_id chain for a ticket so outbound emails set In-Reply-To and References properly.
 */
export async function findThreadHeadersForTicket(client, ticketId) {
  const { rows } = await client.query(
    `SELECT message_id, direction
     FROM messages
     WHERE ticket_id = $1 AND message_id IS NOT NULL
     ORDER BY created_at ASC`,
    [ticketId]
  );
  const allIds = rows.map((r) => r.message_id);
  const lastInbound = [...rows].reverse().find((r) => r.direction === 'inbound');
  const inReplyTo = lastInbound?.message_id ?? allIds.at(-1) ?? null;
  return { inReplyTo, references: allIds };
}

/**
 * Find the latest outbound HR message on a ticket (for resolution email summary).
 */
export async function findLastHrOutboundMessage(client, ticketId) {
  const { rows } = await client.query(
    `SELECT body
     FROM messages
     WHERE ticket_id = $1 AND direction = 'outbound' AND author_type = 'hr'
     ORDER BY created_at DESC
     LIMIT 1`,
    [ticketId]
  );
  return rows[0]?.body ?? null;
}

/**
 * Find ticket events (audit trail).
 */
export async function findTicketEvents(ticketId) {
  const { rows } = await query(
    `SELECT te.id, te.ticket_id, te.actor_id, te.event_type, te.payload, te.created_at, te.actor_type,
            u.name AS actor_name
     FROM ticket_events te
     LEFT JOIN hr_users u ON u.id = te.actor_id
     WHERE te.ticket_id = $1
     ORDER BY te.created_at ASC`,
    [ticketId]
  );
  return rows.map(mapTicketEvent);
}

/**
 * Sync an outbound message's message_id with the provider's actual Internet Message-ID.
 */
export async function updateMessageExternalId(client, messageDbId, externalMessageId) {
  if (!messageDbId || !externalMessageId) return;
  await client.query(
    `UPDATE messages
     SET message_id = $1
     WHERE id = $2
       AND NOT EXISTS (SELECT 1 FROM messages WHERE message_id = $1 AND id <> $2)`,
    [externalMessageId, messageDbId]
  );
}

/**
 * Map an attachment metadata row (snake_case) to camelCase JS object.
 */
export function mapAttachment(row) {
  if (!row) return null;
  return {
    id:          row.id,
    ticketId:    row.ticket_id,
    messageId:   row.message_id,
    filename:    row.filename,
    contentType: row.content_type,
    sizeBytes:   Number(row.size_bytes ?? 0),
    isInline:    Boolean(row.is_inline),
    createdAt:   row.created_at,
  };
}

/**
 * Insert a message attachment inside a transaction.
 */
export async function insertAttachment(
  client,
  { ticketId, messageId, filename, contentType = 'application/octet-stream', sizeBytes, isInline = false, content }
) {
  const { rows: [att] } = await client.query(
    `INSERT INTO attachments (ticket_id, message_id, filename, content_type, size_bytes, is_inline, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, ticket_id, message_id, filename, content_type, size_bytes, is_inline, created_at`,
    [ticketId, messageId, filename, contentType, sizeBytes ?? content.length, Boolean(isInline), content]
  );
  return mapAttachment(att);
}

/**
 * Find attachment metadata (without binary content) for all messages on a ticket.
 */
export async function findAttachmentsByTicketId(ticketId) {
  const { rows } = await query(
    `SELECT id, ticket_id, message_id, filename, content_type, size_bytes, is_inline, created_at
     FROM attachments
     WHERE ticket_id = $1
     ORDER BY created_at ASC`,
    [ticketId]
  );
  return rows.map(mapAttachment);
}

/**
 * Find a single attachment with binary content scoped to ticketId.
 */
export async function findAttachmentContentById(ticketId, attachmentId) {
  const { rows } = await query(
    `SELECT id, ticket_id, message_id, filename, content_type, size_bytes, is_inline, content, created_at
     FROM attachments
     WHERE id = $1 AND ticket_id = $2
     LIMIT 1`,
    [attachmentId, ticketId]
  );
  if (!rows[0]) return null;
  return {
    ...mapAttachment(rows[0]),
    content: rows[0].content,
  };
}

/**
 * Find all attachments (including binary content) belonging to a single message.
 */
export async function findAttachmentsWithContentByMessageId(client, messageId) {
  if (!messageId) return [];
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT id, ticket_id, message_id, filename, content_type, size_bytes, is_inline, content, created_at
     FROM attachments
     WHERE message_id = $1
     ORDER BY created_at ASC`,
    [messageId]
  );
  return rows.map((r) => ({
    ...mapAttachment(r),
    content: r.content,
  }));
}
