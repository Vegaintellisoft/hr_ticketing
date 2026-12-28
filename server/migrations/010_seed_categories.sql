-- ============================================================
-- 010_seed_categories.sql — Seed standard HR Categories & Incident Types (Subcategories)
-- Idempotent: safe to run on existing databases (ON CONFLICT DO NOTHING).
-- ============================================================

-- 1. Insert Categories
INSERT INTO ticket_categories (name) VALUES
  ('Attendance'),
  ('Timesheet'),
  ('Payroll'),
  ('Client Escalation'),
  ('Deployment'),
  ('HR Operations'),
  ('IT Support'),
  ('Compliance'),
  ('Health & Safety'),
  ('Employee Relations'),
  ('Separation'),
  ('Recruitment Backfill')
ON CONFLICT (LOWER(name)) DO NOTHING;

-- 2. Insert Subcategories (Incident Types)
INSERT INTO ticket_subcategories (category_id, name)
SELECT c.id, v.sub_name
FROM (VALUES
  ('Attendance',           'Absent'),
  ('Attendance',           'Late Login'),
  ('Attendance',           'No Show at Client Site'),

  ('Timesheet',            'Timesheet not submitted'),
  ('Timesheet',            'rejected'),
  ('Timesheet',            'delayed approval'),

  ('Payroll',              'Salary discrepancy'),
  ('Payroll',              'overtime issue'),
  ('Payroll',              'deduction dispute'),

  ('Client Escalation',    'Performance issue'),
  ('Client Escalation',    'behavioral complaint'),
  ('Client Escalation',    'communication issue'),

  ('Deployment',           'Joining delay'),
  ('Deployment',           'onboarding issue'),
  ('Deployment',           'access card not received'),

  ('HR Operations',        'Leave dispute'),
  ('HR Operations',        'policy clarification'),
  ('HR Operations',        'HR support'),

  ('IT Support',           'Laptop issue'),
  ('IT Support',           'VPN issue'),
  ('IT Support',           'email issue'),
  ('IT Support',           'system access'),

  ('Compliance',           'Background verification discrepancy'),
  ('Compliance',           'document expiry'),

  ('Health & Safety',      'Medical emergency'),
  ('Health & Safety',      'workplace accident'),

  ('Employee Relations',   'Harassment complaint'),
  ('Employee Relations',   'grievance'),
  ('Employee Relations',   'manager issue'),

  ('Separation',           'Resignation issue'),
  ('Separation',           'final settlement issue'),

  ('Recruitment Backfill', 'Replacement request from client')
) AS v(cat_name, sub_name)
JOIN ticket_categories c ON LOWER(c.name) = LOWER(v.cat_name)
ON CONFLICT (category_id, LOWER(name)) DO NOTHING;
