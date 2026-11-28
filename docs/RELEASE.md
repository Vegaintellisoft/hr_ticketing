# Production Release Runbook (`docs/RELEASE.md`)

This runbook specifies the exact procedure for deploying the HR Ticketing System to production and verifying system health.

---

## 1. Production Environment Variables

Ensure all required environment variables are configured in your hosting platform (Railway, Render, Fly.io, ECS, Kubernetes) or production secrets manager.

| Variable | Required | Secret? | Format / Example | Description |
|---|---|---|---|---|
| `NODE_ENV` | **Yes** | No | `production` | Enables production optimizations and disables debug traces |
| `PORT` | **Yes** | No | `3000` | Port the API HTTP server listens on |
| `DATABASE_URL` | **Yes** | **Yes** | `postgresql://user:pass@host:5432/hr_prod?sslmode=require` | PostgreSQL connection string (must have SSL in prod) |
| `JWT_SECRET` | **Yes** | **Yes** | High-entropy 64-hex string (`crypto.randomBytes(32).toString('hex')`) | Signing key for authentication tokens |
| `JWT_EXPIRES_IN` | **Yes** | No | `8h` | Token lifetime before re-login is required |
| `EMAIL_PROVIDER` | **Yes** | No | `mailgun` or `sendgrid` | Email provider integration adapter |
| `MAILGUN_API_KEY` | If Mailgun | **Yes** | `key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx` | Mailgun API sending key |
| `MAILGUN_DOMAIN` | If Mailgun | No | `mg.yourdomain.com` | Verified Mailgun sending domain |
| `SENDGRID_API_KEY` | If SendGrid | **Yes** | `SG.xxxxxxxxxxxxxxxxxxxxxxxx` | SendGrid API key |
| `EMAIL_FROM` | **Yes** | No | `HR Support <support@mg.yourdomain.com>` | Default sender display name and address |
| `EMAIL_DEV_LOG` | **Yes** | No | `false` | **Must be false** in prod so emails are dispatched via provider API |
| `INBOUND_WEBHOOK_SECRET` | **Yes** | **Yes** | Webhook signing key from Mailgun / SendGrid | Used to verify incoming webhook authenticity |
| `ADMIN_EMAIL` | Bootstrap | No | `admin@yourdomain.com` | Email for initial admin account seeding |
| `ADMIN_PASSWORD` | Bootstrap | **Yes** | High-entropy password | Password for initial admin account seeding |

---

## 2. Release Command Sequence

Deployments must follow this sequential ordering:

```mermaid
flowchart TD
    A["1. Release Phase: Database Migrations\n(cd server && npm run migrate)"] --> B["2. Deploy API Web Service\n(node src/server.js)"]
    B --> C["3. Deploy Outbox Worker Service\n(node scripts/outbox-worker.js)"]
    C --> D["4. Update Inbound Webhook URL\n(Mailgun / SendGrid Routing Rules)"]
    D --> E["5. Run Post-Deploy Smoke Verification"]
```

### Step 1: Pre-Deploy Database Migrations (Release Phase)
Run migrations **before** routing traffic to newly deployed code. Platform release commands (e.g. Railway release command or Render pre-deploy hook):
```bash
cd server
npm run migrate
```
*Note: For the initial zero-traffic launch only, seed the authoritative admin user:*
```bash
npm run seed:admin
```

### Step 2: Deploy API Web Service
- Build: Container image or static build
- Start command:
  ```bash
  cd server
  npm run start
  ```
- Expose port `3000` behind reverse proxy / ingress.

### Step 3: Deploy Outbox Worker (Separate Service)
Deploy as an independent background worker service (same repository and env vars):
- Start command:
  ```bash
  cd server
  npm run outbox
  ```
- *Note: Do not run outbox polling in the web process; keeping it separate prevents worker errors or mail queue delays from starving the API event loop.*

### Step 4: Configure Webhook Route in Email Provider
In your provider console (e.g., Mailgun → Inbound Routes or SendGrid → Inbound Parse):
- Target URL: `https://<api-domain>/webhooks/inbound-email`
- Ensure provider signing key matches `INBOUND_WEBHOOK_SECRET`.

---

## 3. Post-Deploy Verification Checklist

Execute these 5 health checks immediately after each release:

- [ ] **1. Health Check Endpoint**:
  ```bash
  curl -fsS https://<api-domain>/health
  ```
  Expected output: `{"ok":true}` (verifies web server and Postgres connectivity).

- [ ] **2. Admin Authentication**:
  ```bash
  curl -s -X POST https://<api-domain>/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"admin@yourdomain.com","password":"<ADMIN_PASSWORD>"}'
  ```
  Expected output: HTTP 200 with JWT token in response.

- [ ] **3. Worker Active & Draining Outbox**:
  Inspect worker service logs to ensure it is actively polling:
  ```text
  INFO: Outbox worker polling started (interval: 5000ms)
  ```
  Verify that any pending emails transition to `status = 'sent'`.

- [ ] **4. End-to-End Inbound & Outbound Loop (Live Smoke Test)**:
  1. Send email to `support@mg.yourdomain.com` from external mailbox.
  2. Verify ticket appears in HR web interface.
  3. Post an agent reply via UI.
  4. Confirm reply arrives in external mailbox with `Re: [TKT-xxxx]` and valid `In-Reply-To`.
  5. Reply to the email and confirm it threads on the same ticket.
  6. Resolve ticket and confirm resolution email is received.

- [ ] **5. Tag the Release in Git**:
  Once post-deploy checks pass:
  ```bash
  git tag -a v1.0.0 -m "Production release v1.0.0"
  git push origin v1.0.0
  ```
