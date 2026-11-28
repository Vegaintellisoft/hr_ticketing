import { query } from '../../db.js';

/**
 * Map an employee DB row to camelCase JS object.
 */
export function mapEmployee(row) {
  if (!row) return null;
  return {
    id:          row.id,
    email:       row.email,
    name:        row.name ?? null,
    department:  row.department ?? null,
    ticketCount: row.ticket_count !== undefined ? Number(row.ticket_count) : undefined,
    createdAt:   row.created_at,
    updatedAt:   row.updated_at,
  };
}

/**
 * List employees with optional search on name or email.
 * Includes ticket_count per employee.
 * @param {{ q?: string }} filters
 */
export async function listEmployees({ q } = {}, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const params = [];
  const conditions = [];

  if (q && q.trim()) {
    params.push(`%${q.trim()}%`);
    conditions.push(`(e.name ILIKE $${params.length} OR e.email ILIKE $${params.length})`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT e.id, e.email, e.name, e.department, e.created_at, e.updated_at,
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
 * Find all tickets for an employee (for profile page).
 * @param {string} employeeId
 */
export async function findTicketsByEmployeeId(employeeId, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT t.id, t.public_ref, t.subject, t.status, t.priority, t.created_at, t.resolved_at,
            u.name AS assignee_name
     FROM tickets t
     LEFT JOIN hr_users u ON u.id = t.assignee_id
     WHERE t.requester_id = $1
     ORDER BY t.created_at DESC`,
    [employeeId]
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
 * @param {string} id
 */
export async function findEmployeeById(id, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT id, email, name, department, created_at, updated_at
     FROM employees
     WHERE id = $1`,
    [id]
  );
  return mapEmployee(rows[0]);
}

/**
 * Find employee by email.
 * @param {string} email
 */
export async function findEmployeeByEmail(email, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT id, email, name, department, created_at, updated_at
     FROM employees
     WHERE email = $1`,
    [email]
  );
  return mapEmployee(rows[0]);
}

/**
 * Insert a new employee.
 * @param {{ email: string, name: string, department?: string }} employee
 */
export async function insertEmployee({ email, name, department = null }, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `INSERT INTO employees (email, name, department, created_at, updated_at)
     VALUES ($1, $2, $3, now(), now())
     RETURNING id, email, name, department, created_at, updated_at`,
    [email, name, department]
  );
  return mapEmployee(rows[0]);
}

/**
 * Update an employee by ID.
 * @param {string} id
 * @param {{ email?: string, name?: string, department?: string }} updates
 */
export async function updateEmployee(id, updates = {}, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const sets = [];
  const params = [id];

  if (updates.email !== undefined) {
    params.push(updates.email);
    sets.push(`email = $${params.length}`);
  }
  if (updates.name !== undefined) {
    params.push(updates.name);
    sets.push(`name = $${params.length}`);
  }
  if (updates.department !== undefined) {
    params.push(updates.department);
    sets.push(`department = $${params.length}`);
  }

  sets.push(`updated_at = now()`);

  const sql = `
    UPDATE employees
    SET ${sets.join(', ')}
    WHERE id = $1
    RETURNING id, email, name, department, created_at, updated_at
  `;

  const { rows } = await runner(sql, params);
  return mapEmployee(rows[0]);
}
