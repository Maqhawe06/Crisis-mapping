const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

// Stub the database module before loading the route so tests stay isolated from SQLite
const dbModulePath = require.resolve('../src/database/db');
const mockPool = {
  query: async () => ({ rows: [] }),
};
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: mockPool,
};

const demographicsRouter = require('../src/routes/demographics');

const {
  LIVE_REFRESH_COOLDOWN_MS,
  FALLBACK_REFRESH_COOLDOWN_MS,
  FORECAST_RATE_LIMIT_MAX,
  createRateLimiter,
  getInFlightFetch,
  setNowFn,
  resetState,
} = demographicsRouter._internals;

const WORLD_BANK_MOCK = [
  { page: 1, pages: 1, per_page: 15, total: 5 },
  [
    { date: '2025', value: 16950795 },
    { date: '2024', value: 16634373 },
    { date: '2023', value: 16340822 },
    { date: '2022', value: 16320537 },
    { date: '2021', value: 15993524 },
  ],
];

const OPEN_METEO_MOCK = {
  daily: {
    time: ['2026-12-30', '2026-12-31'],
    precipitation_sum: [5.2, 12.4],
    wind_speed_10m_max: [18.5, 22.1],
    temperature_2m_max: [29.4, 28.0],
  },
};

function makeJsonResponse(body, ok = true, status = 200) {
  return {
    ok,
    status,
    async json() {
      return body;
    },
  };
}

function httpGet(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, json, raw });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function startTestServer(router = demographicsRouter) {
  const app = express();
  app.use('/api/demographics', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const originalFetch = globalThis.fetch;

test.beforeEach(() => {
  resetState();
  mockPool.query = async () => ({ rows: [] });
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  resetState();
});

test('caches normal requests and suppresses back-to-back ?refresh=true within live cooldown', async () => {
  let now = 1_700_000_000_000;
  setNowFn(() => now);

  let outboundCount = 0;
  globalThis.fetch = async (url) => {
    outboundCount += 1;
    if (String(url).includes('worldbank.org')) {
      return makeJsonResponse(WORLD_BANK_MOCK);
    }
    if (String(url).includes('open-meteo.com')) {
      return makeJsonResponse(OPEN_METEO_MOCK);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const server = await startTestServer();
  try {
    // 1. Initial load populates 1-hour live cache (expect 2 outbound fetches)
    const r1 = await httpGet(server.port, '/api/demographics/forecast');
    assert.equal(r1.status, 200);
    assert.equal(r1.json.cache_status, 'fresh');
    assert.equal(r1.json.sources.national_population, 'live_world_bank_api');
    assert.equal(r1.json.sources.weather_hazard, 'live_open_meteo_api');
    assert.equal(outboundCount, 2);

    // 2. Normal cached request (cumulative fetches unchanged at 2)
    now += 10_000;
    const r2 = await httpGet(server.port, '/api/demographics/forecast');
    assert.equal(r2.status, 200);
    assert.equal(r2.json.cache_status, 'cached');
    assert.equal(outboundCount, 2);

    // 3-4. Back-to-back ?refresh=true within 5-minute cooldown must not trigger outbound fetches
    now += 1_000;
    const r3 = await httpGet(server.port, '/api/demographics/forecast?refresh=true');
    assert.equal(r3.status, 200);
    assert.equal(r3.json.cache_status, 'cooldown_cached');
    assert.equal(outboundCount, 2);

    now += 1_000;
    const r4 = await httpGet(server.port, '/api/demographics/forecast?refresh=true');
    assert.equal(r4.status, 200);
    assert.equal(r4.json.cache_status, 'cooldown_cached');
    assert.equal(outboundCount, 2);

    // 5. After 5-minute cooldown elapses, ?refresh=true triggers a single fresh fetch pair
    now += LIVE_REFRESH_COOLDOWN_MS;
    const r5 = await httpGet(server.port, '/api/demographics/forecast?refresh=true');
    assert.equal(r5.status, 200);
    assert.equal(r5.json.cache_status, 'refreshed');
    assert.equal(outboundCount, 4);
  } finally {
    await server.close();
  }
});

test('coalesces concurrent cold-start and concurrent forced refresh requests via singleflight', async () => {
  let now = 1_700_000_000_000;
  setNowFn(() => now);

  let outboundCount = 0;
  globalThis.fetch = async (url) => {
    outboundCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (String(url).includes('worldbank.org')) {
      return makeJsonResponse(WORLD_BANK_MOCK);
    }
    if (String(url).includes('open-meteo.com')) {
      return makeJsonResponse(OPEN_METEO_MOCK);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const server = await startTestServer();
  try {
    // 5 concurrent cold-start requests (mix of normal and ?refresh=true) -> only 2 outbound fetches
    const coldResults = await Promise.all([
      httpGet(server.port, '/api/demographics/forecast'),
      httpGet(server.port, '/api/demographics/forecast'),
      httpGet(server.port, '/api/demographics/forecast?refresh=true'),
      httpGet(server.port, '/api/demographics/forecast?refresh=true'),
      httpGet(server.port, '/api/demographics/forecast'),
    ]);

    for (const res of coldResults) {
      assert.equal(res.status, 200);
      assert.equal(res.json.sources.national_population, 'live_world_bank_api');
    }
    assert.equal(outboundCount, 2);
    assert.equal(getInFlightFetch(), null);

    // Advance past 5-minute cooldown and fire 4 concurrent ?refresh=true requests -> +2 fetches only
    now += LIVE_REFRESH_COOLDOWN_MS + 1_000;
    const refreshResults = await Promise.all([
      httpGet(server.port, '/api/demographics/forecast?refresh=true'),
      httpGet(server.port, '/api/demographics/forecast?refresh=true'),
      httpGet(server.port, '/api/demographics/forecast?refresh=true'),
      httpGet(server.port, '/api/demographics/forecast?refresh=true'),
    ]);

    for (const res of refreshResults) {
      assert.equal(res.status, 200);
      assert.equal(res.json.cache_status, 'refreshed');
    }
    assert.equal(outboundCount, 4);
    assert.equal(getInFlightFetch(), null);
  } finally {
    await server.close();
  }
});

test('uses shorter 30-second cooldown for offline fallback data and recovers cleanly', async () => {
  let now = 1_700_000_000_000;
  setNowFn(() => now);

  let failOutbound = true;
  let outboundCount = 0;
  globalThis.fetch = async (url) => {
    outboundCount += 1;
    if (failOutbound) {
      throw new Error('simulated network outage');
    }
    if (String(url).includes('worldbank.org')) {
      return makeJsonResponse(WORLD_BANK_MOCK);
    }
    if (String(url).includes('open-meteo.com')) {
      return makeJsonResponse(OPEN_METEO_MOCK);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const server = await startTestServer();
  try {
    // 1. Initial outage falls back to offline baselines
    const r1 = await httpGet(server.port, '/api/demographics/forecast');
    assert.equal(r1.status, 200);
    assert.equal(r1.json.sources.national_population, 'verified_offline_world_bank_baseline');
    assert.equal(r1.json.sources.weather_hazard, 'offline_seasonal_baseline');
    assert.equal(outboundCount, 2);
    assert.equal(getInFlightFetch(), null);

    // 2. Within 30-second fallback cooldown, ?refresh=true does not hammer upstream
    failOutbound = false;
    now += FALLBACK_REFRESH_COOLDOWN_MS - 5_000;
    const r2 = await httpGet(server.port, '/api/demographics/forecast?refresh=true');
    assert.equal(r2.status, 200);
    assert.equal(r2.json.cache_status, 'cooldown_cached');
    assert.equal(outboundCount, 2);

    // 3. After 30-second fallback cooldown (well before 5 minutes), recovery succeeds
    now += 6_000;
    const r3 = await httpGet(server.port, '/api/demographics/forecast?refresh=true');
    assert.equal(r3.status, 200);
    assert.equal(r3.json.cache_status, 'refreshed');
    assert.equal(r3.json.sources.national_population, 'live_world_bank_api');
    assert.equal(r3.json.sources.weather_hazard, 'live_open_meteo_api');
    assert.equal(outboundCount, 4);
  } finally {
    await server.close();
  }
});

test('enforces per-IP rate limiting on GET /api/demographics/forecast with HTTP 429', async () => {
  let now = 1_700_000_000_000;
  setNowFn(() => now);

  globalThis.fetch = async (url) => {
    if (String(url).includes('worldbank.org')) {
      return makeJsonResponse(WORLD_BANK_MOCK);
    }
    if (String(url).includes('open-meteo.com')) {
      return makeJsonResponse(OPEN_METEO_MOCK);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const server = await startTestServer();
  try {
    for (let i = 0; i < FORECAST_RATE_LIMIT_MAX; i += 1) {
      const res = await httpGet(server.port, '/api/demographics/forecast');
      assert.equal(res.status, 200, `Expected request ${i + 1} to succeed`);
      assert.equal(res.headers['x-ratelimit-limit'], String(FORECAST_RATE_LIMIT_MAX));
    }

    // Next request exceeds per-IP window limit -> HTTP 429
    const blocked = await httpGet(server.port, '/api/demographics/forecast');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers['retry-after']) >= 1);
    assert.match(blocked.json.error, /Too many forecast requests/i);

    // Advancing past the rate-limit window restores access
    now += 61_000;
    const recovered = await httpGet(server.port, '/api/demographics/forecast');
    assert.equal(recovered.status, 200);
  } finally {
    await server.close();
  }
});

test('rate limiter isolates counters per client IP', () => {
  let now = 1_700_000_000_000;
  const limiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    getNow: () => now,
  });

  function invoke(ip) {
    let statusCode = 200;
    let body = null;
    let nextCalled = false;
    const headers = {};
    const req = { ip };
    const res = {
      setHeader(k, v) {
        headers[k.toLowerCase()] = v;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };
    limiter(req, res, () => {
      nextCalled = true;
    });
    return { statusCode, body, nextCalled, headers };
  }

  assert.equal(invoke('10.0.0.1').nextCalled, true);
  assert.equal(invoke('10.0.0.1').nextCalled, true);
  const blocked = invoke('10.0.0.1');
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.statusCode, 429);

  // Different IP is unaffected
  assert.equal(invoke('10.0.0.2').nextCalled, true);
});
