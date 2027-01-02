const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');
const bodyParser = require('body-parser');

const tmpDbPath = path.join(
  os.tmpdir(),
  `crisis_targeted_alerts_${Date.now()}_${Math.random().toString(36).slice(2)}.db`
);
process.env.SQLITE_DB_PATH = tmpDbPath;
delete process.env.ALERT_WEBHOOK_URL;
delete process.env.SMTP_HOST;

const pool = require('../src/database/db');
const contactsRouter = require('../src/routes/contacts');
const incidentsRouter = require('../src/routes/incidents');
const {
  matchesSubscriber,
  buildIncidentAlertEmail,
} = require('../src/services/alertDispatcher');

function requestJson(baseUrl, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const url = new URL(urlPath, baseUrl);
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: data
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(data),
            }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          const contentType = res.headers['content-type'] || '';
          let parsed = raw.toString('utf8');
          if (contentType.includes('application/json')) {
            try {
              parsed = JSON.parse(parsed);
            } catch (_) {
              // leave as string
            }
          }
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function waitFor(predicate, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
}

async function runTests() {
  // 1. Initialize database and verify idempotent re-initialization
  await pool.initializeDatabase();
  await pool.initializeDatabase();

  // 2. Unit tests for matchesSubscriber
  const floodWard14High = {
    is_active: 1,
    area_filter: 'Ward 14, Cowdray Park',
    categories: JSON.stringify(['flood', 'infrastructure']),
    min_severity: 'high',
  };

  assert.strictEqual(
    matchesSubscriber(floodWard14High, {
      category: 'flood',
      severity: 'critical',
      location_name: 'Cowdray Park Bridge',
    }),
    true,
    'Should match higher severity, matching category, and case-insensitive area'
  );
  assert.strictEqual(
    matchesSubscriber(floodWard14High, {
      category: 'flood',
      severity: 'medium',
      location_name: 'Cowdray Park Bridge',
    }),
    false,
    'Should NOT match below minimum severity'
  );
  assert.strictEqual(
    matchesSubscriber(floodWard14High, {
      category: 'fire',
      severity: 'critical',
      location_name: 'Cowdray Park Bridge',
    }),
    false,
    'Should NOT match unselected category'
  );
  assert.strictEqual(
    matchesSubscriber(floodWard14High, {
      category: 'flood',
      severity: 'critical',
      location_name: 'Khami Dam',
    }),
    false,
    'Should NOT match unrelated area'
  );
  assert.strictEqual(
    matchesSubscriber({ ...floodWard14High, is_active: 0 }, {
      category: 'flood',
      severity: 'critical',
      location_name: 'Cowdray Park',
    }),
    false,
    'Should NOT match inactive subscriber'
  );

  // 3. Unit test for Do No Harm PII redaction & unsubscribe link in alert email
  const emailPayload = buildIncidentAlertEmail(
    {
      id: 99,
      title: 'Cholera Outbreak',
      description: 'Confirmed cases near borehole.',
      category: 'disease',
      severity: 'critical',
      status: 'reported',
      location_name: 'Ward 14 Clinic',
      latitude: -20.1234,
      longitude: 28.5678,
      reported_by: 'Secret Whistleblower',
      reporter_contact: '+263771234567',
      reporter_email: 'whistleblower@private.org',
    },
    {
      name: 'Nomsa',
      email: 'nomsa@example.com',
      manage_token: 'tok_abc123',
    },
    'incident_created'
  );
  assert.ok(!emailPayload.text.includes('Secret Whistleblower'), 'Must omit reporter name');
  assert.ok(!emailPayload.text.includes('+263771234567'), 'Must omit reporter phone');
  assert.ok(!emailPayload.text.includes('whistleblower@private.org'), 'Must omit reporter email');
  assert.ok(!emailPayload.text.includes('-20.1234'), 'Must omit exact coords for sensitive category');
  assert.ok(
    emailPayload.text.includes('/subscriptions/manage/tok_abc123?action=unsubscribe'),
    'Must include one-click unsubscribe link'
  );

  // 4. Spin up Express server for end-to-end route tests
  const app = express();
  app.use(bodyParser.json());
  app.use('/api/contacts', contactsRouter);
  app.use('/api/incidents', incidentsRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 4a. Register matching subscriber
    const sub1 = await requestJson(baseUrl, 'POST', '/api/contacts', {
      name: 'Alice Ndlovu',
      email: 'alice@example.com',
      area_filter: 'Cowdray Park',
      categories: ['flood', 'infrastructure'],
      min_severity: 'high',
    });
    assert.strictEqual(sub1.status, 201);
    assert.strictEqual(sub1.body.contact.area_filter, 'Cowdray Park');
    assert.deepStrictEqual(sub1.body.contact.categories, ['flood', 'infrastructure']);
    assert.strictEqual(sub1.body.contact.min_severity, 'high');
    assert.ok(sub1.body.manage_path.startsWith('/subscriptions/manage/'));
    const aliceToken = sub1.body.manage_path.split('/').pop();

    // 4b. Register non-matching subscriber (different area & category)
    const sub2 = await requestJson(baseUrl, 'POST', '/api/contacts', {
      name: 'Bheki Sibanda',
      email: 'bheki@example.com',
      area_filter: 'Khami',
      categories: ['fire'],
      min_severity: 'low',
    });
    assert.strictEqual(sub2.status, 201);

    // 4c. Duplicate email returns 200 preference-update flow instead of dead-end 409
    const dup = await requestJson(baseUrl, 'POST', '/api/contacts', {
      name: 'Alice Ndlovu',
      email: 'ALICE@example.com',
      area_filter: 'Cowdray Park',
    });
    assert.strictEqual(dup.status, 200);
    assert.strictEqual(dup.body.already_registered, true);
    assert.ok(dup.body.manage_path.includes(aliceToken));

    // 4d. Excel export includes new columns
    const exportRes = await requestJson(baseUrl, 'GET', '/api/contacts/export');
    assert.strictEqual(exportRes.status, 200);
    assert.ok(
      exportRes.headers['content-type'].includes('spreadsheetml.sheet'),
      'Export should return Excel content type'
    );
    assert.ok(exportRes.raw.length > 500, 'Export workbook should be non-empty');

    // 4e. Create matching incident -> triggers async dry-run alert ONLY for Alice
    const incRes = await requestJson(baseUrl, 'POST', '/api/incidents', {
      title: 'Flash Flood at Cowdray Park',
      description: 'Water levels rising rapidly along main road.',
      category: 'flood',
      severity: 'critical',
      latitude: -20.08,
      longitude: 28.51,
      location_name: 'Cowdray Park Ward 14',
      reported_by: 'Field Reporter',
    });
    assert.strictEqual(incRes.status, 201);
    const incidentId = incRes.body.id;

    const createdDelivered = await waitFor(async () => {
      const logs = await pool.query(
        "SELECT * FROM alert_deliveries WHERE incident_id = $1 AND event_type = 'incident_created'",
        [incidentId]
      );
      return logs.rows.length === 1;
    });
    assert.strictEqual(createdDelivered, true, 'Should record dry-run delivery for matching subscriber');

    const createdLogs = await pool.query(
      "SELECT * FROM alert_deliveries WHERE incident_id = $1 AND event_type = 'incident_created'",
      [incidentId]
    );
    assert.strictEqual(createdLogs.rows[0].recipient_email, 'alice@example.com');
    assert.strictEqual(createdLogs.rows[0].status, 'dry_run');

    // 4f. Update incident status -> triggers async status update alert ONLY for Alice
    const statusRes = await requestJson(baseUrl, 'PATCH', `/api/incidents/${incidentId}/status`, {
      status: 'responding',
    });
    assert.strictEqual(statusRes.status, 200);

    const statusDelivered = await waitFor(async () => {
      const logs = await pool.query(
        "SELECT * FROM alert_deliveries WHERE incident_id = $1 AND event_type = 'incident_status_updated'",
        [incidentId]
      );
      return logs.rows.length === 1;
    });
    assert.strictEqual(statusDelivered, true, 'Should record dry-run delivery on status update');

    // 4g. Coordinator manual alert preview & send (both city-wide blank area and targeted area)
    const citywidePreview = await requestJson(baseUrl, 'POST', '/api/contacts/alerts/preview', {
      area: '',
      category: '',
      severity: 'high',
    });
    assert.strictEqual(citywidePreview.status, 200);
    assert.strictEqual(citywidePreview.body.matched_count, 2);

    const previewRes = await requestJson(baseUrl, 'POST', '/api/contacts/alerts/preview', {
      area: 'Cowdray Park',
      category: 'flood',
      severity: 'high',
    });
    assert.strictEqual(previewRes.status, 200);
    assert.strictEqual(previewRes.body.matched_count, 1);

    const sendRes = await requestJson(baseUrl, 'POST', '/api/contacts/alerts/send', {
      subject: 'Evacuation Advisory',
      message: 'Please avoid flooded bridges in Cowdray Park.',
      area: 'Cowdray Park',
      category: 'flood',
      severity: 'high',
    });
    assert.strictEqual(sendRes.status, 200);
    assert.strictEqual(sendRes.body.matched_count, 1);
    assert.strictEqual(sendRes.body.sent_count, 1);

    // 4h. Self-service GET & PATCH preferences + Unsubscribe via token
    const getPref = await requestJson(baseUrl, 'GET', `/api/contacts/manage/${aliceToken}`);
    assert.strictEqual(getPref.status, 200);
    assert.strictEqual(getPref.body.contact.email, 'alice@example.com');

    const unsubPref = await requestJson(baseUrl, 'PATCH', `/api/contacts/manage/${aliceToken}`, {
      is_active: false,
    });
    assert.strictEqual(unsubPref.status, 200);
    assert.strictEqual(unsubPref.body.contact.is_active, false);

    // Preview should now be 0 after Alice unsubscribed
    const previewAfterUnsub = await requestJson(baseUrl, 'POST', '/api/contacts/alerts/preview', {
      area: 'Cowdray Park',
      category: 'flood',
      severity: 'high',
    });
    assert.strictEqual(previewAfterUnsub.body.matched_count, 0);

    // 4i. Coordinator toggles Alice back to active via PATCH /api/contacts/:id
    const toggleRes = await requestJson(
      baseUrl,
      'PATCH',
      `/api/contacts/${sub1.body.contact.id}`,
      { is_active: true }
    );
    assert.strictEqual(toggleRes.status, 200);
    assert.strictEqual(toggleRes.body.is_active, true);

    console.log('✅ All targeted-alerts backend tests passed!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.close();
    if (fs.existsSync(tmpDbPath)) {
      fs.unlinkSync(tmpDbPath);
    }
  }
}

runTests().catch((err) => {
  console.error('❌ Backend targeted-alerts tests failed:', err);
  process.exitCode = 1;
});
