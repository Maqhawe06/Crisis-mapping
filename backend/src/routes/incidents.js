const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { body, validationResult } = require('express-validator');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

// Setup multer for file uploads
const upload = multer({ dest: path.join(__dirname, '../../uploads/') });

// Validation middleware for incident creation (POST)
const ALLOWED_CATEGORIES = ['flood', 'earthquake', 'fire', 'conflict', 'displacement', 'disease', 'infrastructure', 'other'];
const ALLOWED_SEVERITIES = ['low', 'medium', 'high', 'critical'];
const ALLOWED_STATUSES = ['reported', 'verified', 'responding', 'resolved'];
const ALLOWED_REPORTER_TYPES = ['individual', 'organization', 'emergency', 'government', 'media', 'other'];

const validateIncident = [
  body('title').trim().notEmpty().withMessage('Incident title is required'),
  body('category').isIn(ALLOWED_CATEGORIES).withMessage('Please select a valid category'),
  body('severity').isIn(ALLOWED_SEVERITIES).withMessage('Please select a valid severity'),
  body('latitude').isFloat({ min: -90, max: 90 }).withMessage('Latitude must be a number between -90 and 90'),
  body('longitude').isFloat({ min: -180, max: 180 }).withMessage('Longitude must be a number between -180 and 180'),
  body('location_name').trim().notEmpty().withMessage('Location name is required'),
  body('reported_by').trim().notEmpty().withMessage('Reporter name is required'),
  body('reporter_type').optional({ values: 'falsy' }).isIn(ALLOWED_REPORTER_TYPES).withMessage('Please select a valid reporter type'),
  body('reporter_contact').optional({ values: 'falsy' }).isLength({ max: 20 }).withMessage('Contact number must be 20 characters or fewer'),
  body('reporter_email').optional({ values: 'falsy' }).isEmail().withMessage('Please enter a valid email address'),
];

// Partial-update validation middleware for incident editing (PATCH)
const validateIncidentUpdate = [
  body('title').optional().trim().notEmpty().withMessage('Incident title cannot be empty'),
  body('category').optional().isIn(ALLOWED_CATEGORIES).withMessage('Please select a valid category'),
  body('severity').optional().isIn(ALLOWED_SEVERITIES).withMessage('Please select a valid severity'),
  body('status').optional().isIn(ALLOWED_STATUSES).withMessage('Please select a valid status'),
  body('latitude').optional().isFloat({ min: -90, max: 90 }).withMessage('Latitude must be a number between -90 and 90'),
  body('longitude').optional().isFloat({ min: -180, max: 180 }).withMessage('Longitude must be a number between -180 and 180'),
  body('location_name').optional().trim().notEmpty().withMessage('Location name cannot be empty'),
  body('reported_by').optional().trim().notEmpty().withMessage('Reporter name cannot be empty'),
  body('reporter_type').optional({ values: 'falsy' }).isIn(ALLOWED_REPORTER_TYPES).withMessage('Please select a valid reporter type'),
  body('reporter_contact').optional({ values: 'falsy' }).isLength({ max: 20 }).withMessage('Contact number must be 20 characters or fewer'),
  body('reporter_email').optional({ values: 'falsy' }).isEmail().withMessage('Please enter a valid email address'),
  body('affected_people').optional({ values: 'falsy' }).isInt({ min: 0 }).withMessage('Affected people must be a non-negative integer'),
];

function removeUploadedFile(file) {
  if (file && file.path) {
    fs.unlink(file.path, (err) => {
      if (err && err.code !== 'ENOENT') {
        console.error('Failed to remove temporary uploaded file:', err);
      }
    });
  }
}

function formatValidationErrors(errors) {
  const formattedErrors = errors.array().map((err) => ({
    field: err.path || err.param || 'general',
    message: err.msg,
    value: err.value,
  }));
  const fieldErrors = {};
  for (const err of formattedErrors) {
    if (!fieldErrors[err.field]) {
      fieldErrors[err.field] = err.message;
    }
  }
  return {
    error: 'Validation failed',
    message: 'Please review the highlighted fields and correct any errors.',
    errors: formattedErrors,
    fieldErrors,
  };
}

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

// Known local gazetteer for instant WhatsApp/SMS geolocation
const KNOWN_LOCATIONS = [
  { key: 'khami', name: 'Khami / Pumula South, Bulawayo', lat: -20.1492, lng: 28.4981 },
  { key: 'pumula', name: 'Pumula, Bulawayo', lat: -20.1550, lng: 28.4900 },
  { key: 'cowdray', name: 'Cowdray Park, Bulawayo', lat: -20.0885, lng: 28.5162 },
  { key: 'luveve', name: 'Luveve, Bulawayo', lat: -20.1114, lng: 28.5256 },
  { key: 'nkulumane', name: 'Nkulumane, Bulawayo', lat: -20.1865, lng: 28.5290 },
  { key: 'nketa', name: 'Nketa, Bulawayo', lat: -20.2010, lng: 28.5410 },
  { key: 'makokoba', name: 'Makokoba, Bulawayo', lat: -20.1620, lng: 28.5540 },
  { key: 'mpilo', name: 'Mpilo / Mzilikazi, Bulawayo', lat: -20.1355, lng: 28.5678 },
  { key: 'mzilikazi', name: 'Mzilikazi, Bulawayo', lat: -20.1420, lng: 28.5620 },
  { key: 'matobo', name: 'Matobo Hills, Matabeleland South', lat: -20.4310, lng: 28.5120 },
  { key: 'umguza', name: 'Umguza Crossing, Victoria Falls Rd', lat: -20.0680, lng: 28.5910 },
  { key: 'hillside', name: 'Hillside, Bulawayo', lat: -20.1940, lng: 28.6095 },
  { key: 'belmont', name: 'Belmont Industrial, Bulawayo', lat: -20.1725, lng: 28.5742 },
  { key: 'egodini', name: 'Egodini / CBD, Bulawayo', lat: -20.1538, lng: 28.5835 },
  { key: 'cbd', name: 'Bulawayo CBD', lat: -20.1500, lng: 28.5833 },
  { key: 'kumalo', name: 'Suburbs / Kumalo, Bulawayo', lat: -20.1450, lng: 28.6040 },
  { key: 'entumbane', name: 'Entumbane, Bulawayo', lat: -20.1280, lng: 28.5450 },
  { key: 'emakhandeni', name: 'Emakhandeni, Bulawayo', lat: -20.1180, lng: 28.5140 },
  { key: 'tsholotsho', name: 'Tsholotsho District', lat: -19.7700, lng: 27.7500 },
  { key: 'gwanda', name: 'Gwanda, Matabeleland South', lat: -20.9333, lng: 29.0000 },
  { key: 'lupane', name: 'Lupane, Matabeleland North', lat: -18.9315, lng: 27.8070 },
  { key: 'harare', name: 'Harare Metro', lat: -17.8252, lng: 31.0335 },
];

// POST WhatsApp / SMS free-text message parser
router.post('/parse-message', (req, res) => {
  const { message = '' } = req.body;
  const text = String(message).trim();
  if (!text) {
    return res.status(400).json({ error: 'Message text is required' });
  }

  const lower = text.toLowerCase();

  // 1. Category detection
  let category = 'other';
  if (/(flood|water rising|submerged|river|bridge washed|overflow|rain|cyclone|storm)/.test(lower)) category = 'flood';
  else if (/(fire|wildfire|veld|burning|flames|smoke|blaze)/.test(lower)) category = 'fire';
  else if (/(cholera|diarrhea|outbreak|clinic|vaccine|malaria|disease|epidemic|medical|health)/.test(lower)) category = 'disease';
  else if (/(pipe|water main|power|transformer|blackout|culvert|road|sinkhole|substation|outage)/.test(lower)) category = 'infrastructure';
  else if (/(displaced|shelter|homeless|roof|evacuat|tents|blankets|tarpaulin)/.test(lower)) category = 'displacement';
  else if (/(tremor|earthquake|quake|seismic)/.test(lower)) category = 'earthquake';
  else if (/(clash|riot|conflict|violence|armed|dispute|crowd)/.test(lower)) category = 'conflict';

  // 2. Severity detection
  let severity = 'medium';
  if (/(urgent|critical|sos|emergency|life.?threatening|trapped|stranded|collapsed|fatal|death|severe|immediately)/.test(lower)) severity = 'critical';
  else if (/(major|heavy|serious|high|hundreds|burst|outbreak|evacuat|need)/.test(lower)) severity = 'high';
  else if (/(minor|small|contained|resolved|low)/.test(lower)) severity = 'low';

  // 3. Coordinates extraction or local gazetteer match
  let latitude = -20.1500;
  let longitude = 28.5833;
  let location_name = 'Bulawayo (Unpinned - Verify on Map)';
  let locationMatched = false;

  const coordMatch = text.match(/(-?\d{1,2}\.\d{3,})\s*[,\s]\s*(-?\d{1,3}\.\d{3,})/);
  if (coordMatch) {
    latitude = parseFloat(coordMatch[1]);
    longitude = parseFloat(coordMatch[2]);
    location_name = `GPS (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
    locationMatched = true;
  }

  for (const loc of KNOWN_LOCATIONS) {
    if (lower.includes(loc.key)) {
      if (!locationMatched) {
        latitude = loc.lat;
        longitude = loc.lng;
      }
      location_name = loc.name;
      locationMatched = true;
      break;
    }
  }

  // 4. Affected people & SADD extraction
  let affected_people = 0;
  const peopleMatch = lower.match(/(\d[\d,]*)\s*(people|persons|residents|families|households|stranded|affected|villagers|commuters)/);
  if (peopleMatch) {
    const rawNum = parseInt(peopleMatch[1].replace(/,/g, ''), 10);
    affected_people = /(families|households)/.test(peopleMatch[2]) ? rawNum * 4 : rawNum;
  }

  const childrenMatch = lower.match(/(\d+)\s*(children|kids|infants|pupils|students)/);
  const womenMatch = lower.match(/(\d+)\s*(women|mothers|pregnant)/);
  const elderlyMatch = lower.match(/(\d+)\s*(elderly|seniors|aged)/);
  const pwdMatch = lower.match(/(\d+)\s*(disabled|disabilities|wheelchair|pwd)/);

  const affected_children = childrenMatch ? parseInt(childrenMatch[1], 10) : 0;
  const affected_women = womenMatch ? parseInt(womenMatch[1], 10) : 0;
  const affected_elderly = elderlyMatch ? parseInt(elderlyMatch[1], 10) : 0;
  const affected_disabilities = pwdMatch ? parseInt(pwdMatch[1], 10) : 0;

  if (affected_people === 0) {
    affected_people = affected_children + affected_women + affected_elderly + affected_disabilities;
  }

  // 5. Generate concise title
  const firstSentence = text.split(/[.!\n]/)[0].trim();
  const title = firstSentence.length > 72
    ? `${firstSentence.slice(0, 69)}...`
    : firstSentence || `${category.toUpperCase()} Alert at ${location_name}`;

  res.json({
    title,
    description: text,
    category,
    severity,
    latitude,
    longitude,
    location_name,
    location_matched: locationMatched,
    affected_people,
    affected_women,
    affected_children,
    affected_elderly,
    affected_disabilities,
    source_channel: 'whatsapp',
  });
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
    const result = await pool.query('SELECT * FROM incidents ORDER BY created_at DESC');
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
    const { category, severity, status, limit = 50, offset = 0 } = req.query;
    let query = 'SELECT * FROM incidents WHERE 1=1';
    const params = [];

    if (category) {
      query += ' AND category = $' + (params.length + 1);
      params.push(category);
    }
    if (severity) {
      query += ' AND severity = $' + (params.length + 1);
      params.push(severity);
    }
    if (status) {
      query += ' AND status = $' + (params.length + 1);
      params.push(status);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2);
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
    removeUploadedFile(req.file);
    return res.status(400).json(formatValidationErrors(errors));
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
    removeUploadedFile(req.file);
    res.status(500).json({
      error: 'Internal server error',
      message: err.message || 'Failed to save incident.',
    });
  }
});

// PATCH update incident
router.patch('/:id', validateIncidentUpdate, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json(formatValidationErrors(errors));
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
           estimated_damage = COALESCE($15, estimated_damage),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $16
       RETURNING *`,
      [title, description, category, severity, status, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, affected_people, estimated_damage, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: 'Incident not found',
        message: 'The requested incident could not be found.',
      });
    }

    // Log activity
    await pool.query(
      'INSERT INTO activity_log (incident_id, action, details) VALUES ($1, $2, $3)',
      [id, 'UPDATED', `Status changed to ${status || 'unchanged'}`]
    );

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({
      error: 'Internal server error',
      message: err.message || 'Failed to update incident.',
    });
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
    const { category, severity, status, start_date, end_date } = req.query;

    let query = 'SELECT * FROM incidents WHERE 1=1';
    const params = [];

    if (category) {
      query += ' AND category = $' + (params.length + 1);
      params.push(category);
    }
    if (severity) {
      query += ' AND severity = $' + (params.length + 1);
      params.push(severity);
    }
    if (status) {
      query += ' AND status = $' + (params.length + 1);
      params.push(status);
    }
    if (start_date) {
      query += ' AND created_at >= $' + (params.length + 1);
      params.push(start_date);
    }
    if (end_date) {
      query += ' AND created_at <= $' + (params.length + 1);
      params.push(end_date);
    }

    query += ' ORDER BY created_at DESC';

    const result = await pool.query(query, params);
    const incidents = result.rows;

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
    const { category, severity, status, start_date, end_date } = req.query;

    let query = 'SELECT * FROM incidents WHERE 1=1';
    const params = [];

    if (category) {
      query += ' AND category = $' + (params.length + 1);
      params.push(category);
    }
    if (severity) {
      query += ' AND severity = $' + (params.length + 1);
      params.push(severity);
    }
    if (status) {
      query += ' AND severity = $' + (params.length + 1);
      params.push(severity);
    }
    if (status) {
      query += ' AND status = $' + (params.length + 1);
      params.push(status);
    }
    if (start_date) {
      query += ' AND created_at >= $' + (params.length + 1);
      params.push(start_date);
    }
    if (end_date) {
      query += ' AND created_at <= $' + (params.length + 1);
      params.push(end_date);
    }

    query += ' ORDER BY created_at DESC';

    const result = await pool.query(query, params);
    const incidents = result.rows;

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
      doc.text(`Coordinates: ${incident.latitude.toFixed(4)}, ${incident.longitude.toFixed(4)}`);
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
