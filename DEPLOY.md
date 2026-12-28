# HR Ticketing System — VPS Deployment Guide (Client + Server + PostgreSQL)

## 1. Architecture (No Docker)
- **PostgreSQL 16+**: Installed directly on the VPS (`127.0.0.1:5432`).
- **API & Workers (`server/`)**: Managed by **PM2** via `ecosystem.config.cjs`:
  - `hr-api` (`server/src/server.js` on port `3000`)
  - `hr-outbox` (`server/scripts/outbox-worker.js`, polls `outbox` every 5s)
  - `hr-inbox` (`server/scripts/inbox-worker.js`, polls Microsoft Graph Inbox every 30s)
- **Web (`client/`)**: Static production bundle (`client/dist/`) served by **Nginx**, proxying `/api/*` to `http://127.0.0.1:3000/`.

---

## 2. VPS Prerequisites (Ubuntu / Debian)
Install Node.js 20 LTS, PostgreSQL 16+, Nginx, and PM2:
```bash
# Node 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs postgresql postgresql-contrib nginx

# Process manager
sudo npm install -g pm2
```

---

## 3. PostgreSQL Database Setup

### Option A: Fresh Database on VPS
```bash
sudo -u postgres psql -c "CREATE USER hr_user WITH PASSWORD 'STRONG_DB_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE hr_tracking OWNER hr_user;"
```
Then after cloning and configuring `.env`, apply all migrations (`001`–`008`) and seed the Admin user:
```bash
cd /var/www/hr_ticketing/server
npm run migrate
npm run seed:admin
```

### Option B: Move Existing Local Database to VPS
Export from your current machine (`pg_dump` in custom format):
```bash
pg_dump -h 127.0.0.1 -U postgres -d hr_tracking -Fc -f hr_tracking.dump
```
Copy `hr_tracking.dump` to the VPS and restore it into the new database:
```bash
sudo -u postgres psql -c "CREATE USER hr_user WITH PASSWORD 'STRONG_DB_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE hr_tracking OWNER hr_user;"
pg_restore -h 127.0.0.1 -U hr_user -d hr_tracking --no-owner --no-privileges hr_tracking.dump

# Verify/apply any pending migrations
cd /var/www/hr_ticketing/server
npm run migrate
```

---

## 4. Deploy Code & Environment

Clone or copy the project to `/var/www/hr_ticketing`:
```bash
cd /var/www/hr_ticketing
cp .env.example .env
nano .env
```
Update `.env` with production values:
- `DATABASE_URL=postgresql://hr_user:STRONG_DB_PASSWORD@127.0.0.1:5432/hr_tracking`
- `NODE_ENV=production`
- `JWT_SECRET=<output of: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">`
- `EMAIL_PROVIDER=graph`
- `EMAIL_FROM=helpdesk@yourcompany.com`
- `EMAIL_DEV_LOG=false`
- `AZURE_TENANT_ID=...` and `AZURE_CLIENT_ID=...`
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`

Install dependencies and build client:
```bash
cd /var/www/hr_ticketing/server
npm ci --omit=dev

cd /var/www/hr_ticketing/client
npm ci
npm run build
```

---

## 5. Microsoft Graph Outlook Auth & Sync State
Copy your existing auth & watermark files from local `server/` to VPS `/var/www/hr_ticketing/server/` (or re-authenticate on the VPS):
- `server/.msal-token-cache.json` *(keeps Outlook OAuth2 session active)*
- `server/.inbox-sync-state.json` *(preserves last synced email timestamp so historical mail isn't re-imported)*

To sign in fresh on the VPS instead:
```bash
cd /var/www/hr_ticketing/server
npm run auth:outlook
```

---

## 6. Start Backend Services with PM2
From `/var/www/hr_ticketing`:
```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```
Useful PM2 commands:
```bash
pm2 status
pm2 logs hr-api
pm2 logs hr-inbox
pm2 logs hr-outbox
pm2 restart ecosystem.config.cjs
```

---

## 7. Configure Host Nginx + HTTPS
Copy the sample site config and enable it:
```bash
sudo cp /var/www/hr_ticketing/deploy/nginx-hr-ticketing.conf /etc/nginx/sites-available/hr-ticketing
sudo nano /etc/nginx/sites-available/hr-ticketing   # set your domain in server_name
sudo ln -s /etc/nginx/sites-available/hr-ticketing /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```
Add free HTTPS with Let's Encrypt (optional if using a domain):
```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

---

## 8. Post-Deploy Verification Checklist
- [ ] `curl http://127.0.0.1:3000/health` returns `{"ok":true}`
- [ ] `https://your-domain.com` loads login UI and signs in as Admin
- [ ] `pm2 status` shows `hr-api`, `hr-outbox`, `hr-inbox` all `online`
- [ ] Dashboard loads KPIs, Role-Wise Report, and `.xlsx` download works
- [ ] Uploading attachments / CSV employee import (>1 MB) succeeds cleanly
- [ ] Inbound and outbound Outlook emails sync via Graph without errors

---

## 9. Pending VPS Database Changes (Migration Log)

Already restored on VPS (`srv2301793`) previously: **`001`–`008`**.

### New Migrations to Apply on VPS
- **`server/migrations/009_categories.sql`** *(Category Master & Ticket Categorization)*
  - Creates table `ticket_categories` (`id`, `name`, `description`, `is_active`, `created_at`, `updated_at`) with unique case-insensitive index `idx_ticket_categories_name_unique`
  - Creates table `ticket_subcategories` (`id`, `category_id`, `name`, `description`, `is_active`, `created_at`, `updated_at`) with unique index `idx_ticket_subcategories_name_unique` and index `idx_ticket_subcategories_category`
  - Alters table `tickets`: adds nullable columns `category_id` (`REFERENCES ticket_categories(id) ON DELETE SET NULL`) and `subcategory_id` (`REFERENCES ticket_subcategories(id) ON DELETE SET NULL`) plus indexes `idx_tickets_category` and `idx_tickets_subcategory`
- **`server/migrations/010_seed_categories.sql`** *(Seed Standard Categories & Incident Types)*
  - Idempotently seeds all 12 categories and 32 subcategories (Incident Types) using `ON CONFLICT DO NOTHING`

### Commands to Apply Pending Changes on VPS
After pushing from local (`git push`), run on the VPS:
```bash
cd /var/www/hr_ticketing
git pull

cd /var/www/hr_ticketing/server
npm run migrate

cd /var/www/hr_ticketing/client
npm run build

cd /var/www/hr_ticketing
pm2 restart ecosystem.config.cjs --update-env
```
