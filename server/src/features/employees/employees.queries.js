import { query } from '../../db.js';

const EMPLOYEE_COLUMNS = `
  id, email, name, department,
  company_mail_id, personal_mail_id, client_company,
  responsible_hr_vp, responsible_hr_vp_mail,
  date_of_joining, phone_number, employee_id,
  rm_name, rm_mail, is_verified,
  created_at, updated_at
`;

/**
 * Map an employee DB row to camelCase JS object.
 */
export function mapEmployee(row) {
  if (!row) return null;
  let dateOfJoining = null;
  if (row.date_of_joining) {
    if (row.date_of_joining instanceof Date) {
      const y = row.date_of_joining.getFullYear();
      const m = String(row.date_of_joining.getMonth() + 1).padStart(2, '0');
      const d = String(row.date_of_joining.getDate()).padStart(2, '0');
      dateOfJoining = `${y}-${m}-${d}`;
    } else {
      dateOfJoining = String(row.date_of_joining).slice(0, 10);
    }
  }
  return {
    id:                  row.id,
    email:               row.email,
    name:                row.name ?? null,
    department:          row.department ?? null,
    companyMailId:       row.company_mail_id ?? null,
    personalMailId:      row.personal_mail_id ?? null,
    clientCompany:       row.client_company ?? null,
    responsibleHrVp:     row.responsible_hr_vp ?? null,
    responsibleHrVpMail: row.responsible_hr_vp_mail ?? null,
    dateOfJoining,
    phoneNumber:         row.phone_number ?? null,
    employeeId:          row.employee_id ?? null,
    rmName:              row.rm_name ?? null,
    rmMail:              row.rm_mail ?? null,
    isVerified:          Boolean(row.is_verified),
    ticketCount:         row.ticket_count !== undefined ? Number(row.ticket_count) : undefined,
    createdAt:           row.created_at,
    updatedAt:           row.updated_at,
  };
}

/**
 * List employees with optional status ('verified' | 'unknown') and search query.
 * Includes ticket_count per employee.
 * @param {{ q?: string, status?: 'verified'|'unknown' }} filters
 */
export async function listEmployees({ q, status } = {}, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const params = [];
  const conditions = [];

  if (status === 'verified') {
    conditions.push('e.is_verified = true');
  } else if (status === 'unknown') {
    conditions.push('e.is_verified = false');
  }

  if (q && q.trim()) {
    params.push(`%${q.trim()}%`);
    const p = `$${params.length}`;
    conditions.push(
      `(e.name ILIKE ${p} OR e.email ILIKE ${p} OR e.company_mail_id ILIKE ${p} OR e.personal_mail_id ILIKE ${p} OR e.employee_id ILIKE ${p} OR e.client_company ILIKE ${p})`
    );
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT e.id, e.email, e.name, e.department,
           e.company_mail_id, e.personal_mail_id, e.client_company,
           e.responsible_hr_vp, e.responsible_hr_vp_mail,
           e.date_of_joining, e.phone_number, e.employee_id,
           e.rm_name, e.rm_mail, e.is_verified,
           e.created_at, e.updated_at,
           COUNT(t.id) AS ticket_count
    FROM employees e
    LEFT JOIN tickets t ON t.requester_id = e.id
    ${where}
    GROUP BY e.id
    ORDER BY e.name ASC NULLS LAST, e.email ASC
  `;

  const { rows } = await runner(sql, params);
  return rows.map(mapEmployee);
}

/**
 * Find tickets for an employee (scoped to actor's permissions).
 */
export async function findTicketsByEmployeeId(employeeId, actor = null, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const params = [employeeId];
  let scopeSql = '';
  if (actor && !actor.permissions?.has('ticket.read.all')) {
    params.push(actor.id);
    const idParam = `$${params.length}`;
    const actorEmail = (actor.email || '').trim().toLowerCase();
    if (actorEmail) {
      params.push(actorEmail);
      const emailParam = `$${params.length}`;
      scopeSql = `AND (t.assignee_id = ${idParam} OR LOWER(TRIM(e.responsible_hr_vp_mail)) = ${emailParam})`;
    } else {
      scopeSql = `AND t.assignee_id = ${idParam}`;
    }
  }
  const { rows } = await runner(
    `SELECT t.id, t.public_ref, t.subject, t.status, t.priority, t.created_at, t.resolved_at,
            u.name AS assignee_name
     FROM tickets t
     LEFT JOIN employees e ON e.id = t.requester_id
     LEFT JOIN hr_users u ON u.id = t.assignee_id
     WHERE t.requester_id = $1 ${scopeSql}
     ORDER BY t.created_at DESC`,
    params
  );
  return rows.map((r) => ({
    id:           r.id,
    publicRef:    r.public_ref,
    subject:      r.subject,
    status:       r.status,
    priority:     r.priority,
    assigneeName: r.assignee_name ?? null,
    createdAt:    r.created_at,
    resolvedAt:   r.resolved_at ?? null,
  }));
}

/**
 * Find employee by ID.
 */
export async function findEmployeeById(id, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT ${EMPLOYEE_COLUMNS}
     FROM employees
     WHERE id = $1`,
    [id]
  );
  return mapEmployee(rows[0]);
}

/**
 * Find employee by primary email (case-insensitive).
 */
export async function findEmployeeByEmail(email, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT ${EMPLOYEE_COLUMNS}
     FROM employees
     WHERE LOWER(email) = LOWER($1)
     LIMIT 1`,
    [email]
  );
  return mapEmployee(rows[0]);
}

/**
 * Insert a new employee manually (verified by default).
 */
export async function insertEmployee(data, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const {
    email,
    name,
    department = null,
    companyMailId = null,
    personalMailId = null,
    clientCompany = null,
    responsibleHrVp = null,
    responsibleHrVpMail = null,
    dateOfJoining = null,
    phoneNumber = null,
    employeeId = null,
    rmName = null,
    rmMail = null,
    isVerified = true,
  } = data;

  const { rows } = await runner(
    `INSERT INTO employees (
       email, name, department,
       company_mail_id, personal_mail_id, client_company,
       responsible_hr_vp, responsible_hr_vp_mail,
       date_of_joining, phone_number, employee_id,
       rm_name, rm_mail, is_verified,
       created_at, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now(), now())
     RETURNING ${EMPLOYEE_COLUMNS}`,
    [
      email,
      name,
      department,
      companyMailId,
      personalMailId,
      clientCompany,
      responsibleHrVp,
      responsibleHrVpMail,
      dateOfJoining,
      phoneNumber,
      employeeId,
      rmName,
      rmMail,
      isVerified,
    ]
  );
  return mapEmployee(rows[0]);
}

const UPDATE_FIELD_MAP = {
  email:               'email',
  name:                'name',
  department:          'department',
  companyMailId:       'company_mail_id',
  personalMailId:      'personal_mail_id',
  clientCompany:       'client_company',
  responsibleHrVp:     'responsible_hr_vp',
  responsibleHrVpMail: 'responsible_hr_vp_mail',
  dateOfJoining:       'date_of_joining',
  phoneNumber:         'phone_number',
  employeeId:          'employee_id',
  rmName:              'rm_name',
  rmMail:              'rm_mail',
  isVerified:          'is_verified',
};

/**
 * Update an employee by ID.
 */
export async function updateEmployee(id, updates = {}, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const sets = [];
  const params = [id];

  for (const [jsKey, col] of Object.entries(UPDATE_FIELD_MAP)) {
    if (updates[jsKey] !== undefined) {
      params.push(updates[jsKey]);
      sets.push(`${col} = $${params.length}`);
    }
  }

  sets.push('updated_at = now()');

  const sql = `
    UPDATE employees
    SET ${sets.join(', ')}
    WHERE id = $1
    RETURNING ${EMPLOYEE_COLUMNS}
  `;

  const { rows } = await runner(sql, params);
  return mapEmployee(rows[0]);
}

/**
 * If an unknown employee previously emailed from personalMailId and now gets imported
 * with companyMailId as primary email, upgrade that existing row's primary email so tickets stay linked.
 */
export async function upgradeUnknownPersonalEmail(client, { primaryEmail, personalMailId }) {
  if (!personalMailId || personalMailId === primaryEmail) return;
  await client.query(
    `UPDATE employees
     SET email = $1, updated_at = now()
     WHERE LOWER(email) = LOWER($2)
       AND is_verified = false
       AND NOT EXISTS (SELECT 1 FROM employees WHERE LOWER(email) = LOWER($1))`,
    [primaryEmail, personalMailId]
  );
}

/**
 * Upsert an imported verified employee row inside a transaction.
 */
export async function upsertImportedEmployee(client, data) {
  const {
    email,
    name = null,
    department = null,
    companyMailId = null,
    personalMailId = null,
    clientCompany = null,
    responsibleHrVp = null,
    responsibleHrVpMail = null,
    dateOfJoining = null,
    phoneNumber = null,
    employeeId = null,
    rmName = null,
    rmMail = null,
  } = data;

  const { rows } = await client.query(
    `INSERT INTO employees (
       email, name, department,
       company_mail_id, personal_mail_id, client_company,
       responsible_hr_vp, responsible_hr_vp_mail,
       date_of_joining, phone_number, employee_id,
       rm_name, rm_mail, is_verified,
       created_at, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, true, now(), now())
     ON CONFLICT (email) DO UPDATE SET
       name                   = COALESCE(NULLIF(EXCLUDED.name, ''), employees.name),
       department             = COALESCE(NULLIF(EXCLUDED.department, ''), employees.department),
       company_mail_id        = COALESCE(NULLIF(EXCLUDED.company_mail_id, ''), employees.company_mail_id),
       personal_mail_id       = COALESCE(NULLIF(EXCLUDED.personal_mail_id, ''), employees.personal_mail_id),
       client_company         = COALESCE(NULLIF(EXCLUDED.client_company, ''), employees.client_company),
       responsible_hr_vp      = COALESCE(NULLIF(EXCLUDED.responsible_hr_vp, ''), employees.responsible_hr_vp),
       responsible_hr_vp_mail = COALESCE(NULLIF(EXCLUDED.responsible_hr_vp_mail, ''), employees.responsible_hr_vp_mail),
       date_of_joining        = COALESCE(EXCLUDED.date_of_joining, employees.date_of_joining),
       phone_number           = COALESCE(NULLIF(EXCLUDED.phone_number, ''), employees.phone_number),
       employee_id            = COALESCE(NULLIF(EXCLUDED.employee_id, ''), employees.employee_id),
       rm_name                = COALESCE(NULLIF(EXCLUDED.rm_name, ''), employees.rm_name),
       rm_mail                = COALESCE(NULLIF(EXCLUDED.rm_mail, ''), employees.rm_mail),
       is_verified            = true,
       updated_at             = now()
     RETURNING ${EMPLOYEE_COLUMNS}`,
    [
      email,
      name,
      department,
      companyMailId,
      personalMailId,
      clientCompany,
      responsibleHrVp,
      responsibleHrVpMail,
      dateOfJoining,
      phoneNumber,
      employeeId,
      rmName,
      rmMail,
    ]
  );
  return mapEmployee(rows[0]);
}
