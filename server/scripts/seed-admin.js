/**
 * Seed the admin user from env vars.
 * Idempotent — safe to run multiple times.
 *
 * Usage:  node scripts/seed-admin.js
 * Env:    ADMIN_EMAIL, ADMIN_PASSWORD (from .env)
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const email    = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.error('ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env');
    process.exit(1);
  }

  const client = await pool.connect();
  try {
    // Check if already exists
    const { rows } = await client.query(
      'SELECT id FROM hr_users WHERE email = $1',
      [email]
    );

    if (rows.length > 0) {
      console.log(`Admin user already exists: ${email}`);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    // Insert user + assign admin role in a transaction
    await client.query('BEGIN');

    const { rows: [user] } = await client.query(
      `INSERT INTO hr_users (email, name, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [email, 'Admin', passwordHash]
    );

    const { rows: [role] } = await client.query(
      'SELECT id FROM roles WHERE name = $1',
      ['admin']
    );

    if (!role) {
      throw new Error('Admin role not found — run migrations first (003_seed_rbac.sql)');
    }

    await client.query(
      'INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)',
      [user.id, role.id]
    );

    await client.query('COMMIT');
    console.log(`Admin user created: ${email}`);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Seed failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
