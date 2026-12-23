import { withTransaction } from '../../db.js';
import { normalizeInboundPayload, extractTicketRef } from '../../lib/threading.js';
import {
  messageExistsByMessageId,
  findTicketByMessageIds,
  findTicketByPublicRef,
  upsertEmployee,
  nextTicketPublicRef,
  insertTicket,
  insertMessage,
  insertAttachment,
  insertTicketEvent,
  touchTicketLastMessage,
} from './webhooks.queries.js';
import { AppError } from '../../errors.js';

/**
 * Find existing ticket using threading rules:
 *  1) In-Reply-To / References matching messages.message_id
 *  2) Subject contains [TKT-xxxx]
 *  3) Else null
 */
export async function resolveThreadTicket(client, normalized) {
  const candidateIds = [
    normalized.inReplyTo,
    ...(normalized.references || []),
  ].filter(Boolean);

  if (candidateIds.length > 0) {
    const byHeader = await findTicketByMessageIds(client, candidateIds);
    if (byHeader) return byHeader;
  }

  const ref = extractTicketRef(normalized.subject);
  if (ref) {
    const byRef = await findTicketByPublicRef(client, ref);
    if (byRef) return byRef;
  }

  return null;
}

/**
 * Process a verified inbound email payload.
 * Deduplicates by message_id; threads onto existing ticket or creates a new one.
 */
export async function handleInboundEmail(rawPayload) {
  const email = normalizeInboundPayload(rawPayload);
  if (!email.from) {
    throw new AppError('Missing sender email address', 400);
  }

  return withTransaction(async (client) => {
    // 1. Deduplicate on message_id
    if (await messageExistsByMessageId(client, email.messageId)) {
      return { ok: true, deduplicated: true };
    }

    // 2. Upsert requester employee
    const employee = await upsertEmployee(client, {
      email: email.from,
      name:  email.fromName,
    });

    // 3. Thread or create new ticket
    let ticket = await resolveThreadTicket(client, email);
    let created = false;

    if (!ticket) {
      const publicRef = await nextTicketPublicRef(client);
      ticket = await insertTicket(client, {
        subject:     email.subject,
        requesterId: employee.id,
        publicRef,
      });
      created = true;
    }

    // 4. Insert inbound message + attachments
    const bodyText = email.text || '(empty body)';
    const message = await insertMessage(client, {
      ticketId:   ticket.id,
      direction:  'inbound',
      authorType: 'employee',
      authorId:   employee.id,
      body:       bodyText,
      messageId:  email.messageId,
      inReplyTo:  email.inReplyTo,
      references: email.references.length ? email.references : null,
    });

    const savedAttachments = [];
    for (const rawAtt of rawPayload?.attachments || []) {
      const content = Buffer.isBuffer(rawAtt?.content)
        ? rawAtt.content
        : typeof rawAtt?.content === 'string'
        ? Buffer.from(rawAtt.content, 'base64')
        : typeof rawAtt?.contentBytes === 'string'
        ? Buffer.from(rawAtt.contentBytes, 'base64')
        : null;
      if (!content) continue;

      const att = await insertAttachment(client, {
        ticketId:    ticket.id,
        messageId:   message.id,
        filename:    String(rawAtt.filename || rawAtt.name || 'attachment').slice(0, 255),
        contentType: String(rawAtt.contentType || 'application/octet-stream'),
        sizeBytes:   rawAtt.sizeBytes ?? rawAtt.size ?? content.length,
        isInline:    Boolean(rawAtt.isInline),
        content,
      });
      savedAttachments.push(att);
    }

    // 5. Update last_message_at + audit event
    await touchTicketLastMessage(client, ticket.id);
    await insertTicketEvent(client, {
      ticketId:  ticket.id,
      actorId:   null,
      actorType: 'system',
      eventType: created ? 'created' : 'inbound_reply',
      payload:   { from: email.from, messageId: email.messageId, attachmentsCount: savedAttachments.length },
    });

    return { ok: true, created, ticket, message, attachments: savedAttachments };
  });
}
