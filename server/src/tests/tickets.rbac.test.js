import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';
import { withTransaction } from '../db.js';

const request = supertest(app);

const TEST_EMAILS = [
  'ticket-admin@hr.test',
  'ticket-hr@hr.test',
  'ticket-finance@hr.test',
  'ticket-biz@hr.test',
];

let adminUser, agent1, agent2, bizUser;
let testTicketId;

async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status, `Login failed for ${user.email}`).toBe(200);
  return res.body.token;
}

async function createTestTicket(assigneeId = null) {
  return withTransaction(async (client) => {
    const { rows: [emp] } = await client.query(
      `INSERT INTO employees (email, name) VALUES ('test-emp@example.com', 'Test Employee')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`
    );
    const { rows: [ticket] } = await client.query(
      `INSERT INTO tickets (subject, requester_id, assignee_id, public_ref)
       VALUES ('Test ticket subject', $1, $2, 'TKT-TEST-' || floor(random()*99999)::text)
       RETURNING id`,
      [emp.id, assigneeId]
    );
    return ticket.id;
  });
}

beforeAll(async () => {
  adminUser = await seedTestUser({ email: TEST_EMAILS[0], name: 'Ticket Admin',   role: 'admin' });
  agent1    = await seedTestUser({ email: TEST_EMAILS[1], name: 'Ticket HR',      role: 'hr' });
  agent2    = await seedTestUser({ email: TEST_EMAILS[2], name: 'Ticket Finance', role: 'finance' });
  bizUser   = await seedTestUser({ email: TEST_EMAILS[3], name: 'Ticket BizMgr',  role: 'business_management' });
});

afterAll(async () => {
  if (testTicketId) {
    await withTransaction(async (c) => c.query('DELETE FROM tickets WHERE id = $1', [testTicketId]));
  }
  await cleanupTestUsers(TEST_EMAILS);
});

describe('Ticket RBAC (Tasks 18–24)', () => {
  it('admin sees all tickets', async () => {
    const token = await loginAs(adminUser);
    const res = await request.get('/tickets').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('data');
  });

  it('bad sort column → 400', async () => {
    const token = await loginAs(adminUser);
    const res = await request.get('/tickets?sort=evil_sql').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
  });

  it('agent list is scoped (only own assigned; hides unassigned and other agents)', async () => {
    testTicketId = await createTestTicket(agent2.id);
    const unassignedId = await createTestTicket(null);
    const token = await loginAs(agent1);
    const res = await request.get('/tickets').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const ids = res.body.data.map((t) => t.id);
    expect(ids).not.toContain(testTicketId);
    expect(ids).not.toContain(unassignedId);
    await withTransaction(async (c) => c.query('DELETE FROM tickets WHERE id = $1', [unassignedId]));
  });

  it('agent cannot detail another agent\'s ticket → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request.get(`/tickets/${testTicketId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it('non-admin cannot assign self on someone else\'s ticket → 403', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .post(`/tickets/${testTicketId}/assign`)
      .set('Authorization', `Bearer ${token}`)
      .send({ assigneeId: agent1.id });
    expect(res.status).toBe(403);
  });

  it('agent resolve other\'s ticket → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .patch(`/tickets/${testTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'resolved' });
    expect(res.status).toBe(404);
  });

  it('agent can detail own ticket → 200', async () => {
    await withTransaction(async (c) =>
      c.query('UPDATE tickets SET assignee_id = $1 WHERE id = $2', [agent1.id, testTicketId])
    );
    const token = await loginAs(agent1);
    const res = await request.get(`/tickets/${testTicketId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.publicRef).toMatch(/^TKT-TEST-/);
  });

  it('agent cannot assign ticket to another agent → 403', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .post(`/tickets/${testTicketId}/assign`)
      .set('Authorization', `Bearer ${token}`)
      .send({ assigneeId: agent2.id });
    expect(res.status).toBe(403);
  });

  it('agent can resolve own ticket → 200 + resolvedAt set', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .patch(`/tickets/${testTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'resolved' });
    expect(res.status).toBe(200);
    expect(res.body.resolvedAt).toBeTruthy();
  });

  it('unassigned department user cannot resolve another user\'s ticket → 404', async () => {
    const token = await loginAs(bizUser);
    const res = await request
      .patch(`/tickets/${testTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'resolved' });
    expect(res.status).toBe(404);
  });

  it('unassigned department user cannot reply to another user\'s ticket → 404', async () => {
    const token = await loginAs(bizUser);
    const res = await request
      .post(`/tickets/${testTicketId}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'hello' });
    expect(res.status).toBe(404);
  });

  it('admin can assign to anyone → 200', async () => {
    const token = await loginAs(adminUser);
    const res = await request
      .post(`/tickets/${testTicketId}/assign`)
      .set('Authorization', `Bearer ${token}`)
      .send({ assigneeId: agent2.id });
    expect(res.status).toBe(200);
  });

  it('audit trail (/tickets/:id/events) enforces scope: agent other → 404, admin → 200', async () => {
    const agentRes = await request
      .get(`/tickets/${testTicketId}/events`)
      .set('Authorization', `Bearer ${await loginAs(agent1)}`);
    expect(agentRes.status).toBe(404);

    const adminRes = await request
      .get(`/tickets/${testTicketId}/events`)
      .set('Authorization', `Bearer ${await loginAs(adminUser)}`);
    expect(adminRes.status).toBe(200);
    expect(Array.isArray(adminRes.body.data)).toBe(true);
    expect(adminRes.body.data.length).toBeGreaterThan(0);
  });
});

// ── Task 3: Sub-resource scope gap coverage ──────────────────────────────────
describe('Ticket sub-resource scope (Task 3)', () => {
  let unassignedTicketId;
  let agent1OwnTicketId;

  beforeAll(async () => {
    // Unassigned ticket — agents can LIST/VIEW but cannot reply/patch
    unassignedTicketId = await createTestTicket(null);
    // Ticket assigned to agent1
    agent1OwnTicketId  = await createTestTicket(agent1.id);
  });

  afterAll(async () => {
    for (const id of [unassignedTicketId, agent1OwnTicketId]) {
      if (id) await withTransaction(async (c) => c.query('DELETE FROM tickets WHERE id = $1', [id]));
    }
  });

  // GET /tickets/:id — unassigned is hidden from agents → 404
  it('agent cannot GET unassigned ticket → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request.get(`/tickets/${unassignedTicketId}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  // GET /tickets/:id/events — unassigned is hidden from agents → 404
  it('agent cannot GET events on unassigned ticket → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request.get(`/tickets/${unassignedTicketId}/events`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  // GET /tickets/:id/events — agent on another agent's ticket → 404
  it('agent cannot GET events on another agent owned ticket → 404', async () => {
    // testTicketId is now assigned to agent2
    const token = await loginAs(agent1);
    const res = await request.get(`/tickets/${testTicketId}/events`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  // POST /tickets/:id/messages — agent replying to own ticket → 201
  it('agent can POST message on own ticket → 201', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .post(`/tickets/${agent1OwnTicketId}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'Hello from agent1', internal: false });
    expect(res.status).toBe(201);
  });

  // POST /tickets/:id/messages — agent replying to another agent's ticket → 404
  it('agent cannot POST message on another agent owned ticket → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .post(`/tickets/${testTicketId}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'Sneaky reply', internal: false });
    expect(res.status).toBe(404);
  });

  // POST /tickets/:id/messages — agent replying to unassigned ticket → 404
  it('agent cannot POST message on unassigned ticket → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .post(`/tickets/${unassignedTicketId}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'Reply to unassigned', internal: false });
    expect(res.status).toBe(404);
  });

  // PATCH /tickets/:id — agent on unassigned ticket → 404
  it('agent cannot PATCH unassigned ticket status → 404', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .patch(`/tickets/${unassignedTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'pending' });
    expect(res.status).toBe(404);
  });

  // PATCH /tickets/:id — agent on own ticket → 200
  it('agent can PATCH own ticket status → 200', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .patch(`/tickets/${agent1OwnTicketId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'pending' });
    expect(res.status).toBe(200);
  });

  // POST /tickets/:id/assign — non-admin cannot assign (only admin assigns tasks) → 403
  it('non-admin cannot self-assign hidden unassigned ticket → 403', async () => {
    const token = await loginAs(agent1);
    const res = await request
      .post(`/tickets/${unassignedTicketId}/assign`)
      .set('Authorization', `Bearer ${token}`)
      .send({ assigneeId: agent1.id });
    expect(res.status).toBe(403);
  });

  // No token → 401 on all sub-resources
  it('no token on /events → 401', async () => {
    const res = await request.get(`/tickets/${unassignedTicketId}/events`);
    expect(res.status).toBe(401);
  });

  it('no token on /messages → 401', async () => {
    const res = await request.post(`/tickets/${unassignedTicketId}/messages`).send({ body: 'x' });
    expect(res.status).toBe(401);
  });
});
