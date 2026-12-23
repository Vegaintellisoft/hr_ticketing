import crypto from 'crypto';
import { query, withTransaction } from '../../db.js';
import {
  buildListQuery,
  mapTicket,
  findTicketById,
  findMessagesByTicketId,
  findAttachmentsByTicketId,
  findAttachmentContentById,
  findThreadHeadersForTicket,
  findLastHrOutboundMessage,
  insertTicket,
  insertMessage,
  insertAttachment,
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
export async function createManualTicket(
  actor,
  { subject, employeeId, priority = 'normal', description, assigneeId = null, suppressEmail = false }
) {
  // 1. Check PERMISSION
  const hasPerm =
    actor.permissions.has(PERMISSIONS.TICKET_CREATE) ||
    actor.permissions.has(PERMISSIONS.TICKET_REPLY) ||
    actor.permissions.has(PERMISSIONS.USER_MANAGE);
  if (!hasPerm) {
    throw new ForbiddenError('Missing permission to create ticket');
  }

  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  const hasAssignOther = actor.permissions.has(PERMISSIONS.ASSIGN_OTHER);

  return withTransaction(async (client) => {
    // 2. Validate employee exists
    const { rows: [emp] } = await client.query(
      'SELECT id, name, email FROM employees WHERE id = $1',
      [employeeId]
    );
    if (!emp) {
      throw new NotFoundError('Employee not found');
    }

    // Determine initial assignee:
    // Agents without ticket.read.all can only view tickets assigned to themselves,
    // so auto-assign manual tickets they create to actor.id.
    let resolvedAssigneeId = null;
    if (!hasReadAll) {
      resolvedAssigneeId = actor.id;
    } else if (assigneeId && hasAssignOther) {
      const { rows: [hrUser] } = await client.query(
        'SELECT id FROM hr_users WHERE id = $1 AND is_active = true',
        [assigneeId]
      );
      if (!hrUser) {
        throw new NotFoundError('Assignee user not found');
      }
      resolvedAssigneeId = hrUser.id;
    }

    // 3. Generate sequential public ref
    const { rows: [seqRow] } = await client.query(
      `SELECT 'TKT-' || lpad(nextval('ticket_ref_seq')::text, 4, '0') AS ref`
    );
    const publicRef = seqRow.ref;

    // 4. Insert ticket (no outbound email is ever sent on manual creation)
    const ticket = await insertTicket(client, {
      subject,
      requesterId:   emp.id,
      assigneeId:    resolvedAssigneeId,
      priority,
      publicRef,
      suppressEmail: Boolean(suppressEmail),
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
        source:        'manual',
        createdBy:     actor.email,
        employeeId:    emp.id,
        employeeName:  emp.name,
        assigneeId:    resolvedAssigneeId,
        suppressEmail: Boolean(suppressEmail),
      },
    });

    return (await findTicketById(ticket.id, client)) ?? ticket;
  });
}

/**
 * Get ticket + scope check.
 * Agents without ticket.read.all only see tickets assigned to themselves.
 */
export async function getTicket(actor, ticketId) {
  const ticket = await findTicketById(ticketId);
  if (!ticket) throw new NotFoundError();

  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  if (!hasReadAll && ticket.assigneeId !== actor.id) {
    throw new NotFoundError(); // hide existence — same as 404
  }

  const [messages, attachments] = await Promise.all([
    findMessagesByTicketId(ticketId),
    findAttachmentsByTicketId(ticketId),
  ]);
  const byMessage = new Map();
  for (const att of attachments) {
    if (!byMessage.has(att.messageId)) byMessage.set(att.messageId, []);
    byMessage.get(att.messageId).push(att);
  }
  const messagesWithAttachments = messages.map((m) => ({
    ...m,
    attachments: byMessage.get(m.id) ?? [],
  }));
  return { ...ticket, messages: messagesWithAttachments };
}

/**
 * Fetch attachment content after verifying ticket access scope.
 */
export async function getTicketAttachment(actor, ticketId, attachmentId) {
  const ticket = await findTicketById(ticketId);
  if (!ticket) throw new NotFoundError();

  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  if (!hasReadAll && ticket.assigneeId !== actor.id) {
    throw new NotFoundError();
  }

  const attachment = await findAttachmentContentById(ticketId, attachmentId);
  if (!attachment) throw new NotFoundError('Attachment not found');
  return attachment;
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
    if (!hasReadAll && ticket.assigneeId !== actor.id) {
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
    const emailSuppressed = updates.status === 'resolved' && Boolean(ticket.suppressEmail);
    const isPriorityOnly = updates.status === undefined && updates.priority !== undefined;
    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType:
        updates.status === 'resolved'
          ? 'resolved'
          : isPriorityOnly
          ? 'priority_changed'
          : 'status_changed',
      payload: isPriorityOnly
        ? {
            from:     ticket.priority,
            to:       updated.priority,
            status:   updated.status,
          }
        : {
            from: ticket.status,
            to: updated.status,
            priority: updated.priority,
            ...(emailSuppressed ? { emailSuppressed: true } : {}),
          },
    });

    // Task 31: Enqueue resolution email on transition to resolved (unless email is suppressed)
    if (updates.status === 'resolved' && ticket.requesterEmail && !ticket.suppressEmail) {
      const lastHrMsg = await findLastHrOutboundMessage(client, ticketId);
      const { inReplyTo, references } = await findThreadHeadersForTicket(client, ticketId);
      const cleanSubject = ticket.subject.replace(/^Re:\s*/i, '');
      const summary = lastHrMsg
        ? `\n\nLast HR message:\n${lastHrMsg}`
        : '';

      await enqueueOutbox(client, {
        from:    process.env.EMAIL_FROM || process.env.SMTP_USER || process.env.IMAP_USER || 'hr@example.com',
        to:      ticket.requesterEmail,
        subject: `Re: ${cleanSubject}`,
        text:    `Hello ${ticket.requesterName || 'there'},\n\nYour HR request "${cleanSubject}" has been marked as resolved.${summary}\n\nIf you need further help, simply reply to this email.`,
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
 * Post a reply or internal note (with optional file attachments).
 * Convention: check PERMISSION then SCOPE.
 */
export async function postReply(actor, ticketId, { body, internal = false, skipEmail = false, attachments = [] }) {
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
      const domain = (process.env.EMAIL_FROM || process.env.SMTP_USER || process.env.IMAP_USER || 'hr@example.com').split('@')[1] || 'hr.local';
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

    const savedAttachments = [];
    for (const rawAtt of attachments || []) {
      const content = Buffer.from(rawAtt.contentBytes, 'base64');
      if (!content.length) continue;
      const saved = await insertAttachment(client, {
        ticketId,
        messageId:   msg.id,
        filename:    rawAtt.filename,
        contentType: rawAtt.contentType || 'application/octet-stream',
        sizeBytes:   content.length,
        isInline:    false,
        content,
      });
      savedAttachments.push(saved);
    }

    await touchTicketLastMessage(client, ticketId);

    const emailSuppressed = Boolean(ticket.suppressEmail || skipEmail);

    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType: internal ? 'note_added' : 'replied',
      payload:   {
        messageId: msg.id,
        internal,
        attachmentsCount: savedAttachments.length,
        ...(!internal && emailSuppressed ? { emailSuppressed: true } : {}),
      },
    });

    // Task 29: Enqueue outbound email for non-internal HR replies (unless suppressed for testing/manual mode)
    if (!internal && !emailSuppressed && ticket.requesterEmail) {
      const cleanSubject = ticket.subject.replace(/^Re:\s*/i, '');
      await enqueueOutbox(client, {
        from:        process.env.EMAIL_FROM || process.env.SMTP_USER || process.env.IMAP_USER || 'hr@example.com',
        to:          ticket.requesterEmail,
        subject:     `Re: ${cleanSubject}`,
        text:        body,
        messageDbId: msg.id,
        headers: {
          'Message-ID': outMessageId,
          ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}),
          ...(references.length ? { References: references.join(' ') } : {}),
        },
      });
    }

    return { ...msg, attachments: savedAttachments };
  });
}

export { findTicketEvents };
