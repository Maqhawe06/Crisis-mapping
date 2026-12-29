const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');

// Use an isolated temporary SQLite database before loading db/routes
const tmpDbPath = path.join(os.tmpdir(), `crisis-mapping-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.SQLITE_DB_PATH = tmpDbPath;
process.env.USE_POSTGRES = 'false';

const pool = require('../src/database/db');
const incidentsRouter = require('../src/routes/incidents');

function requestJson(baseUrl, method, reqPath, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = raw ? JSON.parse(raw) : null;
          } catch (err) {
            json = raw;
          }
          resolve({ status: res.statusCode, body: json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  await pool.initializeDatabase();

  const app = express();
  app.use(express.json());
  app.use('/api/incidents', incidentsRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Seed 3 incidents with distinct titles, locations, descriptions, and created_at timestamps
    const seedRows = [
      {
        title: 'Mbare River Flash Flood',
        description: 'Bridge submerged near Mbare Musika market',
        category: 'flood',
        severity: 'critical',
        status: 'reported',
        latitude: -17.86,
        longitude: 31.04,
        location_name: 'Mbare District, Harare',
        reported_by: 'Coord A',
        created_at: '2026-12-20 09:00:00',
      },
      {
        title: 'Khami Dam Overflow Warning',
        description: 'Rising flood waters affecting downstream clinic',
        category: 'flood',
        severity: 'high',
        status: 'reported',
        latitude: -20.15,
        longitude: 28.43,
        location_name: 'Bulawayo West',
        reported_by: 'Coord B',
        created_at: '2026-12-25 14:30:00',
      },
      {
        title: 'Substation Transformer Fire',
        description: 'Power outage across Warren Park sector',
        category: 'fire',
        severity: 'medium',
        status: 'responding',
        latitude: -17.84,
        longitude: 30.98,
        location_name: 'Warren Park, Harare',
        reported_by: 'Coord C',
        created_at: '2026-12-28 18:45:00',
      },
    ];

    const ids = [];
    for (const row of seedRows) {
      const inserted = await pool.query(
        `INSERT INTO incidents
         (title, description, category, severity, status, latitude, longitude, location_name, reported_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          row.title,
          row.description,
          row.category,
          row.severity,
          row.status,
          row.latitude,
          row.longitude,
          row.location_name,
          row.reported_by,
          row.created_at,
        ]
      );
      ids.push(inserted.rows[0].id);
    }

    // 1. Search by title (case-insensitive)
    let res = await requestJson(baseUrl, 'GET', '/api/incidents?search=khami');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    assert.strictEqual(res.body[0].title, 'Khami Dam Overflow Warning');

    // 2. Search by location_name
    res = await requestJson(baseUrl, 'GET', '/api/incidents?search=Harare');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);

    // 3. Search by description
    res = await requestJson(baseUrl, 'GET', '/api/incidents?search=downstream%20clinic');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    assert.strictEqual(res.body[0].id, ids[1]);

    // 4. Filter by startDate and endDate (inclusive of full endDate day)
    res = await requestJson(baseUrl, 'GET', '/api/incidents?startDate=2026-12-25&endDate=2026-12-28');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 2);
    assert.deepStrictEqual(
      res.body.map((r) => r.id).sort((a, b) => a - b),
      [ids[1], ids[2]].sort((a, b) => a - b)
    );

    // 5. Combine category + search + endDate
    res = await requestJson(baseUrl, 'GET', '/api/incidents?category=flood&search=mbare&endDate=2026-12-20');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.length, 1);
    assert.strictEqual(res.body[0].id, ids[0]);

    // 6. Bulk update rejects empty incident_ids
    res = await requestJson(baseUrl, 'POST', '/api/incidents/bulk/update-status', {
      incident_ids: [],
      new_status: 'verified',
    });
    assert.strictEqual(res.status, 400);
    assert.ok(res.body.error.toLowerCase().includes('incident'));

    // 7. Bulk update rejects invalid status value
    res = await requestJson(baseUrl, 'POST', '/api/incidents/bulk/update-status', {
      incident_ids: [ids[0]],
      new_status: 'archived_invalid',
    });
    assert.strictEqual(res.status, 400);
    assert.ok(res.body.error.toLowerCase().includes('status'));

    // 8. Bulk update rejects non-integer incident_ids
    res = await requestJson(baseUrl, 'POST', '/api/incidents/bulk/update-status', {
      incident_ids: ['abc'],
      new_status: 'verified',
    });
    assert.strictEqual(res.status, 400);

    // 9. Bulk update succeeds on SQLite, updates matching rows, and logs activity_log entries
    res = await requestJson(baseUrl, 'POST', '/api/incidents/bulk/update-status', {
      incident_ids: [ids[0], ids[1]],
      new_status: 'verified',
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.updated, 2);
    assert.strictEqual(res.body.incidents.length, 2);
    assert.ok(res.body.incidents.every((inc) => inc.status === 'verified'));

    // Verify DB state & activity_log entries
    const verifyRes = await pool.query('SELECT id, status FROM incidents WHERE id IN ($1, $2, $3)', ids);
    const statusById = Object.fromEntries(verifyRes.rows.map((r) => [r.id, r.status]));
    assert.strictEqual(statusById[ids[0]], 'verified');
    assert.strictEqual(statusById[ids[1]], 'verified');
    assert.strictEqual(statusById[ids[2]], 'responding');

    const logRes = await pool.query(
      'SELECT incident_id, action, details FROM activity_log WHERE action = $1 ORDER BY incident_id ASC',
      ['STATUS_CHANGE']
    );
    assert.strictEqual(logRes.rows.length, 2);
    assert.deepStrictEqual(
      logRes.rows.map((r) => r.incident_id),
      [ids[0], ids[1]]
    );
    assert.ok(logRes.rows.every((r) => r.details.includes('VERIFIED')));

    console.log('✅ All backend bulk triage & filter tests passed!');
  } finally {
    server.close();
    await pool.close();
    if (fs.existsSync(tmpDbPath)) {
      fs.unlinkSync(tmpDbPath);
    }
  }
}

runTests().catch((err) => {
  console.error('❌ Backend test failed:', err);
  process.exit(1);
});
