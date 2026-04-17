// Using SQLite for development (PostgreSQL can be configured later in .env)
require('dotenv').config();

const usePostgres = process.env.USE_POSTGRES === 'true';

if (usePostgres) {
  // PostgreSQL mode (requires proper password configuration)
  const { Pool } = require('pg');
  const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });

  pool.on('error', (err) => {
    console.error('Unexpected error on idle client', err);
  });

  module.exports = pool;
} else {
  // SQLite mode (default for development - no setup needed!)
  module.exports = require('./db-sqlite');
}
