const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');

const SYNTHETIC_CONTACT = '+10000000000';
const SYNTHETIC_EMAIL = 'reporter-test@example.invalid';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crisis-mapping-pii-test-'));
const testDbPath = path.join(tmpDir, 'test.db');
process.env.SQLITE_DB_PATH = testDbPath;
process.env.USE_POSTGRES = 'false';

const app = require('../src/index');
const pool = require('../src/database/db');

function assertNoPiiInObject(obj, context) {
  assert.equal(Object.prototype.hasOwnProperty.call(obj, 'reporter_contact'), false, `${context} should not contain reporter_contact key`);
  assert.equal(Object.prototype.hasOwnProperty.call(obj, 'reporter_email'), false, `${context} should not contain reporter_email key`);
  const serialized = JSON.stringify(obj);
  assert.equal(serialized.includes(SYNTHETIC_CONTACT), false, `${context} should not leak reporter_contact value`);
  assert.equal(serialized.includes(SYNTHETIC_EMAIL), false, `${context} should not leak reporter_email value`);
}

describe('Public incident and dashboard endpoints strip reporter PII', () => {
  let server;
  let baseUrl;
  let createdIncidentId;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    // Wait briefly for SQLite schema initialization
    await new Promise((resolve) => setTimeout(resolve, 150));

    const createRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Synthetic Flood Alert',
        description: 'Bridge submerged after heavy rain',
        category: 'flood',
        severity: 'high',
        latitude: -20.15,
        longitude: 28.5833,
        location_name: 'Bulawayo CBD',
        reported_by: 'Field Reporter',
        reporter_type: 'individual',
        reporter_organization: 'Community Watch',
        reporter_contact: SYNTHETIC_CONTACT,
        reporter_email: SYNTHETIC_EMAIL,
        affected_people: 25,
      }),
    });

    assert.equal(createRes.status, 201, 'POST /api/incidents should succeed');
    const created = await createRes.json();
    assert.ok(created.id, 'Created incident should have an id');
    assertNoPiiInObject(created, 'POST /api/incidents response');
    createdIncidentId = created.id;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await new Promise((resolve) => pool.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('stores reporter_contact and reporter_email in the database on POST /api/incidents', async () => {
    const dbRow = await pool.query(
      'SELECT reporter_contact, reporter_email FROM incidents WHERE id = $1',
      [createdIncidentId]
    );
    assert.equal(dbRow.rows.length, 1);
    assert.equal(dbRow.rows[0].reporter_contact, SYNTHETIC_CONTACT);
    assert.equal(dbRow.rows[0].reporter_email, SYNTHETIC_EMAIL);
  });

  it('omits reporter PII from GET /api/incidents (default and public mode)', async () => {
    const listData = await fetch(`${baseUrl}/api/incidents`).then((r) => r.json());
    assert.ok(Array.isArray(listData) && listData.length >= 1);
    const match = listData.find((i) => i.id === createdIncidentId);
    assert.ok(match, 'Created incident should appear in GET /api/incidents');
    assert.equal(match.title, 'Synthetic Flood Alert');
    assertNoPiiInObject(match, 'GET /api/incidents');

    const publicListData = await fetch(`${baseUrl}/api/incidents?role=public`).then((r) => r.json());
    const publicMatch = publicListData.find((i) => i.id === createdIncidentId);
    assert.ok(publicMatch);
    assert.equal(publicMatch.privacy_redacted, true);
    assertNoPiiInObject(publicMatch, 'GET /api/incidents?role=public');
  });

  it('omits reporter PII from GET /api/incidents/:id (default and public mode)', async () => {
    const detailData = await fetch(`${baseUrl}/api/incidents/${createdIncidentId}`).then((r) => r.json());
    assert.equal(detailData.id, createdIncidentId);
    assert.equal(detailData.location_name, 'Bulawayo CBD');
    assertNoPiiInObject(detailData, 'GET /api/incidents/:id');

    const publicDetail = await fetch(`${baseUrl}/api/incidents/${createdIncidentId}?role=public`).then((r) => r.json());
    assert.equal(publicDetail.privacy_redacted, true);
    assertNoPiiInObject(publicDetail, 'GET /api/incidents/:id?role=public');
  });

  it('omits reporter PII from GET /api/dashboard/recent-activity', async () => {
    const recentData = await fetch(`${baseUrl}/api/dashboard/recent-activity`).then((r) => r.json());
    assert.ok(Array.isArray(recentData) && recentData.length >= 1);
    const match = recentData.find((i) => i.id === createdIncidentId);
    assert.ok(match, 'Created incident should appear in recent-activity');
    assertNoPiiInObject(match, 'GET /api/dashboard/recent-activity');
  });

  it('omits reporter PII from GET /api/incidents/coordination/3w', async () => {
    const coordData = await fetch(`${baseUrl}/api/incidents/coordination/3w`).then((r) => r.json());
    assert.ok(Array.isArray(coordData.gaps));
    const match = coordData.gaps.find((i) => i.id === createdIncidentId);
    assert.ok(match, 'Unserved incident should appear in 3W gaps');
    assertNoPiiInObject(match, 'GET /api/incidents/coordination/3w gaps');
  });

  it('omits reporter PII from GET /api/incidents/map/nearby', async () => {
    const res = await fetch(`${baseUrl}/api/incidents/map/nearby?latitude=-20.15&longitude=28.5833&radius_km=25`);
    assert.equal(res.status, 200);
    const nearbyData = await res.json();
    assert.ok(Array.isArray(nearbyData) && nearbyData.length >= 1);
    const match = nearbyData.find((i) => i.id === createdIncidentId);
    assert.ok(match, 'Created incident should appear in nearby results');
    assertNoPiiInObject(match, 'GET /api/incidents/map/nearby');
  });

  it('omits reporter PII columns and values from GET /api/incidents/export/excel', async () => {
    const res = await fetch(`${baseUrl}/api/incidents/export/excel`);
    assert.equal(res.status, 200);
    const buffer = Buffer.from(await res.arrayBuffer());

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const worksheet = workbook.getWorksheet('Incidents');
    assert.ok(worksheet, 'Incidents worksheet should exist');

    const headers = [];
    worksheet.getRow(1).eachCell((cell) => {
      headers.push(String(cell.value));
    });
    assert.equal(headers.includes('Contact'), false, 'Excel export should not include Contact header');
    assert.equal(headers.includes('Email'), false, 'Excel export should not include Email header');

    worksheet.eachRow((row) => {
      row.eachCell((cell) => {
        const val = String(cell.value ?? '');
        assert.equal(val.includes(SYNTHETIC_CONTACT), false, 'Excel export should not contain reporter_contact');
        assert.equal(val.includes(SYNTHETIC_EMAIL), false, 'Excel export should not contain reporter_email');
      });
    });
  });

  it('preserves stored reporter PII when PATCH /api/incidents/:id omits contact fields', async () => {
    const detailData = await fetch(`${baseUrl}/api/incidents/${createdIncidentId}`).then((r) => r.json());
    const patchRes = await fetch(`${baseUrl}/api/incidents/${createdIncidentId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...detailData,
        title: 'Updated Synthetic Flood Alert',
        status: 'verified',
      }),
    });

    assert.equal(patchRes.status, 200, 'PATCH without contact fields should pass validation');
    const updated = await patchRes.json();
    assert.equal(updated.title, 'Updated Synthetic Flood Alert');
    assert.equal(updated.status, 'verified');
    assertNoPiiInObject(updated, 'PATCH /api/incidents/:id response');

    const dbRow = await pool.query(
      'SELECT reporter_contact, reporter_email FROM incidents WHERE id = $1',
      [createdIncidentId]
    );
    assert.equal(dbRow.rows[0].reporter_contact, SYNTHETIC_CONTACT);
    assert.equal(dbRow.rows[0].reporter_email, SYNTHETIC_EMAIL);
  });
});
