const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crisis-photo-test-'));
const tempDbPath = path.join(tempDir, 'test.db');
process.env.SQLITE_DB_PATH = tempDbPath;
process.env.USE_POSTGRES = 'false';

const express = require('express');
const bodyParser = require('body-parser');
const pool = require('../src/database/db');
const incidentsRouter = require('../src/routes/incidents');

const UPLOADS_DIR = path.join(__dirname, '../uploads');

// Minimal valid 1x1 PNG bytes
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
// Minimal valid JPEG SOI + EOI bytes
const TINY_JPG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

function listUploadFiles() {
  if (!fs.existsSync(UPLOADS_DIR)) return [];
  return fs.readdirSync(UPLOADS_DIR).sort();
}

function buildValidFields(overrides = {}) {
  return {
    title: 'Flash flood near Tsholotsho bridge',
    description: 'Water levels rising rapidly',
    category: 'flood',
    severity: 'high',
    latitude: '-19.77',
    longitude: '27.75',
    location_name: 'Tsholotsho, Matabeleland North',
    reported_by: 'Sipho Ndlovu',
    reporter_type: 'individual',
    ...overrides,
  };
}

function createMultipartForm(fields, file) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) {
      form.append(key, String(value));
    }
  }
  if (file) {
    const blob = new Blob([file.buffer], { type: file.mimeType });
    form.append('photo', blob, file.filename);
  }
  return form;
}

async function run() {
  const createdFiles = [];
  const uploadsBefore = new Set(listUploadFiles());

  await pool.initializeDatabase();

  const app = express();
  app.use(bodyParser.json({ limit: '50mb' }));
  app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );
  app.use('/api/incidents', incidentsRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. POST with valid PNG saves with .png extension and serves with image/png + nosniff
    const postRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      body: createMultipartForm(buildValidFields(), {
        buffer: TINY_PNG,
        filename: 'site.png',
        mimeType: 'image/png',
      }),
    });
    assert.equal(postRes.status, 201, 'POST valid PNG should return 201');
    const created = await postRes.json();
    assert.match(created.photo_url, /^\/uploads\/incident-.*\.png$/);
    const firstFilename = path.basename(created.photo_url);
    createdFiles.push(path.join(UPLOADS_DIR, firstFilename));
    assert.ok(fs.existsSync(path.join(UPLOADS_DIR, firstFilename)), 'Uploaded PNG should exist on disk');

    const staticRes = await fetch(`${baseUrl}${created.photo_url}`);
    assert.equal(staticRes.status, 200);
    assert.match(staticRes.headers.get('content-type') || '', /^image\/png/i);
    assert.equal(staticRes.headers.get('x-content-type-options'), 'nosniff');

    // 2. POST with non-image file returns 400 JSON and leaves no orphaned files
    const beforeBadType = listUploadFiles();
    const badTypeRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      body: createMultipartForm(buildValidFields(), {
        buffer: Buffer.from('%PDF-1.4 test'),
        filename: 'doc.pdf',
        mimeType: 'application/pdf',
      }),
    });
    assert.equal(badTypeRes.status, 400);
    const badTypeJson = await badTypeRes.json();
    assert.match(badTypeJson.error, /JPEG, PNG, WebP/i);
    assert.deepEqual(listUploadFiles(), beforeBadType, 'Rejected MIME type must not leave files in uploads');

    // 3. POST with >5 MB file returns 413 JSON and leaves no orphaned files
    const beforeOversize = listUploadFiles();
    const oversizedBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    const oversizeRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      body: createMultipartForm(buildValidFields(), {
        buffer: oversizedBuffer,
        filename: 'huge.jpg',
        mimeType: 'image/jpeg',
      }),
    });
    assert.equal(oversizeRes.status, 413);
    const oversizeJson = await oversizeRes.json();
    assert.match(oversizeJson.error, /5 MB/i);
    assert.deepEqual(listUploadFiles(), beforeOversize, 'Oversized upload must not leave files in uploads');

    // 4. POST with valid image but failing field validation returns 400 and cleans up orphaned upload
    const beforeInvalidField = listUploadFiles();
    const invalidFieldRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      body: createMultipartForm(buildValidFields({ title: '' }), {
        buffer: TINY_JPG,
        filename: 'orphan.jpg',
        mimeType: 'image/jpeg',
      }),
    });
    assert.equal(invalidFieldRes.status, 400);
    assert.deepEqual(listUploadFiles(), beforeInvalidField, 'Failed validation must delete orphaned upload');

    // 5. PATCH replaces photo with JPEG, updates photo_url to .jpg, and removes old PNG from disk
    const patchReplaceRes = await fetch(`${baseUrl}/api/incidents/${created.id}`, {
      method: 'PATCH',
      body: createMultipartForm(buildValidFields({ title: 'Updated flood report', status: 'verified' }), {
        buffer: TINY_JPG,
        filename: 'replacement.jpg',
        mimeType: 'image/jpeg',
      }),
    });
    assert.equal(patchReplaceRes.status, 200);
    const replaced = await patchReplaceRes.json();
    assert.match(replaced.photo_url, /^\/uploads\/incident-.*\.jpg$/);
    const secondFilename = path.basename(replaced.photo_url);
    createdFiles.push(path.join(UPLOADS_DIR, secondFilename));
    assert.ok(!fs.existsSync(path.join(UPLOADS_DIR, firstFilename)), 'Superseded PNG should be deleted');
    assert.ok(fs.existsSync(path.join(UPLOADS_DIR, secondFilename)), 'Replacement JPG should exist');

    const replacedStaticRes = await fetch(`${baseUrl}${replaced.photo_url}`);
    assert.equal(replacedStaticRes.status, 200);
    assert.match(replacedStaticRes.headers.get('content-type') || '', /^image\/jpeg/i);
    assert.equal(replacedStaticRes.headers.get('x-content-type-options'), 'nosniff');

    // 6. PATCH with remove_photo=true clears photo_url and deletes local file
    const patchRemoveRes = await fetch(`${baseUrl}/api/incidents/${created.id}`, {
      method: 'PATCH',
      body: createMultipartForm(buildValidFields({ remove_photo: 'true' })),
    });
    assert.equal(patchRemoveRes.status, 200);
    const removed = await patchRemoveRes.json();
    assert.equal(removed.photo_url, null);
    assert.ok(!fs.existsSync(path.join(UPLOADS_DIR, secondFilename)), 'Removed JPG should be deleted');

    // Ensure no leaked upload files remain
    const uploadsAfter = listUploadFiles().filter((f) => !uploadsBefore.has(f));
    assert.deepEqual(uploadsAfter, [], 'All test uploads should be cleaned up');

    console.log('PASS: all backend photo upload & multipart PATCH tests succeeded');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.close();
    for (const filePath of createdFiles) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
