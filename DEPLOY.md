# HR Ticketing System — Deployment Runbook

## 1. Architecture
- **Web (`client/`)**: React + Vite static bundle served via Nginx (`client/Dockerfile`), proxying `/api/*` to the API service.
- **API (`server/`)**: Node.js 20 + Express + raw `pg` (`server/Dockerfile`).
- **Outbox Worker (`server/scripts/outbox-worker.js`)**: Separate Node process polling `outbox` every 5s (`npm run outbox`).
- **PostgreSQL 16+**: Managed Postgres (Railway / Render / Fly / AWS RDS) or local PostgreSQL 18.

## 2. Environment Variables
Set all required variables from `.env.example`:
- `DATABASE_URL`: `postgresql://user:pass@host:5432/hr_tracking`
- `JWT_SECRET`: High-entropy 32+ char secret
- `JWT_EXPIRES_IN`: e.g. `8h`
- `NODE_ENV`: `production`
- `EMAIL_PROVIDER`: `mailgun` or `sendgrid`
- `MAILGUN_API_KEY` + `MAILGUN_DOMAIN` (or `SENDGRID_API_KEY`)
- `EMAIL_FROM`: Verified sender address, e.g. `hr@yourdomain.com`
- `EMAIL_DEV_LOG`: `false` in production
- `INBOUND_WEBHOOK_SECRET`: Provider signing key / webhook secret
- `ADMIN_EMAIL` + `ADMIN_PASSWORD`: Used only during initial `npm run seed:admin`

## 3. Release & Migrations
Run forward-only SQL migrations in your platform release command before starting traffic:
```bash
cd server
npm run migrate
```
First-time setup only (idempotent):
```bash
npm run seed:admin
```

> **Validated on Clean Database**: All 4 migrations (001–004) and `seed:admin` have been verified on an empty PostgreSQL database (`hr_tracking_fresh`). All 11 tables (`_migrations`, `employees`, `hr_users`, `messages`, `outbox`, `permissions`, `role_permissions`, `roles`, `ticket_events`, `tickets`, `user_roles`) are created cleanly with zero errors.

## 4. Email Provider Setup
1. **Sending domain DNS**: Configure **SPF**, **DKIM**, and **DMARC** TXT records per Mailgun/SendGrid domain verification.
2. **Inbound routing**: Point inbound route for `hr@yourdomain.com` to:
   `https://<your-api-domain>/webhooks/inbound-email`
3. Verify webhook signature secret matches `INBOUND_WEBHOOK_SECRET`.

## 5. Verification Checklist
- [ ] `GET /health` returns `{"ok": true}`
- [ ] Admin login succeeds; agent cannot access `/hr-users` (`403`)
- [ ] Inbound email creates ticket + `TKT-xxxx` ref + employee row
- [ ] Reply from HR UI delivers email with `Re: [TKT-xxxx]` and `In-Reply-To` header
- [ ] Employee reply threads onto existing ticket without duplicating
- [ ] Resolving ticket sends resolution email once
