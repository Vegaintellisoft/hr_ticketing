import { query } from '../../db.js';

export function mapHrUser(row) {
  if (!row) return null;
  return {
    id:        row.id,
    email:     row.email,
    name:      row.name,
    isActive:  row.is_active,
    roles:     row.roles || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * List all HR users with their assigned roles.
 */
export async function listHrUsers() {
  const { rows } = await query(
    `SELECT
       u.id, u.email, u.name, u.is_active, u.created_at, u.updated_at,
       COALESCE(array_agg(r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
     FROM hr_users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r       ON r.id = ur.role_id
     GROUP BY u.id
     ORDER BY u.created_at ASC`
  );
  return rows.map(mapHrUser);
}

/**
 * Find a single HR user with roles by id.
 */
export async function findHrUserWithRolesById(client, id) {
  const { rows } = await client.query(
    `SELECT
       u.id, u.email, u.name, u.is_active, u.created_at, u.updated_at,
       COALESCE(array_agg(r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
     FROM hr_users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r       ON r.id = ur.role_id
     WHERE u.id = $1
     GROUP BY u.id`,
    [id]
  );
  return mapHrUser(rows[0]);
}

/**
 * Find role id by name.
 */
export async function findRoleByName(client, name) {
  const { rows } = await client.query(
    'SELECT id, name FROM roles WHERE name = $1',
    [name]
  );
  return rows[0] || null;
}

/**
 * Insert a new HR user.
 */
export async function insertHrUser(client, { email, name, passwordHash }) {
  const { rows: [user] } = await client.query(
    `INSERT INTO hr_users (email, name, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [email.toLowerCase(), name, passwordHash]
  );
  return user.id;
}

/**
 * Replace a user's roles with the specified roleId.
 */
export async function replaceUserRole(client, userId, roleId) {
  await client.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
  await client.query(
    'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)',
    [userId, roleId]
  );
}

/**
 * Update is_active (incrementing token_version when deactivated or changed to revoke active JWTs).
 */
export async function updateHrUserActive(client, userId, isActive) {
  const { rows } = await client.query(
    `UPDATE hr_users
     SET is_active = $2,
         token_version = CASE WHEN $2 = false THEN token_version + 1 ELSE token_version END,
         updated_at = now()
     WHERE id = $1
     RETURNING id`,
    [userId, isActive]
  );
  return rows[0] || null;
}

/**
 * Bump token_version when role changes so permissions refresh on next login.
 */
export async function bumpUserTokenVersion(client, userId) {
  await client.query(
    'UPDATE hr_users SET token_version = token_version + 1, updated_at = now() WHERE id = $1',
    [userId]
  );
}
