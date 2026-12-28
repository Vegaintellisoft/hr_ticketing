import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { query, withTransaction } from '../db.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';

const request = supertest(app);

const TEST_USERS = ['cat-admin@hr.test', 'cat-hr@hr.test'];
const TEST_EMP_EMAIL = 'cat-emp@hr.test';

let adminUser, hrUser, empId;
const createdCategoryIds = [];
const createdTicketIds = [];

async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return res.body.token;
}

beforeAll(async () => {
  adminUser = await seedTestUser({ email: TEST_USERS[0], name: 'Cat Admin', role: 'admin' });
  hrUser = await seedTestUser({ email: TEST_USERS[1], name: 'Cat HR', role: 'hr' });

  const { rows: [emp] } = await query(
    `INSERT INTO employees (email, name, is_verified)
     VALUES ($1, 'Category Employee', true)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [TEST_EMP_EMAIL]
  );
  empId = emp.id;
});

afterAll(async () => {
  if (createdTicketIds.length) {
    await withTransaction(async (c) =>
      c.query('DELETE FROM tickets WHERE id = ANY($1::uuid[])', [createdTicketIds])
    );
  }
  if (createdCategoryIds.length) {
    await withTransaction(async (c) =>
      c.query('DELETE FROM ticket_categories WHERE id = ANY($1::uuid[])', [createdCategoryIds])
    );
  }
  await query('DELETE FROM employees WHERE email = $1', [TEST_EMP_EMAIL]);
  await cleanupTestUsers(TEST_USERS);
});

describe('Category Master & Ticket Categorization', () => {
  it('non-admin cannot create category → 403', async () => {
    const token = await loginAs(hrUser);
    const res = await request
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Unauthorized Category' });
    expect(res.status).toBe(403);
  });

  it('admin creates custom category & subcategory, and ticket can update category/subcategory', async () => {
    const adminToken = await loginAs(adminUser);

    const catRes = await request
      .post('/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Separation & LWD Test', description: 'Last working day & exit queries' });
    expect(catRes.status).toBe(201);
    const cat = catRes.body.data;
    createdCategoryIds.push(cat.id);

    const subRes = await request
      .post(`/categories/${cat.id}/subcategories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'LWD Extension Test' });
    expect(subRes.status).toBe(201);
    const sub = subRes.body.data;

    // Create manual ticket (suppressEmail=true)
    const ticketRes = await request
      .post('/tickets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        employeeId: empId,
        subject: 'LWD Revision Inquiry',
        priority: 'normal',
        description: 'Testing category assignment on ticket',
        suppressEmail: true,
      });
    expect(ticketRes.status).toBe(201);
    const ticket = ticketRes.body.data;
    createdTicketIds.push(ticket.id);

    // Update ticket category & subcategory
    const patchRes = await request
      .patch(`/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: cat.id, subcategoryId: sub.id });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.categoryId).toBe(cat.id);
    expect(patchRes.body.categoryName).toBe('Separation & LWD Test');
    expect(patchRes.body.subcategoryId).toBe(sub.id);
    expect(patchRes.body.subcategoryName).toBe('LWD Extension Test');

    // Audit event logged category_changed
    const eventsRes = await request
      .get(`/tickets/${ticket.id}/events`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(eventsRes.status).toBe(200);
    const catEv = eventsRes.body.data.find((e) => e.eventType === 'category_changed');
    expect(catEv?.payload?.toCategory).toBe('Separation & LWD Test');
    expect(catEv?.payload?.toSubcategory).toBe('LWD Extension Test');
  });
});
