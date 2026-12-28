const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

async function runPostgresMigration() {
  const { Pool } = require('pg');
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : undefined,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 5000,
  });

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query(schemaSql);
    await client.query('COMMIT');
    console.log('✅ PostgreSQL database migration completed successfully.');
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // Ignore rollback errors so the original migration error is preserved
      }
    }
    throw err;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

async function runSqliteMigration() {
  const sqliteDb = require('./db-sqlite');
  try {
    await sqliteDb.initializeDatabase();
    console.log('✅ SQLite database migration completed successfully.');
  } finally {
    await sqliteDb.close();
  }
}

async function migrate() {
  const usePostgres = process.env.USE_POSTGRES === 'true';
  if (usePostgres) {
    await runPostgresMigration();
  } else {
    await runSqliteMigration();
  }
}

if (require.main === module) {
  migrate().catch((err) => {
    console.error('❌ Database migration failed:', err.message || err);
    process.exitCode = 1;
  });
}

module.exports = {
  migrate,
  runPostgresMigration,
  runSqliteMigration,
};
