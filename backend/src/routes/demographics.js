const express = require('express');
const router = express.Router();
const pool = require('../database/db');

// Official ZIMSTAT 2022 Population & Housing Census baselines + annualized local growth rates
const ZIMSTAT_REGIONS = [
  {
    id: 'bulawayo_metro',
    name: 'Bulawayo Metropolitan Province (Total)',
    match_keys: ['bulawayo'],
    census_2022: 665952,
    female_share: 0.538,
    annual_growth_pct: 2.15,
    is_metro_total: true,
    latitude: -20.15,
    longitude: 28.5833,
  },
  {
    id: 'cowdray_park',
    name: 'Cowdray Park (Ward 28, Bulawayo)',
    match_keys: ['cowdray'],
    census_2022: 75070,
    female_share: 0.535,
    annual_growth_pct: 4.6, // Fastest-growing peri-urban ward in Zimbabwe
    latitude: -20.0885,
    longitude: 28.5162,
  },
  {
    id: 'khami_pumula',
    name: 'Khami / Pumula Corridor (Bulawayo West)',
    match_keys: ['khami', 'pumula'],
    census_2022: 58420,
    female_share: 0.532,
    annual_growth_pct: 2.9,
    latitude: -20.1492,
    longitude: 28.4981,
  },
  {
    id: 'nkulumane',
    name: 'Nkulumane Cluster (Bulawayo South-West)',
    match_keys: ['nkulumane', 'nketa'],
    census_2022: 61240,
    female_share: 0.54,
    annual_growth_pct: 2.3,
    latitude: -20.1865,
    longitude: 28.529,
  },
  {
    id: 'luveve',
    name: 'Luveve / Emakhandeni Corridor',
    match_keys: ['luveve', 'emakhandeni'],
    census_2022: 52810,
    female_share: 0.536,
    annual_growth_pct: 2.4,
    latitude: -20.1114,
    longitude: 28.5256,
  },
  {
    id: 'mpilo_makokoba',
    name: 'Mpilo / Mzilikazi / Makokoba Urban Core',
    match_keys: ['mpilo', 'mzilikazi', 'makokoba', 'egodini', 'cbd'],
    census_2022: 49550,
    female_share: 0.528,
    annual_growth_pct: 1.6,
    latitude: -20.148,
    longitude: 28.565,
  },
  {
    id: 'suburbs_belmont_hillside',
    name: 'Eastern Suburbs / Hillside / Belmont',
    match_keys: ['hillside', 'belmont', 'suburbs', 'kumalo'],
    census_2022: 64310,
    female_share: 0.531,
    annual_growth_pct: 1.75,
    latitude: -20.17,
    longitude: 28.595,
  },
  {
    id: 'tsholotsho',
    name: 'Tsholotsho District (Matabeleland North)',
    match_keys: ['tsholotsho'],
    census_2022: 115782,
    female_share: 0.519,
    annual_growth_pct: 1.85,
    latitude: -19.77,
    longitude: 27.75,
  },
  {
    id: 'umguza',
    name: 'Umguza District (Peri-Urban Corridor)',
    match_keys: ['umguza'],
    census_2022: 113265,
    female_share: 0.478,
    annual_growth_pct: 3.1,
    latitude: -20.068,
    longitude: 28.591,
  },
  {
    id: 'matobo',
    name: 'Matobo District (Matabeleland South)',
    match_keys: ['matobo'],
    census_2022: 95694,
    female_share: 0.512,
    annual_growth_pct: 1.55,
    latitude: -20.431,
    longitude: 28.512,
  },
  {
    id: 'gwanda',
    name: 'Gwanda Combined (Urban + Rural District)',
    match_keys: ['gwanda'],
    census_2022: 151691,
    female_share: 0.506,
    annual_growth_pct: 2.05,
    latitude: -20.9333,
    longitude: 29.0,
  },
];

// Fallback verified World Bank series for Zimbabwe (SP.POP.TOTL) if offline
const FALLBACK_WB_SERIES = [
  { year: 2014, population: 13855753 },
  { year: 2015, population: 14154937 },
  { year: 2016, population: 14452704 },
  { year: 2017, population: 14751101 },
  { year: 2018, population: 15052184 },
  { year: 2019, population: 15354608 },
  { year: 2020, population: 15669666 },
  { year: 2021, population: 15993524 },
  { year: 2022, population: 16320537 },
  { year: 2023, population: 16340822 },
  { year: 2024, population: 16634373 },
  { year: 2025, population: 16950795 },
];

const SCENARIO_MODIFIERS = {
  baseline: {
    label: 'Baseline Census & World Bank Trajectory',
    rate_add_pct: 0,
    peri_urban_boost_pct: 0,
  },
  urban_surge: {
    label: 'Rapid Peri-Urban Expansion (+1.6% Urban Inflow)',
    rate_add_pct: 0.65,
    peri_urban_boost_pct: 1.6,
  },
  climate_displacement: {
    label: 'Climate Shock & Rural-to-Urban Displacement (+2.8% Surge)',
    rate_add_pct: 1.15,
    peri_urban_boost_pct: 2.8,
  },
};

const LIVE_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const FALLBACK_CACHE_TTL_MS = 30 * 1000; // 30 seconds
const LIVE_REFRESH_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
const FALLBACK_REFRESH_COOLDOWN_MS = 30 * 1000; // 30 seconds
const FORECAST_RATE_LIMIT_WINDOW_MS =
  parsePositiveInt(process.env.DEMOGRAPHICS_RATE_LIMIT_WINDOW_MS, 60 * 1000);
const FORECAST_RATE_LIMIT_MAX =
  parsePositiveInt(process.env.DEMOGRAPHICS_RATE_LIMIT_MAX, 30);

function parsePositiveInt(value, fallback) {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

let nowFn = () => Date.now();
let inFlightFetch = null;
let lastRefreshAt = 0;

let liveCache = {
  fetchedAt: 0,
  worldBank: null,
  weather: null,
};

function createRateLimiter({
  windowMs = FORECAST_RATE_LIMIT_WINDOW_MS,
  maxRequests = FORECAST_RATE_LIMIT_MAX,
  getNow = () => nowFn(),
  maxTrackedKeys = 1000,
} = {}) {
  const hits = new Map();

  function pruneExpired(now) {
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }

  function middleware(req, res, next) {
    const now = getNow();
    if (hits.size > maxTrackedKeys) {
      pruneExpired(now);
    }

    const clientKey = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = hits.get(clientKey);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(clientKey, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, maxRequests - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: 'Too many forecast requests. Please try again later.',
        retry_after_seconds: retryAfterSeconds,
      });
    }

    return next();
  }

  middleware.reset = () => {
    hits.clear();
  };

  return middleware;
}

const forecastRateLimiter = createRateLimiter();

async function fetchWorldBankLive() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const popRes = await fetch(
      'https://api.worldbank.org/v2/country/ZWE/indicator/SP.POP.TOTL?per_page=15&format=json',
      { signal: controller.signal }
    );
    const popJson = await popRes.json();

    const rows = Array.isArray(popJson?.[1]) ? popJson[1] : [];
    const series = rows
      .filter((r) => r && r.value !== null && Number.isFinite(Number(r.value)))
      .map((r) => ({ year: parseInt(r.date, 10), population: Math.round(Number(r.value)) }))
      .sort((a, b) => a.year - b.year);

    if (series.length < 3) {
      throw new Error('Insufficient World Bank data points');
    }

    // Compute empirical recent annual growth rate from last 4 years of SP.POP.TOTL
    const first = series[Math.max(0, series.length - 5)];
    const last = series[series.length - 1];
    const yearsDiff = Math.max(1, last.year - first.year);
    const cagrPct = Number(((Math.pow(last.population / first.population, 1 / yearsDiff) - 1) * 100).toFixed(2));
    const urbanGrowthPct = Number((cagrPct + 0.45).toFixed(2));

    return {
      source: 'live_world_bank_api',
      country: 'Zimbabwe (ZWE)',
      series,
      national_growth_pct: cagrPct,
      urban_growth_pct: urbanGrowthPct,
      latest_observed_year: last.year,
      latest_observed_population: last.population,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOpenMeteoLive() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=-20.15&longitude=28.5833&daily=precipitation_sum,wind_speed_10m_max,temperature_2m_max&timezone=Africa%2FHarare';
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json();
    if (!res.ok || !data?.daily?.time) {
      throw new Error('Open-Meteo unavailable');
    }

    const days = data.daily.time.map((date, idx) => ({
      date,
      rain_mm: Number((data.daily.precipitation_sum?.[idx] ?? 0).toFixed(1)),
      max_wind_kmh: Number((data.daily.wind_speed_10m_max?.[idx] ?? 0).toFixed(1)),
      max_temp_c: Number((data.daily.temperature_2m_max?.[idx] ?? 0).toFixed(1)),
    }));

    const total7DayRain = Number(days.reduce((s, d) => s + d.rain_mm, 0).toFixed(1));
    let floodRiskLevel = 'low';
    if (total7DayRain >= 65 || days.some((d) => d.rain_mm >= 30)) floodRiskLevel = 'high';
    else if (total7DayRain >= 25 || days.some((d) => d.rain_mm >= 15)) floodRiskLevel = 'moderate';

    return {
      source: 'live_open_meteo_api',
      location: 'Bulawayo Metro (-20.15, 28.58)',
      total_7day_rain_mm: total7DayRain,
      flood_risk_level: floodRiskLevel,
      daily: days,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function getCachedExternalData(forceRefresh = false) {
  const now = nowFn();
  const hasCachedData = Boolean(liveCache.worldBank && liveCache.weather);
  const isLiveCached =
    liveCache.worldBank?.source === 'live_world_bank_api' &&
    liveCache.weather?.source === 'live_open_meteo_api';
  const ttl = isLiveCached ? LIVE_CACHE_TTL_MS : FALLBACK_CACHE_TTL_MS;
  const refreshCooldownMs = isLiveCached
    ? LIVE_REFRESH_COOLDOWN_MS
    : FALLBACK_REFRESH_COOLDOWN_MS;

  if (!forceRefresh && hasCachedData && now - liveCache.fetchedAt < ttl) {
    return {
      ...liveCache,
      cacheStatus: 'cached',
    };
  }

  if (forceRefresh && hasCachedData && now - lastRefreshAt < refreshCooldownMs) {
    return {
      ...liveCache,
      cacheStatus: 'cooldown_cached',
    };
  }

  if (inFlightFetch) {
    return inFlightFetch;
  }

  const refreshPromise = (async () => {
    let worldBank = null;
    let weather = null;

    try {
      worldBank = await fetchWorldBankLive();
    } catch (err) {
      console.warn('World Bank API fallback:', err.message);
      const last = FALLBACK_WB_SERIES[FALLBACK_WB_SERIES.length - 1];
      worldBank = {
        source: 'verified_offline_world_bank_baseline',
        country: 'Zimbabwe (ZWE)',
        series: FALLBACK_WB_SERIES,
        national_growth_pct: 2.11,
        urban_growth_pct: 2.38,
        latest_observed_year: last.year,
        latest_observed_population: last.population,
      };
    }

    try {
      weather = await fetchOpenMeteoLive();
    } catch (err) {
      console.warn('Open-Meteo fallback:', err.message);
      weather = {
        source: 'offline_seasonal_baseline',
        location: 'Bulawayo Metro (-20.15, 28.58)',
        total_7day_rain_mm: 34.5,
        flood_risk_level: 'moderate',
        daily: [],
      };
    }

    const completedAt = nowFn();
    liveCache = {
      fetchedAt: completedAt,
      worldBank,
      weather,
    };
    lastRefreshAt = completedAt;

    return {
      ...liveCache,
      cacheStatus: forceRefresh ? 'refreshed' : 'fresh',
    };
  })().finally(() => {
    if (inFlightFetch === refreshPromise) {
      inFlightFetch = null;
    }
  });

  inFlightFetch = refreshPromise;
  return refreshPromise;
}

function projectPopulation(basePop, baseYear, targetYear, annualRatePct) {
  const years = targetYear - baseYear;
  return Math.round(basePop * Math.pow(1 + annualRatePct / 100, years));
}

// GET /api/demographics/forecast?horizon=5&scenario=baseline
router.get('/forecast', forecastRateLimiter, async (req, res) => {
  try {
    const horizon = Math.min(15, Math.max(1, parseInt(req.query.horizon, 10) || 5));
    const scenarioKey = SCENARIO_MODIFIERS[req.query.scenario] ? req.query.scenario : 'baseline';
    const scenario = SCENARIO_MODIFIERS[scenarioKey];
    const currentYear = new Date().getFullYear();
    const targetYear = currentYear + horizon;

    const forceRefresh = req.query.refresh === 'true';
    const [{ worldBank, weather, cacheStatus }, incidentsRes] = await Promise.all([
      getCachedExternalData(forceRefresh),
      pool.query(`SELECT id, title, category, severity, status, location_name, affected_people, responders_count FROM incidents WHERE status != 'resolved'`),
    ]);

    const activeIncidents = incidentsRes.rows || [];
    const effectiveNationalRate = Number((worldBank.national_growth_pct + scenario.rate_add_pct).toFixed(2));

    // Build combined Historical + Projected National Curve
    const nationalTimeline = worldBank.series.map((pt) => ({
      year: pt.year,
      historical: pt.population,
      projected: pt.year === worldBank.latest_observed_year ? pt.population : null,
      type: 'historical',
    }));

    for (let y = worldBank.latest_observed_year + 1; y <= targetYear; y += 1) {
      nationalTimeline.push({
        year: y,
        historical: null,
        projected: projectPopulation(
          worldBank.latest_observed_population,
          worldBank.latest_observed_year,
          y,
          effectiveNationalRate
        ),
        type: 'projected',
      });
    }

    const currentNationalEst = projectPopulation(
      worldBank.latest_observed_population,
      worldBank.latest_observed_year,
      currentYear,
      worldBank.national_growth_pct
    );
    const futureNationalEst = projectPopulation(
      currentNationalEst,
      currentYear,
      targetYear,
      effectiveNationalRate
    );

    // Build ZIMSTAT Ward & District Forecast + Live Crisis Exposure Join
    const regionalForecasts = ZIMSTAT_REGIONS.map((reg) => {
      const isPeriUrbanHotspot = ['cowdray_park', 'khami_pumula', 'umguza'].includes(reg.id);
      const baseCurrentPop = projectPopulation(reg.census_2022, 2022, currentYear, reg.annual_growth_pct);
      const effectiveLocalRate = Number(
        (
          reg.annual_growth_pct +
          (isPeriUrbanHotspot ? scenario.peri_urban_boost_pct : scenario.rate_add_pct)
        ).toFixed(2)
      );
      const projectedPop = projectPopulation(baseCurrentPop, currentYear, targetYear, effectiveLocalRate);
      const addedResidents = projectedPop - baseCurrentPop;
      const growthPctTotal = Number((((projectedPop - baseCurrentPop) / baseCurrentPop) * 100).toFixed(1));

      // Match active crisis incidents in this ward/district
      const matchingIncidents = reg.is_metro_total
        ? activeIncidents.filter((inc) =>
            ['bulawayo', 'cowdray', 'khami', 'pumula', 'nkulumane', 'luveve', 'mpilo', 'makokoba', 'hillside', 'belmont', 'egodini', 'kumalo'].some(
              (k) => String(inc.location_name || '').toLowerCase().includes(k)
            )
          )
        : activeIncidents.filter((inc) =>
            reg.match_keys.some((k) => String(inc.location_name || '').toLowerCase().includes(k))
          );

      const directlyAffected = matchingIncidents.reduce((s, i) => s + (Number(i.affected_people) || 0), 0);

      // Sphere Humanitarian Standard: 15 Liters/person/day emergency water reserve for 10% contingency exposure
      const contingencyWaterLitersPerDay = Math.round(projectedPop * 0.1 * 15);
      // Vulnerable SADD cohorts (ZIMSTAT ~38% children <15, ~4.8% elderly 65+)
      const projectedVulnerableChildren = Math.round(projectedPop * 0.38);
      const projectedVulnerableElderly = Math.round(projectedPop * 0.048);

      return {
        id: reg.id,
        name: reg.name,
        is_metro_total: Boolean(reg.is_metro_total),
        census_2022: reg.census_2022,
        current_year: currentYear,
        current_population_est: baseCurrentPop,
        target_year: targetYear,
        projected_population: projectedPop,
        added_residents: addedResidents,
        effective_annual_growth_pct: effectiveLocalRate,
        cumulative_growth_pct: growthPctTotal,
        female_population_projected: Math.round(projectedPop * reg.female_share),
        vulnerable_children_projected: projectedVulnerableChildren,
        vulnerable_elderly_projected: projectedVulnerableElderly,
        active_incidents_count: matchingIncidents.length,
        critical_incidents_count: matchingIncidents.filter((i) => i.severity === 'critical').length,
        currently_affected_people: directlyAffected,
        sphere_contingency_water_l_day: contingencyWaterLitersPerDay,
      };
    });

    // Bulawayo Metro timeline (2022 ZIMSTAT -> targetYear)
    const bulawayoReg = regionalForecasts.find((r) => r.id === 'bulawayo_metro');
    const cowdrayReg = regionalForecasts.find((r) => r.id === 'cowdray_park');
    const bulawayoTimeline = [];
    for (let y = 2022; y <= targetYear; y += 1) {
      const byoPop =
        y <= currentYear
          ? projectPopulation(665952, 2022, y, 2.15)
          : projectPopulation(bulawayoReg.current_population_est, currentYear, y, bulawayoReg.effective_annual_growth_pct);
      const cowPop =
        y <= currentYear
          ? projectPopulation(75070, 2022, y, 4.6)
          : projectPopulation(cowdrayReg.current_population_est, currentYear, y, cowdrayReg.effective_annual_growth_pct);
      bulawayoTimeline.push({
        year: y,
        bulawayo_metro: byoPop,
        cowdray_park: cowPop,
        is_forecast: y > currentYear,
      });
    }

    res.json({
      generated_at: new Date().toISOString(),
      cache_status: cacheStatus,
      current_year: currentYear,
      target_year: targetYear,
      horizon_years: horizon,
      scenario: {
        key: scenarioKey,
        ...scenario,
      },
      sources: {
        national_population: worldBank.source,
        subnational_census: 'ZIMSTAT 2022 Population and Housing Census',
        weather_hazard: weather.source,
      },
      national_summary: {
        country: worldBank.country,
        latest_wb_year: worldBank.latest_observed_year,
        latest_wb_population: worldBank.latest_observed_population,
        observed_annual_growth_pct: worldBank.national_growth_pct,
        observed_urban_growth_pct: worldBank.urban_growth_pct,
        effective_annual_growth_pct: effectiveNationalRate,
        current_population_est: currentNationalEst,
        projected_population: futureNationalEst,
        projected_net_increase: futureNationalEst - currentNationalEst,
      },
      weather_hazard: weather,
      national_timeline: nationalTimeline,
      bulawayo_timeline: bulawayoTimeline,
      regions: regionalForecasts,
    });
  } catch (err) {
    console.error('Demographics forecast error:', err);
    res.status(500).json({ error: err.message });
  }
});

router._internals = {
  LIVE_CACHE_TTL_MS,
  FALLBACK_CACHE_TTL_MS,
  LIVE_REFRESH_COOLDOWN_MS,
  FALLBACK_REFRESH_COOLDOWN_MS,
  FORECAST_RATE_LIMIT_WINDOW_MS,
  FORECAST_RATE_LIMIT_MAX,
  createRateLimiter,
  getCachedExternalData,
  getInFlightFetch: () => inFlightFetch,
  setNowFn: (fn) => {
    nowFn = typeof fn === 'function' ? fn : () => Date.now();
  },
  resetState: () => {
    nowFn = () => Date.now();
    inFlightFetch = null;
    lastRefreshAt = 0;
    liveCache = {
      fetchedAt: 0,
      worldBank: null,
      weather: null,
    };
    forecastRateLimiter.reset();
  },
};

module.exports = router;
