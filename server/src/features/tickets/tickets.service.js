import crypto from 'crypto';
import { query, withTransaction } from '../../db.js';
import {
  buildListQuery,
  mapTicket,
  findTicketById,
  findMessagesByTicketId,
  findThreadHeadersForTicket,
  findLastHrOutboundMessage,
  insertTicket,
  insertMessage,
  touchTicketLastMessage,
  updateTicket,
  updateTicketAssignee,
  insertTicketEvent,
  findTicketEvents,
} from './tickets.queries.js';
import { enqueueOutbox } from '../outbox/outbox.queries.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { NotFoundError, ForbiddenError } from '../../errors.js';

/**
 * List tickets (scoped).
 */
export async function listTickets(actor, filters) {
  const { sql, params, countSql, countParams } = buildListQuery(actor, filters);
  const [{ rows }, { rows: countRows }] = await Promise.all([
    query(sql, params),
    query(countSql, countParams),
  ]);
  return {
    data:  rows.map(mapTicket),
    page:  Number(filters.page || 1),
    total: Number(countRows[0].count),
  };
}

/**
 * Manually create a ticket on behalf of an employee.
 * Convention: check PERMISSION then SCOPE.
 */
export async function createManualTicket(actor, { subject, employeeId, priority = 'normal', description }) {
  // 1. Check PERMISSION
  const hasPerm =
    actor.permissions.has(PERMISSIONS.TICKET_CREATE) ||
    actor.permissions.has(PERMISSIONS.TICKET_REPLY) ||
    actor.permissions.has(PERMISSIONS.USER_MANAGE);
  if (!hasPerm) {
    throw new ForbiddenError('Missing permission to create ticket');
  }

  return withTransaction(async (client) => {
    // 2. Validate employee exists
    const { rows: [emp] } = await client.query(
      'SELECT id, name, email FROM employees WHERE id = $1',
      [employeeId]
    );
    if (!emp) {
      throw new NotFoundError('Employee not found');
    }

    // 3. Generate sequential public ref
    const { rows: [seqRow] } = await client.query(
      `SELECT 'TKT-' || lpad(nextval('ticket_ref_seq')::text, 4, '0') AS ref`
    );
    const publicRef = seqRow.ref;

    // 4. Insert ticket
    const ticket = await insertTicket(client, {
      subject,
      requesterId: emp.id,
      priority,
      publicRef,
    });

    // 5. Insert first inbound message
    await insertMessage(client, {
      ticketId:   ticket.id,
      direction:  'inbound',
      authorType: 'employee',
      authorId:   emp.id,
      body:       description,
    });

    await touchTicketLastMessage(client, ticket.id);

    // 6. Audit trail
    await insertTicketEvent(client, {
      ticketId:  ticket.id,
      actorId:   actor.id,
      actorType: 'hr',
      eventType: 'created',
      payload: {
        source:       'manual',
        createdBy:    actor.email,
        employeeId:   emp.id,
        employeeName: emp.name,
      },
    });

    return ticket;
  });
}

/**
 * Get ticket + scope check.
 * Agents without ticket.read.all only see own or unassigned tickets.
 */
export async function getTicket(actor, ticketId) {
  const ticket = await findTicketById(ticketId);
  if (!ticket) throw new NotFoundError();

  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  if (!hasReadAll && ticket.assigneeId && ticket.assigneeId !== actor.id) {
    throw new NotFoundError(); // hide existence — same as 404
  }

  const messages = await findMessagesByTicketId(ticketId);
  return { ...ticket, messages };
}

/**
 * Assign ticket.
 * Convention: check PERMISSION then SCOPE.
 *   - assign.other: can assign to any user (or null)
 *   - assign.self:  can only assign to self from unassigned (or own)
 */
export async function assignTicket(actor, ticketId, assigneeId) {
  const assigningToSelf = assigneeId === actor.id;
  const hasAssignOther  = actor.permissions.has(PERMISSIONS.ASSIGN_OTHER);
  const hasAssignSelf   = actor.permissions.has(PERMISSIONS.ASSIGN_SELF);

  // 1. Check PERMISSION first
  if (assigningToSelf) {
    if (!hasAssignSelf && !hasAssignOther) {
      throw new ForbiddenError('Missing assign.self permission');
    }
  } else {
    if (!hasAssignOther) {
      throw new ForbiddenError('Missing assign.other permission');
    }
  }

  return withTransaction(async (client) => {
    const ticket = await findTicketById(ticketId, client);
    if (!ticket) throw new NotFoundError();

    // 2. Check SCOPE
    const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
    if (!hasReadAll && ticket.assigneeId && ticket.assigneeId !== actor.id) {
      throw new NotFoundError();
    }

    const updated = await updateTicketAssignee(client, ticketId, assigneeId);
    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType: 'assigned',
      payload:   { assigneeId, previousAssigneeId: ticket.assigneeId },
    });

    return updated;
  });
}

/**
 * Update ticket status / priority.
 * Convention: check PERMISSION then SCOPE.
 */
export async function changeTicketStatus(actor, ticketId, updates) {
  // 1. Check PERMISSION first
  if (updates.status === 'resolved') {
    if (!actor.permissions.has(PERMISSIONS.TICKET_RESOLVE)) {
      throw new ForbiddenError('Missing ticket.resolve permission');
    }
  } else if (updates.status) {
    if (!actor.permissions.has(PERMISSIONS.TICKET_STATUS)) {
      throw new ForbiddenError('Missing ticket.status.change permission');
    }
  }
  if (updates.priority) {
    if (!actor.permissions.has(PERMISSIONS.TICKET_PRIORITY) && !actor.permissions.has(PERMISSIONS.TICKET_STATUS)) {
      throw new ForbiddenError('Missing ticket.priority.change permission');
    }
  }

  return withTransaction(async (client) => {
    const ticket = await findTicketById(ticketId, client);
    if (!ticket) throw new NotFoundError();

    // 2. Check SCOPE: agents without read.all only act on own tickets
    const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
    if (!hasReadAll && ticket.assigneeId !== actor.id) {
      throw new NotFoundError();
    }

    // Idempotent: already resolved → return as-is
    if (updates.status === 'resolved' && ticket.status === 'resolved') {
      return ticket;
    }

    const updated = await updateTicket(client, ticketId, updates);
    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType: updates.status === 'resolved' ? 'resolved' : 'status_changed',
      payload:   { from: ticket.status, to: updated.status, priority: updated.priority },
    });

    // Task 31: Enqueue resolution email on transition to resolved
    if (updates.status === 'resolved' && ticket.requesterEmail) {
      const lastHrMsg = await findLastHrOutboundMessage(client, ticketId);
      const { inReplyTo, references } = await findThreadHeadersForTicket(client, ticketId);
      const summary = lastHrMsg
        ? `\n\nLast HR message:\n${lastHrMsg}`
        : '';

      await enqueueOutbox(client, {
        from:    process.env.EMAIL_FROM || 'hr@example.com',
        to:      ticket.requesterEmail,
        subject: `Your ticket [${ticket.publicRef}] has been resolved`,
        text:    `Hello ${ticket.requesterName || 'there'},\n\nYour HR ticket [${ticket.publicRef}] "${ticket.subject}" has been marked as resolved.${summary}\n\nIf you need further help, simply reply to this email.`,
        headers: {
          ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}),
          ...(references.length ? { References: references.join(' ') } : {}),
        },
      });
    }

    return updated;
  });
}

/**
 * Post a reply or internal note.
 * Convention: check PERMISSION then SCOPE.
 */
export async function postReply(actor, ticketId, { body, internal = false }) {
  // 1. Check PERMISSION first
  if (!actor.permissions.has(PERMISSIONS.TICKET_REPLY)) {
    throw new ForbiddenError('Missing ticket.reply permission');
  }
  if (internal && !actor.permissions.has(PERMISSIONS.NOTE_INTERNAL)) {
    throw new ForbiddenError('Missing note.internal permission');
  }

  return withTransaction(async (client) => {
    const ticket = await findTicketById(ticketId, client);
    if (!ticket) throw new NotFoundError();

    // 2. Check SCOPE: agents without read.all only reply to own tickets
    const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
    if (!hasReadAll && ticket.assigneeId !== actor.id) {
      throw new NotFoundError();
    }

    const direction = internal ? 'internal' : 'outbound';
    let outMessageId = null;
    let inReplyTo = null;
    let references = [];

    if (!internal) {
      const domain = (process.env.EMAIL_FROM || 'hr@example.com').split('@')[1] || 'hr.local';
      outMessageId = `<${crypto.randomUUID()}@${domain}>`;
      const headers = await findThreadHeadersForTicket(client, ticketId);
      inReplyTo = headers.inReplyTo;
      references = headers.references;
    }

    const msg = await insertMessage(client, {
      ticketId,
      direction,
      authorType: 'hr',
      authorId:   actor.id,
      body,
      messageId:  outMessageId,
      inReplyTo,
      references: references.length ? references : null,
    });

    await touchTicketLastMessage(client, ticketId);

    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType: internal ? 'note_added' : 'replied',
      payload:   { messageId: msg.id, internal },
    });

    // Task 29: Enqueue outbound email for non-internal HR replies
    if (!internal && ticket.requesterEmail) {
      const cleanSubject = ticket.subject.replace(/^Re:\s*/i, '');
      await enqueueOutbox(client, {
        from:    process.env.EMAIL_FROM || 'hr@example.com',
        to:      ticket.requesterEmail,
        subject: `Re: [${ticket.publicRef}] ${cleanSubject}`,
        text:    body,
        headers: {
          'Message-ID': outMessageId,
          ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}),
          ...(references.length ? { References: references.join(' ') } : {}),
        },
      });
    }

    return msg;
  });
}

export { findTicketEvents };
