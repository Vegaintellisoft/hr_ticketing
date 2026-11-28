import '../src/env.js';
import { readdir, readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function migrate() {
  const client = await pool.connect();
  try {
    // Create tracking table if missing
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        filename    TEXT PRIMARY KEY,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    // Find already-applied migrations
    const { rows: applied } = await client.query('SELECT filename FROM _migrations');
    const appliedSet = new Set(applied.map((r) => r.filename));

    // Read all .sql files sorted
    let files;
    try {
      files = (await readdir(MIGRATIONS_DIR))
        .filter((f) => f.endsWith('.sql'))
        .sort();
    } catch {
      console.log('No migrations directory found — nothing to apply.');
      return;
    }

    const pending = files.filter((f) => !appliedSet.has(f));
    if (pending.length === 0) {
      console.log('All migrations already applied — no-op.');
      return;
    }

    for (const filename of pending) {
      const filepath = join(MIGRATIONS_DIR, filename);
      const sql = await readFile(filepath, 'utf8');
      console.log(`Applying migration: ${filename}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _migrations(filename) VALUES($1)', [filename]);
        await client.query('COMMIT');
        console.log(`  ✓ ${filename}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`  ✗ ${filename}: ${err.message}`);
        throw err;
      }
    }

    console.log('Migrations complete.');
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
