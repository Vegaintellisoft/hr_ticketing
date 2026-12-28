import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { query, withTransaction } from '../db.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';

const request = supertest(app);

const TEST_EMAILS = ['dash-admin@hr.test', 'dash-hr@hr.test', 'dash-finance@hr.test'];
let adminUser, agentUser;
const createdTicketIds = [];

async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return res.body.token;
}

async function seedTicket({ subject, status = 'open', priority = 'normal', assigneeId = null }) {
  return withTransaction(async (client) => {
    const { rows: [emp] } = await client.query(
      `INSERT INTO employees (email, name) VALUES ('dash-emp@example.com', 'Dash Emp')
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`
    );
    const { rows: [t] } = await client.query(
      `INSERT INTO tickets (subject, requester_id, assignee_id, status, priority, public_ref)
       VALUES ($1, $2, $3, $4, $5, 'TKT-DASH-' || floor(random()*99999)::text)
       RETURNING id`,
      [subject, emp.id, assigneeId, status, priority]
    );
    createdTicketIds.push(t.id);
    return t.id;
  });
}

beforeAll(async () => {
  adminUser = await seedTestUser({ email: TEST_EMAILS[0], name: 'Dash Admin',   role: 'admin' });
  agentUser = await seedTestUser({ email: TEST_EMAILS[1], name: 'Dash HR',      role: 'hr' });
  await seedTestUser({ email: TEST_EMAILS[2], name: 'Dash Finance', role: 'finance' });

  await seedTicket({ subject: 'Agent Open Urgent', status: 'open', priority: 'urgent', assigneeId: agentUser.id });
  await seedTicket({ subject: 'Agent Resolved',    status: 'resolved', priority: 'low', assigneeId: agentUser.id });
  await seedTicket({ subject: 'Unassigned Open',   status: 'open', priority: 'high', assigneeId: null });
});

afterAll(async () => {
  if (createdTicketIds.length) {
    await query('DELETE FROM tickets WHERE id = ANY($1::uuid[])', [createdTicketIds]);
  }
  await query(`DELETE FROM employees WHERE email = 'dash-emp@example.com'`);
  await cleanupTestUsers(TEST_EMAILS);
});

describe('Dashboard stats API (/dashboard/stats)', () => {
  it('requires authentication → 401', async () => {
    const res = await request.get('/dashboard/stats');
    expect(res.status).toBe(401);
  });

  it('scopes stats strictly to assigned tickets for agents', async () => {
    const res = await request
      .get('/dashboard/stats')
      .set('Authorization', `Bearer ${await loginAs(agentUser)}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      totalOpen: 1,
      totalResolved: 1,
      urgentTickets: 1,
      unassignedTickets: 0,
    });
    expect(res.body.recentTickets.length).toBe(2);
    expect(res.body.ticketsByStatus).toEqual([
      { status: 'open', count: 1 },
      { status: 'pending', count: 0 },
      { status: 'resolved', count: 1 },
      { status: 'closed', count: 0 },
    ]);
    expect(res.body.ticketsByPriority).toEqual([
      { priority: 'urgent', count: 1 },
      { priority: 'high', count: 0 },
      { priority: 'normal', count: 0 },
      { priority: 'low', count: 1 },
    ]);
  });

  it('returns global stats for admin', async () => {
    const adminRes = await request
      .get('/dashboard/stats')
      .set('Authorization', `Bearer ${await loginAs(adminUser)}`);

    expect(adminRes.status).toBe(200);
    // Admin has ticket.read.all (global scope, unlike hr's 1/1/1/0)
    expect(adminRes.body.totalOpen).toBeGreaterThanOrEqual(2);
    expect(adminRes.body.unassignedTickets).toBeGreaterThanOrEqual(1);
    expect(adminRes.body.recentTickets.length).toBeLessThanOrEqual(5);
    expect(Array.isArray(adminRes.body.roleBreakdown)).toBe(true);
    const hrRow = adminRes.body.roleBreakdown.find((r) => r.role === 'hr');
    expect(hrRow).toBeTruthy();
    expect(hrRow.open).toBeGreaterThanOrEqual(1);
    expect(hrRow.resolved).toBeGreaterThanOrEqual(1);
  });

  it('exports valid .xlsx role-wise report and blocks unauthenticated requests', async () => {
    const unauth = await request.get('/dashboard/role-report.xlsx');
    expect(unauth.status).toBe(401);

    const token = await loginAs(adminUser);
    const res = await request
      .get('/dashboard/role-report.xlsx')
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (d) => chunks.push(d));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(res.headers['content-disposition']).toMatch(/role-wise-ticket-report-\d{4}-\d{2}-\d{2}\.xlsx/);
    expect(Buffer.isBuffer(res.body)).toBe(true);
    // ZIP/XLSX magic signature: "PK\x03\x04"
    expect(res.body.slice(0, 4).toString('binary')).toBe('PK\x03\x04');
  });

  it('exports filtered detailed ticket state .xlsx for clicked dashboard widgets (RBAC scoped)', async () => {
    const adminToken = await loginAs(adminUser);
    const hrToken = await loginAs(agentUser);

    const [kpiRes, roleRes, hrRes] = await Promise.all([
      request
        .get('/dashboard/tickets-report.xlsx?kpi=open')
        .set('Authorization', `Bearer ${adminToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks = [];
          r.on('data', (d) => chunks.push(d));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        }),
      request
        .get('/dashboard/tickets-report.xlsx?role=unassigned&status=open')
        .set('Authorization', `Bearer ${adminToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks = [];
          r.on('data', (d) => chunks.push(d));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        }),
      request
        .get('/dashboard/tickets-report.xlsx?kpi=resolved')
        .set('Authorization', `Bearer ${hrToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks = [];
          r.on('data', (d) => chunks.push(d));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        }),
    ]);

    for (const r of [kpiRes, roleRes, hrRes]) {
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(r.body.slice(0, 4).toString('binary')).toBe('PK\x03\x04');
    }
    expect(roleRes.headers['content-disposition']).toMatch(/tickets-unassigned-open-/);

    // JSON endpoint for the in-app Excel Sheet viewer
    const jsonRes = await request
      .get('/dashboard/tickets-report?kpi=open')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jsonRes.status).toBe(200);
    expect(typeof jsonRes.body.count).toBe('number');
    expect(Array.isArray(jsonRes.body.tickets)).toBe(true);
    if (jsonRes.body.tickets.length > 0) {
      expect(jsonRes.body.tickets[0]).toHaveProperty('publicRef');
      expect(jsonRes.body.tickets[0]).toHaveProperty('latestMessage');
    }
  });
});
