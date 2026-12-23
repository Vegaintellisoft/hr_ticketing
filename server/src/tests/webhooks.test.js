import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { query, withTransaction } from '../db.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';

const request = supertest(app);

const WEBHOOK_SECRET = 'test-webhook-secret';
const TEST_EMAILS = ['email-admin@hr.test', 'email-agent@hr.test'];
let adminUser, agentUser;
const createdTicketIds = [];

function signBody(body) {
  const raw = JSON.stringify(body);
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
}

async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return res.body.token;
}

beforeAll(async () => {
  process.env.INBOUND_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.EMAIL_DEV_LOG = 'true';
  adminUser = await seedTestUser({ email: TEST_EMAILS[0], name: 'Email Admin', role: 'admin' });
  agentUser = await seedTestUser({ email: TEST_EMAILS[1], name: 'Email HR',    role: 'hr' });
});

afterAll(async () => {
  if (createdTicketIds.length) {
    await query('DELETE FROM tickets WHERE id = ANY($1::uuid[])', [createdTicketIds]);
  }
  await query(`DELETE FROM employees WHERE email = 'requester-e2e@example.com'`);
  await cleanupTestUsers(TEST_EMAILS);
});

describe('Email pipeline & threading (Tasks 27–33)', () => {
  let ticketId, publicRef;

  it('rejects bad webhook signature → 401', async () => {
    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', 'sha256=deadbeef')
      .send({ from: 'requester-e2e@example.com', subject: 'Hi', text: 'Test' });
    expect(res.status).toBe(401);
  });

  it('creates ticket + employee + inbound message on valid inbound webhook', async () => {
    const payload = {
      from: 'Requester E2E <requester-e2e@example.com>',
      to: 'hr@example.com',
      subject: 'PTO Balance Question',
      text: 'How many PTO days do I have left?',
      message_id: `<inbound-1-${Date.now()}@example.com>`,
    };
    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(payload)}`)
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.created).toBe(true);
    ticketId = res.body.ticket.id;
    publicRef = res.body.ticket.publicRef;
    createdTicketIds.push(ticketId);

    // Deduplicate same message_id → 200 idempotent
    const dup = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(payload)}`)
      .send(payload);
    expect(dup.status).toBe(200);
    expect(dup.body.deduplicated).toBe(true);
  });

  it('threads inbound reply via In-Reply-To header without creating new ticket', async () => {
    const detail = await request
      .get(`/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${await loginAs(adminUser)}`);
    const firstMsgId = detail.body.messages[0].messageId;

    const replyPayload = {
      from: 'requester-e2e@example.com',
      subject: 'Re: PTO Balance Question',
      text: 'Actually checking for December.',
      message_id: `<inbound-2-${Date.now()}@example.com>`,
      in_reply_to: firstMsgId,
      references: [firstMsgId],
    };

    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(replyPayload)}`)
      .send(replyPayload);

    expect(res.status).toBe(200);
    expect(res.body.created).toBe(false);
    expect(res.body.ticket.id).toBe(ticketId);
  });

  it('threads inbound reply via [TKT-xxxx] subject tag', async () => {
    const replyPayload = {
      from: 'requester-e2e@example.com',
      subject: `Re: [${publicRef}] PTO Balance Question`,
      text: 'Following up by subject tag.',
      message_id: `<inbound-3-${Date.now()}@example.com>`,
    };

    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(replyPayload)}`)
      .send(replyPayload);

    expect(res.status).toBe(200);
    expect(res.body.created).toBe(false);
    expect(res.body.ticket.id).toBe(ticketId);
  });

  it('HR reply enqueues outbox email with Re: subject (no ticket ref exposed) and In-Reply-To; internal note does not', async () => {
    const adminToken = await loginAs(adminUser);

    // Assign to agentUser so agent can reply
    await request
      .post(`/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assigneeId: agentUser.id });

    const agentToken = await loginAs(agentUser);

    // Outbound reply
    const replyRes = await request
      .post(`/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ body: 'You have 12 PTO days remaining.' });
    expect(replyRes.status).toBe(201);

    const { rows: outboxAfterReply } = await query(
      `SELECT * FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com' ORDER BY created_at DESC LIMIT 1`
    );
    expect(outboxAfterReply.length).toBe(1);
    expect(outboxAfterReply[0].payload.subject).toBe('Re: PTO Balance Question');
    expect(outboxAfterReply[0].payload.subject).not.toContain(publicRef);
    expect(outboxAfterReply[0].payload.headers['In-Reply-To']).toBeTruthy();

    // Internal note → NO outbox row
    const { rows: [{ count: beforeCount }] } = await query(
      `SELECT COUNT(*) FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com'`
    );
    const noteRes = await request
      .post(`/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ body: 'Checked ADP manually', internal: true });
    expect(noteRes.status).toBe(201);
    expect(noteRes.body.direction).toBe('internal');

    const { rows: [{ count: afterCount }] } = await query(
      `SELECT COUNT(*) FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com'`
    );
    expect(Number(afterCount)).toBe(Number(beforeCount));

    // Resolve → enqueues resolution email once (idempotent on 2nd resolve)
    const resolve1 = await request
      .patch(`/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: 'resolved' });
    expect(resolve1.status).toBe(200);

    const { rows: [{ count: afterResolve1 }] } = await query(
      `SELECT COUNT(*) FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com'`
    );
    expect(Number(afterResolve1)).toBe(Number(beforeCount) + 1);

    const resolve2 = await request
      .patch(`/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ status: 'resolved' });
    expect(resolve2.status).toBe(200);

    const { rows: [{ count: afterResolve2 }] } = await query(
      `SELECT COUNT(*) FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com'`
    );
    expect(Number(afterResolve2)).toBe(Number(afterResolve1));

    // Cleanup outbox rows created by test
    await withTransaction(async (c) =>
      c.query(`DELETE FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com'`)
    );
  });

  it('admin can view /admin/outbox-failed; agent gets 403', async () => {
    const agentRes = await request
      .get('/admin/outbox-failed')
      .set('Authorization', `Bearer ${await loginAs(agentUser)}`);
    expect(agentRes.status).toBe(403);

    const adminRes = await request
      .get('/admin/outbox-failed')
      .set('Authorization', `Bearer ${await loginAs(adminUser)}`);
    expect(adminRes.status).toBe(200);
    expect(Array.isArray(adminRes.body.data)).toBe(true);
  });

  it('saves inbound attachment and allows authorized download', async () => {
    const fileContent = Buffer.from('Hello attachment bytes', 'utf8');
    const attPayload = {
      from: 'requester-e2e@example.com',
      subject: `Re: [${publicRef}] Attachment check`,
      text: 'Please see attached PDF.',
      message_id: `<inbound-att-${Date.now()}@example.com>`,
      attachments: [
        {
          filename: 'payslip.txt',
          contentType: 'text/plain',
          contentBytes: fileContent.toString('base64'),
        },
      ],
    };

    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(attPayload)}`)
      .send(attPayload);

    expect(res.status).toBe(200);
    expect(res.body.attachments?.length).toBe(1);
    const attId = res.body.attachments[0].id;

    const adminToken = await loginAs(adminUser);
    const detail = await request
      .get(`/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detail.status).toBe(200);
    const lastMsg = detail.body.messages.at(-1);
    expect(lastMsg.attachments).toHaveLength(1);
    expect(lastMsg.attachments[0]).toMatchObject({
      id: attId,
      filename: 'payslip.txt',
      contentType: 'text/plain',
      sizeBytes: fileContent.length,
    });

    const dlRes = await request
      .get(`/tickets/${ticketId}/attachments/${attId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['content-disposition']).toContain('payslip.txt');
    expect(dlRes.text).toBe('Hello attachment bytes');
  });

  it('saves outbound HR reply attachment and queues messageDbId for outbox', async () => {
    const adminToken = await loginAs(adminUser);
    const replyContent = Buffer.from('HR policy PDF bytes', 'utf8');

    const replyRes = await request
      .post(`/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        body: 'See attached HR policy.',
        attachments: [
          {
            filename: 'hr-policy.pdf',
            contentType: 'application/pdf',
            contentBytes: replyContent.toString('base64'),
          },
        ],
      });

    expect(replyRes.status).toBe(201);
    expect(replyRes.body.attachments).toHaveLength(1);
    expect(replyRes.body.attachments[0]).toMatchObject({
      filename: 'hr-policy.pdf',
      contentType: 'application/pdf',
      sizeBytes: replyContent.length,
    });

    const { rows: outboxRows } = await query(
      `SELECT * FROM outbox WHERE payload->>'messageDbId' = $1`,
      [replyRes.body.id]
    );
    expect(outboxRows).toHaveLength(1);

    await withTransaction(async (c) =>
      c.query(`DELETE FROM outbox WHERE payload->>'to' = 'requester-e2e@example.com'`)
    );
  });

  it('creates a new ticket when employee sends another email on an already closed ticket', async () => {
    const adminToken = await loginAs(adminUser);
    const detail = await request
      .get(`/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    const prevMsgId = detail.body.messages[0].messageId;

    const closeRes = await request
      .patch(`/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'closed' });
    expect(closeRes.status).toBe(200);

    const followUp = {
      from: 'requester-e2e@example.com',
      subject: 'Re: PTO Balance Question',
      text: 'I have another question after closing.',
      message_id: `<inbound-after-close-${Date.now()}@example.com>`,
      in_reply_to: prevMsgId,
      references: [prevMsgId],
    };

    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(followUp)}`)
      .send(followUp);

    expect(res.status).toBe(201);
    expect(res.body.created).toBe(true);
    expect(res.body.ticket.id).not.toBe(ticketId);
    createdTicketIds.push(res.body.ticket.id);
  });
});
