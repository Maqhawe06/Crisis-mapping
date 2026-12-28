const express = require('express');
const router = express.Router();
const pool = require('../database/db');

const ALLOWED_EVENTS = new Set([
  'page_view',
  'report_started',
  'whatsapp_parsed',
  'report_submitted',
  'offline_queued',
  'offline_synced',
  'sitrep_exported',
  'hxl_exported',
  'responder_dispatched',
  'status_transitioned',
  'privacy_toggled',
  'portal_language_selected',
  'ai_portal_chat',
]);

// POST record a privacy-safe product outcome event (no PII stored)
router.post('/event', async (req, res) => {
  try {
    const { event_name, route = '', duration_ms = null, metadata = {} } = req.body || {};
    if (!event_name || !ALLOWED_EVENTS.has(event_name)) {
      return res.status(400).json({ error: 'Invalid or unsupported event_name' });
    }

    const safeMeta = JSON.stringify(metadata && typeof metadata === 'object' ? metadata : {}).slice(
      0,
      500
    );
    await pool.run(
      `INSERT INTO telemetry_events (event_name, route, duration_ms, metadata) VALUES ($1, $2, $3, $4)`,
      [
        event_name,
        String(route).slice(0, 255),
        duration_ms ? parseInt(duration_ms, 10) : null,
        safeMeta,
      ]
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET aggregated product outcomes (ideal for Stitch Loop & grant impact reporting)
router.get('/outcomes', async (req, res) => {
  try {
    const countsRes = await pool.query(`
      SELECT event_name, COUNT(*) as count, ROUND(AVG(duration_ms)) as avg_duration_ms
      FROM telemetry_events
      GROUP BY event_name
    `);

    const byEvent = {};
    countsRes.rows.forEach((row) => {
      byEvent[row.event_name] = {
        count: Number(row.count) || 0,
        avg_duration_ms: row.avg_duration_ms ? Number(row.avg_duration_ms) : null,
      };
    });

    const started = byEvent.report_started?.count || 0;
    const submitted = (byEvent.report_submitted?.count || 0) + (byEvent.offline_queued?.count || 0);
    const completionRate = started > 0 ? Number(((submitted / started) * 100).toFixed(1)) : null;

    res.json({
      generated_at: new Date().toISOString(),
      outcomes: {
        report_completion_rate_pct: completionRate,
        avg_report_submit_ms: byEvent.report_submitted?.avg_duration_ms || null,
        whatsapp_ingest_uses: byEvent.whatsapp_parsed?.count || 0,
        offline_reports_queued: byEvent.offline_queued?.count || 0,
        offline_reports_synced: byEvent.offline_synced?.count || 0,
        sitrep_pdfs_exported: byEvent.sitrep_exported?.count || 0,
        hxl_csvs_exported: byEvent.hxl_exported?.count || 0,
        responders_dispatched: byEvent.responder_dispatched?.count || 0,
      },
      raw_events: byEvent,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
