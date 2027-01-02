const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const express = require('express');

const tempDbPath = path.join(os.tmpdir(), `crisis_dashboard_test_${Date.now()}_${Math.random().toString(16).slice(2)}.db`);
process.env.SQLITE_DB_PATH = tempDbPath;
process.env.USE_POSTGRES = 'false';

const pool = require('../database/db');
const { buildIncidentFilterQuery, parseTrendWindow } = require('../utils/incidentFilters');
const dashboardRouter = require('../routes/dashboard');
const incidentsRouter = require('../routes/incidents');

let server;
let baseUrl;

async function requestJson(urlPath, headers = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, { headers });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON (e.g., CSV)
  }
  return { status: res.status, headers: res.headers, text, json };
}

test.before(async () => {
  await pool.initializeDatabase();

  // Seed 60 incidents across categories, severities, statuses, regions, and dates
  // so we verify filtering both under and beyond the 50-row default limit.
  const seedRows = [
    // 2026-12-30: Cape Town flood critical responding (individual reporter)
    {
      title: 'Cape Town River Surge',
      category: 'flood',
      severity: 'critical',
      status: 'responding',
      location_name: 'Cape Town',
      latitude: -33.9249,
      longitude: 18.4241,
      reported_by: 'Alice Reporter',
      reporter_type: 'individual',
      reporter_contact: '+27111111111',
      reporter_email: 'alice@example.com',
      responders_count: 10,
      created_at: '2026-12-30 09:30:00',
      updated_at: '2026-12-30 10:00:00',
    },
    // 2026-12-29: Cape Town conflict critical verified (sensitive coords for redaction test)
    {
      title: 'Cape Town Security Flashpoint',
      category: 'conflict',
      severity: 'critical',
      status: 'verified',
      location_name: 'Cape Town',
      latitude: -33.9187,
      longitude: 18.4213,
      reported_by: 'Bob Witness',
      reporter_type: 'individual',
      reporter_contact: '+27222222222',
      reporter_email: 'bob@example.com',
      responders_count: 5,
      created_at: '2026-12-29 14:15:00',
      updated_at: '2026-12-29 15:00:00',
    },
    // 2026-12-28: Harare fire high resolved
    {
      title: 'Harare Warehouse Fire',
      category: 'fire',
      severity: 'high',
      status: 'resolved',
      location_name: 'Harare',
      latitude: -17.8252,
      longitude: 31.0335,
      reported_by: 'Fire Dept',
      reporter_type: 'emergency',
      reporter_organization: 'Harare Fire Brigade',
      reporter_contact: '+26333333333',
      reporter_email: 'fire@harare.gov',
      responders_count: 8,
      created_at: '2026-12-28 08:00:00',
      updated_at: '2026-12-28 12:00:00',
    },
    // 2026-11-15: Bulawayo flood medium reported (older than 30d from 2026-12-30)
    {
      title: 'Bulawayo Culvert Overflow',
      category: 'flood',
      severity: 'medium',
      status: 'reported',
      location_name: 'Bulawayo',
      latitude: -20.1325,
      longitude: 28.6265,
      reported_by: 'Field Observer',
      reporter_type: 'individual',
      responders_count: 2,
      created_at: '2026-11-15 11:00:00',
      updated_at: '2026-11-15 11:30:00',
    },
  ];

  // Add 56 more older low-severity infrastructure incidents in Durban so total = 60 (>50)
  for (let i = 1; i <= 56; i += 1) {
    const day = String(((i - 1) % 28) + 1).padStart(2, '0');
    seedRows.push({
      title: `Durban Grid Outage #${i}`,
      category: 'infrastructure',
      severity: 'low',
      status: i % 2 === 0 ? 'resolved' : 'reported',
      location_name: 'Durban',
      latitude: -29.8587,
      longitude: 31.0218,
      reported_by: `Reporter ${i}`,
      reporter_type: 'individual',
      responders_count: 1,
      created_at: `2026-10-${day} 10:00:00`,
      updated_at: `2026-10-${day} 10:30:00`,
    });
  }

  for (const row of seedRows) {
    await pool.run(
      `INSERT INTO incidents
       (title, description, category, severity, status, latitude, longitude, location_name, reported_by, reporter_type, reporter_organization, reporter_contact, reporter_email, responders_count, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        row.title,
        'Test incident description',
        row.category,
        row.severity,
        row.status,
        row.latitude,
        row.longitude,
        row.location_name,
        row.reported_by,
        row.reporter_type || 'individual',
        row.reporter_organization || null,
        row.reporter_contact || null,
        row.reporter_email || null,
        row.responders_count || 0,
        row.created_at,
        row.updated_at,
      ]
    );
  }

  const app = express();
  app.use(express.json());
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api/incidents', incidentsRouter);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await pool.close();
  if (fs.existsSync(tempDbPath)) {
    fs.unlinkSync(tempDbPath);
  }
});

test('buildIncidentFilterQuery builds parameterized $1..$n SQL and validates enums & dates', () => {
  const valid = buildIncidentFilterQuery({
    category: 'Flood',
    severity: 'critical',
    status: 'active',
    region: 'Cape Town',
    start_date: '2026-12-01',
    end_date: '2026-12-31',
  });

  assert.equal(valid.error, null);
  assert.equal(
    valid.whereClause,
    'WHERE category = $1 AND severity = $2 AND status IN ($3, $4, $5) AND location_name = $6 AND DATE(created_at) >= $7 AND DATE(created_at) <= $8'
  );
  assert.deepEqual(valid.params, [
    'flood',
    'critical',
    'reported',
    'verified',
    'responding',
    'Cape Town',
    '2026-12-01',
    '2026-12-31',
  ]);

  assert.ok(buildIncidentFilterQuery({ category: 'volcano' }).error);
  assert.ok(buildIncidentFilterQuery({ severity: 'extreme' }).error);
  assert.ok(buildIncidentFilterQuery({ status: 'closed' }).error);
  assert.ok(buildIncidentFilterQuery({ start_date: '2026-02-31' }).error);
  assert.ok(buildIncidentFilterQuery({ start_date: '2026-12-30', end_date: '2026-12-01' }).error);

  assert.equal(parseTrendWindow({}, false).limit, 30);
  assert.equal(parseTrendWindow({}, true).limit, null);
  assert.equal(parseTrendWindow({ days: '7' }, false).limit, 7);
  assert.equal(parseTrendWindow({ days: 'all' }, false).limit, null);
  assert.ok(parseTrendWindow({ days: '0' }, false).error);
  assert.ok(parseTrendWindow({ days: 'abc' }, false).error);
});

test('all /api/dashboard/* endpoints return accurate unfiltered and filtered metrics', async () => {
  // Unfiltered summary
  const unfilteredSummary = await requestJson('/api/dashboard/summary');
  assert.equal(unfilteredSummary.status, 200);
  assert.equal(Number(unfilteredSummary.json.total_incidents), 60);
  assert.equal(Number(unfilteredSummary.json.critical_incidents), 2);
  assert.equal(Number(unfilteredSummary.json.affected_regions), 4);

  // Filtered by severity=critical & region=Cape Town & status=active
  const filteredSummary = await requestJson(
    '/api/dashboard/summary?severity=critical&region=Cape%20Town&status=active'
  );
  assert.equal(filteredSummary.status, 200);
  assert.equal(Number(filteredSummary.json.total_incidents), 2);
  assert.equal(Number(filteredSummary.json.active_incidents), 2);
  assert.equal(Number(filteredSummary.json.critical_incidents), 2);
  assert.equal(Number(filteredSummary.json.responders_deployed), 15);

  // Filtered by-category
  const byCategory = await requestJson('/api/dashboard/by-category?region=Cape%20Town');
  assert.equal(byCategory.status, 200);
  assert.equal(byCategory.json.length, 2);

  // Filtered by-severity
  const bySeverity = await requestJson('/api/dashboard/by-severity?category=flood');
  assert.equal(bySeverity.status, 200);
  assert.deepEqual(
    bySeverity.json.map((r) => ({ severity: r.severity, count: Number(r.count) })),
    [
      { severity: 'critical', count: 1 },
      { severity: 'medium', count: 1 },
    ]
  );

  // Filtered top-regions
  const topRegions = await requestJson('/api/dashboard/top-regions?status=active&severity=critical');
  assert.equal(topRegions.status, 200);
  assert.equal(topRegions.json.length, 1);
  assert.equal(topRegions.json[0].location_name, 'Cape Town');
  assert.equal(Number(topRegions.json[0].incident_count), 2);

  // Filtered trends with single-day window & configurable days
  const singleDayTrend = await requestJson('/api/dashboard/trends?start_date=2026-12-30&end_date=2026-12-30');
  assert.equal(singleDayTrend.status, 200);
  assert.equal(singleDayTrend.json.length, 1);
  assert.equal(singleDayTrend.json[0].date, '2026-12-30');
  assert.equal(Number(singleDayTrend.json[0].count), 1);

  const limitedTrends = await requestJson('/api/dashboard/trends?days=5');
  assert.equal(limitedTrends.status, 200);
  assert.equal(limitedTrends.json.length, 5);

  // Filtered recent-activity with public redaction
  const recentPublic = await requestJson(
    '/api/dashboard/recent-activity?region=Cape%20Town&category=conflict&role=public'
  );
  assert.equal(recentPublic.status, 200);
  assert.equal(recentPublic.json.length, 1);
  assert.equal(recentPublic.json[0].reported_by, 'Redacted (Do No Harm)');
  assert.equal(recentPublic.json[0].reporter_contact, null);
  assert.equal(recentPublic.json[0].privacy_redacted, true);
});

test('all /api/dashboard/* endpoints return HTTP 400 on invalid filters', async () => {
  const endpoints = [
    '/api/dashboard/summary',
    '/api/dashboard/by-category',
    '/api/dashboard/by-severity',
    '/api/dashboard/trends',
    '/api/dashboard/top-regions',
    '/api/dashboard/recent-activity',
  ];

  for (const endpoint of endpoints) {
    const badCat = await requestJson(`${endpoint}?category=invalid_cat`);
    assert.equal(badCat.status, 400, `${endpoint} should reject invalid category`);

    const badSev = await requestJson(`${endpoint}?severity=invalid_sev`);
    assert.equal(badSev.status, 400, `${endpoint} should reject invalid severity`);

    const badStatus = await requestJson(`${endpoint}?status=invalid_status`);
    assert.equal(badStatus.status, 400, `${endpoint} should reject invalid status`);

    const badDate = await requestJson(`${endpoint}?start_date=not-a-date`);
    assert.equal(badDate.status, 400, `${endpoint} should reject invalid date`);
  }

  const badDays = await requestJson('/api/dashboard/trends?days=-3');
  assert.equal(badDays.status, 400);
});

test('GET /api/incidents supports dashboard filters and returns records beyond 50-row default limit', async () => {
  // Default limit is 50
  const defaultList = await requestJson('/api/incidents');
  assert.equal(defaultList.status, 200);
  assert.equal(defaultList.json.length, 50);

  // Requesting with limit=500 returns all 60
  const fullList = await requestJson('/api/incidents?limit=500');
  assert.equal(fullList.status, 200);
  assert.equal(fullList.json.length, 60);

  // Filtering for Durban infrastructure incidents (>50 total in DB, 56 matching)
  const durbanList = await requestJson('/api/incidents?region=Durban&category=infrastructure&limit=500');
  assert.equal(durbanList.status, 200);
  assert.equal(durbanList.json.length, 56);

  // Filtering with status=active & start_date/end_date
  const activeDec = await requestJson('/api/incidents?status=active&start_date=2026-12-01&end_date=2026-12-31');
  assert.equal(activeDec.status, 200);
  assert.equal(activeDec.json.length, 2);

  // Invalid filter returns 400
  const badIncidents = await requestJson('/api/incidents?severity=bogus');
  assert.equal(badIncidents.status, 400);
});

test('GET /api/incidents/export/hxl applies active filters and preserves Do No Harm public redaction', async () => {
  // EOC export filtered to Cape Town conflict
  const eocCsv = await requestJson('/api/incidents/export/hxl?region=Cape%20Town&category=conflict');
  assert.equal(eocCsv.status, 200);
  assert.match(eocCsv.headers.get('content-type'), /text\/csv/);
  const eocLines = eocCsv.text.trim().split('\r\n');
  assert.equal(eocLines.length, 3); // header + hxl tags + 1 matching row
  assert.ok(eocLines[2].includes('Cape Town Security Flashpoint'));
  assert.ok(eocLines[2].includes('Bob Witness'));
  assert.ok(eocLines[2].includes('-33.9187'));

  // Public export redacts reporter name and rounds sensitive conflict coordinates
  const publicCsv = await requestJson('/api/incidents/export/hxl?region=Cape%20Town&category=conflict&role=public');
  assert.equal(publicCsv.status, 200);
  const publicLines = publicCsv.text.trim().split('\r\n');
  assert.equal(publicLines.length, 3);
  assert.ok(publicLines[2].includes('Redacted (Do No Harm)'));
  assert.ok(!publicLines[2].includes('Bob Witness'));
  assert.ok(!publicLines[2].includes('-33.9187')); // rounded to 0.005 precision (-33.92)

  // Invalid filter returns 400
  const badExport = await requestJson('/api/incidents/export/hxl?category=invalid');
  assert.equal(badExport.status, 400);
});
