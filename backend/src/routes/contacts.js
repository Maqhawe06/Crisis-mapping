const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { body, validationResult } = require('express-validator');
const ExcelJS = require('exceljs');
const { MAX_EXPORT_ROWS, parsePagination } = require('../utils/limits');

// Validation middleware for contacts
const validateContact = [
  body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 255 }).withMessage('Name must be at most 255 characters'),
  body('email').isEmail().withMessage('Valid email is required').isLength({ max: 255 }).withMessage('Email must be at most 255 characters'),
  body('subscription_type').optional().isIn(['newsletter', 'alerts', 'updates', 'all']),
];

// POST create new contact
router.post('/', validateContact, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const { name, email, subscription_type = 'newsletter' } = req.body;

    // Check if email already exists
    const existingContact = await pool.query('SELECT id FROM contacts WHERE email = $1', [email]);
    if (existingContact.rows.length > 0) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const result = await pool.query(
      `INSERT INTO contacts (name, email, subscription_type)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [name, email, subscription_type]
    );

    res.status(201).json({
      message: 'Contact registered successfully',
      contact: result.rows[0]
    });
  } catch (err) {
    console.error('Error creating contact:', err);
    res.status(500).json({ error: 'Failed to register contact' });
  }
});

// GET all contacts (admin only)
router.get('/', async (req, res) => {
  try {
    const pagination = parsePagination(req.query, { defaultLimit: 100 });
    if (pagination.error) {
      return res.status(400).json({ error: pagination.error });
    }
    const { limit, offset } = pagination;
    const result = await pool.query(
      'SELECT * FROM contacts WHERE is_active = true ORDER BY created_at DESC LIMIT $1 OFFSET $2',
      [limit, offset]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET export contacts to Excel
router.get('/export', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT name, email, subscription_type, created_at FROM contacts WHERE is_active = true ORDER BY created_at DESC LIMIT $1',
      [MAX_EXPORT_ROWS]
    );

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Contacts');

    // Add headers
    worksheet.columns = [
      { header: 'Name', key: 'name', width: 30 },
      { header: 'Email', key: 'email', width: 40 },
      { header: 'Subscription Type', key: 'subscription_type', width: 20 },
      { header: 'Registration Date', key: 'created_at', width: 20 }
    ];

    // Style headers
    worksheet.getRow(1).font = { bold: true };
    worksheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE6E6FA' }
    };

    // Add data
    result.rows.forEach(contact => {
      worksheet.addRow({
        name: contact.name,
        email: contact.email,
        subscription_type: contact.subscription_type,
        created_at: new Date(contact.created_at).toLocaleDateString()
      });
    });

    // Set response headers
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=crisis_mapping_contacts_${new Date().toISOString().split('T')[0]}.xlsx`);

    // Write to response
    await workbook.xlsx.write(res);
    res.end();

  } catch (err) {
    console.error('Error exporting contacts:', err);
    res.status(500).json({ error: 'Failed to export contacts' });
  }
});

// PATCH update contact (unsubscribe)
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { is_active } = req.body;

    const result = await pool.query(
      'UPDATE contacts SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [is_active, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Contact not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE contact
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM contacts WHERE id = $1', [id]);
    res.json({ message: 'Contact deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;