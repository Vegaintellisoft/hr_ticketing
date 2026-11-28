-- ============================================================
-- 004_fix_rbac.sql — Align RBAC counts & scope permissions
-- admin = all (13), agent = 9 (no read.all / assign.other), viewer = 3 (read-only)
-- ============================================================

INSERT INTO permissions (key, description) VALUES
  ('ticket.priority.change', 'Change ticket priority'),
  ('ticket.events.read',     'View ticket audit trail events')
ON CONFLICT (key) DO NOTHING;

-- Ensure admin has all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;

-- Reset agent permissions to exact 9 (scoped: no ticket.read.all, no assign.other)
DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE name = 'agent');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'ticket.read.own',
  'ticket.create',
  'ticket.status.change',
  'ticket.priority.change',
  'ticket.resolve',
  'assign.self',
  'ticket.reply',
  'note.internal',
  'ticket.events.read'
)
WHERE r.name = 'agent'
ON CONFLICT DO NOTHING;

-- Reset viewer permissions to exact 3 (read-only)
DELETE FROM role_permissions
WHERE role_id = (SELECT id FROM roles WHERE name = 'viewer');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'ticket.read.all',
  'ticket.read.own',
  'ticket.events.read'
)
WHERE r.name = 'viewer'
ON CONFLICT DO NOTHING;
