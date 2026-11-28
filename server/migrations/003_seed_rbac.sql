-- ============================================================
-- 003_seed_rbac.sql — Seed roles, permissions, role↔permission
-- ============================================================

-- ── Roles ────────────────────────────────────────────────────
INSERT INTO roles (name) VALUES
  ('admin'),
  ('agent'),
  ('viewer')
ON CONFLICT (name) DO NOTHING;

-- ── Permissions (full list) ───────────────────────────────────
INSERT INTO permissions (key, description) VALUES
  -- Ticket reading
  ('ticket.read.all',      'Read all tickets regardless of assignee'),
  ('ticket.read.own',      'Read tickets assigned to self or unassigned'),
  -- Ticket writing
  ('ticket.create',        'Create a new ticket (inbound webhook creates for employees)'),
  ('ticket.status.change', 'Change ticket status (open/pending/closed)'),
  ('ticket.resolve',       'Resolve a ticket'),
  -- Assignment
  ('assign.self',          'Assign a ticket to oneself'),
  ('assign.other',         'Assign a ticket to another HR user'),
  -- Messaging
  ('ticket.reply',         'Post an outbound reply to a ticket'),
  ('note.internal',        'Post an internal note (not sent to requester)'),
  -- Users
  ('user.manage',          'Create, deactivate, and change roles of HR users'),
  -- Admin
  ('outbox.view',          'View failed outbox entries')
ON CONFLICT (key) DO NOTHING;

-- ── Role → Permission mappings ────────────────────────────────

-- admin: all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;

-- agent: 9 permissions (no user.manage, no outbox.view)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'ticket.read.own',
  'ticket.create',
  'ticket.status.change',
  'ticket.resolve',
  'assign.self',
  'ticket.reply',
  'note.internal',
  'assign.other',
  'ticket.read.all'
)
WHERE r.name = 'agent'
ON CONFLICT DO NOTHING;

-- viewer: 3 permissions (read-only)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'ticket.read.all',
  'ticket.read.own',
  'note.internal'
)
WHERE r.name = 'viewer'
ON CONFLICT DO NOTHING;
