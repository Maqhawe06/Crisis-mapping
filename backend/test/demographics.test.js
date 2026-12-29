const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');

// Mock database pool before requiring demographics router
const dbPath = require.resolve('../src/database/db');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async () => ({
      rows: [
        {
          id: 1,
          title: 'Flash Flooding in Khami',
          category: 'flood',
          severity: 'critical',
          status: 'responding',
          location_name: 'Khami / Pumula West',
          affected_people: 420,
          responders_count: 14,
        },
        {
          id: 2,
          title: 'Borehole Outage in Tsholotsho',
          category: 'infrastructure',
          severity: 'high',
          status: 'verified',
          location_name: 'Tsholotsho Centre',
          affected_people: 180,
          responders_count: 6,
        },
      ],
    }),
  },
};

const demographicsRouter = require('../src/routes/demographics');

function createTestServer() {
  const app = express();
  app.use('/api/demographics', demographicsRouter);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function runTests() {
  const originalFetch = global.fetch;
  const fetchCalls = [];

  global.fetch = async (url) => {
    const urlStr = String(url);
    fetchCalls.push(urlStr);

    if (urlStr.includes('api.worldbank.org')) {
      return {
        ok: true,
        json: async () => [
          { page: 1 },
          [
            { date: '2021', value: 15993524 },
            { date: '2022', value: 16320537 },
            { date: '2023', value: 16340822 },
            { date: '2024', value: 16634373 },
            { date: '2025', value: 16950795 },
          ],
        ],
      };
    }

    if (urlStr.includes('api.open-meteo.com')) {
      const parsed = new URL(urlStr);
      const lat = Number(parsed.searchParams.get('latitude'));
      const rainBase = lat < -20 ? 12.0 : 4.5;
      return {
        ok: true,
        json: async () => ({
          daily: {
            time: ['2026-12-29', '2026-12-30', '2026-12-31'],
            precipitation_sum: [rainBase, 2.0, 1.5],
            wind_speed_10m_max: [18.2, 14.0, 11.5],
            temperature_2m_max: [31.2, 29.8, 30.4],
          },
        }),
      };
    }

    throw new Error(`Unexpected external fetch: ${urlStr}`);
  };

  const { server, baseUrl } = await createTestServer();

  try {
    // Test 1: region=tsholotsho fetches Open-Meteo for -19.77, 27.75 and returns selected_region_timeline
    demographicsRouter._resetCache();
    fetchCalls.length = 0;

    const tshRes = await originalFetch(`${baseUrl}/api/demographics/forecast?region=tsholotsho&horizon=5&scenario=baseline`);
    assert.equal(tshRes.status, 200);
    const tshData = await tshRes.json();

    assert.equal(tshData.selected_region.id, 'tsholotsho');
    assert.equal(tshData.weather_hazard.region_id, 'tsholotsho');
    assert.equal(tshData.weather_hazard.latitude, -19.77);
    assert.equal(tshData.weather_hazard.longitude, 27.75);
    assert.ok(tshData.weather_hazard.location.includes('Tsholotsho'));
    assert.ok(tshData.weather_hazard.location.includes('-19.77'));
    assert.ok(tshData.weather_hazard.location.includes('27.75'));

    const openMeteoCall = fetchCalls.find((u) => u.includes('api.open-meteo.com'));
    assert.ok(openMeteoCall, 'Expected Open-Meteo fetch');
    assert.ok(openMeteoCall.includes('latitude=-19.77'), `Expected latitude=-19.77 in ${openMeteoCall}`);
    assert.ok(openMeteoCall.includes('longitude=27.75'), `Expected longitude=27.75 in ${openMeteoCall}`);

    // Backwards compatibility: bulawayo_timeline still present
    assert.ok(Array.isArray(tshData.bulawayo_timeline) && tshData.bulawayo_timeline.length > 0);
    assert.equal(tshData.bulawayo_timeline[0].year, 2022);
    assert.equal(tshData.bulawayo_timeline[0].cowdray_park, 75070);

    // selected_region_timeline compares bulawayo_metro against tsholotsho (2022 census: 115782)
    assert.ok(Array.isArray(tshData.selected_region_timeline) && tshData.selected_region_timeline.length === tshData.bulawayo_timeline.length);
    assert.equal(tshData.selected_region_timeline[0].year, 2022);
    assert.equal(tshData.selected_region_timeline[0].bulawayo_metro, 665952);
    assert.equal(tshData.selected_region_timeline[0].selected_region, 115782);

    // All 11 regions include latitude, longitude, and match_keys
    assert.equal(tshData.regions.length, 11);
    for (const reg of tshData.regions) {
      assert.equal(typeof reg.latitude, 'number', `Missing latitude on ${reg.id}`);
      assert.equal(typeof reg.longitude, 'number', `Missing longitude on ${reg.id}`);
      assert.ok(Array.isArray(reg.match_keys) && reg.match_keys.length > 0, `Missing match_keys on ${reg.id}`);
    }

    // Test 2: Per-region cache hit avoids repeat Open-Meteo and World Bank calls
    const callCountAfterFirst = fetchCalls.length;
    const tshCachedRes = await originalFetch(`${baseUrl}/api/demographics/forecast?region=tsholotsho`);
    assert.equal(tshCachedRes.status, 200);
    assert.equal(fetchCalls.length, callCountAfterFirst, 'Expected cached World Bank and Tsholotsho weather');

    // Test 3: Switching to default/invalid region falls back to cowdray_park and caches independently
    const defaultRes = await originalFetch(`${baseUrl}/api/demographics/forecast?region=nonexistent_ward`);
    assert.equal(defaultRes.status, 200);
    const defaultData = await defaultRes.json();
    assert.equal(defaultData.selected_region.id, 'cowdray_park');
    assert.equal(defaultData.weather_hazard.region_id, 'cowdray_park');
    assert.equal(defaultData.weather_hazard.latitude, -20.0885);
    assert.equal(defaultData.weather_hazard.longitude, 28.5162);
    assert.equal(defaultData.selected_region_timeline[0].selected_region, 75070);

    // Only Open-Meteo should have been fetched for cowdray_park (World Bank remained cached)
    const wbCalls = fetchCalls.filter((u) => u.includes('api.worldbank.org'));
    const omCalls = fetchCalls.filter((u) => u.includes('api.open-meteo.com'));
    assert.equal(wbCalls.length, 1, 'World Bank should be cached across region switches');
    assert.equal(omCalls.length, 2, 'Open-Meteo should be called once per distinct region');

    console.log('All backend demographics route tests passed!');
  } finally {
    global.fetch = originalFetch;
    server.close();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
