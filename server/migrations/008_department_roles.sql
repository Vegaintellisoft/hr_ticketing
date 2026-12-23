-- ============================================================
-- 008_department_roles.sql — Replace agent/viewer with hr, finance, business_management
-- Only Admin can assign tickets to others; department roles operate on assigned tickets.
-- ============================================================

-- 1. Seed new department roles
INSERT INTO roles (name) VALUES
  ('admin'),
  ('hr'),
  ('finance'),
  ('business_management')
ON CONFLICT (name) DO NOTHING;

-- 2. Migrate any existing users on legacy 'agent' or 'viewer' roles to 'hr'
INSERT INTO user_roles (user_id, role_id)
SELECT DISTINCT ur.user_id, target.id
FROM user_roles ur
JOIN roles legacy ON legacy.id = ur.role_id
JOIN roles target ON target.name = 'hr'
WHERE legacy.name IN ('agent', 'viewer')
  AND NOT EXISTS (
    SELECT 1
    FROM user_roles existing
    JOIN roles er ON er.id = existing.role_id
    WHERE existing.user_id = ur.user_id
      AND er.name IN ('admin', 'hr', 'finance', 'business_management')
  )
ON CONFLICT DO NOTHING;

DELETE FROM user_roles
WHERE role_id IN (SELECT id FROM roles WHERE name IN ('agent', 'viewer'));

-- 3. Remove legacy roles
DELETE FROM roles WHERE name IN ('agent', 'viewer');

-- 4. Ensure admin retains all permissions (including assign.other, ticket.read.all, user.manage)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r, permissions p
WHERE r.name = 'admin'
ON CONFLICT DO NOTHING;

-- 5. Assign scoped operational permissions to hr, finance, and business_management
--    (No assign.self / assign.other / ticket.read.all / user.manage / outbox.view)
DELETE FROM role_permissions
WHERE role_id IN (SELECT id FROM roles WHERE name IN ('hr', 'finance', 'business_management'));

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'ticket.read.own',
  'ticket.create',
  'ticket.status.change',
  'ticket.priority.change',
  'ticket.resolve',
  'ticket.reply',
  'note.internal',
  'ticket.events.read'
)
WHERE r.name IN ('hr', 'finance', 'business_management')
ON CONFLICT DO NOTHING;
