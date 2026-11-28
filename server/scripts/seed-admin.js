/**
 * Seed (or authoritatively refresh) the admin user from env vars.
 * Idempotent — safe to run multiple times.
 *
 * On conflict (email already exists): updates password_hash + is_active=true
 * + bumps token_version (invalidates any existing sessions with old hash).
 *
 * Usage:  node scripts/seed-admin.js
 * Env:    ADMIN_EMAIL, ADMIN_PASSWORD (from .env — NEVER pass password as CLI arg)
 */
import '../src/env.js';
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

  const passwordHash = await bcrypt.hash(password, 12);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Authoritative upsert: always write the hash + mark active + bump token_version
    const { rows: [user] } = await client.query(
      `INSERT INTO hr_users (email, name, password_hash, is_active)
       VALUES ($1, 'Admin', $2, true)
       ON CONFLICT (email) DO UPDATE
         SET password_hash  = EXCLUDED.password_hash,
             is_active      = true,
             token_version  = hr_users.token_version + 1
       RETURNING id, email, is_active, token_version`,
      [email, passwordHash]
    );

    // Upsert admin role assignment
    const { rows: [role] } = await client.query(
      'SELECT id FROM roles WHERE name = $1',
      ['admin']
    );
    if (!role) {
      throw new Error('Admin role not found — run migrations first (003_seed_rbac.sql)');
    }

    await client.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [user.id, role.id]
    );

    await client.query('COMMIT');

    // Verify the hash round-trips correctly
    const hashOk = await bcrypt.compare(password, passwordHash);

    console.log('Admin seeded successfully:');
    console.log('  email:         ', user.email);
    console.log('  is_active:     ', user.is_active);
    console.log('  token_version: ', user.token_version);
    console.log('  bcrypt.compare:', hashOk);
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
