-- ============================================================
-- 006_employee_master_data.sql — Master HR Employee fields & verification status
-- ============================================================

ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS company_mail_id        TEXT,
  ADD COLUMN IF NOT EXISTS personal_mail_id       TEXT,
  ADD COLUMN IF NOT EXISTS client_company         TEXT,
  ADD COLUMN IF NOT EXISTS responsible_hr_vp      TEXT,
  ADD COLUMN IF NOT EXISTS responsible_hr_vp_mail TEXT,
  ADD COLUMN IF NOT EXISTS date_of_joining        DATE,
  ADD COLUMN IF NOT EXISTS phone_number           TEXT,
  ADD COLUMN IF NOT EXISTS employee_id            TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS rm_name                TEXT,
  ADD COLUMN IF NOT EXISTS rm_mail                TEXT,
  ADD COLUMN IF NOT EXISTS is_verified            BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_employees_is_verified
  ON employees(is_verified);

CREATE INDEX IF NOT EXISTS idx_employees_company_mail
  ON employees(LOWER(company_mail_id))
  WHERE company_mail_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_employees_personal_mail
  ON employees(LOWER(personal_mail_id))
  WHERE personal_mail_id IS NOT NULL;
