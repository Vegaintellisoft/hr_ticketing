import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';
import { query, withTransaction } from '../db.js';

const request = supertest(app);

const TEST_USERS = [
  'manual-admin@hr.test',
  'manual-hr@hr.test',
];

const TEST_EMP_EMAIL = 'manual-ticket-emp@hr.test';

let adminUser, agentUser;
let testEmployeeId;
const createdTicketIds = [];

async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status, `Login failed for ${user.email}`).toBe(200);
  return res.body.token;
}

beforeAll(async () => {
  adminUser = await seedTestUser({ email: TEST_USERS[0], name: 'Manual Admin', role: 'admin' });
  agentUser = await seedTestUser({ email: TEST_USERS[1], name: 'Manual HR',    role: 'hr' });

  const { rows: [emp] } = await query(
    `INSERT INTO employees (email, name, is_verified)
     VALUES ($1, 'Manual Test Employee', true)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [TEST_EMP_EMAIL]
  );
  testEmployeeId = emp.id;
});

afterAll(async () => {
  if (createdTicketIds.length) {
    await withTransaction(async (c) => {
      await c.query('DELETE FROM tickets WHERE id = ANY($1::uuid[])', [createdTicketIds]);
    });
  }
  await query(`DELETE FROM outbox WHERE payload->>'to' = $1`, [TEST_EMP_EMAIL]);
  await query(`DELETE FROM employees WHERE email = $1`, [TEST_EMP_EMAIL]);
  await cleanupTestUsers(TEST_USERS);
});

describe('Manual Ticketing with No-Email Testing Mode', () => {
  it('unauthenticated request cannot create a manual ticket → 401', async () => {
    const res = await request
      .post('/tickets')
      .send({
        employeeId: testEmployeeId,
        subject: 'Unauthorized test ticket',
        priority: 'normal',
        description: 'Should be blocked',
        suppressEmail: true,
      });
    expect(res.status).toBe(401);
  });

  it('admin creates manual ticket with suppressEmail=true and queues zero emails on create, reply, and resolve', async () => {
    const token = await loginAs(adminUser);

    const createRes = await request
      .post('/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employeeId: testEmployeeId,
        subject: 'Manual Testing Ticket (No Email)',
        priority: 'high',
        description: 'Testing manual ticket flow without sending email.',
        suppressEmail: true,
      });

    expect(createRes.status).toBe(201);
    const ticket = createRes.body.data;
    createdTicketIds.push(ticket.id);

    expect(ticket.publicRef).toMatch(/^TKT-\d+/);
    expect(ticket.suppressEmail).toBe(true);
    expect(ticket.requesterId).toBe(testEmployeeId);

    // Reply (non-internal) should NOT enqueue into outbox
    const replyRes = await request
      .post(`/tickets/${ticket.id}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'Public reply in test mode', internal: false });
    expect(replyRes.status).toBe(201);

    // Resolve should NOT enqueue into outbox
    const resolveRes = await request
      .patch(`/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'resolved' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.status).toBe('resolved');

    // Update priority → priority_changed audit event
    const priorityRes = await request
      .patch(`/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ priority: 'urgent' });
    expect(priorityRes.status).toBe(200);
    expect(priorityRes.body.priority).toBe('urgent');

    // Verify 0 outbox rows were queued for testEmployee
    const { rows: outboxRows } = await query(
      `SELECT id FROM outbox WHERE payload->>'to' = $1`,
      [TEST_EMP_EMAIL]
    );
    expect(outboxRows.length).toBe(0);

    // Verify audit events recorded emailSuppressed & priority_changed
    const eventsRes = await request
      .get(`/tickets/${ticket.id}/events`)
      .set('Authorization', `Bearer ${token}`);
    expect(eventsRes.status).toBe(200);
    const createdEv = eventsRes.body.data.find((e) => e.eventType === 'created');
    expect(createdEv?.payload?.suppressEmail).toBe(true);
    const repliedEv = eventsRes.body.data.find((e) => e.eventType === 'replied');
    expect(repliedEv?.payload?.emailSuppressed).toBe(true);
    const priorityEv = eventsRes.body.data.find((e) => e.eventType === 'priority_changed');
    expect(priorityEv?.payload).toMatchObject({ from: 'high', to: 'urgent' });
  });

  it('agent creates manual ticket and is auto-assigned so it remains visible in agent queue', async () => {
    const token = await loginAs(agentUser);
    const createRes = await request
      .post('/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employeeId: testEmployeeId,
        subject: 'Agent Manual Test Ticket',
        priority: 'normal',
        description: 'Created by agent in no-email mode',
        suppressEmail: true,
      });

    expect(createRes.status).toBe(201);
    const ticket = createRes.body.data;
    createdTicketIds.push(ticket.id);

    expect(ticket.assigneeId).toBe(agentUser.id);
    expect(ticket.suppressEmail).toBe(true);

    // Agent can immediately view their newly created manual ticket
    const getRes = await request
      .get(`/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.messages.length).toBe(1);
    expect(getRes.body.messages[0].body).toBe('Created by agent in no-email mode');
  });
});
