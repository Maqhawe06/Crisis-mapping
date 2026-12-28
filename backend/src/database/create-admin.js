require('dotenv').config();
const pool = require('./db');
const { hashPassword, sanitizeUser } = require('../utils/auth');

async function createAdmin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const role = (process.env.USER_ROLE || 'admin').trim().toLowerCase();

  if (!email || !password) {
    console.error('Error: ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Error: ADMIN_PASSWORD must be at least 8 characters long.');
    process.exit(1);
  }
  if (!['admin', 'user'].includes(role)) {
    console.error('Error: USER_ROLE must be "admin" or "user".');
    process.exit(1);
  }

  // Wait briefly for SQLite schema initialization
  await new Promise((r) => setTimeout(r, 400));

  const passwordHash = await hashPassword(password);
  const existing = await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [email]);

  if (existing.rows.length > 0) {
    const updated = await pool.query(
      'UPDATE users SET password_hash = $1, role = $2 WHERE id = $3 RETURNING id, email, role, created_at',
      [passwordHash, role, existing.rows[0].id]
    );
    console.log('Updated user:', sanitizeUser(updated.rows[0]));
  } else {
    const inserted = await pool.query(
      'INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id, email, role, created_at',
      [email, passwordHash, role]
    );
    console.log('Created user:', sanitizeUser(inserted.rows[0]));
  }

  process.exit(0);
}

createAdmin().catch((err) => {
  console.error('Failed to create user:', err.message);
  process.exit(1);
});
