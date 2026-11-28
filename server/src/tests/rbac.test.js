import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';

const request = supertest(app);

const TEST_EMAILS = [
  'test-admin@hr.test',
  'test-agent@hr.test',
  'test-viewer@hr.test',
];

let adminUser, agentUser, viewerUser;

beforeAll(async () => {
  adminUser  = await seedTestUser({ email: TEST_EMAILS[0], name: 'Test Admin',  role: 'admin' });
  agentUser  = await seedTestUser({ email: TEST_EMAILS[1], name: 'Test Agent',  role: 'agent' });
  viewerUser = await seedTestUser({ email: TEST_EMAILS[2], name: 'Test Viewer', role: 'viewer' });
});

afterAll(async () => {
  await cleanupTestUsers(TEST_EMAILS);
});

// Helper: login and get token
async function loginAs(user) {
  const res = await request.post('/auth/login').send({ email: user.email, password: user.password });
  expect(res.status).toBe(200);
  return res.body.token;
}

describe('RBAC — user management endpoint (/hr-users)', () => {
  it('agent cannot POST /hr-users (403)', async () => {
    const token = await loginAs(agentUser);
    const res = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new@hr.test', name: 'New', password: 'Test1234!', role: 'agent' });
    expect(res.status).toBe(403);
  });

  it('viewer cannot POST /hr-users (403)', async () => {
    const token = await loginAs(viewerUser);
    const res = await request
      .post('/hr-users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new2@hr.test', name: 'New2', password: 'Test1234!', role: 'viewer' });
    expect(res.status).toBe(403);
  });

  it('no token → 401', async () => {
    const res = await request.post('/hr-users').send({});
    expect(res.status).toBe(401);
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
    const token = await loginAs(agentUser);
    const logoutRes = await request
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    // Old token should now 401
    const reuseRes = await request
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(reuseRes.status).toBe(401);
  });
});
