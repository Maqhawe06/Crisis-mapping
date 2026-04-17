const express = require('express');
const router = express.Router();
const pool = require('../database/db');

// GET health check
router.get('/', async (req, res) => {
  try {
    // Check database connection with simple query
    const result = await pool.query('SELECT 1 as ok');
    
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      database: 'connected',
      uptime: process.uptime(),
    });
  } catch (err) {
    console.error('Health check error:', err);
    res.status(503).json({
      status: 'unhealthy',
      error: 'Database connection failed',
      timestamp: new Date().toISOString(),
    });
  }
});

module.exports = router;
