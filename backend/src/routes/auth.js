const express = require('express');
const router = express.Router();
const {
  getConfiguredAccessCode,
  verifyEocAccessCode,
  createEocToken,
  isAuthenticatedEoc,
} = require('../middleware/privacy');

// POST /api/auth/eoc — Exchange server-verified EOC access code for a signed bearer token
router.post('/eoc', (req, res) => {
  if (!getConfiguredAccessCode()) {
    return res.status(503).json({
      error: 'EOC authentication is not configured on the server',
    });
  }

  const passcode =
    (req.body && (req.body.passcode || req.body.accessCode || req.body.access_code)) || '';

  if (!verifyEocAccessCode(passcode)) {
    return res.status(401).json({ error: 'Invalid EOC access code' });
  }

  const { token, expires_at } = createEocToken();
  return res.json({
    authenticated: true,
    role: 'eoc',
    token,
    expires_at,
  });
});

// GET /api/auth/session — Verify current bearer token session
router.get('/session', (req, res) => {
  if (isAuthenticatedEoc(req)) {
    return res.json({ authenticated: true, role: 'eoc' });
  }
  return res.json({ authenticated: false, role: 'public' });
});

module.exports = router;
