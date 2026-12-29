const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');

const BACKEND_DIR = path.resolve(__dirname, '..');
const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');

process.env.JWT_SECRET = TEST_JWT_SECRET;
const {
  hashPassword,
  verifyPassword,
  signJwt,
  verifyJwt,
} = require('../src/utils/auth');

function waitForServer(url, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) return resolve();
      } catch {
        // Server not ready yet
      }
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`Server did not start within ${timeoutMs}ms`));
      }
      setTimeout(attempt, 150);
    };
    attempt();
  });
}

function runScript(scriptPath, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: BACKEND_DIR,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('fail closed when JWT_SECRET is unset or shorter than 32 bytes', async () => {
  const tmpDb = path.join(os.tmpdir(), `crisis_fail_closed_${Date.now()}.db`);
  try {
    const envWithoutSecret = { ...process.env, SQLITE_DB_PATH: tmpDb, PORT: '0' };
    delete envWithoutSecret.JWT_SECRET;

    const unsetResult = await new Promise((resolve) => {
      const child = spawn(process.execPath, ['src/index.js'], {
        cwd: BACKEND_DIR,
        env: envWithoutSecret,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      child.on('close', (code) => resolve({ code, stderr }));
    });
    assert.notEqual(unsetResult.code, 0, 'Server must exit non-zero when JWT_SECRET is unset');
    assert.match(unsetResult.stderr, /JWT_SECRET/);

    const shortResult = await runScript('src/index.js', {
      JWT_SECRET: 'too-short-secret',
      SQLITE_DB_PATH: tmpDb,
      PORT: '0',
    });
    assert.notEqual(shortResult.code, 0, 'Server must exit non-zero when JWT_SECRET < 32 bytes');
    assert.match(shortResult.stderr, /JWT_SECRET/);
  } finally {
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  }
});

test('scrypt password hashing and JWT sign/verify', async () => {
  const hash = await hashPassword('S3cureP@ssword!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(await verifyPassword('S3cureP@ssword!', hash), true);
  assert.equal(await verifyPassword('WrongPassword', hash), false);

  const token = signJwt({ sub: 42, email: 'admin@test.local', role: 'admin' }, { expiresInSeconds: 60 });
  const decoded = verifyJwt(token);
  assert.equal(decoded.sub, 42);
  assert.equal(decoded.email, 'admin@test.local');
  assert.equal(decoded.role, 'admin');

  const expiredToken = signJwt({ sub: 42, email: 'admin@test.local', role: 'admin' }, { expiresInSeconds: -10 });
  assert.throws(() => verifyJwt(expiredToken), /expired/i);

  const tamperedToken = token.slice(0, -4) + 'AAAA';
  assert.throws(() => verifyJwt(tamperedToken), /signature/i);
});

test('end-to-end RBAC, auth endpoints, and PII redaction', async () => {
  const port = 15000 + Math.floor(Math.random() * 10000);
  const baseUrl = `http://127.0.0.1:${port}`;
  const tmpDb = path.join(os.tmpdir(), `crisis_rbac_test_${Date.now()}.db`);

  const serverEnv = {
    PORT: String(port),
    JWT_SECRET: TEST_JWT_SECRET,
    SQLITE_DB_PATH: tmpDb,
    NODE_ENV: 'test',
  };

  // Create an admin user and a standard non-admin user using the CLI script
  const adminCreate = await runScript('src/database/create-admin.js', {
    ...serverEnv,
    ADMIN_EMAIL: 'admin@crisis.test',
    ADMIN_PASSWORD: 'AdminPassword123!',
    USER_ROLE: 'admin',
  });
  assert.equal(adminCreate.code, 0, `create-admin failed: ${adminCreate.stderr}`);
  assert.doesNotMatch(adminCreate.stdout, /password_hash/);

  const userCreate = await runScript('src/database/create-admin.js', {
    ...serverEnv,
    ADMIN_EMAIL: 'viewer@crisis.test',
    ADMIN_PASSWORD: 'ViewerPassword123!',
    USER_ROLE: 'user',
  });
  assert.equal(userCreate.code, 0, `create-user failed: ${userCreate.stderr}`);

  const server = spawn(process.execPath, ['src/index.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, ...serverEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverLogs = '';
  server.stdout.on('data', (c) => { serverLogs += c.toString(); });
  server.stderr.on('data', (c) => { serverLogs += c.toString(); });

  try {
    await waitForServer(`${baseUrl}/api/health`);

    // 1. Health endpoint remains unauthenticated
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    // 2. Public submission endpoints remain accessible without login
    const createContactRes = await fetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Jane Citizen',
        email: 'jane@citizen.test',
        subscription_type: 'alerts',
      }),
    });
    assert.equal(createContactRes.status, 201);
    const createdContact = (await createContactRes.json()).contact;
    assert.ok(createdContact.id);

    const createIncidentRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Test Flood Alert',
        description: 'Water rising near bridge',
        category: 'flood',
        severity: 'high',
        latitude: -20.15,
        longitude: 28.58,
        location_name: 'Bulawayo CBD',
        reported_by: 'Secret Reporter Name',
        reporter_type: 'individual',
        reporter_contact: '+263771112222',
        reporter_email: 'secret@reporter.test',
      }),
    });
    assert.equal(createIncidentRes.status, 201);
    const createdIncident = await createIncidentRes.json();
    assert.ok(createdIncident.id);

    // 3. Public reads remain accessible and strip reporter PII
    const publicIncidentsRes = await fetch(`${baseUrl}/api/incidents`, {
      headers: { 'x-role': 'eoc' }, // Spoofed header must NOT bypass redaction
    });
    assert.equal(publicIncidentsRes.status, 200);
    const publicIncidents = await publicIncidentsRes.json();
    assert.equal(publicIncidents.length, 1);
    assert.equal(publicIncidents[0].reporter_contact, null);
    assert.equal(publicIncidents[0].reporter_email, null);
    assert.notEqual(publicIncidents[0].reported_by, 'Secret Reporter Name');
    assert.equal(publicIncidents[0].privacy_redacted, true);

    const dashboardSummaryRes = await fetch(`${baseUrl}/api/dashboard/summary`);
    assert.equal(dashboardSummaryRes.status, 200);

    const dashboardRecentRes = await fetch(`${baseUrl}/api/dashboard/recent-activity`);
    assert.equal(dashboardRecentRes.status, 200);
    const recentRows = await dashboardRecentRes.json();
    assert.equal(recentRows[0].reporter_email, null);
    assert.equal(recentRows[0].reporter_contact, null);

    // 4. All protected routes return 401 without credentials
    const protectedRequests = [
      ['GET', '/api/contacts'],
      ['GET', '/api/contacts/export'],
      ['PATCH', `/api/contacts/${createdContact.id}`],
      ['DELETE', `/api/contacts/${createdContact.id}`],
      ['PATCH', `/api/incidents/${createdIncident.id}`],
      ['DELETE', `/api/incidents/${createdIncident.id}`],
      ['PATCH', `/api/incidents/${createdIncident.id}/status`],
      ['POST', `/api/incidents/${createdIncident.id}/responses`],
      ['POST', '/api/incidents/bulk/update-status'],
      ['GET', '/api/incidents/export/excel'],
      ['GET', '/api/incidents/export/pdf'],
      ['GET', '/api/auth/me'],
    ];

    for (const [method, endpoint] of protectedRequests) {
      const res = await fetch(`${baseUrl}${endpoint}`, { method });
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${endpoint}, got ${res.status}`);
    }

    // 5. Invalid credentials rejected on /api/auth/login
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@crisis.test', password: 'wrong-password' }),
    });
    assert.equal(badLoginRes.status, 401);

    // 6. Login as non-admin user -> 200, cookie set, no password_hash, 403 on all admin routes
    const userLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'viewer@crisis.test', password: 'ViewerPassword123!' }),
    });
    assert.equal(userLoginRes.status, 200);
    const userSetCookie = userLoginRes.headers.get('set-cookie') || '';
    assert.match(userSetCookie, /HttpOnly/i);
    assert.match(userSetCookie, /SameSite=Lax/i);
    const userLoginBody = await userLoginRes.json();
    assert.equal(userLoginBody.user.role, 'user');
    assert.equal('password_hash' in userLoginBody.user, false);

    // /api/auth/me works for authenticated non-admin
    const userMeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${userLoginBody.token}` },
    });
    assert.equal(userMeRes.status, 200);
    const userMeBody = await userMeRes.json();
    assert.equal(userMeBody.user.email, 'viewer@crisis.test');
    assert.equal('password_hash' in userMeBody.user, false);

    // Non-admin gets 403 on all admin-only routes
    const adminOnlyRequests = protectedRequests.filter(([, ep]) => ep !== '/api/auth/me');
    for (const [method, endpoint] of adminOnlyRequests) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${userLoginBody.token}` },
      });
      assert.equal(res.status, 403, `Expected 403 for non-admin ${method} ${endpoint}, got ${res.status}`);
    }

    // 7. Login as admin -> 200, cookie works for full admin lifecycle
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@crisis.test', password: 'AdminPassword123!' }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminCookie = (adminLoginRes.headers.get('set-cookie') || '').split(';')[0];
    const adminLoginBody = await adminLoginRes.json();
    assert.equal(adminLoginBody.user.role, 'admin');
    assert.equal('password_hash' in adminLoginBody.user, false);

    // Admin sees full unredacted reporter PII on GET /api/incidents
    const adminIncidentsRes = await fetch(`${baseUrl}/api/incidents`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(adminIncidentsRes.status, 200);
    const adminIncidents = await adminIncidentsRes.json();
    assert.equal(adminIncidents[0].reported_by, 'Secret Reporter Name');
    assert.equal(adminIncidents[0].reporter_email, 'secret@reporter.test');

    // Admin can list, export, update, and delete contacts
    const listContactsRes = await fetch(`${baseUrl}/api/contacts`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(listContactsRes.status, 200);
    assert.equal((await listContactsRes.json()).length, 1);

    const exportContactsRes = await fetch(`${baseUrl}/api/contacts/export`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(exportContactsRes.status, 200);

    const patchContactRes = await fetch(`${baseUrl}/api/contacts/${createdContact.id}`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: false }),
    });
    assert.equal(patchContactRes.status, 200);

    const deleteContactRes = await fetch(`${baseUrl}/api/contacts/${createdContact.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(deleteContactRes.status, 200);

    // Admin can export, update, bulk update, and delete incidents
    const exportExcelRes = await fetch(`${baseUrl}/api/incidents/export/excel`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(exportExcelRes.status, 200);

    const exportPdfRes = await fetch(`${baseUrl}/api/incidents/export/pdf`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(exportPdfRes.status, 200);

    const patchIncidentRes = await fetch(`${baseUrl}/api/incidents/${createdIncident.id}`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Updated Flood Alert',
        description: 'Updated description',
        category: 'flood',
        severity: 'critical',
        status: 'verified',
        latitude: -20.15,
        longitude: 28.58,
        location_name: 'Bulawayo CBD',
        reported_by: 'Secret Reporter Name',
      }),
    });
    assert.equal(patchIncidentRes.status, 200);

    const bulkUpdateRes = await fetch(`${baseUrl}/api/incidents/bulk/update-status`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ incident_ids: [createdIncident.id], new_status: 'responding' }),
    });
    assert.equal(bulkUpdateRes.status, 200);

    const deleteIncidentRes = await fetch(`${baseUrl}/api/incidents/${createdIncident.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(deleteIncidentRes.status, 200);

    // Logout clears cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get('set-cookie') || '', /Max-Age=0/i);
  } finally {
    server.kill('SIGTERM');
    await new Promise((resolve) => server.on('close', resolve));
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
    assert.doesNotMatch(serverLogs, /scrypt\$/, 'Server logs must never contain password hashes');
  }
});
