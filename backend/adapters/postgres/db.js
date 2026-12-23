const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidId = (value) => typeof value === 'string' && UUID_REGEX.test(value);

let pool = null;

const getPool = () => {
  if (!pool) {
    throw new Error('[PostgreSQL] Pool is not initialized. Call db.connect() first.');
  }
  return pool;
};

const query = (text, params) => getPool().query(text, params);

const db = {
  connect: async () => {
    try {
      if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL environment variable is required when DB_DRIVER=postgres');
      }

      pool = new Pool({ connectionString: process.env.DATABASE_URL });
      pool.on('error', (err) => {
        console.error('[PostgreSQL] Pool error:', err.message);
      });

      await pool.query('SELECT 1');

      const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      await pool.query(schemaSql);

      console.log('[PostgreSQL] ✓ Connected and schema verified.');
    } catch (err) {
      console.error('[PostgreSQL] ✗ Initial connection failed:', err.message);
      process.exit(1);
    }
  },

  disconnect: async () => {
    if (pool) {
      await pool.end();
      pool = null;
    }
  },

  healthCheck: async () => {
    if (!pool) return 'disconnected';
    try {
      await pool.query('SELECT 1');
      return 'connected';
    } catch {
      return 'disconnected';
    }
  },
};

module.exports = { db, isValidId, query };
