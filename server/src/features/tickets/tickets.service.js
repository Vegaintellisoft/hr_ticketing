import { query, withTransaction } from '../../db.js';
import {
  buildListQuery,
  mapTicket,
  findTicketById,
  findMessagesByTicketId,
  insertMessage,
  touchTicketLastMessage,
  updateTicket,
  updateTicketAssignee,
  insertTicketEvent,
  findTicketEvents,
} from './tickets.queries.js';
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
    const msg = await insertMessage(client, {
      ticketId,
      direction,
      authorType: 'hr',
      authorId:   actor.id,
      body,
    });

    await touchTicketLastMessage(client, ticketId);

    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType: internal ? 'note_added' : 'replied',
      payload:   { messageId: msg.id, internal },
    });

    // Phase 3: enqueue outbox email for outbound replies (added in Task 29)
    return msg;
  });
}

export { findTicketEvents };
