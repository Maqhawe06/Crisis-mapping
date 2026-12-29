const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { body, validationResult } = require('express-validator');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { parseFieldMessage } = require('../utils/openrouterParser');
const {
  MAX_CSV_ROWS,
  MAX_CSV_BYTES,
  INCIDENT_FIELDS,
  parseCsvDataset,
  suggestColumnMapping,
  normalizeColumnMapping,
  validateMappedRow,
} = require('../utils/csvImport');

// Setup multer for file uploads
const upload = multer({ dest: path.join(__dirname, '../../uploads/') });
const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CSV_BYTES },
});

function handleCsvUpload(req, res, next) {
  csvUpload.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'CSV file exceeds the 2 MB maximum size limit. Please split the file into smaller batches of up to 2 MB and 2,000 rows.',
        });
      }
      return res.status(400).json({ error: err.message || 'Failed to read uploaded CSV file.' });
    }
    return next();
  });
}

// Shared incident filter helper (compatible with both SQLite and PostgreSQL)
function buildIncidentFilterQuery(queryParams = {}) {
  const { category, severity, status, search } = queryParams;
  const startDate = queryParams.start_date || queryParams.startDate;
  const endDate = queryParams.end_date || queryParams.endDate;

  let whereClause = 'WHERE 1=1';
  const params = [];

  if (category && String(category).trim()) {
    whereClause += ' AND category = $' + (params.length + 1);
    params.push(String(category).trim());
  }
  if (severity && String(severity).trim()) {
    whereClause += ' AND severity = $' + (params.length + 1);
    params.push(String(severity).trim());
  }
  if (status && String(status).trim()) {
    whereClause += ' AND status = $' + (params.length + 1);
    params.push(String(status).trim());
  }
  if (search && String(search).trim()) {
    const idx = params.length + 1;
    whereClause += ` AND (LOWER(title) LIKE LOWER($${idx}) OR LOWER(location_name) LIKE LOWER($${idx}) OR LOWER(COALESCE(description, '')) LIKE LOWER($${idx}))`;
    params.push(`%${String(search).trim()}%`);
  }
  if (startDate && String(startDate).trim()) {
    whereClause += ' AND created_at >= $' + (params.length + 1);
    params.push(String(startDate).trim());
  }
  if (endDate && String(endDate).trim()) {
    const endRaw = String(endDate).trim();
    const endBound = /^\d{4}-\d{2}-\d{2}$/.test(endRaw) ? `${endRaw}T23:59:59.999Z` : endRaw;
    whereClause += ' AND created_at <= $' + (params.length + 1);
    params.push(endBound);
  }

  return { whereClause, params };
}

// Validation middleware
const validateIncident = [
  body('title').trim().notEmpty().withMessage('Title is required'),
  body('category').isIn(['flood', 'earthquake', 'fire', 'conflict', 'displacement', 'disease', 'infrastructure', 'other']),
  body('severity').isIn(['low', 'medium', 'high', 'critical']),
  body('latitude').isFloat({ min: -90, max: 90 }),
  body('longitude').isFloat({ min: -180, max: 180 }),
  body('location_name').trim().notEmpty(),
  body('reported_by').trim().notEmpty(),
  body('reporter_type').optional().isIn(['individual', 'organization', 'emergency', 'government', 'media', 'other']),
  body('reporter_contact').optional({ checkFalsy: true }).isLength({ max: 20 }),
  body('reporter_email').optional({ checkFalsy: true }).isEmail(),
];

// "Do No Harm" privacy redaction for public/unauthenticated views
function isPublicView(req) {
  const role = (req.headers['x-role'] || req.query.role || 'eoc').toLowerCase();
  return role === 'public';
}

function redactForPublic(incident) {
  const sensitive = ['conflict', 'displacement', 'disease'].includes(incident.category);
  const lat = Number(incident.latitude);
  const lng = Number(incident.longitude);
  return {
    ...incident,
    reported_by: incident.reporter_type === 'emergency' || incident.reporter_type === 'government'
      ? (incident.reporter_organization || 'Official Agency')
      : 'Redacted (Do No Harm)',
    reporter_contact: null,
    reporter_email: null,
    latitude: sensitive && Number.isFinite(lat) ? Number((Math.round(lat * 200) / 200).toFixed(4)) : lat,
    longitude: sensitive && Number.isFinite(lng) ? Number((Math.round(lng * 200) / 200).toFixed(4)) : lng,
    privacy_redacted: true,
  };
}

// POST WhatsApp / SMS free-text message parser (OpenRouter AI + Offline Multilingual Fallback)
router.post('/parse-message', async (req, res) => {
  const { message = '' } = req.body || {};
  const text = String(message).trim();
  if (!text) {
    return res.status(400).json({ error: 'Message text is required' });
  }

  try {
    const parsed = await parseFieldMessage(text);
    res.json(parsed);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET 3W Coordination Matrix (Who does What, Where) + Unserved Gaps
router.get('/coordination/3w', async (req, res) => {
  try {
    const deploymentsRes = await pool.query(`
      SELECT 
        r.id as response_id,
        r.responder_name as who_organization,
        r.response_type as what_sector,
        r.resources_deployed,
        r.status as response_status,
        r.notes,
        r.created_at as deployed_at,
        i.id as incident_id,
        i.title as incident_title,
        i.location_name as where_location,
        i.category,
        i.severity,
        i.status as incident_status,
        i.affected_people,
        i.affected_women,
        i.affected_children,
        i.affected_elderly,
        i.affected_disabilities
      FROM responses r
      JOIN incidents i ON r.incident_id = i.id
      ORDER BY r.created_at DESC
    `);

    const gapsRes = await pool.query(`
      SELECT i.*
      FROM incidents i
      LEFT JOIN responses r ON r.incident_id = i.id
      WHERE i.status != 'resolved' AND r.id IS NULL
      ORDER BY CASE i.severity
        WHEN 'critical' THEN 1
        WHEN 'high' THEN 2
        WHEN 'medium' THEN 3
        ELSE 4
      END, i.created_at DESC
    `);

    const saddRes = await pool.query(`
      SELECT
        COALESCE(SUM(affected_people), 0) as total_affected,
        COALESCE(SUM(affected_women), 0) as total_women,
        COALESCE(SUM(affected_children), 0) as total_children,
        COALESCE(SUM(affected_elderly), 0) as total_elderly,
        COALESCE(SUM(affected_disabilities), 0) as total_disabilities
      FROM incidents
      WHERE status != 'resolved'
    `);

    const uniqueOrgs = new Set(deploymentsRes.rows.map((d) => d.who_organization));

    res.json({
      summary: {
        active_deployments: deploymentsRes.rows.length,
        partner_organizations: uniqueOrgs.size,
        unserved_gap_incidents: gapsRes.rows.length,
        sadd: saddRes.rows[0] || {
          total_affected: 0,
          total_women: 0,
          total_children: 0,
          total_elderly: 0,
          total_disabilities: 0,
        },
      },
      deployments: deploymentsRes.rows,
      gaps: gapsRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET HXL-Tagged Humanitarian CSV Export (UN OCHA / HDX compatible)
router.get('/export/hxl', async (req, res) => {
  try {
    const { whereClause, params } = buildIncidentFilterQuery(req.query);
    const result = await pool.query(`SELECT * FROM incidents ${whereClause} ORDER BY created_at DESC`, params);
    const publicMode = isPublicView(req);
    const rows = publicMode ? result.rows.map(redactForPublic) : result.rows;

    const headers = [
      'Incident ID', 'Title', 'Sector / Category', 'Severity', 'Status',
      'Location Name', 'Latitude', 'Longitude', 'Total Affected',
      'Women Affected', 'Children Affected', 'Elderly Affected', 'PWD Affected',
      'Responders Deployed', 'Reporting Agency', 'Source Channel', 'Reported Date'
    ];
    const hxlTags = [
      '#meta+id', '#event+name', '#sector', '#severity', '#status',
      '#loc+name', '#geo+lat', '#geo+lon', '#affected',
      '#affected+f', '#affected+children', '#affected+elderly', '#affected+pwd',
      '#capacity+responders', '#org+name', '#meta+source', '#date+reported'
    ];

    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.map(esc).join(','),
      hxlTags.map(esc).join(','),
      ...rows.map((i) => [
        i.id, i.title, i.category, i.severity, i.status,
        i.location_name, i.latitude, i.longitude, i.affected_people || 0,
        i.affected_women || 0, i.affected_children || 0, i.affected_elderly || 0, i.affected_disabilities || 0,
        i.responders_count || 0, i.reporter_organization || i.reported_by, i.source_channel || 'web', i.created_at
      ].map(esc).join(','))
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=crisis_hxl_export_${new Date().toISOString().split('T')[0]}.csv`);
    res.send(lines.join('\r\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET RFC 7946 GeoJSON Export (QGIS / ArcGIS compatible)
router.get('/export/geojson', async (req, res) => {
  try {
    const { whereClause, params } = buildIncidentFilterQuery(req.query);
    const result = await pool.query(`SELECT * FROM incidents ${whereClause} ORDER BY created_at DESC`, params);
    const publicMode = isPublicView(req);
    const rows = publicMode ? result.rows.map(redactForPublic) : result.rows;

    const features = [];
    let skippedInvalidCoordinates = 0;

    for (const incident of rows) {
      const lat = Number(incident.latitude);
      const lng = Number(incident.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        skippedInvalidCoordinates += 1;
        continue;
      }

      features.push({
        type: 'Feature',
        id: incident.id,
        geometry: {
          type: 'Point',
          coordinates: [lng, lat],
        },
        properties: {
          id: incident.id,
          title: incident.title,
          description: incident.description || null,
          category: incident.category,
          severity: incident.severity,
          status: incident.status,
          location_name: incident.location_name,
          reported_by: incident.reported_by,
          reporter_type: incident.reporter_type || 'individual',
          reporter_organization: incident.reporter_organization || null,
          reporter_contact: incident.reporter_contact || null,
          reporter_email: incident.reporter_email || null,
          affected_people: Number(incident.affected_people) || 0,
          affected_women: Number(incident.affected_women) || 0,
          affected_children: Number(incident.affected_children) || 0,
          affected_elderly: Number(incident.affected_elderly) || 0,
          affected_disabilities: Number(incident.affected_disabilities) || 0,
          responders_count: Number(incident.responders_count) || 0,
          estimated_damage: incident.estimated_damage || null,
          source_channel: incident.source_channel || 'web',
          created_at: incident.created_at,
          updated_at: incident.updated_at,
          privacy_redacted: Boolean(incident.privacy_redacted),
        },
      });
    }

    const featureCollection = {
      type: 'FeatureCollection',
      metadata: {
        generated_at: new Date().toISOString(),
        count: features.length,
        skipped_invalid_coordinates: skippedInvalidCoordinates,
        privacy_redacted: publicMode,
      },
      features,
    };

    res.setHeader('Content-Type', 'application/geo+json');
    res.setHeader('Content-Disposition', `attachment; filename=crisis_incidents_${new Date().toISOString().split('T')[0]}.geojson`);
    res.send(JSON.stringify(featureCollection, null, 2));
  } catch (err) {
    console.error('Error exporting incidents to GeoJSON:', err);
    res.status(500).json({ error: 'Failed to export GeoJSON' });
  }
});

// POST Synchronous Bulk CSV Import with Column Mapping & Dry-Run Validation
router.post('/import/csv', handleCsvUpload, async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'CSV file is required (multipart field "file").' });
    }

    const { headers, hxlTags, hxlRowDetected, records } = parseCsvDataset(req.file.buffer);
    if (headers.length === 0) {
      return res.status(400).json({ error: 'CSV file is empty or missing a header row.' });
    }
    if (records.length === 0) {
      return res.status(400).json({ error: 'CSV file contains no data rows to import.' });
    }
    if (records.length > MAX_CSV_ROWS) {
      return res.status(400).json({
        error: `CSV exceeds the ${MAX_CSV_ROWS.toLocaleString()}-row synchronous import limit (found ${records.length.toLocaleString()} rows). Please split the file into batches of ${MAX_CSV_ROWS.toLocaleString()} rows or fewer.`,
      });
    }

    let parsedMapping = null;
    if (req.body && req.body.column_mapping !== undefined && req.body.column_mapping !== '') {
      if (typeof req.body.column_mapping === 'string') {
        try {
          parsedMapping = JSON.parse(req.body.column_mapping);
        } catch {
          return res.status(400).json({ error: 'Invalid JSON in column_mapping.' });
        }
      } else if (typeof req.body.column_mapping === 'object') {
        parsedMapping = req.body.column_mapping;
      } else {
        return res.status(400).json({ error: 'column_mapping must be a JSON object.' });
      }
    }

    const dryRun = req.body && (req.body.dry_run === true || String(req.body.dry_run || '').toLowerCase() === 'true');
    const suggestedMapping = suggestColumnMapping(headers, hxlTags);
    const appliedMapping = parsedMapping && Object.keys(parsedMapping).length > 0
      ? normalizeColumnMapping(parsedMapping, headers)
      : suggestedMapping;

    const evaluated = records.map((rec) => validateMappedRow(rec.raw, appliedMapping, rec.rowNumber));
    const validEntries = evaluated.filter((e) => e.valid);
    const invalidEntries = evaluated.filter((e) => !e.valid);

    const rowErrors = invalidEntries.map((entry) => ({
      row: entry.row,
      errors: entry.errors,
    }));

    if (dryRun) {
      const preview = evaluated.slice(0, 50).map((entry) => ({
        row: entry.row,
        valid: entry.valid,
        incident: {
          title: entry.incident.title,
          category: entry.incident.category,
          severity: entry.incident.severity,
          status: entry.incident.status,
          location_name: entry.incident.location_name,
          latitude: entry.incident.latitude,
          longitude: entry.incident.longitude,
          reported_by: entry.incident.reported_by,
        },
        errors: entry.errors,
      }));

      return res.json({
        dry_run: true,
        headers,
        hxl_row_detected: hxlRowDetected,
        fields: INCIDENT_FIELDS,
        suggested_mapping: suggestedMapping,
        applied_mapping: appliedMapping,
        total_rows: evaluated.length,
        valid_rows: validEntries.length,
        invalid_rows: invalidEntries.length,
        preview,
        errors: rowErrors,
      });
    }

    // Commit valid rows synchronously
    const importedIds = [];
    for (const entry of validEntries) {
      const inc = entry.incident;
      const inserted = await pool.query(
        `INSERT INTO incidents
         (title, description, category, severity, status, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, affected_people, affected_women, affected_children, affected_elderly, affected_disabilities, estimated_damage, source_channel)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
         RETURNING id`,
        [
          inc.title,
          inc.description,
          inc.category,
          inc.severity,
          inc.status,
          inc.latitude,
          inc.longitude,
          inc.location_name,
          inc.reported_by,
          inc.reporter_type,
          inc.reporter_organization,
          inc.reporter_contact,
          inc.reporter_email,
          inc.affected_people,
          inc.affected_women,
          inc.affected_children,
          inc.affected_elderly,
          inc.affected_disabilities,
          inc.estimated_damage,
          'csv_import',
        ]
      );

      const incidentId = inserted.rows[0]?.id;
      if (incidentId !== undefined && incidentId !== null) {
        importedIds.push(incidentId);
        await pool.query(
          'INSERT INTO activity_log (incident_id, action, details) VALUES ($1, $2, $3)',
          [incidentId, 'CREATED', `Incident imported via CSV (reported by ${inc.reported_by})`]
        );
      }
    }

    return res.status(201).json({
      dry_run: false,
      headers,
      hxl_row_detected: hxlRowDetected,
      applied_mapping: appliedMapping,
      total_rows: evaluated.length,
      imported_count: importedIds.length,
      skipped_count: invalidEntries.length,
      imported_ids: importedIds,
      errors: rowErrors,
    });
  } catch (err) {
    console.error('Error importing CSV incidents:', err);
    res.status(500).json({ error: err.message || 'Failed to import CSV incidents' });
  }
});

// GET 1-Click Executive Situation Report (SitRep) PDF
router.get('/export/sitrep', async (req, res) => {
  try {
    const [incidentsRes, responsesRes] = await Promise.all([
      pool.query('SELECT * FROM incidents ORDER BY created_at DESC'),
      pool.query(`
        SELECT r.*, i.location_name, i.title as incident_title
        FROM responses r
        JOIN incidents i ON r.incident_id = i.id
        ORDER BY r.created_at DESC
      `)
    ]);

    const incidents = incidentsRes.rows;
    const responses = responsesRes.rows;
    const active = incidents.filter((i) => i.status !== 'resolved');
    const critical = active.filter((i) => i.severity === 'critical');
    const resolved = incidents.filter((i) => i.status === 'resolved');
    const totalAffected = active.reduce((s, i) => s + (Number(i.affected_people) || 0), 0);
    const totalResponders = incidents.reduce((s, i) => s + (Number(i.responders_count) || 0), 0);
    const totalWomen = active.reduce((s, i) => s + (Number(i.affected_women) || 0), 0);
    const totalChildren = active.reduce((s, i) => s + (Number(i.affected_children) || 0), 0);
    const totalElderly = active.reduce((s, i) => s + (Number(i.affected_elderly) || 0), 0);
    const totalPwd = active.reduce((s, i) => s + (Number(i.affected_disabilities) || 0), 0);

    const respondedIds = new Set(responses.map((r) => r.incident_id));
    const unservedGaps = active.filter((i) => !respondedIds.has(i.id));

    const doc = new PDFDocument({ margin: 45, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Executive_SitRep_${new Date().toISOString().split('T')[0]}.pdf`);
    doc.pipe(res);

    // Header Banner
    doc.rect(0, 0, doc.page.width, 86).fill('#1b2631');
    doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold').text('EXECUTIVE SITUATION REPORT (SitRep)', 45, 24);
    doc.fontSize(10).font('Helvetica').fillColor('#d5dbdb')
      .text(`Crisis Mapping Emergency Operations Centre  |  Generated: ${new Date().toUTCString()}`, 45, 52);

    doc.moveDown(2.5);
    doc.fillColor('#2c3e50');

    // Section 1: Situation Overview
    doc.fontSize(14).font('Helvetica-Bold').text('1. Situation Overview & Key Figures', 45);
    doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).stroke('#e74c3c');
    doc.moveDown(0.7);

    doc.fontSize(10).font('Helvetica')
      .text(`• Total Recorded Incidents: ${incidents.length}   |   Active: ${active.length}   |   Critical Active: ${critical.length}   |   Resolved: ${resolved.length}`)
      .text(`• Active Affected Population: ${totalAffected.toLocaleString()} people   |   Total Responders Deployed: ${totalResponders}`)
      .text(`• SADD Vulnerability Breakdown (Active): Women: ${totalWomen} | Children: ${totalChildren} | Elderly: ${totalElderly} | Persons w/ Disabilities: ${totalPwd}`)
      .text(`• Unserved Response Gaps: ${unservedGaps.length} active incident(s) currently without a dispatched responder unit.`);

    doc.moveDown(1.2);

    // Section 2: Critical Priority Incidents
    doc.fontSize(14).font('Helvetica-Bold').fillColor('#c0392b').text('2. Critical Priority Incidents (Immediate Action)');
    doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).stroke('#c0392b');
    doc.moveDown(0.7);
    doc.fillColor('#2c3e50').fontSize(10).font('Helvetica');

    if (critical.length === 0) {
      doc.text('No active critical incidents at time of report.');
    } else {
      critical.forEach((inc, idx) => {
        doc.font('Helvetica-Bold').text(`${idx + 1}. ${inc.title} [${inc.status.toUpperCase()}]`);
        doc.font('Helvetica').text(`   Location: ${inc.location_name}  |  Category: ${inc.category}  |  Affected: ${inc.affected_people || 0}  |  Responders: ${inc.responders_count || 0}`);
        if (inc.description) {
          doc.fillColor('#566573').text(`   Summary: ${inc.description.slice(0, 180)}`).fillColor('#2c3e50');
        }
        doc.moveDown(0.4);
      });
    }

    doc.moveDown(0.8);

    // Section 3: 3W Active Partner Coordination
    doc.fontSize(14).font('Helvetica-Bold').fillColor('#2c3e50').text('3. 3W Coordination Matrix (Who Does What, Where)');
    doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).stroke('#2980b9');
    doc.moveDown(0.7);
    doc.fontSize(10).font('Helvetica');

    if (responses.length === 0) {
      doc.text('No responder units logged yet.');
    } else {
      responses.slice(0, 12).forEach((r, idx) => {
        doc.font('Helvetica-Bold').text(`${idx + 1}. ${r.responder_name} — ${r.response_type}`);
        doc.font('Helvetica').text(`   Where: ${r.location_name} (${r.incident_title})`);
        if (r.resources_deployed) {
          doc.text(`   Resources: ${r.resources_deployed}`);
        }
        doc.moveDown(0.3);
      });
    }

    doc.moveDown(0.8);

    // Section 4: Unserved Coverage Gaps
    doc.fontSize(14).font('Helvetica-Bold').fillColor('#d35400').text('4. Unserved Coverage Gaps (Awaiting Dispatch)');
    doc.moveTo(45, doc.y + 3).lineTo(550, doc.y + 3).stroke('#d35400');
    doc.moveDown(0.7);
    doc.fillColor('#2c3e50').fontSize(10).font('Helvetica');

    if (unservedGaps.length === 0) {
      doc.text('All active incidents currently have assigned response units.');
    } else {
      unservedGaps.slice(0, 10).forEach((g, idx) => {
        doc.text(`${idx + 1}. [${g.severity.toUpperCase()}] ${g.title} — ${g.location_name} (Affected: ${g.affected_people || 0}, Status: ${g.status})`);
      });
    }

    doc.end();
  } catch (err) {
    console.error('Error generating SitRep PDF:', err);
    res.status(500).json({ error: 'Failed to generate SitRep PDF' });
  }
});

// GET all incidents with filters
router.get('/', async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const { whereClause, params } = buildIncidentFilterQuery(req.query);
    const query = `SELECT * FROM incidents ${whereClause} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);
    const rows = isPublicView(req) ? result.rows.map(redactForPublic) : result.rows;
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET single incident
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const incident = await pool.query('SELECT * FROM incidents WHERE id = $1', [id]);
    const responses = await pool.query('SELECT * FROM responses WHERE incident_id = $1', [id]);
    const activity = await pool.query('SELECT * FROM activity_log WHERE incident_id = $1 ORDER BY created_at DESC', [id]);

    if (incident.rows.length === 0) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    const publicMode = isPublicView(req);
    const row = publicMode ? redactForPublic(incident.rows[0]) : incident.rows[0];
    const safeActivity = publicMode
      ? activity.rows.map((act) => ({
          ...act,
          details: act.action === 'CREATED' ? 'Incident reported (source redacted — Do No Harm)' : act.details,
        }))
      : activity.rows;
    res.json({
      ...row,
      responses: responses.rows,
      activity: safeActivity,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create new incident
router.post('/', upload.single('photo'), validateIncident, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const {
      title, description, category, severity, latitude, longitude, location_name,
      reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email,
      affected_people, affected_women, affected_children, affected_elderly, affected_disabilities,
      estimated_damage, source_channel
    } = req.body;
    let photo_url = null;

    if (req.file) {
      photo_url = `/uploads/${req.file.filename}`;
    }

    const result = await pool.query(
      `INSERT INTO incidents 
       (title, description, category, severity, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, photo_url, affected_people, affected_women, affected_children, affected_elderly, affected_disabilities, estimated_damage, source_channel)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING *`,
      [
        title, description, category, severity, latitude, longitude, location_name,
        reported_by, reporter_type || 'individual', reporter_organization, reporter_contact, reporter_email,
        photo_url, affected_people || 0, affected_women || 0, affected_children || 0, affected_elderly || 0, affected_disabilities || 0,
        estimated_damage, source_channel || 'web'
      ]
    );

    // Log activity
    await pool.query(
      'INSERT INTO activity_log (incident_id, action, details) VALUES ($1, $2, $3)',
      [result.rows[0].id, 'CREATED', `Incident reported by ${reported_by}`]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH update incident
router.patch('/:id', validateIncident, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const { id } = req.params;
    const { title, description, category, severity, status, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, affected_people, estimated_damage } = req.body;

    const result = await pool.query(
      `UPDATE incidents 
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           category = COALESCE($3, category),
           severity = COALESCE($4, severity),
           status = COALESCE($5, status),
           latitude = COALESCE($6, latitude),
           longitude = COALESCE($7, longitude),
           location_name = COALESCE($8, location_name),
           reported_by = COALESCE($9, reported_by),
           reporter_type = COALESCE($10, reporter_type),
           reporter_organization = COALESCE($11, reporter_organization),
           reporter_contact = COALESCE($12, reporter_contact),
           reporter_email = COALESCE($13, reporter_email),
           affected_people = COALESCE($14, affected_people),
           estimated_damage = COALESCE($15, estimated_damage)
       WHERE id = $16
       RETURNING *`,
      [title, description, category, severity, status, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, affected_people, estimated_damage, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    // Log activity
    await pool.query(
      'INSERT INTO activity_log (incident_id, action, details) VALUES ($1, $2, $3)',
      [id, 'UPDATED', `Status changed to ${status || 'unchanged'}`]
    );

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE incident
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query('DELETE FROM incidents WHERE id = $1 RETURNING id', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    res.json({ message: 'Incident deleted', id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// CREATIVE OPERATIONS

// PATCH quick status update
router.patch('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const allowed = ['reported', 'verified', 'responding', 'resolved'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid status value' });
    }

    const result = await pool.query(
      `UPDATE incidents SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *`,
      [status, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    await pool.query(
      'INSERT INTO activity_log (incident_id, action, details) VALUES ($1, $2, $3)',
      [id, 'STATUS_CHANGE', `Status updated to ${status.toUpperCase()}`]
    );

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST deploy responder unit to incident
router.post('/:id/responses', async (req, res) => {
  try {
    const { id } = req.params;
    const { responder_name, response_type, resources_deployed, notes, team_size = 4 } = req.body;

    if (!responder_name || !response_type) {
      return res.status(400).json({ error: 'responder_name and response_type are required' });
    }

    const check = await pool.query('SELECT id, status FROM incidents WHERE id = $1', [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: 'Incident not found' });
    }

    const responseRow = await pool.query(
      `INSERT INTO responses (incident_id, responder_name, response_type, status, resources_deployed, notes)
       VALUES ($1, $2, $3, 'active', $4, $5)
       RETURNING *`,
      [id, responder_name.trim(), response_type.trim(), resources_deployed || '', notes || '']
    );

    const addedCount = Math.max(1, parseInt(team_size, 10) || 4);
    const nextStatus = check.rows[0].status === 'reported' || check.rows[0].status === 'verified' ? 'responding' : check.rows[0].status;

    await pool.query(
      `UPDATE incidents
       SET responders_count = COALESCE(responders_count, 0) + $1,
           status = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [addedCount, nextStatus, id]
    );

    await pool.query(
      'INSERT INTO activity_log (incident_id, action, details) VALUES ($1, $2, $3)',
      [id, 'DISPATCHED', `${responder_name.trim()} (${response_type.trim()}, +${addedCount} personnel) deployed${resources_deployed ? ` with ${resources_deployed}` : ''}`]
    );

    res.status(201).json(responseRow.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST Bulk status update
router.post('/bulk/update-status', async (req, res) => {
  try {
    const { incident_ids, new_status } = req.body;

    if (!Array.isArray(incident_ids) || incident_ids.length === 0 || !new_status) {
      return res.status(400).json({ error: 'Invalid request' });
    }

    const placeholders = incident_ids.map((_, i) => `$${i + 2}`).join(', ');
    const result = await pool.query(
      `UPDATE incidents SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id IN (${placeholders}) RETURNING id, status`,
      [new_status, ...incident_ids]
    );

    res.json({ updated: result.rows.length, incidents: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET heatmap data (for visualization)
router.get('/map/heatmap', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT latitude, longitude, severity, category, COUNT(*) as count
       FROM incidents WHERE status != 'resolved'
       GROUP BY latitude, longitude, severity, category`
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET nearby incidents
router.get('/map/nearby', async (req, res) => {
  try {
    const { latitude, longitude, radius_km = 10 } = req.query;

    const result = await pool.query(
      `SELECT *, 
       (3959 * acos(cos(radians($1)) * cos(radians(latitude)) * 
        cos(radians(longitude) - radians($2)) + 
        sin(radians($1)) * sin(radians(latitude)))) AS distance
       FROM incidents
       WHERE (3959 * acos(cos(radians($1)) * cos(radians(latitude)) * 
              cos(radians(longitude) - radians($2)) + 
              sin(radians($1)) * sin(radians(latitude)))) < $3
       ORDER BY distance`,
      [latitude, longitude, radius_km]
    );

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET export incidents to Excel
router.get('/export/excel', async (req, res) => {
  try {
    const { whereClause, params } = buildIncidentFilterQuery(req.query);
    const result = await pool.query(`SELECT * FROM incidents ${whereClause} ORDER BY created_at DESC`, params);
    const incidents = isPublicView(req) ? result.rows.map(redactForPublic) : result.rows;

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Incidents');

    // Define columns
    worksheet.columns = [
      { header: 'ID', key: 'id', width: 10 },
      { header: 'Title', key: 'title', width: 30 },
      { header: 'Description', key: 'description', width: 50 },
      { header: 'Category', key: 'category', width: 15 },
      { header: 'Severity', key: 'severity', width: 10 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Location', key: 'location_name', width: 25 },
      { header: 'Latitude', key: 'latitude', width: 12 },
      { header: 'Longitude', key: 'longitude', width: 12 },
      { header: 'Reported By', key: 'reported_by', width: 20 },
      { header: 'Reporter Type', key: 'reporter_type', width: 15 },
      { header: 'Organization', key: 'reporter_organization', width: 25 },
      { header: 'Contact', key: 'reporter_contact', width: 15 },
      { header: 'Email', key: 'reporter_email', width: 25 },
      { header: 'Affected People', key: 'affected_people', width: 15 },
      { header: 'Estimated Damage', key: 'estimated_damage', width: 20 },
      { header: 'Created At', key: 'created_at', width: 20 },
      { header: 'Updated At', key: 'updated_at', width: 20 },
    ];

    // Add data
    incidents.forEach(incident => {
      worksheet.addRow({
        id: incident.id,
        title: incident.title,
        description: incident.description,
        category: incident.category,
        severity: incident.severity,
        status: incident.status,
        location_name: incident.location_name,
        latitude: incident.latitude,
        longitude: incident.longitude,
        reported_by: incident.reported_by,
        reporter_type: incident.reporter_type,
        reporter_organization: incident.reporter_organization,
        reporter_contact: incident.reporter_contact,
        reporter_email: incident.reporter_email,
        affected_people: incident.affected_people,
        estimated_damage: incident.estimated_damage,
        created_at: incident.created_at,
        updated_at: incident.updated_at,
      });
    });

    // Style the header row
    worksheet.getRow(1).font = { bold: true };
    worksheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE6E6FA' }
    };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=crisis_incidents_${new Date().toISOString().split('T')[0]}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Error exporting incidents to Excel:', err);
    res.status(500).json({ error: 'Failed to export incidents' });
  }
});

// GET export incidents to PDF
router.get('/export/pdf', async (req, res) => {
  try {
    const { whereClause, params } = buildIncidentFilterQuery(req.query);
    const result = await pool.query(`SELECT * FROM incidents ${whereClause} ORDER BY created_at DESC`, params);
    const incidents = isPublicView(req) ? result.rows.map(redactForPublic) : result.rows;

    const doc = new PDFDocument();
    const filename = `crisis_incidents_${new Date().toISOString().split('T')[0]}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);

    doc.pipe(res);

    // Title
    doc.fontSize(20).text('Crisis Mapping - Incident Report', { align: 'center' });
    doc.moveDown();
    doc.fontSize(12).text(`Generated on: ${new Date().toLocaleString()}`, { align: 'center' });
    doc.moveDown(2);

    // Summary
    doc.fontSize(14).text('Summary:');
    doc.fontSize(10);
    doc.text(`Total Incidents: ${incidents.length}`);
    doc.text(`Critical: ${incidents.filter(i => i.severity === 'critical').length}`);
    doc.text(`High: ${incidents.filter(i => i.severity === 'high').length}`);
    doc.text(`Active: ${incidents.filter(i => i.status !== 'resolved').length}`);
    doc.moveDown();

    // Incidents table
    incidents.forEach((incident, index) => {
      if (index > 0 && index % 5 === 0) {
        doc.addPage();
      }

      doc.fontSize(12).text(`${index + 1}. ${incident.title}`, { underline: true });
      doc.fontSize(10);
      doc.text(`Category: ${incident.category} | Severity: ${incident.severity} | Status: ${incident.status}`);
      doc.text(`Location: ${incident.location_name}`);
      const lat = Number(incident.latitude);
      const lng = Number(incident.longitude);
      doc.text(`Coordinates: ${Number.isFinite(lat) ? lat.toFixed(4) : 'N/A'}, ${Number.isFinite(lng) ? lng.toFixed(4) : 'N/A'}`);
      doc.text(`Reported by: ${incident.reported_by}`);
      doc.text(`Created: ${new Date(incident.created_at).toLocaleString()}`);
      if (incident.description) {
        doc.text(`Description: ${incident.description.substring(0, 200)}${incident.description.length > 200 ? '...' : ''}`);
      }
      doc.moveDown();
    });

    doc.end();
  } catch (err) {
    console.error('Error exporting incidents to PDF:', err);
    res.status(500).json({ error: 'Failed to export incidents' });
  }
});

module.exports = router;
