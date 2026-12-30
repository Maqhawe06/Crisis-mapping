const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parsePagination, MAX_PAGINATION_LIMIT } = require('../src/utils/limits');

function startServer(envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crisis-mapping-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const port = 15000 + Math.floor(Math.random() * 10000);
    const serverPath = path.join(__dirname, '../src/index.js');

    const child = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: String(port),
        SQLITE_DB_PATH: dbPath,
        USE_POSTGRES: 'false',
        ...envOverrides,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    const baseUrl = `http://127.0.0.1:${port}`;
    const startTime = Date.now();

    const checkReady = async () => {
      if (child.exitCode !== null) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        return reject(new Error(`Server exited early (${child.exitCode}): ${stderr}`));
      }
      try {
        const res = await fetch(`${baseUrl}/api/health`);
        if (res.ok) {
          return resolve({
            baseUrl,
            stop: () =>
              new Promise((resStop) => {
                child.once('exit', () => {
                  fs.rmSync(tmpDir, { recursive: true, force: true });
                  resStop();
                });
                child.kill('SIGTERM');
              }),
          });
        }
      } catch (_) {
        // Retry until server is listening
      }
      if (Date.now() - startTime > 10000) {
        child.kill('SIGKILL');
        fs.rmSync(tmpDir, { recursive: true, force: true });
        return reject(new Error(`Timed out waiting for server: ${stderr}`));
      }
      setTimeout(checkReady, 100);
    };

    checkReady();
  });
}

test('parsePagination validates defaults, bounds, and invalid inputs', () => {
  assert.deepEqual(parsePagination({}, { defaultLimit: 50 }), { limit: 50, offset: 0 });
  assert.deepEqual(parsePagination({ limit: '25', offset: '10' }, { defaultLimit: 50 }), { limit: 25, offset: 10 });
  assert.deepEqual(parsePagination({ limit: String(MAX_PAGINATION_LIMIT), offset: '0' }), {
    limit: MAX_PAGINATION_LIMIT,
    offset: 0,
  });

  assert.ok(parsePagination({ limit: '999999999', offset: '0' }).error);
  assert.ok(parsePagination({ limit: '0', offset: '0' }).error);
  assert.ok(parsePagination({ limit: '-5', offset: '0' }).error);
  assert.ok(parsePagination({ limit: 'abc', offset: '0' }).error);
  assert.ok(parsePagination({ limit: '10.5', offset: '0' }).error);
  assert.ok(parsePagination({ limit: ['10', '20'], offset: '0' }).error);
  assert.ok(parsePagination({ limit: '10', offset: '-1' }).error);
  assert.ok(parsePagination({ limit: '10', offset: 'xyz' }).error);
});

test('API body, text length, pagination, and export limits', async (t) => {
  const server = await startServer({ API_RATE_LIMIT_MAX: '500' });
  t.after(async () => {
    await server.stop();
  });

  const base = server.baseUrl;

  await t.test('rejects oversized 2 MiB JSON payload with HTTP 413', async () => {
    const res = await fetch(`${base}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Boundary Verification Marker',
        description: 'A'.repeat(2 * 1024 * 1024),
        category: 'other',
        severity: 'low',
        latitude: -17.8252,
        longitude: 31.0335,
        location_name: 'Harare',
        reported_by: 'QA Verifier',
      }),
    });
    assert.equal(res.status, 413);
  });

  await t.test('rejects oversized text fields within 100kb body with HTTP 400', async () => {
    const longDescRes = await fetch(`${base}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Valid Title',
        description: 'A'.repeat(5001),
        category: 'flood',
        severity: 'medium',
        latitude: -17.8252,
        longitude: 31.0335,
        location_name: 'Harare',
        reported_by: 'QA Verifier',
      }),
    });
    assert.equal(longDescRes.status, 400);

    const longTitleRes = await fetch(`${base}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'T'.repeat(256),
        description: 'Valid description',
        category: 'flood',
        severity: 'medium',
        latitude: -17.8252,
        longitude: 31.0335,
        location_name: 'Harare',
        reported_by: 'QA Verifier',
      }),
    });
    assert.equal(longTitleRes.status, 400);

    const longOrgRes = await fetch(`${base}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Valid Title',
        category: 'flood',
        severity: 'medium',
        latitude: -17.8252,
        longitude: 31.0335,
        location_name: 'Harare',
        reported_by: 'QA Verifier',
        reporter_organization: 'O'.repeat(256),
        estimated_damage: 'D'.repeat(256),
      }),
    });
    assert.equal(longOrgRes.status, 400);

    const longContactRes = await fetch(`${base}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'N'.repeat(256),
        email: 'valid@example.com',
      }),
    });
    assert.equal(longContactRes.status, 400);
  });

  await t.test('rejects unbounded and invalid pagination query parameters with HTTP 400', async () => {
    const invalidQueries = [
      'limit=999999999&offset=0',
      'limit=201&offset=0',
      'limit=0&offset=0',
      'limit=-1&offset=0',
      'limit=abc&offset=0',
      'limit=10&offset=-1',
      'limit=10&offset=notanumber',
    ];

    for (const qs of invalidQueries) {
      const incRes = await fetch(`${base}/api/incidents?${qs}`);
      assert.equal(incRes.status, 400, `Expected 400 for /api/incidents?${qs}`);

      const conRes = await fetch(`${base}/api/contacts?${qs}`);
      assert.equal(conRes.status, 400, `Expected 400 for /api/contacts?${qs}`);
    }
  });

  await t.test('preserves valid incident, contact, pagination, and export endpoints', async () => {
    const createInc = await fetch(`${base}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Riverbank Flooding',
        description: 'Water levels rising near bridge',
        category: 'flood',
        severity: 'high',
        latitude: -17.8252,
        longitude: 31.0335,
        location_name: 'Harare',
        reported_by: 'Field Officer',
        reporter_organization: 'Red Cross',
        estimated_damage: 'Moderate road damage',
      }),
    });
    assert.equal(createInc.status, 201);

    const createCon = await fetch(`${base}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Jane Doe',
        email: 'jane@example.com',
        subscription_type: 'alerts',
      }),
    });
    assert.equal(createCon.status, 201);

    const listIncDefault = await fetch(`${base}/api/incidents`);
    assert.equal(listIncDefault.status, 200);
    assert.ok(listIncDefault.headers.get('ratelimit'), 'Expected RateLimit header on /api/ response');
    const incidents = await listIncDefault.json();
    assert.equal(incidents.length, 1);

    const listConDefault = await fetch(`${base}/api/contacts`);
    assert.equal(listConDefault.status, 200);
    const contacts = await listConDefault.json();
    assert.equal(contacts.length, 1);

    const hxlRes = await fetch(`${base}/api/incidents/export/hxl`);
    assert.equal(hxlRes.status, 200);
    assert.match(hxlRes.headers.get('content-type') || '', /text\/csv/);

    const sitrepRes = await fetch(`${base}/api/incidents/export/sitrep`);
    assert.equal(sitrepRes.status, 200);
    assert.match(sitrepRes.headers.get('content-type') || '', /application\/pdf/);

    const excelRes = await fetch(`${base}/api/incidents/export/excel`);
    assert.equal(excelRes.status, 200);
    assert.match(excelRes.headers.get('content-type') || '', /spreadsheetml/);

    const pdfRes = await fetch(`${base}/api/incidents/export/pdf`);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers.get('content-type') || '', /application\/pdf/);

    const contactsExportRes = await fetch(`${base}/api/contacts/export`);
    assert.equal(contactsExportRes.status, 200);
    assert.match(contactsExportRes.headers.get('content-type') || '', /spreadsheetml/);
  });
});

test('API rate limiting returns HTTP 429 when limit is exceeded', async (t) => {
  // startServer performs 1 health check to confirm readiness, so with max=3,
  // 2 more requests succeed and the 3rd returns 429.
  const server = await startServer({
    API_RATE_LIMIT_MAX: '3',
    API_RATE_LIMIT_WINDOW_MS: '60000',
  });
  t.after(async () => {
    await server.stop();
  });

  const statuses = [];
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${server.baseUrl}/api/incidents`);
    statuses.push(res.status);
  }
  assert.ok(statuses.includes(200), `Expected at least one 200, got ${statuses}`);
  assert.equal(statuses[statuses.length - 1], 429, `Expected 429 once rate limit exceeded, got ${statuses}`);
});
