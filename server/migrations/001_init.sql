-- ============================================================
-- 001_init.sql — Core HR Ticketing schema
-- ============================================================

-- Enable pgcrypto for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── HR Users (internal staff: admin / agent / viewer) ────────
CREATE TABLE hr_users (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT        NOT NULL UNIQUE,
  name          TEXT        NOT NULL,
  password_hash TEXT        NOT NULL,
  is_active     BOOLEAN     NOT NULL DEFAULT true,
  token_version INT         NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Employees (external requesters, identified by email) ─────
CREATE TABLE employees (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email      TEXT        NOT NULL UNIQUE,
  name       TEXT,
  department TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Tickets ──────────────────────────────────────────────────
CREATE TABLE tickets (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  public_ref       TEXT        NOT NULL UNIQUE,  -- e.g. TKT-0001
  subject          TEXT        NOT NULL,
  status           TEXT        NOT NULL DEFAULT 'open'
                               CHECK (status IN ('open','pending','resolved','closed')),
  priority         TEXT        NOT NULL DEFAULT 'normal'
                               CHECK (priority IN ('low','normal','high','urgent')),
  requester_id     UUID        REFERENCES employees(id)  ON DELETE SET NULL,
  assignee_id      UUID        REFERENCES hr_users(id)   ON DELETE SET NULL,
  resolved_at      TIMESTAMPTZ,
  last_message_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tickets_status        ON tickets(status);
CREATE INDEX idx_tickets_assignee      ON tickets(assignee_id);
CREATE INDEX idx_tickets_requester     ON tickets(requester_id);
CREATE INDEX idx_tickets_last_message  ON tickets(last_message_at DESC);

-- Sequence for public_ref
CREATE SEQUENCE ticket_ref_seq START 1;

-- ── Messages ─────────────────────────────────────────────────
CREATE TABLE messages (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    UUID        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  direction    TEXT        NOT NULL CHECK (direction IN ('inbound','outbound','internal')),
  author_type  TEXT        NOT NULL CHECK (author_type IN ('employee','hr','system')),
  author_id    UUID,                   -- hr_users.id or employees.id depending on author_type
  body         TEXT        NOT NULL,
  message_id       TEXT        UNIQUE,     -- RFC 2822 Message-ID from email
  in_reply_to      TEXT,                   -- RFC 2822 In-Reply-To header
  email_references TEXT[],                 -- RFC 2822 References header
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_messages_ticket    ON messages(ticket_id, created_at);
CREATE INDEX idx_messages_message_id ON messages(message_id) WHERE message_id IS NOT NULL;

-- ── Ticket Events (audit log) ─────────────────────────────────
CREATE TABLE ticket_events (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   UUID        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id    UUID        REFERENCES hr_users(id) ON DELETE SET NULL,
  actor_type  TEXT        NOT NULL DEFAULT 'hr' CHECK (actor_type IN ('hr','system')),
  event_type  TEXT        NOT NULL,  -- e.g. 'created','assigned','status_changed','replied','resolved'
  payload     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ticket_events_ticket ON ticket_events(ticket_id, created_at);

-- ── Outbox (transactional email queue) ───────────────────────
CREATE TABLE outbox (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  payload         JSONB       NOT NULL,
  status          TEXT        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','sent','failed')),
  attempts        INT         NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  error           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_outbox_pending ON outbox(status, next_attempt_at)
  WHERE status = 'pending';
