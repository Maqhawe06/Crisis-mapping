const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

// Isolate SQLite database before loading Express routes
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crisis-hxl-test-'));
const tmpDbPath = path.join(tmpDir, 'test.db');
process.env.SQLITE_DB_PATH = tmpDbPath;
process.env.USE_POSTGRES = 'false';

const express = require('express');
const bodyParser = require('body-parser');
const pool = require('../src/database/db');
const { isCsvFormulaTrigger, escapeCsvCell } = require('../src/utils/csvSanitizer');
const incidentsRouter = require('../src/routes/incidents');

function parseCsvLine(line) {
  const cells = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      i += 1;
      let cell = '';
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          cell += '"';
          i += 2;
        } else if (line[i] === '"') {
          i += 1;
          break;
        } else {
          cell += line[i];
          i += 1;
        }
      }
      cells.push(cell);
      if (line[i] === ',') {
        i += 1;
      }
    } else {
      const nextComma = line.indexOf(',', i);
      if (nextComma === -1) {
        cells.push(line.slice(i));
        break;
      }
      cells.push(line.slice(i, nextComma));
      i = nextComma + 1;
    }
  }
  return cells;
}

function requestJson(port, method, urlPath, payload) {
  return new Promise((resolve, reject) => {
    const body = payload ? JSON.stringify(payload) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: body
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
            }
          : {},
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body: data });
        });
      }
    );
    req.on('error', reject);
    if (body) {
      req.write(body);
    }
    req.end();
  });
}

function runUnitTests() {
  // Null / undefined / empty
  assert.strictEqual(escapeCsvCell(null), '""');
  assert.strictEqual(escapeCsvCell(undefined), '""');
  assert.strictEqual(escapeCsvCell(''), '""');

  // Formula trigger characters
  assert.strictEqual(escapeCsvCell('=1+1'), '"\'=1+1"');
  assert.strictEqual(escapeCsvCell('+2+2'), '"\'+2+2"');
  assert.strictEqual(escapeCsvCell('-1+1'), '"\'-1+1"');
  assert.strictEqual(escapeCsvCell('@SUM(1,1)'), '"\'@SUM(1,1)"');
  assert.strictEqual(escapeCsvCell('\tfoo'), '"\'\tfoo"');
  assert.strictEqual(escapeCsvCell('\rfoo'), '"\'\rfoo"');

  // Leading ASCII whitespace / control chars before formula triggers
  assert.strictEqual(escapeCsvCell('\t=1+1'), '"\'\t=1+1"');
  assert.strictEqual(escapeCsvCell('\r+2+2'), '"\'\r+2+2"');
  assert.strictEqual(escapeCsvCell(' =1+1'), '"\' =1+1"');
  assert.strictEqual(escapeCsvCell('   -2+2'), '"\'   -2+2"');
  assert.strictEqual(escapeCsvCell('\n@SUM(1,1)'), '"\'\n@SUM(1,1)"');
  assert.strictEqual(escapeCsvCell(' \tfoo'), '"\' \tfoo"');

  // Embedded double quotes with and without formula triggers
  assert.strictEqual(
    escapeCsvCell('=HYPERLINK("http://example.com","click")'),
    '"\'=HYPERLINK(""http://example.com"",""click"")"'
  );
  assert.strictEqual(escapeCsvCell('Flood in "Harare"'), '"Flood in ""Harare"""');

  // Genuine finite numbers (including negative coordinates) remain unprefixed
  assert.strictEqual(escapeCsvCell(-17.8292), '"-17.8292"');
  assert.strictEqual(escapeCsvCell(31.0522), '"31.0522"');
  assert.strictEqual(escapeCsvCell(0), '"0"');
  assert.strictEqual(escapeCsvCell(42), '"42"');

  // Non-finite numbers do not bypass formula neutralization
  assert.strictEqual(escapeCsvCell(-Infinity), '"\'-Infinity"');

  // Normal strings, spaces, and HXL metadata tags remain unchanged
  assert.strictEqual(escapeCsvCell('   Harare'), '"   Harare"');
  assert.strictEqual(escapeCsvCell('   '), '"   "');
  assert.strictEqual(escapeCsvCell('#meta+id'), '"#meta+id"');
  assert.strictEqual(escapeCsvCell('#geo+lat'), '"#geo+lat"');
  assert.strictEqual(escapeCsvCell('#event+name'), '"#event+name"');

  // Direct trigger helper checks
  assert.strictEqual(isCsvFormulaTrigger('=1+1'), true);
  assert.strictEqual(isCsvFormulaTrigger(' =1+1'), true);
  assert.strictEqual(isCsvFormulaTrigger('normal text'), false);
  assert.strictEqual(isCsvFormulaTrigger('#meta+id'), false);
}

async function runIntegrationTests() {
  await pool.initializeDatabase();

  const app = express();
  app.use(bodyParser.json());
  app.use('/api/incidents', incidentsRouter);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();

  try {
    // 1. Incident with reporter_organization and formula markers in title, location_name, reporter_organization, source_channel
    const post1 = await requestJson(port, 'POST', '/api/incidents', {
      title: '=1+1',
      category: 'flood',
      severity: 'low',
      latitude: -17.8292,
      longitude: 31.0522,
      location_name: '+2+2',
      reported_by: '@SUM(1,1)',
      reporter_organization: '=2+2',
      source_channel: '\t=3+3',
    });
    assert.strictEqual(post1.status, 201, `Expected 201, got ${post1.status}: ${post1.body}`);

    // 2. Incident without reporter_organization so reported_by is exported in Reporting Agency column,
    //    plus leading CR and embedded double quotes.
    const post2 = await requestJson(port, 'POST', '/api/incidents', {
      title: '-HYPERLINK("http://example.com","Click")',
      category: 'fire',
      severity: 'high',
      latitude: -19.0154,
      longitude: 29.1549,
      location_name: ' =4+4',
      reported_by: '@SUM(1,1)',
      source_channel: '\r+5+5',
    });
    assert.strictEqual(post2.status, 201, `Expected 201, got ${post2.status}: ${post2.body}`);

    // 3. Incident with leading space before '=' in untrimmed reporter_organization
    const post3 = await requestJson(port, 'POST', '/api/incidents', {
      title: 'Normal Flood Report',
      category: 'flood',
      severity: 'medium',
      latitude: -17.8,
      longitude: 31.0,
      location_name: 'Harare',
      reported_by: 'Field Officer',
      reporter_organization: ' =6+6',
      source_channel: 'web',
    });
    assert.strictEqual(post3.status, 201, `Expected 201, got ${post3.status}: ${post3.body}`);

    // 4. Export HXL CSV (EOC mode)
    const exportRes = await requestJson(port, 'GET', '/api/incidents/export/hxl');
    assert.strictEqual(exportRes.status, 200);
    assert.ok(
      String(exportRes.headers['content-type']).includes('text/csv'),
      `Unexpected Content-Type: ${exportRes.headers['content-type']}`
    );
    assert.ok(
      String(exportRes.headers['content-disposition']).includes('crisis_hxl_export_'),
      `Unexpected Content-Disposition: ${exportRes.headers['content-disposition']}`
    );

    // Ensure no unneutralized formula cells appear verbatim
    assert.ok(!/,"=1\+1",|,"\+2\+2",|,"=2\+2",|,"@SUM\(1,1\)",/.test(exportRes.body));

    // Split on CRLF row separator (note: embedded \r inside a quoted cell is NOT followed by \n)
    const lines = exportRes.body.split('\r\n');
    assert.strictEqual(lines.length, 5, `Expected header + HXL + 3 data rows, got ${lines.length}`);

    // Verify header and HXL tag rows are unchanged
    const headerCells = parseCsvLine(lines[0]);
    const hxlCells = parseCsvLine(lines[1]);
    assert.strictEqual(headerCells[0], 'Incident ID');
    assert.strictEqual(headerCells[1], 'Title');
    assert.strictEqual(headerCells[6], 'Latitude');
    assert.strictEqual(headerCells[7], 'Longitude');
    assert.strictEqual(hxlCells[0], '#meta+id');
    assert.strictEqual(hxlCells[1], '#event+name');
    assert.strictEqual(hxlCells[6], '#geo+lat');
    assert.strictEqual(hxlCells[7], '#geo+lon');

    const dataRows = lines.slice(2).map(parseCsvLine);
    const row1 = dataRows.find((r) => r[1] === "'=1+1");
    assert.ok(row1, `Expected sanitized row for '=1+1 in:\n${exportRes.body}`);
    assert.strictEqual(row1[5], "'+2+2"); // location_name
    assert.strictEqual(row1[6], '-17.8292'); // negative latitude preserved as number
    assert.strictEqual(row1[7], '31.0522'); // longitude preserved as number
    assert.strictEqual(row1[14], "'=2+2"); // reporter_organization
    assert.strictEqual(row1[15], "'\t=3+3"); // source_channel with leading tab

    const row2 = dataRows.find((r) => r[1] === '\'-HYPERLINK("http://example.com","Click")');
    assert.ok(row2, `Expected sanitized row with embedded quotes in:\n${exportRes.body}`);
    assert.strictEqual(row2[5], "'=4+4"); // validateIncident trims location_name, sanitizer prefixes '='
    assert.strictEqual(row2[6], '-19.0154'); // negative latitude preserved
    assert.strictEqual(row2[14], "'@SUM(1,1)"); // reported_by fallback
    assert.strictEqual(row2[15], "'\r+5+5"); // source_channel with leading CR

    const row3 = dataRows.find((r) => r[1] === 'Normal Flood Report');
    assert.ok(row3, `Expected row3 in:\n${exportRes.body}`);
    assert.strictEqual(row3[14], "' =6+6"); // leading space before '=' preserved and neutralized

    // 5. Verify public privacy mode export still works and keeps numeric coordinates
    const publicRes = await requestJson(port, 'GET', '/api/incidents/export/hxl?role=public');
    assert.strictEqual(publicRes.status, 200);
    const publicRows = publicRes.body.split('\r\n').slice(2).map(parseCsvLine);
    const pubRow1 = publicRows.find((r) => r[1] === "'=1+1");
    assert.ok(pubRow1, 'Expected sanitized row in public export');
    assert.strictEqual(pubRow1[6], '-17.8292');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.close();
  }
}

(async () => {
  try {
    runUnitTests();
    await runIntegrationTests();
    console.log('✅ All HXL CSV formula sanitization tests passed');
  } catch (err) {
    console.error('❌ HXL CSV formula sanitization tests failed:', err);
    process.exitCode = 1;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit();
  }
})();
