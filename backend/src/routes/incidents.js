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
  body('reporter_contact').optional().isLength({ max: 20 }),
  body('reporter_email').optional().isEmail(),
];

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
    res.json(result.rows);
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

    res.json({
      ...incident.rows[0],
      responses: responses.rows,
      activity: activity.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST create new incident
router.post('/', validateIncident, upload.single('photo'), async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const { title, description, category, severity, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, affected_people, estimated_damage } = req.body;
    let photo_url = null;

    if (req.file) {
      photo_url = `/uploads/${req.file.filename}`;
    }

    const result = await pool.query(
      `INSERT INTO incidents 
       (title, description, category, severity, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, photo_url, affected_people, estimated_damage)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING *`,
      [title, description, category, severity, latitude, longitude, location_name, reported_by, reporter_type || 'individual', reporter_organization, reporter_contact, reporter_email, photo_url, affected_people || 0, estimated_damage]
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

// POST Bulk status update
router.post('/bulk/update-status', async (req, res) => {
  try {
    const { incident_ids, new_status } = req.body;

    if (!Array.isArray(incident_ids) || !new_status) {
      return res.status(400).json({ error: 'Invalid request' });
    }

    const result = await pool.query(
      `UPDATE incidents SET status = $1 WHERE id = ANY($2) RETURNING id, status`,
      [new_status, incident_ids]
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
