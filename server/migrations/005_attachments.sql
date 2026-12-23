-- ============================================================
-- 005_attachments.sql — Email attachments metadata & content
-- ============================================================

CREATE TABLE attachments (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    UUID        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  message_id   UUID        NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  filename     TEXT        NOT NULL,
  content_type TEXT        NOT NULL DEFAULT 'application/octet-stream',
  size_bytes   INT         NOT NULL DEFAULT 0,
  is_inline    BOOLEAN     NOT NULL DEFAULT false,
  content      BYTEA       NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_attachments_ticket  ON attachments(ticket_id);
CREATE INDEX idx_attachments_message ON attachments(message_id);
