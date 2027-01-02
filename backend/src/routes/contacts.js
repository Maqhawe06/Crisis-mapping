const express = require('express');
const router = express.Router();
const pool = require('../database/db');
const { body, validationResult } = require('express-validator');
const ExcelJS = require('exceljs');
const {
  VALID_CATEGORIES,
  VALID_SEVERITIES,
  generateManageToken,
  normalizeCategories,
  normalizeSeverity,
  normalizeArea,
  serializeContact,
  previewTargetedAlert,
  dispatchManualAlert,
  sendManageLinkEmail,
} = require('../services/alertDispatcher');

// Validation middleware for new contacts
const validateContact = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Valid email is required'),
  body('subscription_type').optional().isIn(['newsletter', 'alerts', 'updates', 'all']),
  body('area_filter').optional().isString().isLength({ max: 255 }),
  body('categories')
    .optional()
    .custom((value) => {
      if (!Array.isArray(value)) {
        throw new Error('Categories must be an array');
      }
      const invalid = value.filter((cat) => !VALID_CATEGORIES.includes(String(cat).toLowerCase()));
      if (invalid.length > 0) {
        throw new Error(`Invalid categories: ${invalid.join(', ')}`);
      }
      return true;
    }),
  body('min_severity')
    .optional()
    .isIn(VALID_SEVERITIES)
    .withMessage('Minimum severity must be low, medium, high, or critical'),
];

// POST create new contact (or send management link if already subscribed)
router.post('/', validateContact, async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const name = String(req.body.name).trim();
    const email = String(req.body.email).trim().toLowerCase();
    const subscriptionType = req.body.subscription_type || 'alerts';
    const areaFilter = normalizeArea(req.body.area_filter);
    const categories = normalizeCategories(req.body.categories);
    const minSeverity = normalizeSeverity(req.body.min_severity, 'low');

    // Check if email already exists — replace dead-end 409 with self-service management link flow
    const existingContact = await pool.query('SELECT * FROM contacts WHERE LOWER(email) = $1', [
      email,
    ]);
    if (existingContact.rows.length > 0) {
      const delivery = await sendManageLinkEmail(existingContact.rows[0]);
      const responsePayload = {
        already_registered: true,
        message:
          'This email is already subscribed. We have sent a link to manage your alert preferences or unsubscribe.',
        delivery_channel: delivery.channel,
      };
      if (delivery.channel === 'dry-run' && delivery.manage_path) {
        responsePayload.manage_path = delivery.manage_path;
      }
      return res.status(200).json(responsePayload);
    }

    const manageToken = generateManageToken();
    const result = await pool.query(
      `INSERT INTO contacts (name, email, subscription_type, area_filter, categories, min_severity, manage_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        name,
        email,
        subscriptionType,
        areaFilter,
        JSON.stringify(categories),
        minSeverity,
        manageToken,
      ]
    );

    res.status(201).json({
      message: 'Contact registered successfully',
      contact: serializeContact(result.rows[0]),
      manage_path: `/subscriptions/manage/${manageToken}`,
    });
  } catch (err) {
    console.error('Error creating contact:', err);
    res.status(500).json({ error: 'Failed to register contact' });
  }
});

// POST request a tokenized management link by email
router.post(
  '/request-manage-link',
  [body('email').isEmail().withMessage('Valid email is required')],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const email = String(req.body.email).trim().toLowerCase();
      const existing = await pool.query('SELECT * FROM contacts WHERE LOWER(email) = $1', [email]);

      if (existing.rows.length === 0) {
        return res.status(200).json({
          sent: false,
          message:
            'If that email address is registered, we have sent a link to manage preferences or unsubscribe.',
        });
      }

      const delivery = await sendManageLinkEmail(existing.rows[0]);
      const responsePayload = {
        sent: true,
        delivery_channel: delivery.channel,
        message:
          'If that email address is registered, we have sent a link to manage preferences or unsubscribe.',
      };
      if (delivery.channel === 'dry-run' && delivery.manage_path) {
        responsePayload.manage_path = delivery.manage_path;
      }
      return res.status(200).json(responsePayload);
    } catch (err) {
      console.error('Error sending manage link:', err);
      res.status(500).json({ error: 'Failed to process preference link request' });
    }
  }
);

// GET subscriber preferences by management token
router.get('/manage/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) {
      return res.status(400).json({ error: 'Invalid management token' });
    }

    const result = await pool.query('SELECT * FROM contacts WHERE manage_token = $1', [token]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Subscription management link is invalid or expired' });
    }

    res.json({ contact: serializeContact(result.rows[0]) });
  } catch (err) {
    console.error('Error loading subscription preferences:', err);
    res.status(500).json({ error: 'Failed to load subscription preferences' });
  }
});

// PATCH update subscriber preferences or unsubscribe via management token
router.patch('/manage/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) {
      return res.status(400).json({ error: 'Invalid management token' });
    }

    const existingResult = await pool.query('SELECT * FROM contacts WHERE manage_token = $1', [
      token,
    ]);
    if (existingResult.rows.length === 0) {
      return res.status(404).json({ error: 'Subscription management link is invalid or expired' });
    }

    const current = existingResult.rows[0];
    const nextName =
      typeof req.body.name === 'string' && req.body.name.trim()
        ? req.body.name.trim()
        : current.name;
    const nextArea =
      req.body.area_filter !== undefined
        ? normalizeArea(req.body.area_filter)
        : normalizeArea(current.area_filter);
    const nextCategories =
      req.body.categories !== undefined
        ? normalizeCategories(req.body.categories)
        : normalizeCategories(current.categories);
    const nextMinSeverity =
      req.body.min_severity !== undefined
        ? normalizeSeverity(req.body.min_severity, normalizeSeverity(current.min_severity, 'low'))
        : normalizeSeverity(current.min_severity, 'low');
    const nextIsActive =
      typeof req.body.is_active === 'boolean' ? req.body.is_active : Boolean(current.is_active);
    const nextSubscriptionType =
      typeof req.body.subscription_type === 'string' &&
      ['newsletter', 'alerts', 'updates', 'all'].includes(req.body.subscription_type)
        ? req.body.subscription_type
        : current.subscription_type || 'alerts';

    const updated = await pool.query(
      `UPDATE contacts
       SET name = $1,
           area_filter = $2,
           categories = $3,
           min_severity = $4,
           is_active = $5,
           subscription_type = $6,
           updated_at = CURRENT_TIMESTAMP
       WHERE manage_token = $7
       RETURNING *`,
      [
        nextName,
        nextArea,
        JSON.stringify(nextCategories),
        nextMinSeverity,
        nextIsActive,
        nextSubscriptionType,
        token,
      ]
    );

    const contact = serializeContact(updated.rows[0]);
    const message =
      req.body.is_active === false
        ? 'You have been unsubscribed from crisis alerts.'
        : req.body.is_active === true && !Boolean(current.is_active)
          ? 'Your crisis alert subscription has been reactivated.'
          : 'Your alert preferences have been updated.';

    res.json({ message, contact });
  } catch (err) {
    console.error('Error updating subscription preferences:', err);
    res.status(500).json({ error: 'Failed to update subscription preferences' });
  }
});

// POST preview matched subscriber count for a manual targeted alert
router.post('/alerts/preview', async (req, res) => {
  try {
    const { area = '', category = '', severity = '' } = req.body || {};
    const preview = await previewTargetedAlert({
      area: normalizeArea(area),
      category: String(category || '').trim().toLowerCase(),
      severity: severity ? normalizeSeverity(severity, '') : '',
    });
    res.json(preview);
  } catch (err) {
    console.error('Error previewing targeted alert:', err);
    res.status(500).json({ error: 'Failed to preview matched subscribers' });
  }
});

// POST send manual targeted alert to matching active subscribers
router.post(
  '/alerts/send',
  [
    body('subject').trim().notEmpty().withMessage('Subject is required'),
    body('message').trim().notEmpty().withMessage('Message is required'),
    body('area').optional().isString(),
    body('category').optional().isString(),
    body('severity').optional().isIn(['', ...VALID_SEVERITIES]),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const { subject, message, area = '', category = '', severity = 'high' } = req.body;
      const summary = await dispatchManualAlert({
        subject: String(subject).trim(),
        message: String(message).trim(),
        area: normalizeArea(area),
        category: String(category || '').trim().toLowerCase(),
        severity: severity ? normalizeSeverity(severity, 'high') : 'high',
      });

      res.json({
        ...summary,
        message:
          summary.matched_count === 0
            ? 'No active subscribers matched the selected filters.'
            : summary.channel === 'dry-run'
              ? `Recorded dry-run alert for ${summary.sent_count} matched subscriber(s).`
              : `Dispatched alert to ${summary.sent_count} of ${summary.matched_count} matched subscriber(s).`,
      });
    } catch (err) {
      console.error('Error sending manual alert:', err);
      res.status(500).json({ error: 'Failed to dispatch targeted alert' });
    }
  }
);

// GET all contacts (admin view with optional filters)
router.get('/', async (req, res) => {
  try {
    const {
      limit = 200,
      offset = 0,
      status = 'all',
      area = '',
      category = '',
      search = '',
    } = req.query;

    const result = await pool.query('SELECT * FROM contacts ORDER BY created_at DESC');
    let contacts = result.rows.map((row) => serializeContact(row));

    if (status === 'active') {
      contacts = contacts.filter((c) => c.is_active);
    } else if (status === 'inactive') {
      contacts = contacts.filter((c) => !c.is_active);
    }

    const areaTerm = String(area || '').trim().toLowerCase();
    if (areaTerm) {
      contacts = contacts.filter((c) => c.area_filter.toLowerCase().includes(areaTerm));
    }

    const categoryTerm = String(category || '').trim().toLowerCase();
    if (categoryTerm && VALID_CATEGORIES.includes(categoryTerm)) {
      contacts = contacts.filter(
        (c) => c.categories.length === 0 || c.categories.includes(categoryTerm)
      );
    }

    const searchTerm = String(search || '').trim().toLowerCase();
    if (searchTerm) {
      contacts = contacts.filter(
        (c) =>
          c.name.toLowerCase().includes(searchTerm) ||
          c.email.toLowerCase().includes(searchTerm) ||
          c.area_filter.toLowerCase().includes(searchTerm)
      );
    }

    const start = Math.max(0, parseInt(offset, 10) || 0);
    const maxCount = Math.max(1, parseInt(limit, 10) || 200);
    res.json(contacts.slice(start, start + maxCount));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET export contacts to Excel (including alert filter columns)
router.get('/export', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT name, email, subscription_type, area_filter, categories, min_severity, is_active, created_at FROM contacts ORDER BY created_at DESC'
    );

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Contacts');

    // Add headers
    worksheet.columns = [
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Email', key: 'email', width: 36 },
      { header: 'Area / Ward', key: 'area_filter', width: 24 },
      { header: 'Incident Categories', key: 'categories', width: 32 },
      { header: 'Minimum Severity', key: 'min_severity', width: 18 },
      { header: 'Subscription Type', key: 'subscription_type', width: 18 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Registration Date', key: 'created_at', width: 20 },
    ];

    // Style headers
    worksheet.getRow(1).font = { bold: true };
    worksheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE6E6FA' },
    };

    // Add data
    result.rows.forEach((rawContact) => {
      const contact = serializeContact(rawContact);
      worksheet.addRow({
        name: contact.name,
        email: contact.email,
        area_filter: contact.area_filter || 'All areas',
        categories: contact.categories.length > 0 ? contact.categories.join(', ') : 'All categories',
        min_severity: contact.min_severity,
        subscription_type: contact.subscription_type,
        status: contact.is_active ? 'Active' : 'Unsubscribed',
        created_at: new Date(contact.created_at).toLocaleDateString(),
      });
    });

    // Set response headers
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename=crisis_mapping_contacts_${new Date().toISOString().split('T')[0]}.xlsx`
    );

    // Write to response
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('Error exporting contacts:', err);
    res.status(500).json({ error: 'Failed to export contacts' });
  }
});

// PATCH update contact (toggle active status)
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { is_active } = req.body;

    if (typeof is_active !== 'boolean') {
      return res.status(400).json({ error: 'is_active boolean is required' });
    }

    const result = await pool.query(
      'UPDATE contacts SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [is_active, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Contact not found' });
    }

    res.json(serializeContact(result.rows[0]));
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
