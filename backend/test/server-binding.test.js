const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BACKEND_DIR = path.resolve(__dirname, '..');
const ENTRY_POINT = path.join(BACKEND_DIR, 'src', 'index.js');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({ statusCode: res.statusCode, body });
      });
    });
    req.on('error', reject);
    req.setTimeout(3000, () => {
      req.destroy(new Error('Request timed out'));
    });
  });
}

function waitForServerStart(child, expectedText, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(
          new Error(
            `Timed out waiting for server startup log "${expectedText}".\nstdout: ${stdout}\nstderr: ${stderr}`
          )
        );
      }
    }, timeoutMs);

    const onStdout = (chunk) => {
      stdout += chunk.toString();
      if (!settled && stdout.includes(expectedText)) {
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr });
      }
    };

    const onStderr = (chunk) => {
      stderr += chunk.toString();
    };

    const onExit = (code, signal) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `Server exited prematurely (code=${code}, signal=${signal}).\nstdout: ${stdout}\nstderr: ${stderr}`
          )
        );
      }
    };

    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.once('exit', onExit);
  });
}

function stopProcess(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      return resolve();
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch (_) {
        // Ignore
      }
    }, 3000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      child.kill('SIGTERM');
    } catch (_) {
      clearTimeout(timer);
      resolve();
    }
  });
}

function inspectSocketWithSs(port) {
  try {
    return execFileSync('ss', ['-tlnH', `sport = :${port}`], {
      encoding: 'utf8',
    }).trim();
  } catch (err) {
    if (err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

test('backend binds strictly to 127.0.0.1 by default under ELECTRON_RUN_AS_NODE=1', async () => {
  const port = await getFreePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crisis-mapping-bind-'));
  const dbPath = path.join(tmpDir, 'test.db');

  const env = { ...process.env };
  delete env.HOST;
  env.ELECTRON_RUN_AS_NODE = '1';
  env.NODE_ENV = 'production';
  env.PORT = String(port);
  env.SQLITE_DB_PATH = dbPath;

  const child = spawn(process.execPath, [ENTRY_POINT], {
    cwd: BACKEND_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    const { stdout } = await waitForServerStart(
      child,
      `http://127.0.0.1:${port}`
    );
    assert.match(stdout, new RegExp(`http://127\\.0\\.0\\.1:${port}`));

    const healthRes = await httpGet(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.statusCode, 200);

    const listenLine = inspectSocketWithSs(port);
    if (listenLine !== null) {
      assert.match(
        listenLine,
        new RegExp(`(127\\.0\\.0\\.1:${port}|\\[::1\\]:${port})`),
        `Expected loopback binding on port ${port}, got: ${listenLine}`
      );
      assert.doesNotMatch(
        listenLine,
        new RegExp(`(0\\.0\\.0\\.0:${port}|\\*:${port}|\\[::\\]:${port})`),
        `Server must not bind to wildcard address, got: ${listenLine}`
      );
    }
  } finally {
    await stopProcess(child);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('backend respects explicit HOST=0.0.0.0 for cloud deployments', async () => {
  const port = await getFreePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crisis-mapping-bind-'));
  const dbPath = path.join(tmpDir, 'test.db');

  const env = {
    ...process.env,
    NODE_ENV: 'production',
    HOST: '0.0.0.0',
    PORT: String(port),
    SQLITE_DB_PATH: dbPath,
  };

  const child = spawn(process.execPath, [ENTRY_POINT], {
    cwd: BACKEND_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    const { stdout } = await waitForServerStart(
      child,
      `http://0.0.0.0:${port}`
    );
    assert.match(stdout, new RegExp(`http://0\\.0\\.0\\.0:${port}`));

    const healthRes = await httpGet(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.statusCode, 200);

    const listenLine = inspectSocketWithSs(port);
    if (listenLine !== null) {
      assert.match(
        listenLine,
        new RegExp(`(0\\.0\\.0\\.0:${port}|\\*:${port})`),
        `Expected wildcard binding for HOST=0.0.0.0 on port ${port}, got: ${listenLine}`
      );
    }
  } finally {
    await stopProcess(child);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
