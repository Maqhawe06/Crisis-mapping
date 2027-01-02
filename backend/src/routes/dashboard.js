const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { buildIncidentFilterQuery, parseTrendWindow } = require('../utils/incidentFilters');
const { isPublicView, redactForPublic } = require('../utils/privacy');

// GET dashboard summary
router.get('/summary', async (req, res) => {
  try {
    const filter = buildIncidentFilterQuery(req.query);
    if (filter.error) {
      return res.status(400).json({ error: filter.error });
    }

    const query = `
      SELECT 
        COUNT(*) as total_incidents,
        COUNT(CASE WHEN status IN ('reported', 'verified', 'responding') THEN 1 END) as active_incidents,
        COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_incidents,
        COUNT(CASE WHEN status = 'resolved' THEN 1 END) as resolved_incidents,
        COUNT(DISTINCT location_name) as affected_regions,
        COALESCE(SUM(responders_count), 0) as responders_deployed
      FROM incidents
      ${filter.whereClause}
    `;
    const result = await pool.query(query, filter.params);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET incidents by category
router.get('/by-category', async (req, res) => {
  try {
    const filter = buildIncidentFilterQuery(req.query);
    if (filter.error) {
      return res.status(400).json({ error: filter.error });
    }

    const result = await pool.query(
      `
      SELECT category, COUNT(*) as count, 
             COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_count
      FROM incidents
      ${filter.whereClause}
      GROUP BY category
      ORDER BY count DESC
      `,
      filter.params
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET incidents by severity
router.get('/by-severity', async (req, res) => {
  try {
    const filter = buildIncidentFilterQuery(req.query);
    if (filter.error) {
      return res.status(400).json({ error: filter.error });
    }

    const result = await pool.query(
      `
      SELECT severity, COUNT(*) as count
      FROM incidents
      ${filter.whereClause}
      GROUP BY severity
      ORDER BY CASE 
        WHEN severity = 'critical' THEN 1
        WHEN severity = 'high' THEN 2
        WHEN severity = 'medium' THEN 3
        WHEN severity = 'low' THEN 4
      END
      `,
      filter.params
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET recent activity
router.get('/recent-activity', async (req, res) => {
  try {
    const filter = buildIncidentFilterQuery(req.query);
    if (filter.error) {
      return res.status(400).json({ error: filter.error });
    }

    let limit = 20;
    if (req.query.limit !== undefined && String(req.query.limit).trim() !== '') {
      const parsedLimit = Number(req.query.limit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
        return res.status(400).json({ error: 'Invalid limit parameter. Expected an integer between 1 and 100.' });
      }
      limit = parsedLimit;
    }

    const params = [...filter.params, limit];
    const limitPlaceholder = `$${params.length}`;

    const result = await pool.query(
      `
      SELECT * FROM incidents
      ${filter.whereClause}
      ORDER BY updated_at DESC
      LIMIT ${limitPlaceholder}
      `,
      params
    );
    const rows = isPublicView(req) ? result.rows.map(redactForPublic) : result.rows;
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET trend data (incidents over time)
router.get('/trends', async (req, res) => {
  try {
    const filter = buildIncidentFilterQuery(req.query);
    if (filter.error) {
      return res.status(400).json({ error: filter.error });
    }

    const hasDateBounds = Boolean(filter.normalizedFilters.start_date || filter.normalizedFilters.end_date);
    const trendWindow = parseTrendWindow(req.query, hasDateBounds);
    if (trendWindow.error) {
      return res.status(400).json({ error: trendWindow.error });
    }

    const params = [...filter.params];
    let limitClause = '';
    if (trendWindow.limit !== null) {
      params.push(trendWindow.limit);
      limitClause = `LIMIT $${params.length}`;
    }

    const result = await pool.query(
      `
      SELECT date, count FROM (
        SELECT DATE(created_at) as date, COUNT(*) as count
        FROM incidents
        ${filter.whereClause}
        GROUP BY DATE(created_at)
        ORDER BY date DESC
        ${limitClause}
      ) sub
      ORDER BY date ASC
      `,
      params
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET top affected regions
router.get('/top-regions', async (req, res) => {
  try {
    const filter = buildIncidentFilterQuery(req.query);
    if (filter.error) {
      return res.status(400).json({ error: filter.error });
    }

    const result = await pool.query(
      `
      SELECT location_name, COUNT(*) as incident_count, 
             COUNT(CASE WHEN severity = 'critical' THEN 1 END) as critical_incidents
      FROM incidents
      ${filter.whereClause}
      GROUP BY location_name
      ORDER BY incident_count DESC
      LIMIT 10
      `,
      filter.params
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
