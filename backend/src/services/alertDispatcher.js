const crypto = require('crypto');
const net = require('net');
const tls = require('tls');
const pool = require('../database/db');

const VALID_CATEGORIES = [
  'flood',
  'earthquake',
  'fire',
  'conflict',
  'displacement',
  'disease',
  'infrastructure',
  'other',
];

const VALID_SEVERITIES = ['low', 'medium', 'high', 'critical'];

const SEVERITY_RANK = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

const SENSITIVE_CATEGORIES = new Set(['conflict', 'displacement', 'disease']);

function generateManageToken() {
  return crypto.randomBytes(24).toString('hex');
}

function normalizeCategories(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed;
      } else {
        list = raw.split(',');
      }
    } catch (_) {
      list = raw.split(',');
    }
  }

  const seen = new Set();
  const normalized = [];
  for (const item of list) {
    const val = String(item || '').trim().toLowerCase();
    if (VALID_CATEGORIES.includes(val) && !seen.has(val)) {
      seen.add(val);
      normalized.push(val);
    }
  }
  return normalized;
}

function normalizeSeverity(raw, fallback = 'low') {
  const val = String(raw || '').trim().toLowerCase();
  return VALID_SEVERITIES.includes(val) ? val : fallback;
}

function normalizeArea(raw) {
  return String(raw || '').trim();
}

function serializeContact(row, options = {}) {
  if (!row) return null;
  const serialized = {
    id: row.id,
    name: row.name,
    email: row.email,
    subscription_type: row.subscription_type || 'alerts',
    area_filter: normalizeArea(row.area_filter),
    categories: normalizeCategories(row.categories),
    min_severity: normalizeSeverity(row.min_severity, 'low'),
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (options.includeManageToken && row.manage_token) {
    serialized.manage_token = row.manage_token;
  }
  return serialized;
}

function getAppBaseUrl() {
  const raw = process.env.APP_BASE_URL || process.env.CORS_ORIGIN || 'http://localhost:3000';
  return String(raw).replace(/\/+$/, '');
}

function getDeliveryChannel() {
  if (process.env.ALERT_WEBHOOK_URL && process.env.ALERT_WEBHOOK_URL.trim()) {
    return 'webhook';
  }
  if (process.env.SMTP_HOST && process.env.SMTP_HOST.trim()) {
    return 'smtp';
  }
  return 'dry-run';
}

/**
 * Determine whether an active subscriber matches a given incident or manual alert criteria.
 * @param {object} contact - DB contact row or serialized contact
 * @param {object} criteria - { category?: string, severity?: string, area?: string, location_name?: string }
 */
function matchesSubscriber(contact, criteria = {}) {
  if (!contact || !Boolean(contact.is_active)) {
    return false;
  }

  // 1. Minimum severity filter
  const subscriberMinRank = SEVERITY_RANK[normalizeSeverity(contact.min_severity, 'low')] || 1;
  const targetSeverity = criteria.severity ? normalizeSeverity(criteria.severity, 'low') : null;
  if (targetSeverity) {
    const targetRank = SEVERITY_RANK[targetSeverity] || 1;
    if (targetRank < subscriberMinRank) {
      return false;
    }
  }

  // 2. Incident category filter (empty subscriber categories = all categories)
  const subscriberCategories = normalizeCategories(contact.categories);
  const targetCategory = criteria.category ? String(criteria.category).trim().toLowerCase() : '';
  if (targetCategory && subscriberCategories.length > 0) {
    if (!subscriberCategories.includes(targetCategory)) {
      return false;
    }
  }

  // 3. Case-insensitive area / ward filter (empty subscriber area_filter = all areas)
  const subscriberArea = normalizeArea(contact.area_filter);
  const targetArea = normalizeArea(criteria.location_name || criteria.area || '');
  if (subscriberArea) {
    if (!targetArea) {
      if (!criteria.allowBlankArea) {
        return false;
      }
    } else {
      const targetLower = targetArea.toLowerCase();
      const areaTokens = subscriberArea
        .split(',')
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean);
      const matchedArea = areaTokens.some(
        (token) => targetLower.includes(token) || token.includes(targetLower)
      );
      if (!matchedArea) {
        return false;
      }
    }
  }

  return true;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildManageLinks(contact) {
  const baseUrl = getAppBaseUrl();
  const token = contact.manage_token;
  const manageUrl = `${baseUrl}/subscriptions/manage/${token}`;
  const unsubscribeUrl = `${manageUrl}?action=unsubscribe`;
  return { manageUrl, unsubscribeUrl };
}

/**
 * Build a Do-No-Harm-safe incident alert email.
 * Never includes reporter PII (reported_by, reporter_contact, reporter_email)
 * and omits exact coordinates for sensitive categories.
 */
function buildIncidentAlertEmail(incident, contact, eventType = 'incident_created') {
  const { manageUrl, unsubscribeUrl } = buildManageLinks(contact);
  const severityLabel = String(incident.severity || 'medium').toUpperCase();
  const categoryLabel = String(incident.category || 'other');
  const statusLabel = String(incident.status || 'reported').toUpperCase();
  const isStatusUpdate = eventType === 'incident_status_updated';
  const actionHeading = isStatusUpdate
    ? `Incident Status Updated (${statusLabel})`
    : 'New Crisis Incident Reported';

  const subject = `[${severityLabel} ALERT] ${incident.title} — ${incident.location_name}`;

  const safeDescription = incident.description
    ? String(incident.description).slice(0, 500)
    : 'No additional details provided.';

  const affectedLine =
    Number(incident.affected_people) > 0
      ? `Estimated affected people: ${Number(incident.affected_people)}`
      : null;

  const includeCoords =
    !SENSITIVE_CATEGORIES.has(categoryLabel.toLowerCase()) &&
    Number.isFinite(Number(incident.latitude)) &&
    Number.isFinite(Number(incident.longitude));

  const coordsLine = includeCoords
    ? `Coordinates: ${Number(incident.latitude).toFixed(4)}, ${Number(incident.longitude).toFixed(4)}`
    : null;

  const textLines = [
    `Hello ${contact.name},`,
    '',
    `${actionHeading}:`,
    `Title: ${incident.title}`,
    `Category: ${categoryLabel}`,
    `Severity: ${severityLabel}`,
    `Status: ${statusLabel}`,
    `Location: ${incident.location_name}`,
    ...(affectedLine ? [affectedLine] : []),
    ...(coordsLine ? [coordsLine] : []),
    '',
    `Summary: ${safeDescription}`,
    '',
    'Reporter details are omitted in accordance with Do No Harm privacy standards.',
    '',
    `Manage your alert preferences: ${manageUrl}`,
    `One-click unsubscribe: ${unsubscribeUrl}`,
  ];

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; color: #1e293b;">
      <div style="background: #b91c1c; color: #ffffff; padding: 16px 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">${escapeHtml(actionHeading)}</h2>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <p>Hello ${escapeHtml(contact.name)},</p>
        <p style="margin: 12px 0;"><strong>${escapeHtml(incident.title)}</strong></p>
        <ul style="padding-left: 18px; line-height: 1.6;">
          <li><strong>Category:</strong> ${escapeHtml(categoryLabel)}</li>
          <li><strong>Severity:</strong> ${escapeHtml(severityLabel)}</li>
          <li><strong>Status:</strong> ${escapeHtml(statusLabel)}</li>
          <li><strong>Location:</strong> ${escapeHtml(incident.location_name)}</li>
          ${affectedLine ? `<li>${escapeHtml(affectedLine)}</li>` : ''}
          ${coordsLine ? `<li>${escapeHtml(coordsLine)}</li>` : ''}
        </ul>
        <p>${escapeHtml(safeDescription)}</p>
        <p style="font-size: 12px; color: #64748b;">
          Reporter details are omitted in accordance with Do No Harm privacy standards.
        </p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
        <p style="font-size: 12px; color: #64748b;">
          <a href="${escapeHtml(manageUrl)}">Manage Alert Preferences</a> &nbsp;|&nbsp;
          <a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe in one click</a>
        </p>
      </div>
    </div>
  `.trim();

  return {
    to: contact.email,
    subject,
    text: textLines.join('\n'),
    html,
    manageUrl,
    unsubscribeUrl,
  };
}

function buildManualAlertEmail(payload, contact) {
  const { manageUrl, unsubscribeUrl } = buildManageLinks(contact);
  const severityLabel = payload.severity ? String(payload.severity).toUpperCase() : 'INFO';
  const subject = `[${severityLabel} EOC ALERT] ${payload.subject}`;

  const textLines = [
    `Hello ${contact.name},`,
    '',
    payload.message,
    '',
    ...(payload.area ? [`Target Area: ${payload.area}`] : []),
    ...(payload.category ? [`Category: ${payload.category}`] : []),
    `Severity: ${severityLabel}`,
    '',
    `Manage your alert preferences: ${manageUrl}`,
    `One-click unsubscribe: ${unsubscribeUrl}`,
  ];

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; color: #1e293b;">
      <div style="background: #b91c1c; color: #ffffff; padding: 16px 20px; border-radius: 8px 8px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">${escapeHtml(payload.subject)}</h2>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
        <p>Hello ${escapeHtml(contact.name)},</p>
        <p style="white-space: pre-line;">${escapeHtml(payload.message)}</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
        <p style="font-size: 12px; color: #64748b;">
          <a href="${escapeHtml(manageUrl)}">Manage Alert Preferences</a> &nbsp;|&nbsp;
          <a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe in one click</a>
        </p>
      </div>
    </div>
  `.trim();

  return {
    to: contact.email,
    subject,
    text: textLines.join('\n'),
    html,
    manageUrl,
    unsubscribeUrl,
  };
}

function buildManageLinkEmail(contact) {
  const { manageUrl, unsubscribeUrl } = buildManageLinks(contact);
  const subject = 'Manage Your Crisis Mapping Alert Preferences';

  const text = [
    `Hello ${contact.name},`,
    '',
    'Use the link below to update your Crisis Mapping area, category, or severity alert filters, or to unsubscribe at any time:',
    `Manage Preferences: ${manageUrl}`,
    `One-click Unsubscribe: ${unsubscribeUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; color: #1e293b;">
      <h2>Manage Your Crisis Mapping Alerts</h2>
      <p>Hello ${escapeHtml(contact.name)},</p>
      <p>Use the link below to update your area, category, or severity filters, or unsubscribe in one click:</p>
      <p>
        <a href="${escapeHtml(manageUrl)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;">
          Manage Alert Preferences
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b;">
        Or <a href="${escapeHtml(unsubscribeUrl)}">unsubscribe immediately</a>.
      </p>
    </div>
  `.trim();

  return {
    to: contact.email,
    subject,
    text,
    html,
    manageUrl,
    unsubscribeUrl,
  };
}

async function sendViaWebhook(emailPayload, meta) {
  const url = process.env.ALERT_WEBHOOK_URL.trim();
  const headers = {
    'Content-Type': 'application/json',
  };
  if (process.env.ALERT_WEBHOOK_SECRET) {
    headers['X-Alert-Secret'] = process.env.ALERT_WEBHOOK_SECRET;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        from: process.env.ALERT_FROM_EMAIL || 'alerts@crisismapping.local',
        to: emailPayload.to,
        subject: emailPayload.subject,
        text: emailPayload.text,
        html: emailPayload.html,
        meta,
      }),
    });

    if (!response.ok) {
      throw new Error(`Webhook responded with HTTP ${response.status}`);
    }

    return { channel: 'webhook', status: 'sent' };
  } finally {
    clearTimeout(timeout);
  }
}

function sendViaSmtp(emailPayload) {
  const host = process.env.SMTP_HOST.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';
  const from = process.env.ALERT_FROM_EMAIL || user || 'alerts@crisismapping.local';

  return new Promise((resolve, reject) => {
    const connectOpts = { host, port };
    const socket = secure
      ? tls.connect(connectOpts)
      : net.createConnection(connectOpts);

    let buffer = '';
    let step = 0;
    let settled = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) {
        reject(err);
      } else {
        resolve({ channel: 'smtp', status: 'sent' });
      }
    };

    socket.setTimeout(10000, () => finish(new Error('SMTP connection timed out')));
    socket.on('error', (err) => finish(err));

    const sendLine = (line) => {
      socket.write(`${line}\r\n`);
    };

    const sanitizeHeader = (v) => String(v || '').replace(/[\r\n]+/g, ' ').trim();
    const safeBody = String(emailPayload.text || '').replace(/^\./gm, '..');

    const commands = [];
    commands.push({ expect: 220, send: () => sendLine('EHLO crisismapping.local') });
    if (user && pass) {
      const authPayload = Buffer.from(`\u0000${user}\u0000${pass}`).toString('base64');
      commands.push({ expect: 250, send: () => sendLine(`AUTH PLAIN ${authPayload}`) });
      commands.push({ expect: 235, send: () => sendLine(`MAIL FROM:<${sanitizeHeader(from)}>`) });
    } else {
      commands.push({ expect: 250, send: () => sendLine(`MAIL FROM:<${sanitizeHeader(from)}>`) });
    }
    commands.push({
      expect: 250,
      send: () => sendLine(`RCPT TO:<${sanitizeHeader(emailPayload.to)}>`),
    });
    commands.push({ expect: 250, send: () => sendLine('DATA') });
    commands.push({
      expect: 354,
      send: () => {
        const message = [
          `From: ${sanitizeHeader(from)}`,
          `To: ${sanitizeHeader(emailPayload.to)}`,
          `Subject: ${sanitizeHeader(emailPayload.subject)}`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=UTF-8',
          `List-Unsubscribe: <${sanitizeHeader(emailPayload.unsubscribeUrl)}>`,
          '',
          safeBody,
          '.',
        ].join('\r\n');
        socket.write(`${message}\r\n`);
      },
    });
    commands.push({ expect: 250, send: () => sendLine('QUIT') });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) {
          continue; // multi-line SMTP response continuation
        }
        const code = parseInt(line.slice(0, 3), 10);
        if (step >= commands.length) {
          finish(null);
          return;
        }
        const current = commands[step];
        if (code !== current.expect) {
          finish(new Error(`SMTP error at step ${step}: expected ${current.expect}, got ${line}`));
          return;
        }
        step += 1;
        current.send();
        if (step === commands.length) {
          finish(null);
          return;
        }
      }
    });
  });
}

async function deliverEmail(emailPayload, meta = {}) {
  const channel = getDeliveryChannel();

  if (channel === 'webhook') {
    return sendViaWebhook(emailPayload, meta);
  }
  if (channel === 'smtp') {
    return sendViaSmtp(emailPayload);
  }

  console.log(
    `[ALERT DRY-RUN] event=${meta.event_type || 'alert'} to=${emailPayload.to} subject="${emailPayload.subject}" unsubscribe=${emailPayload.unsubscribeUrl}`
  );
  return { channel: 'dry-run', status: 'dry_run' };
}

async function recordAlertDelivery({
  incidentId = null,
  contactId = null,
  recipientEmail,
  subject,
  channel,
  status,
  eventType,
  errorMessage = null,
}) {
  try {
    await pool.query(
      `INSERT INTO alert_deliveries (incident_id, contact_id, recipient_email, subject, channel, status, event_type, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        incidentId,
        contactId,
        recipientEmail,
        subject,
        channel,
        status,
        eventType,
        errorMessage,
      ]
    );
  } catch (err) {
    console.error('Failed to record alert delivery log:', err.message || err);
  }
}

async function ensureContactManageToken(contact) {
  if (contact.manage_token) {
    return contact.manage_token;
  }
  const token = generateManageToken();
  await pool.query(
    'UPDATE contacts SET manage_token = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
    [token, contact.id]
  );
  contact.manage_token = token;
  return token;
}

async function getMatchingSubscribers(criteria) {
  const result = await pool.query('SELECT * FROM contacts WHERE is_active = true');
  const matched = [];
  for (const row of result.rows) {
    if (matchesSubscriber(row, criteria)) {
      matched.push(row);
    }
  }
  return matched;
}

async function dispatchIncidentAlert(incident, eventType = 'incident_created') {
  if (!incident) {
    return { matched_count: 0, sent_count: 0, failed_count: 0, channel: getDeliveryChannel() };
  }

  const channel = getDeliveryChannel();
  let sentCount = 0;
  let failedCount = 0;

  try {
    const subscribers = await getMatchingSubscribers({
      category: incident.category,
      severity: incident.severity,
      location_name: incident.location_name,
    });

    for (const contact of subscribers) {
      await ensureContactManageToken(contact);
      const emailPayload = buildIncidentAlertEmail(incident, contact, eventType);

      try {
        const delivery = await deliverEmail(emailPayload, {
          event_type: eventType,
          incident_id: incident.id,
          contact_id: contact.id,
        });
        sentCount += 1;
        await recordAlertDelivery({
          incidentId: incident.id || null,
          contactId: contact.id || null,
          recipientEmail: contact.email,
          subject: emailPayload.subject,
          channel: delivery.channel,
          status: delivery.status,
          eventType,
        });
      } catch (err) {
        failedCount += 1;
        console.error(`Alert delivery failed for ${contact.email}:`, err.message || err);
        await recordAlertDelivery({
          incidentId: incident.id || null,
          contactId: contact.id || null,
          recipientEmail: contact.email,
          subject: emailPayload.subject,
          channel,
          status: 'failed',
          eventType,
          errorMessage: err.message || String(err),
        });
      }
    }

    return {
      matched_count: subscribers.length,
      sent_count: sentCount,
      failed_count: failedCount,
      channel,
    };
  } catch (err) {
    console.error('Error dispatching incident alerts:', err.message || err);
    return {
      matched_count: 0,
      sent_count: sentCount,
      failed_count: failedCount + 1,
      channel,
      error: err.message || String(err),
    };
  }
}

async function previewTargetedAlert(criteria = {}) {
  const subscribers = await getMatchingSubscribers({
    ...criteria,
    allowBlankArea: true,
  });
  return {
    matched_count: subscribers.length,
    sample_recipients: subscribers.slice(0, 5).map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email,
      area_filter: normalizeArea(c.area_filter),
    })),
  };
}

async function dispatchManualAlert(payload) {
  const channel = getDeliveryChannel();
  const subscribers = await getMatchingSubscribers({
    area: payload.area,
    category: payload.category,
    severity: payload.severity,
    allowBlankArea: true,
  });

  let sentCount = 0;
  let failedCount = 0;

  for (const contact of subscribers) {
    await ensureContactManageToken(contact);
    const emailPayload = buildManualAlertEmail(payload, contact);

    try {
      const delivery = await deliverEmail(emailPayload, {
        event_type: 'manual_alert',
        contact_id: contact.id,
      });
      sentCount += 1;
      await recordAlertDelivery({
        incidentId: null,
        contactId: contact.id || null,
        recipientEmail: contact.email,
        subject: emailPayload.subject,
        channel: delivery.channel,
        status: delivery.status,
        eventType: 'manual_alert',
      });
    } catch (err) {
      failedCount += 1;
      console.error(`Manual alert failed for ${contact.email}:`, err.message || err);
      await recordAlertDelivery({
        incidentId: null,
        contactId: contact.id || null,
        recipientEmail: contact.email,
        subject: emailPayload.subject,
        channel,
        status: 'failed',
        eventType: 'manual_alert',
        errorMessage: err.message || String(err),
      });
    }
  }

  return {
    matched_count: subscribers.length,
    sent_count: sentCount,
    failed_count: failedCount,
    channel,
  };
}

async function sendManageLinkEmail(contact) {
  await ensureContactManageToken(contact);
  const emailPayload = buildManageLinkEmail(contact);
  const channel = getDeliveryChannel();

  try {
    const delivery = await deliverEmail(emailPayload, {
      event_type: 'manage_link',
      contact_id: contact.id,
    });
    await recordAlertDelivery({
      incidentId: null,
      contactId: contact.id || null,
      recipientEmail: contact.email,
      subject: emailPayload.subject,
      channel: delivery.channel,
      status: delivery.status,
      eventType: 'manage_link',
    });
    return {
      ...delivery,
      manage_path: `/subscriptions/manage/${contact.manage_token}`,
    };
  } catch (err) {
    console.error(`Manage link delivery failed for ${contact.email}:`, err.message || err);
    await recordAlertDelivery({
      incidentId: null,
      contactId: contact.id || null,
      recipientEmail: contact.email,
      subject: emailPayload.subject,
      channel,
      status: 'failed',
      eventType: 'manage_link',
      errorMessage: err.message || String(err),
    });
    return {
      channel,
      status: 'failed',
      manage_path: `/subscriptions/manage/${contact.manage_token}`,
      error: err.message || String(err),
    };
  }
}

module.exports = {
  VALID_CATEGORIES,
  VALID_SEVERITIES,
  SEVERITY_RANK,
  generateManageToken,
  normalizeCategories,
  normalizeSeverity,
  normalizeArea,
  serializeContact,
  getDeliveryChannel,
  matchesSubscriber,
  buildIncidentAlertEmail,
  buildManualAlertEmail,
  buildManageLinkEmail,
  dispatchIncidentAlert,
  previewTargetedAlert,
  dispatchManualAlert,
  sendManageLinkEmail,
  ensureContactManageToken,
};
