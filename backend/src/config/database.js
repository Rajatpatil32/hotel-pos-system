/**
 * Supabase-compatible database layer
 * Uses pg Pool with Supabase's direct Postgres connection URL.
 * Set DATABASE_URL in .env for Supabase, or individual DB_* vars for local Postgres.
 */
const { Pool } = require('pg');
const { logger } = require('../utils/logger');

const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        // Supabase uses self-signed certs — default false, opt-in to strict via env
        ssl: { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true' },
        min: parseInt(process.env.DB_POOL_MIN || '2'),
        max: parseInt(process.env.DB_POOL_MAX || '10'),
        idleTimeoutMillis:       30000,
        connectionTimeoutMillis: 5000,
        statement_timeout:       30000,
      }
    : {
        host:     process.env.DB_HOST     || 'localhost',
        port:     parseInt(process.env.DB_PORT || '5432'),
        database: process.env.DB_NAME     || 'hotel_pos',
        user:     process.env.DB_USER     || 'postgres',
        password: process.env.DB_PASSWORD || '',
        ssl:      process.env.DB_SSL === 'true'
          ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
          : false,
        min:      parseInt(process.env.DB_POOL_MIN || '2'),
        max:      parseInt(process.env.DB_POOL_MAX || '10'),
        idleTimeoutMillis:       30000,
        connectionTimeoutMillis: 5000,
        statement_timeout:       30000,
      }
);

pool.on('error', (err) => logger.error('DB pool error:', err));

/** Execute a parameterised query (prevents SQL injection). */
async function query(text, params = []) {
  const start = Date.now();
  try {
    const res = await pool.query(text, params);
    if (process.env.LOG_LEVEL === 'debug') {
      logger.debug(`query [${Date.now() - start}ms] ${text.slice(0, 60)}`);
    }
    return res;
  } catch (err) {
    logger.error(`DB error: ${err.message}\nSQL: ${text}`);
    throw err;
  }
}

/** Get a raw client for transactions. Always release() in finally. */
async function getClient() {
  return pool.connect();
}

/**
 * Run a set of queries in a transaction.
 * Auto-commits on success, rolls back on error.
 */
async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (rollbackErr) {
      logger.error('ROLLBACK failed:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

async function testConnection() {
  const res = await query('SELECT NOW() AS now, version() AS version');
  const isSupabase = !!process.env.DATABASE_URL;
  logger.info(`✅ DB connected (${isSupabase ? 'Supabase' : 'Local Postgres'}) — ${res.rows[0].now}`);
}

module.exports = { query, getClient, withTransaction, testConnection, pool };
