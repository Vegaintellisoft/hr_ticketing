-- ============================================================
-- 007_ticket_suppress_email.sql — Suppress outbound emails on manual/test tickets
-- ============================================================

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS suppress_email BOOLEAN NOT NULL DEFAULT false;
