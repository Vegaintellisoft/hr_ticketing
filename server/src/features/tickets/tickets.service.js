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
import { findCategoryById, findSubcategoryById } from '../categories/categories.queries.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { AppError, NotFoundError, ForbiddenError } from '../../errors.js';

/**
 * Validate and normalize categoryId / subcategoryId pair against DB master records.
 */
async function resolveCategoryPair(client, { categoryId, subcategoryId }, currentTicket = null) {
  let nextCategoryId = categoryId;
  let nextSubcategoryId = subcategoryId;

  if (nextCategoryId === null) {
    return { categoryId: null, subcategoryId: null };
  }

  if (nextSubcategoryId) {
    const sub = await findSubcategoryById(nextSubcategoryId, client);
    if (!sub) {
      throw new NotFoundError('Subcategory not found');
    }
    if (nextCategoryId !== undefined && nextCategoryId !== sub.categoryId) {
      throw new AppError('Subcategory does not belong to the selected category', 400);
    }
    nextCategoryId = sub.categoryId;
  }

  if (nextCategoryId !== undefined) {
    const cat = await findCategoryById(nextCategoryId, client);
    if (!cat) {
      throw new NotFoundError('Category not found');
    }
    if (nextSubcategoryId === undefined && currentTicket && nextCategoryId !== currentTicket.categoryId) {
      nextSubcategoryId = null;
    }
  }

  return {
    ...(nextCategoryId !== undefined ? { categoryId: nextCategoryId } : {}),
    ...(nextSubcategoryId !== undefined ? { subcategoryId: nextSubcategoryId } : {}),
  };
}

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
  {
    subject,
    employeeId,
    priority = 'normal',
    description,
    assigneeId = null,
    categoryId = null,
    subcategoryId = null,
    suppressEmail = false,
  }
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

    // 3. Validate optional category / subcategory
    const catPair = await resolveCategoryPair(client, {
      categoryId: categoryId ?? undefined,
      subcategoryId: subcategoryId ?? undefined,
    });

    // 4. Generate sequential public ref
    const { rows: [seqRow] } = await client.query(
      `SELECT 'TKT-' || lpad(nextval('ticket_ref_seq')::text, 4, '0') AS ref`
    );
    const publicRef = seqRow.ref;

    // 5. Insert ticket (no outbound email is ever sent on manual creation)
    const ticket = await insertTicket(client, {
      subject,
      requesterId:   emp.id,
      assigneeId:    resolvedAssigneeId,
      priority,
      publicRef,
      categoryId:    catPair.categoryId ?? null,
      subcategoryId: catPair.subcategoryId ?? null,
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
 * Scope check: Admin (ticket.read.all), assigned user, or the requester's HR BP (by HRBPEMAILID).
 */
function canActorAccessTicket(actor, ticket) {
  if (actor.permissions.has(PERMISSIONS.TICKET_READ_ALL)) return true;
  if (ticket.assigneeId === actor.id) return true;
  const actorEmail = (actor.email || '').trim().toLowerCase();
  const hrbpEmail = (ticket.requesterHrBpMail || '').trim().toLowerCase();
  return Boolean(actorEmail && hrbpEmail && actorEmail === hrbpEmail);
}

/**
 * Get ticket + scope check.
 * Agents without ticket.read.all see tickets assigned to themselves or where they are the requester's HR BP.
 */
export async function getTicket(actor, ticketId) {
  const ticket = await findTicketById(ticketId);
  if (!ticket) throw new NotFoundError();

  if (!canActorAccessTicket(actor, ticket)) {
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

  if (!canActorAccessTicket(actor, ticket)) {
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
    if (!canActorAccessTicket(actor, ticket)) {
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
  if (updates.categoryId !== undefined || updates.subcategoryId !== undefined) {
    const canCategorize =
      actor.permissions.has(PERMISSIONS.TICKET_STATUS) ||
      actor.permissions.has(PERMISSIONS.TICKET_PRIORITY) ||
      actor.permissions.has(PERMISSIONS.TICKET_REPLY);
    if (!canCategorize) {
      throw new ForbiddenError('Missing permission to categorize ticket');
    }
  }

  return withTransaction(async (client) => {
    const ticket = await findTicketById(ticketId, client);
    if (!ticket) throw new NotFoundError();

    // 2. Check SCOPE: agents without read.all only act on own or HR BP tickets
    if (!canActorAccessTicket(actor, ticket)) {
      throw new NotFoundError();
    }

    // Idempotent: already resolved → return as-is (only when solely resolving)
    if (
      updates.status === 'resolved' &&
      ticket.status === 'resolved' &&
      updates.priority === undefined &&
      updates.categoryId === undefined &&
      updates.subcategoryId === undefined
    ) {
      return ticket;
    }

    const catUpdates =
      updates.categoryId !== undefined || updates.subcategoryId !== undefined
        ? await resolveCategoryPair(client, updates, ticket)
        : {};

    const mergedUpdates = { ...updates, ...catUpdates };
    await updateTicket(client, ticketId, mergedUpdates);
    const updated = (await findTicketById(ticketId, client)) ?? ticket;

    const emailSuppressed = updates.status === 'resolved' && Boolean(ticket.suppressEmail);
    const isPriorityOnly =
      updates.status === undefined &&
      updates.priority !== undefined &&
      updates.categoryId === undefined &&
      updates.subcategoryId === undefined;
    const isCategoryOnly =
      updates.status === undefined &&
      updates.priority === undefined &&
      (updates.categoryId !== undefined || updates.subcategoryId !== undefined);

    await insertTicketEvent(client, {
      ticketId,
      actorId:   actor.id,
      eventType:
        updates.status === 'resolved'
          ? 'resolved'
          : isPriorityOnly
          ? 'priority_changed'
          : isCategoryOnly
          ? 'category_changed'
          : 'status_changed',
      payload: isPriorityOnly
        ? {
            from:     ticket.priority,
            to:       updated.priority,
            status:   updated.status,
          }
        : isCategoryOnly
        ? {
            fromCategory:    ticket.categoryName,
            toCategory:      updated.categoryName,
            fromSubcategory: ticket.subcategoryName,
            toSubcategory:   updated.subcategoryName,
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

    // 2. Check SCOPE: agents without read.all only reply to own or HR BP tickets
    if (!canActorAccessTicket(actor, ticket)) {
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
