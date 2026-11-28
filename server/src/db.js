import pg from 'pg';
import logger from './logger.js';

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  logger.error({ err }, 'Unexpected error on idle DB client');
});

/**
 * Run a parameterized query against the pool.
 * @param {string} sql
 * @param {any[]} [params]
 */
export async function query(sql, params = []) {
  const start = Date.now();
  const res = await pool.query(sql, params);
  logger.debug({ sql, duration: Date.now() - start, rows: res.rowCount }, 'db query');
  return res;
}

/**
 * Run a function inside a transaction.
 * Rolls back automatically on any thrown error.
 * @param {(client: pg.PoolClient) => Promise<any>} fn
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export default pool;
