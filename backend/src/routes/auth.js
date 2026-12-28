const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const pool = require('../database/db');
const {
  verifyPassword,
  signJwt,
  buildAuthCookie,
  buildClearAuthCookie,
  sanitizeUser,
} = require('../utils/auth');
const { requireAuth } = require('../middleware/auth');

// Dummy scrypt hash used to equalize timing when a user email is not found
const DUMMY_HASH =
  'scrypt$00000000000000000000000000000000$' + '0'.repeat(128);

const validateLogin = [
  body('email').trim().isEmail().withMessage('Valid email is required'),
  body('password').isString().notEmpty().withMessage('Password is required'),
];

// POST /api/auth/login
router.post('/login', validateLogin, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: 'Valid email and password are required', errors: errors.array() });
  }

  try {
    const email = req.body.email.trim().toLowerCase();
    const { password } = req.body;

    const result = await pool.query(
      'SELECT id, email, password_hash, role, created_at FROM users WHERE LOWER(email) = $1',
      [email]
    );
    const user = result.rows[0];

    if (!user) {
      await verifyPassword(password, DUMMY_HASH);
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = signJwt({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    res.setHeader('Set-Cookie', buildAuthCookie(token));
    return res.json({
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Authentication failed' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.setHeader('Set-Cookie', buildClearAuthCookie());
  return res.json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, email, role, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'User no longer exists' });
    }
    return res.json({ user: sanitizeUser(result.rows[0]) });
  } catch (err) {
    console.error('Auth me error:', err.message);
    return res.status(500).json({ error: 'Failed to load user profile' });
  }
});

module.exports = router;
