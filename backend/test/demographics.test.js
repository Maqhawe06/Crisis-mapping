const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const DB_MODULE_PATH = require.resolve('../src/database/db');
const DEMOGRAPHICS_MODULE_PATH = require.resolve('../src/routes/demographics');

const MOCK_INCIDENTS = [
  {
    id: 1,
    title: 'Flash Flooding',
    category: 'flood',
    severity: 'critical',
    status: 'active',
    location_name: 'Cowdray Park Sector 4',
    affected_people: 240,
    responders_count: 8,
  },
  {
    id: 2,
    title: 'Water Main Rupture',
    category: 'infrastructure',
    severity: 'high',
    status: 'responding',
    location_name: 'Bulawayo CBD',
    affected_people: 120,
    responders_count: 5,
  },
];

function makeWorldBankPayload(latestPop = 17100000) {
  return [
    { page: 1, pages: 1, per_page: 15, total: 6 },
    [
      { date: '2025', value: latestPop },
      { date: '2024', value: 16634373 },
      { date: '2023', value: 16340822 },
      { date: '2022', value: 16320537 },
      { date: '2021', value: 15993524 },
      { date: '2020', value: 15669666 },
    ],
  ];
}

function makeOpenMeteoPayload(rainPerDay = [10, 5, 0, 12, 8, 0, 0]) {
  return {
    daily: {
      time: [
        '2026-01-01',
        '2026-01-02',
        '2026-01-03',
        '2026-01-04',
        '2026-01-05',
        '2026-01-06',
        '2026-01-07',
      ],
      precipitation_sum: rainPerDay,
      wind_speed_10m_max: [18, 22, 15, 25, 19, 14, 12],
      temperature_2m_max: [29, 28, 30, 27, 28, 31, 32],
    },
  };
}

function loadFreshDemographicsRouter(incidents = MOCK_INCIDENTS) {
  require.cache[DB_MODULE_PATH] = {
    id: DB_MODULE_PATH,
    filename: DB_MODULE_PATH,
    loaded: true,
    exports: {
      query: async () => ({ rows: incidents }),
    },
  };
  delete require.cache[DEMOGRAPHICS_MODULE_PATH];
  return require(DEMOGRAPHICS_MODULE_PATH);
}

function createTestServer(router) {
  const app = express();
  app.use('/api/demographics', router);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(raw) });
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

function invokeForecastInProcess(router, query = {}) {
  const layer = router.stack.find((l) => l.route && l.route.path === '/forecast');
  assert.ok(layer, 'Expected /forecast route on demographics router');
  const handler = layer.route.stack[0].handle;

  return new Promise((resolve, reject) => {
    let statusCode = 200;
    const req = { query };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        resolve({ status: statusCode, body: payload });
      },
    };
    Promise.resolve(handler(req, res, reject)).catch(reject);
  });
}

function jsonResponse(payload, ok = true) {
  return {
    ok,
    status: ok ? 200 : 503,
    async json() {
      return payload;
    },
  };
}

test('parallel execution benchmark: World Bank (150ms) and Open-Meteo (120ms) run concurrently', async (t) => {
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });

  const startTimes = {};
  let wbCalls = 0;
  let meteoCalls = 0;

  global.fetch = (url) => {
    if (String(url).includes('api.worldbank.org')) {
      wbCalls += 1;
      startTimes.worldBank = Date.now();
      return new Promise((resolve) => {
        setTimeout(() => resolve(jsonResponse(makeWorldBankPayload())), 150);
      });
    }
    if (String(url).includes('api.open-meteo.com')) {
      meteoCalls += 1;
      startTimes.openMeteo = Date.now();
      return new Promise((resolve) => {
        setTimeout(() => resolve(jsonResponse(makeOpenMeteoPayload())), 120);
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const router = loadFreshDemographicsRouter();
  const srv = await createTestServer(router);
  t.after(() => srv.close());

  const t0 = Date.now();
  const { status, body } = await httpGetJson(`${srv.baseUrl}/api/demographics/forecast?horizon=5&scenario=baseline`);
  const elapsed = Date.now() - t0;

  assert.equal(status, 200);
  assert.equal(wbCalls, 1);
  assert.equal(meteoCalls, 1);
  assert.equal(body.sources.national_population, 'live_world_bank_api');
  assert.equal(body.sources.weather_hazard, 'live_open_meteo_api');

  const startDelta = Math.abs(startTimes.worldBank - startTimes.openMeteo);
  assert.ok(
    startDelta <= 5,
    `Expected both upstream fetches to start within 5ms of each other, got ${startDelta}ms`
  );
  assert.ok(
    elapsed < 180,
    `Expected parallel cold-load latency under 180ms (vs ~281ms sequential), got ${elapsed}ms`
  );
});

test('in-flight coalescing: 5 simultaneous cold requests trigger exactly 1 World Bank and 1 Open-Meteo call', async (t) => {
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });

  let wbCalls = 0;
  let meteoCalls = 0;

  global.fetch = (url) => {
    if (String(url).includes('api.worldbank.org')) {
      wbCalls += 1;
      return new Promise((resolve) => {
        setTimeout(() => resolve(jsonResponse(makeWorldBankPayload())), 80);
      });
    }
    if (String(url).includes('api.open-meteo.com')) {
      meteoCalls += 1;
      return new Promise((resolve) => {
        setTimeout(() => resolve(jsonResponse(makeOpenMeteoPayload())), 60);
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const router = loadFreshDemographicsRouter();
  const srv = await createTestServer(router);
  t.after(() => srv.close());

  const responses = await Promise.all(
    Array.from({ length: 5 }, (_, idx) =>
      httpGetJson(`${srv.baseUrl}/api/demographics/forecast?horizon=${idx + 1}&scenario=baseline`)
    )
  );

  for (const res of responses) {
    assert.equal(res.status, 200);
    assert.equal(res.body.sources.national_population, 'live_world_bank_api');
    assert.equal(res.body.sources.weather_hazard, 'live_open_meteo_api');
  }

  assert.equal(wbCalls, 1, `Expected 1 World Bank call for 5 concurrent requests, got ${wbCalls}`);
  assert.equal(meteoCalls, 1, `Expected 1 Open-Meteo call for 5 concurrent requests, got ${meteoCalls}`);
});

test('fallback TTL and post-completion fetchedAt: 15s/6s timeouts finish in 15s and cache fallback for full 20s', async (t) => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  t.after(() => {
    global.fetch = originalFetch;
    console.warn = originalWarn;
  });
  console.warn = () => {};

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });

  let wbCalls = 0;
  let meteoCalls = 0;
  let mode = 'timeout';
  const abortTimes = {};
  const startTime = Date.now();

  global.fetch = (url, options = {}) => {
    const isWb = String(url).includes('api.worldbank.org');
    const isMeteo = String(url).includes('api.open-meteo.com');
    if (isWb) wbCalls += 1;
    if (isMeteo) meteoCalls += 1;

    if (mode === 'live') {
      return Promise.resolve(
        jsonResponse(isWb ? makeWorldBankPayload() : makeOpenMeteoPayload())
      );
    }

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        abortTimes[isWb ? 'worldBank' : 'openMeteo'] = Date.now() - startTime;
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        reject(err);
      };
      if (options.signal?.aborted) {
        onAbort();
      } else {
        options.signal?.addEventListener('abort', onAbort, { once: true });
      }
    });
  };

  const router = loadFreshDemographicsRouter();

  // Request 1: hangs until AbortController timeouts (6000ms Open-Meteo, 15000ms World Bank)
  let req1Done = false;
  const req1Promise = invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' }).then((res) => {
    req1Done = true;
    return res;
  });

  // Allow route handler to invoke fetchWorldBankLive() & fetchOpenMeteoLive()
  await Promise.resolve();

  // Advance 6000ms: Open-Meteo aborts, World Bank still waiting
  t.mock.timers.tick(6000);
  await Promise.resolve();
  assert.equal(abortTimes.openMeteo, 6000, 'Open-Meteo should abort at 6000ms');
  assert.equal(req1Done, false, 'Request 1 should still be waiting for World Bank at 6000ms');

  // Advance another 9000ms (total 15000ms): World Bank aborts and Request 1 completes in 15000ms (not 21000ms)
  t.mock.timers.tick(9000);
  const req1 = await req1Promise;
  const req1Duration = Date.now() - startTime;

  assert.equal(abortTimes.worldBank, 15000, 'World Bank should abort at 15000ms');
  assert.equal(req1Duration, 15000, `Expected Request 1 to finish at 15000ms, got ${req1Duration}ms`);
  assert.equal(req1.status, 200);
  assert.equal(req1.body.sources.national_population, 'verified_offline_world_bank_baseline');
  assert.equal(req1.body.sources.weather_hazard, 'offline_seasonal_baseline');
  assert.equal(wbCalls, 1);
  assert.equal(meteoCalls, 1);

  // Request 2 sent immediately (0ms after Request 1 finishes): must hit fallback cache with 0 new calls
  const req2 = await invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  assert.equal(req2.status, 200);
  assert.equal(req2.body.sources.national_population, 'verified_offline_world_bank_baseline');
  assert.equal(req2.body.sources.weather_hazard, 'offline_seasonal_baseline');
  assert.equal(wbCalls, 1, 'Request 2 at 0ms should hit cache with 0 new World Bank calls');
  assert.equal(meteoCalls, 1, 'Request 2 at 0ms should hit cache with 0 new Open-Meteo calls');

  // Advance 19999ms after completion: still within 20000ms fallback TTL
  t.mock.timers.tick(19999);
  const req3 = await invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  assert.equal(req3.status, 200);
  assert.equal(wbCalls, 1, 'Request 3 at 19999ms should still hit fallback cache');
  assert.equal(meteoCalls, 1, 'Request 3 at 19999ms should still hit fallback cache');

  // Advance 1ms (now 20000ms after completion): fallback TTL expired, triggers new fetch cleanly
  mode = 'live';
  t.mock.timers.tick(1);
  const req4 = await invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  assert.equal(req4.status, 200);
  assert.equal(req4.body.sources.national_population, 'live_world_bank_api');
  assert.equal(req4.body.sources.weather_hazard, 'live_open_meteo_api');
  assert.equal(wbCalls, 2);
  assert.equal(meteoCalls, 2);
});

test('manual refresh (?refresh=true): bypasses warm cache in parallel, updates post-completion fetchedAt, and coalesces with active refresh', async (t) => {
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });

  let wbCalls = 0;
  let meteoCalls = 0;
  let version = 1;
  let startTimes = {};

  global.fetch = (url) => {
    const isWb = String(url).includes('api.worldbank.org');
    if (isWb) {
      wbCalls += 1;
      startTimes.worldBank = Date.now();
      const pop = version === 1 ? 17000000 : 17500000;
      return new Promise((resolve) => {
        setTimeout(() => resolve(jsonResponse(makeWorldBankPayload(pop))), 150);
      });
    }
    meteoCalls += 1;
    startTimes.openMeteo = Date.now();
    const rain = version === 1 ? [5, 0, 0, 0, 0, 0, 0] : [20, 20, 15, 15, 0, 0, 0];
    return new Promise((resolve) => {
      setTimeout(() => resolve(jsonResponse(makeOpenMeteoPayload(rain))), 120);
    });
  };

  const router = loadFreshDemographicsRouter();

  // Warm the cache (version 1)
  const warmPromise = invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  await Promise.resolve();
  t.mock.timers.tick(150);
  const warmRes = await warmPromise;
  assert.equal(warmRes.status, 200);
  assert.equal(warmRes.body.national_summary.latest_wb_population, 17000000);
  assert.equal(warmRes.body.weather_hazard.flood_risk_level, 'low');
  assert.equal(wbCalls, 1);
  assert.equal(meteoCalls, 1);

  // Advance 10 minutes: still warm (60m live TTL)
  t.mock.timers.tick(10 * 60 * 1000);
  const cachedRes = await invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  assert.equal(cachedRes.body.national_summary.latest_wb_population, 17000000);
  assert.equal(wbCalls, 1);
  assert.equal(meteoCalls, 1);

  // Trigger manual refresh=true along with a concurrent refresh=true to verify both bypass & coalesce
  version = 2;
  startTimes = {};
  const refreshStart = Date.now();
  const refresh1Promise = invokeForecastInProcess(router, {
    horizon: '5',
    scenario: 'baseline',
    refresh: 'true',
  });
  const refresh2Promise = invokeForecastInProcess(router, {
    horizon: '5',
    scenario: 'baseline',
    refresh: 'true',
  });
  await Promise.resolve();
  t.mock.timers.tick(150);

  const [refresh1, refresh2] = await Promise.all([refresh1Promise, refresh2Promise]);
  assert.equal(refresh1.status, 200);
  assert.equal(refresh2.status, 200);
  assert.equal(refresh1.body.national_summary.latest_wb_population, 17500000);
  assert.equal(refresh2.body.national_summary.latest_wb_population, 17500000);
  assert.equal(refresh1.body.weather_hazard.flood_risk_level, 'high');
  assert.equal(wbCalls, 2, 'Concurrent refresh=true calls should coalesce into 1 upstream refresh');
  assert.equal(meteoCalls, 2);
  assert.equal(
    Math.abs(startTimes.worldBank - startTimes.openMeteo),
    0,
    'Manual refresh should start both upstream calls in parallel'
  );
  assert.equal(Date.now() - refreshStart, 150);

  // Verify liveCache.fetchedAt was updated post-completion: 59m 59.999s after completion still hits cache
  t.mock.timers.tick(60 * 60 * 1000 - 1);
  const stillWarm = await invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  assert.equal(stillWarm.body.national_summary.latest_wb_population, 17500000);
  assert.equal(wbCalls, 2, 'Cache should remain warm for full 60m after refresh completion');
  assert.equal(meteoCalls, 2);

  // 1ms later (full 60m elapsed since completion): cache expires
  t.mock.timers.tick(1);
  const expiredPromise = invokeForecastInProcess(router, { horizon: '5', scenario: 'baseline' });
  await Promise.resolve();
  t.mock.timers.tick(150);
  await expiredPromise;
  assert.equal(wbCalls, 3);
  assert.equal(meteoCalls, 3);
});

test('response contract matches baseline schema for both live and fallback modes', async (t) => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  t.after(() => {
    global.fetch = originalFetch;
    console.warn = originalWarn;
  });
  console.warn = () => {};

  function assertValidContract(body, expectedNationalSource, expectedWeatherSource) {
    assert.equal(typeof body.generated_at, 'string');
    assert.equal(typeof body.current_year, 'number');
    assert.equal(body.target_year, body.current_year + 5);
    assert.equal(body.horizon_years, 5);
    assert.equal(body.scenario.key, 'baseline');

    assert.deepEqual(body.sources, {
      national_population: expectedNationalSource,
      subnational_census: 'ZIMSTAT 2022 Population and Housing Census',
      weather_hazard: expectedWeatherSource,
    });

    assert.equal(body.national_summary.country, 'Zimbabwe (ZWE)');
    for (const key of [
      'latest_wb_year',
      'latest_wb_population',
      'observed_annual_growth_pct',
      'observed_urban_growth_pct',
      'effective_annual_growth_pct',
      'current_population_est',
      'projected_population',
      'projected_net_increase',
    ]) {
      assert.equal(typeof body.national_summary[key], 'number', `national_summary.${key} should be a number`);
    }

    assert.equal(body.weather_hazard.source, expectedWeatherSource);
    assert.equal(body.weather_hazard.location, 'Bulawayo Metro (-20.15, 28.58)');
    assert.equal(typeof body.weather_hazard.total_7day_rain_mm, 'number');
    assert.ok(['low', 'moderate', 'high'].includes(body.weather_hazard.flood_risk_level));
    assert.ok(Array.isArray(body.weather_hazard.daily));

    assert.ok(Array.isArray(body.national_timeline) && body.national_timeline.length > 0);
    assert.ok(Array.isArray(body.bulawayo_timeline) && body.bulawayo_timeline.length > 0);
    assert.ok(Array.isArray(body.regions) && body.regions.length === 11);

    const cowdray = body.regions.find((r) => r.id === 'cowdray_park');
    const bulawayo = body.regions.find((r) => r.id === 'bulawayo_metro');
    assert.ok(cowdray);
    assert.ok(bulawayo);
    assert.equal(cowdray.active_incidents_count, 1);
    assert.equal(cowdray.critical_incidents_count, 1);
    assert.equal(cowdray.currently_affected_people, 240);
    assert.equal(bulawayo.active_incidents_count, 2);
    assert.equal(bulawayo.currently_affected_people, 360);
  }

  // 1. Live mode
  global.fetch = (url) => {
    if (String(url).includes('api.worldbank.org')) {
      return Promise.resolve(jsonResponse(makeWorldBankPayload()));
    }
    return Promise.resolve(jsonResponse(makeOpenMeteoPayload()));
  };
  const liveRouter = loadFreshDemographicsRouter();
  const liveRes = await invokeForecastInProcess(liveRouter, { horizon: '5', scenario: 'baseline' });
  assert.equal(liveRes.status, 200);
  assertValidContract(liveRes.body, 'live_world_bank_api', 'live_open_meteo_api');
  assert.equal(liveRes.body.weather_hazard.daily.length, 7);

  // 2. Fallback mode
  global.fetch = () => Promise.reject(new Error('Network offline'));
  const fallbackRouter = loadFreshDemographicsRouter();
  const fallbackRes = await invokeForecastInProcess(fallbackRouter, { horizon: '5', scenario: 'baseline' });
  assert.equal(fallbackRes.status, 200);
  assertValidContract(
    fallbackRes.body,
    'verified_offline_world_bank_baseline',
    'offline_seasonal_baseline'
  );
  assert.equal(fallbackRes.body.weather_hazard.total_7day_rain_mm, 34.5);
  assert.equal(fallbackRes.body.weather_hazard.flood_risk_level, 'moderate');
  assert.deepEqual(fallbackRes.body.weather_hazard.daily, []);
});
