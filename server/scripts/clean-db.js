/**
 * Reset operational data (tickets, messages, attachments, ticket_events, outbox, employees)
 * and remove all non-admin hr_users, leaving only admin users, roles, permissions, and migrations.
 *
 * Usage:  npm run db:clean   (inside server/)
 */
import '../src/env.js';
import pg from 'pg';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Safety guard: ensure at least one admin user exists before pruning non-admins
    const { rows: admins } = await client.query(`
      SELECT DISTINCT u.id, u.email, u.name
      FROM hr_users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      WHERE r.name = 'admin'
    `);
    if (admins.length === 0) {
      throw new Error('No admin user found in hr_users. Run "npm run seed:admin" first.');
    }

    await client.query(`
      TRUNCATE TABLE
        attachments,
        ticket_events,
        messages,
        tickets,
        outbox,
        employees
      RESTART IDENTITY CASCADE
    `);

    await client.query(`ALTER SEQUENCE ticket_ref_seq RESTART WITH 1`);

    const deletedUsers = await client.query(`
      DELETE FROM hr_users u
      WHERE NOT EXISTS (
        SELECT 1
        FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = u.id AND r.name = 'admin'
      )
      RETURNING email
    `);

    await client.query('COMMIT');

    const { rows: remaining } = await client.query(`
      SELECT u.email, u.name, u.is_active, array_agg(r.name) AS roles
      FROM hr_users u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      GROUP BY u.id
      ORDER BY u.created_at
    `);

    console.log('Database cleaned successfully.');
    console.log(`Removed non-admin users: ${deletedUsers.rowCount}`);
    console.log('Remaining admin users:');
    for (const u of remaining) {
      console.log(`  - ${u.email} (${u.name}, active=${u.is_active}, roles=${u.roles.join(',')})`);
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Database cleanup failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
