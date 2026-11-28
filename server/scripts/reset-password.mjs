/**
 * Reset an HR user's password.
 *
 * Usage:
 *   NEW_PASSWORD='s3cr3t!' node scripts/reset-password.mjs user@example.com
 *
 * The new password is read from NEW_PASSWORD env var — NEVER pass it as a CLI
 * argument because that leaks into shell history and process listings.
 *
 * Effects:
 *   - Updates password_hash
 *   - Bumps token_version  (immediately invalidates all existing sessions)
 *   - Confirms is_active=true (prints a warning if user is inactive)
 */
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
import { readFileSync } from 'fs';

// Resolve .env from either server/.env or root ../../.env
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPaths = [
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../../.env'),
];
for (const p of envPaths) {
  try { readFileSync(p); } catch { continue; }
  const { config } = await import('dotenv');
  config({ path: p });
  break;
}

import bcrypt from 'bcryptjs';
import pg from 'pg';

const email = process.argv[2];
if (!email) {
  console.error('Usage: NEW_PASSWORD=<password> node scripts/reset-password.mjs <email>');
  process.exit(1);
}

const newPassword = process.env.NEW_PASSWORD;
if (!newPassword) {
  console.error('NEW_PASSWORD env var is required (do NOT pass password as a CLI arg — it leaks in shell history).');
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const hash = await bcrypt.hash(newPassword, 12);

  const { rows } = await pool.query(
    `UPDATE hr_users
     SET password_hash = $1,
         token_version = token_version + 1
     WHERE email = $2
     RETURNING id, email, is_active, token_version`,
    [hash, email]
  );

  if (rows.length === 0) {
    console.error(`No user found with email: ${email}`);
    await pool.end();
    process.exit(1);
  }

  const user = rows[0];
  const hashOk = await bcrypt.compare(newPassword, hash);

  console.log('Password reset:');
  console.log('  email:         ', user.email);
  console.log('  is_active:     ', user.is_active);
  console.log('  token_version: ', user.token_version);
  console.log('  bcrypt.compare:', hashOk);

  if (!user.is_active) {
    console.warn('  ⚠ WARNING: This user is currently INACTIVE — they cannot log in until reactivated.');
  }

  await pool.end();
}

main().catch((err) => {
  console.error('reset-password failed:', err.message);
  process.exit(1);
});
