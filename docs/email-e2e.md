# Task 32: Real Email E2E Verification Checklist

This document is the execution checklist and record of evidence for **Task 32 (Real Email E2E Verification)**. It tests the complete bidirectional email pipeline with an actual email provider (Mailgun or SendGrid) and an active tunnel (`ngrok`).

---

## 1. Provider & Tunnel Configuration

Fill in the environment details prior to initiating test runs:

- [ ] **Provider Selected**:
  - [ ] Mailgun (Sandbox or Custom Domain)
  - [ ] SendGrid (Inbound Parse)
- [ ] **Domain / Sandbox Domain**: `_________________________________`
- [ ] **Sending Address (`EMAIL_FROM`)**: `support@_________________________________`
- [ ] **Tunnel URL (`ngrok http 3000`)**: `https://_________________________________.ngrok-free.app`
- [ ] **Inbound Route Configured**:
  - Provider Forward URL: `https://<ngrok-host>/webhooks/inbound-email`
  - Webhook Signing Secret (`INBOUND_WEBHOOK_SECRET`): `[Configured in .env]`
- [ ] **Outbox Worker Running**: `npm run outbox` active in separate terminal
- [ ] **Live Email Sending Confirmed**:
  - `EMAIL_DEV_LOG=false` in `.env`
  - API and Outbox worker restarted after `.env` changes

---

## 2. The 4-Way Loop Test

Execute each step in sequence and record observed message headers and database IDs.

### Step 1: Inbound Email → Ticket Creation
Send an email from an external mailbox (e.g. personal Gmail / Outlook) to the configured receiving address (`hr@<domain>`).

- [ ] **Trigger**: External email sent
  - From: `_________________________________`
  - Subject: `Need assistance with benefit enrollment`
  - Body: `Hello HR team, could you please provide guidance on the annual open enrollment deadline?`
- [ ] **Verification**:
  - Webhook received `200 OK` (check server log)
  - `employees` record upserted
  - `tickets` row created with `public_ref`
- [ ] **Observed Data**:
  - Inbound Message-ID: `_________________________________`
  - Assigned Ticket Ref (`public_ref`): `_________________________________`
  - Ticket ID (UUID): `_________________________________`

---

### Step 2: HR Reply → Outbound Email
Log into the HR Web UI as an Agent (`/login`), open the newly created ticket, and post an outbound reply (not an internal note).

- [ ] **Trigger**: HR Agent posts outbound reply via UI
  - Reply text: `Hello! Open enrollment closes on Friday at 5 PM EST.`
- [ ] **Verification**:
  - Row created in `messages` with `direction = 'outbound'`
  - Row created in `outbox` with status `pending`
  - Outbox worker claims row (`SKIP LOCKED`) and delivers via provider API (`status = 'sent'`)
  - External mailbox receives email within 15–30 seconds
- [ ] **Observed Data**:
  - Outbox row ID: `_________________________________`
  - Outbound Message-ID (`<uuid@domain>`): `_________________________________`
  - Outbound Subject (`Re: [TKT-xxxx] ...`): `_________________________________`
  - In-Reply-To header matching Step 1: `_________________________________`

---

### Step 3: Requester Reply → Threaded on Same Ticket
From the external mailbox, click "Reply" to the email received in Step 2.

- [ ] **Trigger**: Requester replies to the HR email
  - Reply body: `Thank you! Where can I submit the enrollment form?`
- [ ] **Verification**:
  - Email client preserves `In-Reply-To` and `References` headers
  - Inbound webhook handler resolves ticket via header lookup (`findTicketByMessageIds`)
  - **No duplicate ticket created**
  - Message appears in existing ticket conversation in HR UI
- [ ] **Observed Data**:
  - Reply Inbound Message-ID: `_________________________________`
  - In-Reply-To header: `_________________________________`
  - References header: `_________________________________`
  - Confirmed Ticket ID remains: `_________________________________`

---

### Step 4: Resolution → Resolution Email Delivery
From the HR Web UI, update ticket status to `Resolved`.

- [ ] **Trigger**: Agent changes status to `Resolved`
- [ ] **Verification**:
  - `tickets.resolved_at` is populated
  - Single resolution email enqueued in `outbox`
  - Outbox worker delivers resolution email
  - External mailbox receives resolution notice containing last HR message summary
- [ ] **Observed Data**:
  - Resolution Outbox row ID: `_________________________________`
  - Subject line received: `Your ticket [TKT-xxxx] has been resolved`
  - In-Reply-To header matching last message: `_________________________________`
  - Repeated status change to `Resolved` does **NOT** generate duplicate resolution email (idempotency verified)

---

## 3. Threading Fallback Test (Subject Tag Lookup)

Tests that replies thread properly even when mail clients strip RFC headers (`In-Reply-To` and `References`).

- [ ] **Trigger**: Compose a completely new email from external mailbox without `In-Reply-To` or `References` headers, but include the ticket tag in the subject line:
  - Subject: `Question about [TKT-xxxx] benefits` (substitute existing active ticket ref)
  - Body: `This is a followup sent as a separate message without thread headers.`
- [ ] **Verification**:
  - Inbound webhook falls back to `findTicketByPublicRef('TKT-xxxx')`
  - Message attaches to existing ticket `[TKT-xxxx]`
  - No new ticket is created
- [ ] **Observed Data**:
  - Subject tested: `_________________________________`
  - Resolved Ticket ID: `_________________________________`

---

## 4. Deliverability & Spam Analysis

Send a test outbound email to both **Gmail** and **Microsoft Outlook / Office365**.

### 4.1 Gmail Inspection
- [ ] Received in primary Inbox (not Spam / Junk)
- [ ] Click "More" (3 vertical dots) → **Show original**
- [ ] **Authentication-Results Header**:
```text
[Paste Gmail Authentication-Results header block here]
```
- [ ] `spf=pass`
- [ ] `dkim=pass`
- [ ] `dmarc=pass`

### 4.2 Outlook Inspection
- [ ] Received in Inbox (not Junk folder)
- [ ] Click "More actions" → **View message source**
- [ ] **Authentication-Results Header**:
```text
[Paste Outlook Authentication-Results header block here]
```
- [ ] `spf=pass`
- [ ] `dkim=pass`
- [ ] `dmarc=pass`

---

## 5. Sign-off

Once all checks above are confirmed:

| Role | Name | Signature / Confirmation | Date | Commit Hash |
|---|---|---|---|---|
| **Operator / Tester** | | | | |
| **System Lead** | | | | |
