-- ============================================================
-- 009_categories.sql — Ticket Categories & Subcategories Master
-- ============================================================

CREATE TABLE IF NOT EXISTS ticket_categories (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT        NOT NULL,
  description TEXT,
  is_active   BOOLEAN     NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_categories_name_unique
  ON ticket_categories (LOWER(name));

CREATE TABLE IF NOT EXISTS ticket_subcategories (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID        NOT NULL REFERENCES ticket_categories(id) ON DELETE CASCADE,
  name        TEXT        NOT NULL,
  description TEXT,
  is_active   BOOLEAN     NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ticket_subcategories_name_unique
  ON ticket_subcategories (category_id, LOWER(name));

CREATE INDEX IF NOT EXISTS idx_ticket_subcategories_category
  ON ticket_subcategories (category_id);

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS category_id    UUID REFERENCES ticket_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subcategory_id UUID REFERENCES ticket_subcategories(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_category
  ON tickets (category_id);

CREATE INDEX IF NOT EXISTS idx_tickets_subcategory
  ON tickets (subcategory_id);
