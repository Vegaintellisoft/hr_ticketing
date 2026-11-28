/**
 * Usage: node scripts/migrate-create.js <migration_name>
 * Creates a new numbered .sql file in migrations/
 */
import { readdir, writeFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

const name = process.argv[2];
if (!name) {
  console.error('Usage: node scripts/migrate-create.js <migration_name>');
  process.exit(1);
}

const files = await readdir(MIGRATIONS_DIR).catch(() => []);
const sqlFiles = files.filter((f) => f.endsWith('.sql')).sort();
const lastNum = sqlFiles.length > 0
  ? parseInt(sqlFiles.at(-1).split('_')[0], 10)
  : 0;
const nextNum = String(lastNum + 1).padStart(3, '0');
const filename = `${nextNum}_${name.replace(/\s+/g, '_')}.sql`;
const filepath = join(MIGRATIONS_DIR, filename);

await writeFile(filepath, `-- Migration: ${filename}\n`);
console.log(`Created: migrations/${filename}`);
