import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../db.js';

/**
 * Create a test HR user and assign them a role.
 * Returns the user record (without password).
 * @param {{ email: string, name: string, role: 'admin'|'hr'|'finance'|'business_management', password?: string }} opts
 */
export async function seedTestUser({ email, name, role, password = 'Test1234!' }) {
  return withTransaction(async (client) => {
    // Upsert user
    const hash = await bcrypt.hash(password, 4); // fast for tests
    const { rows: [user] } = await client.query(
      `INSERT INTO hr_users (email, name, password_hash)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
       RETURNING id, email, name, token_version`,
      [email, name, hash]
    );

    // Assign role
    const { rows: [roleRow] } = await client.query(
      'SELECT id FROM roles WHERE name = $1',
      [role]
    );
    if (!roleRow) throw new Error(`Role '${role}' not found — run migrations.`);

    await client.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [user.id, roleRow.id]
    );

    return { ...user, role, password };
  });
}

/**
 * Delete test users by email (cleanup).
 */
export async function cleanupTestUsers(emails) {
  await query(
    `DELETE FROM hr_users WHERE email = ANY($1::text[])`,
    [emails]
  );
}
