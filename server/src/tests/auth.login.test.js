/**
 * Integration tests: login, revocation, deactivation.
 * These tests would have caught the stale-hash bug (seed skipped existing user).
 *
 * Task 2 — Login smoke test
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';
import { query } from '../db.js';

const request = supertest(app);

const TEST_EMAILS = [
  'login-admin@hr.test',
  'login-hr@hr.test',
  'login-finance@hr.test',
  'login-deactivated@hr.test',
];

let adminUser, agentUser;

beforeAll(async () => {
  adminUser  = await seedTestUser({ email: TEST_EMAILS[0], name: 'Login Admin',  role: 'admin',  password: 'AdminLogin1!' });
  agentUser  = await seedTestUser({ email: TEST_EMAILS[1], name: 'Login HR',     role: 'hr',     password: 'AgentLogin1!' });
  // finance + deactivated seeded inline in tests that need them
  await seedTestUser({ email: TEST_EMAILS[2], name: 'Login Finance',     role: 'finance', password: 'FinanceLogin1!' });
  await seedTestUser({ email: TEST_EMAILS[3], name: 'Login Deactivated', role: 'hr',      password: 'DeactLogin1!' });
  // Pre-deactivate the last test user
  await query('UPDATE hr_users SET is_active = false WHERE email = $1', [TEST_EMAILS[3]]);
});

afterAll(async () => {
  // Re-activate before delete so FK constraints aren't the issue
  await query('UPDATE hr_users SET is_active = true WHERE email = ANY($1::text[])', [TEST_EMAILS]);
  await cleanupTestUsers(TEST_EMAILS);
});

// ── 1. Successful login ──────────────────────────────────────────────────────
describe('POST /auth/login — success', () => {
  it('valid admin credentials → 200 with token + user payload', async () => {
    const res = await request
      .post('/auth/login')
      .send({ email: adminUser.email, password: 'AdminLogin1!' });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.token.length).toBeGreaterThan(20);
    expect(res.body.user).toMatchObject({
      email: adminUser.email,
    });
  });

  it('valid agent credentials → 200 with token', async () => {
    const res = await request
      .post('/auth/login')
      .send({ email: agentUser.email, password: 'AgentLogin1!' });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
  });
});

// ── 2. Wrong password → 401 ──────────────────────────────────────────────────
describe('POST /auth/login — wrong credentials', () => {
  it('wrong password → 401', async () => {
    const res = await request
      .post('/auth/login')
      .send({ email: adminUser.email, password: 'wrongpassword' });

    expect(res.status).toBe(401);
    expect(res.body).toHaveProperty('error');
  });

  it('unknown email → 401 (same error — no user enumeration)', async () => {
    const resUnknown = await request
      .post('/auth/login')
      .send({ email: 'nobody@nowhere.test', password: 'anypassword' });

    const resWrong = await request
      .post('/auth/login')
      .send({ email: adminUser.email, password: 'wrongpassword' });

    expect(resUnknown.status).toBe(401);
    expect(resWrong.status).toBe(401);
    // Both must return identical error body — no user enumeration
    expect(resUnknown.body.error).toBe(resWrong.body.error);
  });

  it('missing body fields → 400', async () => {
    const res = await request.post('/auth/login').send({ email: adminUser.email });
    expect(res.status).toBe(400);
  });
});

// ── 3. Token revocation on logout ───────────────────────────────────────────
describe('Token revocation', () => {
  it('logout then reuse old token on GET /tickets → 401', async () => {
    // Login
    const loginRes = await request
      .post('/auth/login')
      .send({ email: agentUser.email, password: 'AgentLogin1!' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    // Token works before logout
    const beforeLogout = await request
      .get('/tickets')
      .set('Authorization', `Bearer ${token}`);
    expect(beforeLogout.status).toBe(200);

    // Logout
    const logoutRes = await request
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    // Reuse the same token → must be 401 (token_version mismatch)
    const afterLogout = await request
      .get('/tickets')
      .set('Authorization', `Bearer ${token}`);
    expect(afterLogout.status).toBe(401);
  });
});

// ── 4. Deactivated user cannot log in ───────────────────────────────────────
describe('Deactivated user', () => {
  it('deactivated user login → 401', async () => {
    const res = await request
      .post('/auth/login')
      .send({ email: TEST_EMAILS[3], password: 'DeactLogin1!' });

    expect(res.status).toBe(401);
  });

  it('stale token for deactivated user → 401 (is_active check)', async () => {
    // First activate and get a valid token
    await query('UPDATE hr_users SET is_active = true WHERE email = $1', [TEST_EMAILS[3]]);
    const loginRes = await request
      .post('/auth/login')
      .send({ email: TEST_EMAILS[3], password: 'DeactLogin1!' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token;

    // Deactivate from "admin side"
    await query('UPDATE hr_users SET is_active = false WHERE email = $1', [TEST_EMAILS[3]]);

    // Existing token must now be rejected
    const res = await request
      .get('/tickets')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
});
