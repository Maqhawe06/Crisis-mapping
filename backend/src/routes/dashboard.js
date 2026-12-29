const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { optionalAuth } = require('../middleware/auth');

// GET dashboard summary
router.get('/summary', async (req, res) => {
  try {
    const query = `
      SELECT 
        COUNT(*) as total_incidents,
        COUNT(CASE WHEN status IN ('reported', 'verified', 'responding') THEN 1 END) as active_incidents,
        COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_incidents,
        COUNT(CASE WHEN status = 'resolved' THEN 1 END) as resolved_incidents,
        COUNT(DISTINCT location_name) as affected_regions,
        SUM(responders_count) as responders_deployed
      FROM incidents
    `;
    const result = await pool.query(query);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET incidents by category
router.get('/by-category', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT category, COUNT(*) as count, 
             COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_count
      FROM incidents
      GROUP BY category
      ORDER BY count DESC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET incidents by severity
router.get('/by-severity', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT severity, COUNT(*) as count
      FROM incidents
      GROUP BY severity
      ORDER BY CASE 
        WHEN severity = 'critical' THEN 1
        WHEN severity = 'high' THEN 2
        WHEN severity = 'medium' THEN 3
        WHEN severity = 'low' THEN 4
      END
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET recent activity
router.get('/recent-activity', optionalAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM incidents
      ORDER BY updated_at DESC
      LIMIT 20
    `);
    const isAdmin = req.user && req.user.role === 'admin';
    const rows = isAdmin
      ? result.rows
      : result.rows.map((incident) => ({
          ...incident,
          reported_by:
            incident.reporter_type === 'emergency' || incident.reporter_type === 'government'
              ? incident.reporter_organization || 'Official Agency'
              : 'Redacted (Do No Harm)',
          reporter_contact: null,
          reporter_email: null,
          privacy_redacted: true,
        }));
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET trend data (incidents over time)
router.get('/trends', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT date, count FROM (
        SELECT DATE(created_at) as date, COUNT(*) as count
        FROM incidents
        GROUP BY DATE(created_at)
        ORDER BY date DESC
        LIMIT 30
      ) sub
      ORDER BY date ASC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET top affected regions
router.get('/top-regions', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT location_name, COUNT(*) as incident_count, 
             COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_incidents
      FROM incidents
      GROUP BY location_name
      ORDER BY incident_count DESC
      LIMIT 10
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
