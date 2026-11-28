-- ============================================================
-- 002_rbac.sql — Roles, permissions, junction tables
-- ============================================================

-- ── Roles ────────────────────────────────────────────────────
CREATE TABLE roles (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Permissions ───────────────────────────────────────────────
CREATE TABLE permissions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key        TEXT NOT NULL UNIQUE,   -- e.g. 'ticket.read.all'
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Role ↔ Permission mapping ─────────────────────────────────
CREATE TABLE role_permissions (
  role_id       UUID NOT NULL REFERENCES roles(id)       ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- ── User ↔ Role mapping ───────────────────────────────────────
CREATE TABLE user_roles (
  user_id UUID NOT NULL REFERENCES hr_users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id)    ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE INDEX idx_user_roles_user ON user_roles(user_id);
