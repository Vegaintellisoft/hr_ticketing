import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';

const request = supertest(app);

const TEST_EMAILS = [
  'test-admin@hr.test',
  'test-hr@hr.test',
  'test-finance@hr.test',
  'created-biz@hr.test',
];

let adminUser, hrUser, financeUser;

beforeAll(async () => {
  adminUser   = await seedTestUser({ email: TEST_EMAILS[0], name: 'Test Admin',   role: 'admin' });
  hrUser      = await seedTestUser({ email: TEST_EMAILS[1], name: 'Test HR',      role: 'hr' });
  financeUser = await seedTestUser({ email: TEST_EMAILS[2], name: 'Test Finance', role: 'finance' });
});

afterAll(async () => {
  await cleanupTestUsers(TEST_EMAILS);
});

async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('RBAC — user management endpoint (/hr-users) (Tasks 16 & 35)', () => {
  let createdId;

  it('hr cannot POST /hr-users (403)', async () => {
    const token = await loginAs(hrUser);
    const res = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new@hr.test', name: 'New', password: 'Test1234!', role: 'hr' });
    expect(res.status).toBe(403);
  });

  it('finance cannot POST /hr-users (403)', async () => {
    const token = await loginAs(financeUser);
    const res = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new2@hr.test', name: 'New2', password: 'Test1234!', role: 'finance' });
    expect(res.status).toBe(403);
  });

  it('no token → 401', async () => {
    const res = await request.post('/hr-users').send({});
    expect(res.status).toBe(401);
  });

  it('admin can POST /hr-users (201), duplicate → 409, invalid body → 400', async () => {
    const adminToken = await loginAs(adminUser);

    // Invalid body / removed legacy role → 400 with field details
    const bad = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'not-an-email', name: '', password: '123', role: 'agent' });
    expect(bad.status).toBe(400);
    expect(Array.isArray(bad.body.details)).toBe(true);

    // Valid create → 201
    const created = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: TEST_EMAILS[3],
        name: 'Created Business Mgr',
        password: 'Password123!',
        role: 'business_management',
      });
    expect(created.status).toBe(201);
    expect(created.body.roles).toContain('business_management');
    createdId = created.body.id;

    // Duplicate email → 409
    const dup = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: TEST_EMAILS[3],
        name: 'Dup',
        password: 'Password123!',
        role: 'business_management',
      });
    expect(dup.status).toBe(409);
  });

  it('created user can login, and deactivating them immediately revokes their token (401)', async () => {
    const adminToken = await loginAs(adminUser);

    // New agent logs in
    const loginRes = await request.post('/auth/login').send({
      email: TEST_EMAILS[3],
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(200);
    const agentToken = loginRes.body.token;

    // Works before deactivation
    const listOk = await request
      .get('/tickets')
      .set('Authorization', `Bearer ${agentToken}`);
    expect(listOk.status).toBe(200);

    // Deactivate
    const patchRes = await request
      .patch(`/hr-users/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.isActive).toBe(false);

    // Old token immediately rejected → 401
    const listRevoked = await request
      .get('/tickets')
      .set('Authorization', `Bearer ${agentToken}`);
    expect(listRevoked.status).toBe(401);
  });
});

describe('Auth — login + logout + revocation', () => {
  it('valid login returns token', async () => {
    const res = await request.post('/auth/login').send({
      email: adminUser.email, password: adminUser.password,
    });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.roles).toContain('admin');
  });

  it('wrong password → 401', async () => {
    const res = await request.post('/auth/login').send({
      email: adminUser.email, password: 'wrong',
    });
    expect(res.status).toBe(401);
  });

  it('unknown email → 401', async () => {
    const res = await request.post('/auth/login').send({
      email: 'nobody@hr.test', password: 'x',
    });
    expect(res.status).toBe(401);
  });

  it('logout revokes token', async () => {
    const token = await loginAs(hrUser);
    const logoutRes = await request
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    const reuseRes = await request
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(reuseRes.status).toBe(401);
  });
});
