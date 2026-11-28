# HR Ticketing System — Operations Runbook (OPERATIONS.md)

This runbook covers operational maintenance, recovery, debugging, and deployment procedures for the HR Ticketing System.

---

## 1. Bootstrap

To set up a fresh environment from scratch:

### 1.1 Run Migrations
Forward-only migrations apply sequentially (tracked in `_migrations`):
```bash
cd server
npm run migrate
```

### 1.2 Seed Admin Account
Authoritatively upserts the default admin user with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`:
```bash
npm run seed:admin
```

### 1.3 Verify Login
Verify API access by requesting a JWT token:
```bash
curl -s -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin1234!"}'
```
Expected response:
```json
{
  "token": "eyJhbGciOi...",
  "user": {
    "id": "...",
    "email": "admin@example.com",
    "name": "Admin",
    "roles": ["admin"],
    "permissions": ["ticket.read.all", ...]
  }
}
```

---

## 2. Admin Recovery

If the admin account is locked, has an unknown password, or requires credential rotation:

### 2.1 Password Reset Tool
The new password is read via the `NEW_PASSWORD` environment variable (never as a CLI argument to prevent leaking into shell history / process table):

```bash
cd server
NEW_PASSWORD="NewSecurePassword123!" node scripts/reset-password.mjs admin@example.com
```

### 2.2 Re-seeding via `seed-admin.js`
Alternatively, update `ADMIN_PASSWORD` in `.env` and execute:
```bash
cd server
npm run seed:admin
```
Because `seed-admin.js` performs an authoritative upsert (`ON CONFLICT (email) DO UPDATE`), it will overwrite the password hash and reactivate the account.

### 2.3 Note on `token_version`
Both `reset-password.mjs` and `seed-admin.js` increment `token_version`. Because the authentication middleware (`src/middleware/authenticate.js`) verifies `token.tv === user.token_version` against the database on every authenticated request, **any previous sessions or active JWTs are invalidated immediately**.

---

## 3. JWT_SECRET Rotation

### 3.1 Blast Radius
Rotating `JWT_SECRET` changes the cryptographic signature key:
- **All active user sessions are terminated immediately**.
- Any incoming request presenting an existing token will fail validation with `401 Unauthorized` (`JsonWebTokenError: invalid signature`).
- Users and agents must re-authenticate at `/login`.

### 3.2 Rotation Steps
1. Generate a new cryptographically secure 64-character secret:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. Update `JWT_SECRET` in `.env` (or secret manager in production).
3. Gracefully restart the API process:
   ```bash
   npm run start
   ```
4. Verify by attempting login and accessing a protected endpoint:
   ```bash
   curl -s -X POST http://localhost:3000/auth/login \
     -H "Content-Type: application/json" \
     -d '{"email":"admin@example.com","password":"Admin1234!"}'
   ```

---

## 4. Outbox Management & Retries

The system uses a transactional outbox table (`outbox`) polled every 5 seconds by `scripts/outbox-worker.js` with `FOR UPDATE SKIP LOCKED`.

### 4.1 Inspect Failed Rows
View failed outgoing emails directly via SQL:
```sql
SELECT id, to_address, subject, attempts, last_error, next_attempt_at, created_at, updated_at
FROM outbox
WHERE status = 'failed'
ORDER BY updated_at DESC;
```

Or query the admin API endpoint (requires admin JWT token):
```bash
curl -s -H "Authorization: Bearer <ADMIN_JWT_TOKEN>" \
  http://localhost:3000/admin/outbox-failed
```

### 4.2 Replay a Failed Send
To retry sending a failed email, reset its status to `pending`, reset attempts, and schedule immediate delivery:
```sql
UPDATE outbox
SET status = 'pending',
    attempts = 0,
    next_attempt_at = NOW(),
    last_error = NULL
WHERE id = '<OUTBOX_RECORD_UUID>';
```

To replay all failed rows:
```sql
UPDATE outbox
SET status = 'pending',
    attempts = 0,
    next_attempt_at = NOW(),
    last_error = NULL
WHERE status = 'failed';
```

### 4.3 Outbox Worker Maintenance
The worker process runs independently:
```bash
cd server
npm run outbox
```
If the worker process hangs or crashes, simply restart it. The `SKIP LOCKED` query ensures that pending rows are safely processed without duplicate deliveries.

---

## 5. Webhook Debugging

Inbound emails are delivered to `POST /webhooks/inbound-email`.

### 5.1 Identifying Signature Failures
Inbound requests are verified via `src/lib/webhookAuth.js`. Signature rejections return `401 Unauthorized` and log a warning in Pino:
```
{"level":40,"time":...,"msg":"Inbound signature verification failed"}
```
Check API stdout / log outputs:
```bash
# Filter logs for webhook errors
grep "Inbound signature verification" server.log
```

### 5.2 Re-posting a Payload via cURL
In development or staging with HMAC shared secret (`INBOUND_WEBHOOK_SECRET`):

```bash
# Calculate HMAC-SHA256 signature for payload
node -e "
const crypto = require('crypto');
const body = JSON.stringify({
  from: 'jane@company.com',
  to: 'hr@example.com',
  subject: 'Inquiry regarding payroll',
  text: 'Hello HR, I have a question about my tax deduction.',
  'message-id': '<msg-debug-01@company.com>'
});
const secret = process.env.INBOUND_WEBHOOK_SECRET || 'dev_webhook_secret';
const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
console.log('Signature:', sig);
console.log('Payload:', body);
"
```

Send the request with `x-inbound-signature` or Mailgun signature fields:
```bash
curl -s -X POST http://localhost:3000/webhooks/inbound-email \
  -H "Content-Type: application/json" \
  -H "x-inbound-signature: <SIGNATURE>" \
  -d '{"from":"jane@company.com","to":"hr@example.com","subject":"Inquiry regarding payroll","text":"Hello HR, I have a question about my tax deduction.","message-id":"<msg-debug-01@company.com>"}'
```
Expected response: `200 OK` or `201 Created` with `{ "ticketId": "...", "publicRef": "TKT-..." }`.

---

## 6. Email Deliverability (SPF / DKIM / DMARC)

To prevent outbound emails (replies and resolution notices) from landing in spam or being rejected:

### 6.1 DNS Checklist
1. **SPF (Sender Policy Framework)**:
   - Add/update TXT record for sending domain (e.g., `mg.yourdomain.com` or root domain):
     ```
     v=spf1 include:mailgun.org ~all
     # or for SendGrid:
     v=spf1 include:sendgrid.net ~all
     ```
2. **DKIM (DomainKeys Identified Mail)**:
   - Add the TXT/CNAME records specified in your provider dashboard (e.g. `k=rsa; p=MIGf...`).
3. **DMARC (Domain-based Message Authentication, Reporting, and Conformance)**:
   - Add TXT record at `_dmarc.yourdomain.com`:
     ```
     v=DMARC1; p=quarantine; pct=100; rua=mailto:dmarc-reports@yourdomain.com
     ```

### 6.2 Reading `Authentication-Results`
When verifying test delivery:
1. Open the received email in Gmail or Outlook.
2. In Gmail: click **More (three vertical dots)** → **Show original**.
3. In Outlook: click **More actions** → **View message source**.
4. Check the `Authentication-Results` header block:
   ```text
   Authentication-Results: mx.google.com;
          dkim=pass header.i=@yourdomain.com header.s=k1 header.b=...;
          spf=pass (google.com: domain of support@yourdomain.com designates ... as permitted sender);
          dmarc=pass (p=QUARANTINE sp=QUARANTINE dis=NONE) header.from=yourdomain.com
   ```
Ensure `dkim=pass`, `spf=pass`, and `dmarc=pass`.

---

## 7. Deploy Checklist

- [ ] **Release Command**: Run migrations prior to routing traffic:
      ```bash
      cd server && npm run migrate
      ```
- [ ] **Worker Process**: Deploy Outbox Worker as a distinct persistent service / daemon:
      ```bash
      cd server && npm run outbox
      ```
- [ ] **Environment Variables**:
      | Variable | Description | Production Example |
      |---|---|---|
      | `DATABASE_URL` | PostgreSQL connection string with SSL | `postgresql://user:pass@host:5432/db?sslmode=require` |
      | `PORT` | API server listen port | `3000` |
      | `NODE_ENV` | Environment mode | `production` |
      | `JWT_SECRET` | 32+ char cryptographic random secret | `7a8f8b...` |
      | `JWT_EXPIRES_IN` | JWT lifetime | `8h` |
      | `EMAIL_PROVIDER` | Email provider adapter (`mailgun` or `sendgrid`) | `mailgun` |
      | `MAILGUN_API_KEY` | Mailgun API sending key | `key-...` |
      | `MAILGUN_DOMAIN` | Mailgun sending domain | `mg.yourcompany.com` |
      | `EMAIL_FROM` | Default sender email address | `hr-tickets@mg.yourcompany.com` |
      | `EMAIL_DEV_LOG` | Disable mock logging in production | `false` |
      | `INBOUND_WEBHOOK_SECRET` | Provider webhook signing key | `webhook-secret-...` |
      | `ADMIN_EMAIL` | Bootstrap admin email | `admin@yourcompany.com` |
      | `ADMIN_PASSWORD` | Bootstrap admin password | `SecureAdminPass2026!` |
- [ ] **Provider Webhook Route**: Set provider inbound route to public HTTPS endpoint:
      `https://<api-domain>/webhooks/inbound-email`
- [ ] **Health Endpoint**: Configure platform container/health check probe to:
      `GET /health` (expects `200 OK` with `{"ok":true}`)

---

## 8. Known Gotchas & Incidents

### 8.1 The Stale Admin Password Hash Incident
- **Date**: 2026-11-28
- **Commit**: `d80695f` (`fix(seed): authoritative admin upsert + reset-password tool`)
- **Root Cause**: The original `scripts/seed-admin.js` implementation checked `SELECT id FROM hr_users WHERE email = $1`. If a user record already existed, the script exited with `Admin user already exists` without checking or updating the `password_hash`. When the password was modified in `.env` or during DB testing, the seed script silently skipped it, causing persistent `Invalid email or password` login failures.
- **Resolution**: Refactored `seed-admin.js` to execute an authoritative `INSERT ... ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true, token_version = hr_users.token_version + 1`. Created `scripts/reset-password.mjs` for standalone password reset.

### 8.2 `token_version` Semantics
- Every user row tracks `token_version INT DEFAULT 0`.
- Issued JWT tokens embed `{ sub: user.id, roles: [...], tv: user.token_version }`.
- Authentication middleware retrieves the user from PostgreSQL on each request and checks:
  ```js
  if (dbUser.token_version !== payload.tv) {
    throw new UnauthorizedError('Token has been revoked');
  }
  ```
- **Operational Rule**: Any security-sensitive change (password reset, logout, user deactivation) must increment `token_version` to guarantee instant revocation without needing Redis or distributed token blacklists.
