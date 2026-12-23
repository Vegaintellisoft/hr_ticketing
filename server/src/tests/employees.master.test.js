import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import app from '../app.js';
import { query } from '../db.js';
import { seedTestUser, cleanupTestUsers } from './helpers.js';

const request = supertest(app);

const WEBHOOK_SECRET = 'test-employee-master-secret';
const TEST_ADMIN_EMAIL = 'emp-master-admin@hr.test';
let adminUser;
let adminToken;
const createdTicketIds = [];
const testEmployeeEmails = [
  'unknown-sender@external.test',
  'alice.corp@company.test',
  'bob.personal@gmail.test',
  'bob.corp@company.test',
];

function signBody(body) {
  const raw = JSON.stringify(body);
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
}

beforeAll(async () => {
  process.env.INBOUND_WEBHOOK_SECRET = WEBHOOK_SECRET;
  adminUser = await seedTestUser({ email: TEST_ADMIN_EMAIL, name: 'Emp Master Admin', role: 'admin' });
  const loginRes = await request.post('/auth/login').send({
    email: adminUser.email,
    password: adminUser.password,
  });
  adminToken = loginRes.body.token;
});

afterAll(async () => {
  if (createdTicketIds.length) {
    await query('DELETE FROM tickets WHERE id = ANY($1::uuid[])', [createdTicketIds]);
  }
  await query('DELETE FROM employees WHERE email = ANY($1::text[])', [testEmployeeEmails]);
  await cleanupTestUsers([TEST_ADMIN_EMAIL]);
});

describe('Master HR Employee DB (CSV import, verified vs unknown)', () => {
  let unknownEmployeeId;

  it('auto-creates unknown employee as is_verified=false on inbound webhook', async () => {
    const payload = {
      from: 'Mystery Sender <unknown-sender@external.test>',
      subject: 'Need offer letter',
      text: 'Hi HR',
      message_id: `<emp-master-1-${Date.now()}@external.test>`,
    };

    const res = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(payload)}`)
      .send(payload);

    expect(res.status).toBe(201);
    createdTicketIds.push(res.body.ticket.id);

    const unknownList = await request
      .get('/employees?status=unknown&q=unknown-sender@external.test')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unknownList.status).toBe(200);
    expect(unknownList.body.data).toHaveLength(1);
    expect(unknownList.body.data[0].isVerified).toBe(false);
    unknownEmployeeId = unknownList.body.data[0].id;
  });

  it('imports CSV rows via POST /employees/import, sets is_verified=true, and upgrades matching unknown personal email', async () => {
    // Seed an unknown employee via personal email first
    const personalPayload = {
      from: 'bob.personal@gmail.test',
      subject: 'Onboarding question',
      text: 'When do I start?',
      message_id: `<emp-master-2-${Date.now()}@gmail.test>`,
    };
    const wRes = await request
      .post('/webhooks/inbound-email')
      .set('x-webhook-signature', `sha256=${signBody(personalPayload)}`)
      .send(personalPayload);
    expect(wRes.status).toBe(201);
    createdTicketIds.push(wRes.body.ticket.id);

    const importRes = await request
      .post('/employees/import')
      .set('Authorization', `Bearer ${adminToken}`)
      .send([
        {
          company_mail_id: 'alice.corp@company.test',
          personal_mail_id: 'alice.personal@gmail.test',
          employee_name: 'Alice Johnson',
          client_company: 'Acme Client',
          responsible_hr_vp: 'Priya HR',
          responsible_hr_vp_mail: 'priya@company.test',
          date_of_joining: '2025-04-01',
          phone_number: '9998887776',
          employee_id: 'EMP-TEST-101',
          RM_name: 'Vikram RM',
          RM_mail: 'vikram@company.test',
        },
        {
          company_mail_id: 'bob.corp@company.test',
          personal_mail_id: 'bob.personal@gmail.test',
          employee_name: 'Bob Builder',
          client_company: 'Beta Corp',
          responsible_hr_vp: 'Priya HR',
          responsible_hr_vp_mail: 'priya@company.test',
          date_of_joining: '15/05/2025',
          phone_number: '8887776665',
          employee_id: 'EMP-TEST-102',
          RM_name: 'Anita RM',
          RM_mail: 'anita@company.test',
        },
      ]);

    expect(importRes.status).toBe(200);
    expect(importRes.body.data.importedCount).toBe(2);

    const verifiedList = await request
      .get('/employees?status=verified&q=EMP-TEST-')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(verifiedList.status).toBe(200);
    expect(verifiedList.body.data).toHaveLength(2);
    const bob = verifiedList.body.data.find((e) => e.employeeId === 'EMP-TEST-102');
    expect(bob).toMatchObject({
      email: 'bob.corp@company.test',
      personalMailId: 'bob.personal@gmail.test',
      clientCompany: 'Beta Corp',
      dateOfJoining: '2025-05-15',
      rmName: 'Anita RM',
      isVerified: true,
      ticketCount: 1,
    });
  });

  it('verifies an unknown sender via PATCH /employees/:id', async () => {
    const patchRes = await request
      .patch(`/employees/${unknownEmployeeId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Verified Mystery',
        employeeId: 'EMP-TEST-103',
        clientCompany: 'Gamma LLC',
        isVerified: true,
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data).toMatchObject({
      id: unknownEmployeeId,
      name: 'Verified Mystery',
      employeeId: 'EMP-TEST-103',
      clientCompany: 'Gamma LLC',
      isVerified: true,
    });

    const unknownAfter = await request
      .get('/employees?status=unknown&q=unknown-sender@external.test')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(unknownAfter.body.data).toHaveLength(0);
  });
});
