const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Configure isolated temp SQLite DB and EOC credentials before loading app/db
const tmpDbPath = path.join(
  os.tmpdir(),
  `crisis-mapping-privacy-test-${process.pid}-${Date.now()}.db`
);
process.env.SQLITE_DB_PATH = tmpDbPath;
process.env.EOC_ACCESS_CODE = 'test-eoc-secret-2026';
process.env.EOC_AUTH_SECRET = 'test-hmac-signing-secret-2026';

const ExcelJS = require('exceljs');
const app = require('../src/index');
const pool = require('../src/database/db');
const {
  redactForPublic,
  redactHeatmapRows,
  isPublicView,
  createEocToken,
} = require('../src/middleware/privacy');

const CANARY_CONFLICT = {
  title: 'Canary Conflict Incident',
  description: 'Synthetic conflict event for Do No Harm redaction verification',
  category: 'conflict',
  severity: 'critical',
  latitude: -20.1492,
  longitude: 28.4981,
  location_name: 'Ward 7 Sector',
  reported_by: 'Canary Reporter',
  reporter_type: 'individual',
  reporter_organization: null,
  reporter_contact: '555-0100',
  reporter_email: 'canary@example.invalid',
  affected_people: 42,
};

const OFFICIAL_FLOOD = {
  title: 'Official Flood Incident',
  description: 'Reported by municipal fire department',
  category: 'flood',
  severity: 'high',
  latitude: -20.1511,
  longitude: 28.5833,
  location_name: 'River Basin',
  reported_by: 'Officer Jane',
  reporter_type: 'emergency',
  reporter_organization: 'Bulawayo Fire Dept',
  reporter_contact: '555-0200',
  reporter_email: 'fire@example.invalid',
  affected_people: 120,
};

const GOV_DISEASE = {
  title: 'Government Disease Alert',
  description: 'Reported by ministry official without org name',
  category: 'disease',
  severity: 'medium',
  latitude: -20.1493,
  longitude: 28.4982,
  location_name: 'Clinic North',
  reported_by: 'Dr. Moyo',
  reporter_type: 'government',
  reporter_organization: null,
  reporter_contact: '555-0300',
  reporter_email: 'moh@example.invalid',
  affected_people: 15,
};

function assertRedactedConflict(row, context) {
  assert.strictEqual(row.reported_by, 'Redacted (Do No Harm)', `${context}: reported_by should be redacted`);
  assert.strictEqual(row.reporter_contact, null, `${context}: reporter_contact should be null`);
  assert.strictEqual(row.reporter_email, null, `${context}: reporter_email should be null`);
  assert.strictEqual(row.latitude, -20.15, `${context}: sensitive latitude should be rounded to 0.005 deg`);
  assert.strictEqual(row.longitude, 28.5, `${context}: sensitive longitude should be rounded to 0.005 deg`);
  assert.strictEqual(row.privacy_redacted, true, `${context}: privacy_redacted flag should be true`);
}

function assertUnredactedConflict(row, context) {
  assert.strictEqual(row.reported_by, CANARY_CONFLICT.reported_by, `${context}: reported_by should be unredacted`);
  assert.strictEqual(row.reporter_contact, CANARY_CONFLICT.reporter_contact, `${context}: reporter_contact should be unredacted`);
  assert.strictEqual(row.reporter_email, CANARY_CONFLICT.reporter_email, `${context}: reporter_email should be unredacted`);
  assert.strictEqual(Number(row.latitude), CANARY_CONFLICT.latitude, `${context}: exact latitude should be preserved`);
  assert.strictEqual(Number(row.longitude), CANARY_CONFLICT.longitude, `${context}: exact longitude should be preserved`);
  assert.notStrictEqual(row.privacy_redacted, true, `${context}: privacy_redacted should not be true`);
}

function runUnitTests() {
  // 1. Emergency and government reporter_type preservation
  const redactedEmergency = redactForPublic(OFFICIAL_FLOOD);
  assert.strictEqual(redactedEmergency.reported_by, 'Bulawayo Fire Dept');
  assert.strictEqual(redactedEmergency.reporter_contact, null);
  assert.strictEqual(redactedEmergency.reporter_email, null);
  assert.strictEqual(redactedEmergency.latitude, -20.1511); // flood is non-sensitive
  assert.strictEqual(redactedEmergency.longitude, 28.5833);

  const redactedGov = redactForPublic(GOV_DISEASE);
  assert.strictEqual(redactedGov.reported_by, 'Official Agency');
  assert.strictEqual(redactedGov.reporter_contact, null);
  assert.strictEqual(redactedGov.reporter_email, null);
  assert.strictEqual(redactedGov.latitude, -20.15); // disease is sensitive
  assert.strictEqual(redactedGov.longitude, 28.5);

  // 2. Null and non-finite coordinates never produce NaN or 0
  for (const badCoord of [null, undefined, '', 'not-a-number', Number.NaN, Infinity, -Infinity]) {
    const out = redactForPublic({
      ...CANARY_CONFLICT,
      latitude: badCoord,
      longitude: badCoord,
    });
    assert.strictEqual(out.latitude, null, `Expected null for bad latitude ${String(badCoord)}`);
    assert.strictEqual(out.longitude, null, `Expected null for bad longitude ${String(badCoord)}`);
  }

  // 3. Heatmap rounding and re-aggregation without NaN
  const heatmap = redactHeatmapRows([
    { latitude: -20.1492, longitude: 28.4981, severity: 'critical', category: 'conflict', count: 2 },
    { latitude: -20.1494, longitude: 28.4983, severity: 'critical', category: 'conflict', count: 3 },
    { latitude: null, longitude: 28.5, severity: 'high', category: 'flood', count: 1 },
    { latitude: 'bad', longitude: 'bad', severity: 'low', category: 'fire', count: 4 },
  ]);
  assert.strictEqual(heatmap.length, 1);
  assert.strictEqual(heatmap[0].latitude, -20.15);
  assert.strictEqual(heatmap[0].longitude, 28.5);
  assert.strictEqual(heatmap[0].count, 5);

  // 4. Fail-closed isPublicView checks
  assert.strictEqual(isPublicView({ headers: {}, query: {} }), true);
  assert.strictEqual(isPublicView({ headers: { 'x-role': 'eoc' }, query: { role: 'eoc' } }), true);
  assert.strictEqual(
    isPublicView({ headers: { authorization: 'Bearer forged.token', 'x-role': 'eoc' }, query: {} }),
    true
  );
  const { token } = createEocToken();
  assert.strictEqual(isPublicView({ headers: { authorization: `Bearer ${token}` }, query: {} }), false);
  assert.strictEqual(
    isPublicView({ headers: { authorization: `Bearer ${token}`, 'x-role': 'public' }, query: {} }),
    true
  );

  console.log('PASS: unit tests (redactForPublic, redactHeatmapRows, isPublicView)');
}

async function runIntegrationTests() {
  if (pool && typeof pool.initializeDatabase === 'function') {
    await pool.initializeDatabase();
  }

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Seed incidents via POST /api/incidents
    const postIncident = async (payload) => {
      const res = await fetch(`${baseUrl}/api/incidents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      assert.strictEqual(res.status, 201, `Expected 201 creating ${payload.title}`);
      return res.json();
    };

    const conflictInc = await postIncident(CANARY_CONFLICT);
    const floodInc = await postIncident(OFFICIAL_FLOOD);
    const govInc = await postIncident(GOV_DISEASE);

    // Unauthenticated header variants that MUST ALL fail closed to redacted public view
    const unauthVariants = [
      { label: 'no header', headers: {}, query: '' },
      { label: 'x-role: eoc', headers: { 'x-role': 'eoc' }, query: '' },
      { label: 'query role=eoc', headers: {}, query: '?role=eoc' },
      { label: 'x-role: public', headers: { 'x-role': 'public' }, query: '' },
      {
        label: 'forged bearer token',
        headers: { Authorization: 'Bearer eyJyb2xlIjoiZW9jIn0.forgedsig', 'x-role': 'eoc' },
        query: '',
      },
    ];

    for (const variant of unauthVariants) {
      // 1. GET /api/incidents
      const listRes = await fetch(`${baseUrl}/api/incidents${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(listRes.status, 200);
      const list = await listRes.json();
      const foundConflict = list.find((i) => i.id === conflictInc.id);
      assert(foundConflict, `Conflict incident missing in /api/incidents (${variant.label})`);
      assertRedactedConflict(foundConflict, `/api/incidents (${variant.label})`);

      const foundFlood = list.find((i) => i.id === floodInc.id);
      assert.strictEqual(foundFlood.reported_by, 'Bulawayo Fire Dept');
      assert.strictEqual(foundFlood.reporter_contact, null);
      assert.strictEqual(foundFlood.reporter_email, null);

      const foundGov = list.find((i) => i.id === govInc.id);
      assert.strictEqual(foundGov.reported_by, 'Official Agency');

      // 2. GET /api/incidents/:id
      const detailRes = await fetch(`${baseUrl}/api/incidents/${conflictInc.id}${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(detailRes.status, 200);
      const detail = await detailRes.json();
      assertRedactedConflict(detail, `/api/incidents/:id (${variant.label})`);
      const createdAct = (detail.activity || []).find((a) => a.action === 'CREATED');
      assert(createdAct, 'CREATED activity log expected');
      assert(
        !createdAct.details.includes(CANARY_CONFLICT.reported_by),
        `Activity log leaked reporter name (${variant.label})`
      );

      // 3. GET /api/incidents/coordination/3w
      const coordRes = await fetch(`${baseUrl}/api/incidents/coordination/3w${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(coordRes.status, 200);
      const coord = await coordRes.json();
      const gapConflict = (coord.gaps || []).find((g) => g.id === conflictInc.id);
      assert(gapConflict, `Conflict incident missing in /coordination/3w gaps (${variant.label})`);
      assertRedactedConflict(gapConflict, `/coordination/3w gaps (${variant.label})`);

      // 4. GET /api/dashboard/recent-activity
      const recentRes = await fetch(`${baseUrl}/api/dashboard/recent-activity${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(recentRes.status, 200);
      const recent = await recentRes.json();
      const recentConflict = recent.find((i) => i.id === conflictInc.id);
      assert(recentConflict, `Conflict incident missing in /dashboard/recent-activity (${variant.label})`);
      assertRedactedConflict(recentConflict, `/dashboard/recent-activity (${variant.label})`);

      // 5. GET /api/incidents/map/heatmap
      const heatRes = await fetch(`${baseUrl}/api/incidents/map/heatmap${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(heatRes.status, 200);
      const heatmap = await heatRes.json();
      const conflictHeat = heatmap.find((h) => h.category === 'conflict');
      assert(conflictHeat, `Conflict entry missing in /map/heatmap (${variant.label})`);
      assert.strictEqual(conflictHeat.latitude, -20.15);
      assert.strictEqual(conflictHeat.longitude, 28.5);
      for (const h of heatmap) {
        assert(Number.isFinite(h.latitude), `Heatmap latitude must be finite (${variant.label})`);
        assert(Number.isFinite(h.longitude), `Heatmap longitude must be finite (${variant.label})`);
      }

      // 6. GET /api/incidents/export/hxl
      const hxlRes = await fetch(`${baseUrl}/api/incidents/export/hxl${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(hxlRes.status, 200);
      const hxlText = await hxlRes.text();
      assert(!hxlText.includes('Canary Reporter'), `HXL leaked reporter name (${variant.label})`);
      assert(!hxlText.includes('555-0100'), `HXL leaked phone (${variant.label})`);
      assert(!hxlText.includes('canary@example.invalid'), `HXL leaked email (${variant.label})`);
      assert(!hxlText.includes('-20.1492'), `HXL leaked exact lat (${variant.label})`);
      assert(!hxlText.includes('28.4981'), `HXL leaked exact lng (${variant.label})`);
      assert(hxlText.includes('Redacted (Do No Harm)'), `HXL missing redaction marker (${variant.label})`);
      assert(hxlText.includes('-20.15'), `HXL missing rounded lat (${variant.label})`);

      // 7. GET /api/incidents/export/excel
      const excelRes = await fetch(`${baseUrl}/api/incidents/export/excel${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(excelRes.status, 200);
      const excelBuf = Buffer.from(await excelRes.arrayBuffer());
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(excelBuf);
      const sheet = workbook.getWorksheet('Incidents');
      const excelRows = [];
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          excelRows.push(row.values);
        }
      });
      const excelText = JSON.stringify(excelRows);
      assert(!excelText.includes('Canary Reporter'), `Excel leaked reporter name (${variant.label})`);
      assert(!excelText.includes('555-0100'), `Excel leaked phone (${variant.label})`);
      assert(!excelText.includes('canary@example.invalid'), `Excel leaked email (${variant.label})`);
      assert(!excelText.includes('-20.1492'), `Excel leaked exact lat (${variant.label})`);
      assert(!excelText.includes('28.4981'), `Excel leaked exact lng (${variant.label})`);
      assert(excelText.includes('Redacted (Do No Harm)'), `Excel missing redaction marker (${variant.label})`);

      // 8. GET /api/incidents/export/pdf
      const pdfRes = await fetch(`${baseUrl}/api/incidents/export/pdf${variant.query}`, {
        headers: variant.headers,
      });
      assert.strictEqual(pdfRes.status, 200);
      assert(
        (pdfRes.headers.get('content-type') || '').includes('application/pdf'),
        `PDF export should return application/pdf (${variant.label})`
      );
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      assert(pdfBuf.subarray(0, 4).toString('utf8') === '%PDF', 'Valid PDF header expected');
    }

    // Also test /map/nearby if SQLite build supports trig math functions
    const nearbyRes = await fetch(
      `${baseUrl}/api/incidents/map/nearby?latitude=-20.15&longitude=28.5&radius_km=50`
    );
    if (nearbyRes.status === 200) {
      const nearby = await nearbyRes.json();
      const nearbyConflict = nearby.find((i) => i.id === conflictInc.id);
      if (nearbyConflict) {
        assertRedactedConflict(nearbyConflict, '/map/nearby (unauthenticated)');
      }
    }

    // Test /export/pdf with status filter (verifies duplicate severity bug fix)
    const pdfStatusRes = await fetch(`${baseUrl}/api/incidents/export/pdf?status=reported`);
    assert.strictEqual(pdfStatusRes.status, 200);

    // 9. EOC Authentication flow
    const badLoginRes = await fetch(`${baseUrl}/api/auth/eoc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'wrong-code' }),
    });
    assert.strictEqual(badLoginRes.status, 401);

    const unauthSessionRes = await fetch(`${baseUrl}/api/auth/session`);
    assert.strictEqual(unauthSessionRes.status, 200);
    const unauthSession = await unauthSessionRes.json();
    assert.deepStrictEqual(unauthSession, { authenticated: false, role: 'public' });

    const loginRes = await fetch(`${baseUrl}/api/auth/eoc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: process.env.EOC_ACCESS_CODE }),
    });
    assert.strictEqual(loginRes.status, 200);
    const loginBody = await loginRes.json();
    assert.strictEqual(loginBody.authenticated, true);
    assert.strictEqual(loginBody.role, 'eoc');
    assert(typeof loginBody.token === 'string' && loginBody.token.includes('.'));

    const authHeaders = { Authorization: `Bearer ${loginBody.token}` };

    const authSessionRes = await fetch(`${baseUrl}/api/auth/session`, { headers: authHeaders });
    assert.strictEqual(authSessionRes.status, 200);
    assert.deepStrictEqual(await authSessionRes.json(), { authenticated: true, role: 'eoc' });

    // 10. Authenticated EOC requests receive full operational fields & exact coordinates
    const eocList = await (await fetch(`${baseUrl}/api/incidents`, { headers: authHeaders })).json();
    assertUnredactedConflict(
      eocList.find((i) => i.id === conflictInc.id),
      'EOC /api/incidents'
    );

    const eocDetail = await (
      await fetch(`${baseUrl}/api/incidents/${conflictInc.id}`, { headers: authHeaders })
    ).json();
    assertUnredactedConflict(eocDetail, 'EOC /api/incidents/:id');

    const eoc3w = await (
      await fetch(`${baseUrl}/api/incidents/coordination/3w`, { headers: authHeaders })
    ).json();
    assertUnredactedConflict(
      eoc3w.gaps.find((g) => g.id === conflictInc.id),
      'EOC /coordination/3w'
    );

    const eocRecent = await (
      await fetch(`${baseUrl}/api/dashboard/recent-activity`, { headers: authHeaders })
    ).json();
    assertUnredactedConflict(
      eocRecent.find((i) => i.id === conflictInc.id),
      'EOC /dashboard/recent-activity'
    );

    const eocHxl = await (
      await fetch(`${baseUrl}/api/incidents/export/hxl`, { headers: authHeaders })
    ).text();
    assert(eocHxl.includes('Canary Reporter'), 'EOC HXL should include reporter name');
    assert(eocHxl.includes('-20.1492'), 'EOC HXL should include exact latitude');

    // 11. Authenticated EOC can still explicitly preview public mode via x-role: public
    const eocPublicPreview = await (
      await fetch(`${baseUrl}/api/incidents`, {
        headers: { ...authHeaders, 'x-role': 'public' },
      })
    ).json();
    assertRedactedConflict(
      eocPublicPreview.find((i) => i.id === conflictInc.id),
      'EOC explicit public preview'
    );

    console.log('PASS: integration tests (all endpoints, exports, and EOC auth flow)');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (pool && typeof pool.close === 'function') {
      await pool.close().catch(() => {});
    }
    if (fs.existsSync(tmpDbPath)) {
      fs.unlinkSync(tmpDbPath);
    }
  }
}

(async () => {
  try {
    runUnitTests();
    await runIntegrationTests();
    console.log('ALL PRIVACY & EOC AUTH TESTS PASSED');
    process.exit(0);
  } catch (err) {
    console.error('TEST FAILURE:', err);
    process.exit(1);
  }
})();
