import { query } from '../../db.js';

/**
 * Find an HR user by email (returns password_hash + token_version).
 * @param {string} email
 */
export async function findHrUserByEmail(email) {
  const { rows } = await query(
    `SELECT id, email, name, password_hash, token_version, is_active
     FROM hr_users
     WHERE email = $1`,
    [email]
  );
  return rows[0] || null;
}

/**
 * Load all permission keys and role names for a user.
 * @param {string} userId
 */
export async function getPermissionsForUser(userId) {
  const { rows } = await query(
    `SELECT DISTINCT p.key, r.name AS role_name
     FROM user_roles ur
     JOIN roles r         ON r.id = ur.role_id
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p   ON p.id = rp.permission_id
     WHERE ur.user_id = $1`,
    [userId]
  );
  const permissions = rows.map((r) => r.key);
  const roles       = [...new Set(rows.map((r) => r.role_name))];
  return { permissions, roles };
}

/**
 * Increment token_version to revoke all existing JWTs.
 * @param {string} userId
 */
export async function incrementTokenVersion(userId) {
  await query(
    'UPDATE hr_users SET token_version = token_version + 1 WHERE id = $1',
    [userId]
  );
}

/**
 * Get user by id (for auth middleware re-validation).
 * @param {string} userId
 */
export async function findHrUserById(userId) {
  const { rows } = await query(
    'SELECT id, email, name, token_version, is_active FROM hr_users WHERE id = $1',
    [userId]
  );
  return rows[0] || null;
}
