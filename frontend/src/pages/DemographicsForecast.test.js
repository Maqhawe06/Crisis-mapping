import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import DemographicsForecast, { escapeCsvCell, buildForecastCsv } from './DemographicsForecast';
import IncidentsList from './IncidentsList';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('recharts', () => {
  const MockContainer = ({ children }) => <div data-testid="recharts-container">{children}</div>;
  const MockChart = ({ children, data }) => (
    <div data-testid="recharts-chart" data-points={JSON.stringify(data || [])}>
      {children}
    </div>
  );
  const MockBar = ({ dataKey, name }) => (
    <div data-testid={`bar-${dataKey}`} data-bar-name={name} />
  );
  const MockEmpty = () => null;

  return {
    ResponsiveContainer: MockContainer,
    LineChart: MockChart,
    Line: MockEmpty,
    BarChart: MockChart,
    Bar: MockBar,
    XAxis: MockEmpty,
    YAxis: MockEmpty,
    CartesianGrid: MockEmpty,
    Tooltip: MockEmpty,
    Legend: MockEmpty,
  };
});

const SAMPLE_REGIONS = [
  {
    id: 'bulawayo_metro',
    name: 'Bulawayo Metropolitan Province (Total)',
    is_metro_total: true,
    latitude: -20.15,
    longitude: 28.5833,
    match_keys: ['bulawayo'],
    census_2022: 665952,
    current_year: 2026,
    current_population_est: 725000,
    target_year: 2031,
    projected_population: 806000,
    added_residents: 81000,
    effective_annual_growth_pct: 2.15,
    cumulative_growth_pct: 11.2,
    vulnerable_children_projected: 306280,
    vulnerable_elderly_projected: 38688,
    active_incidents_count: 3,
    critical_incidents_count: 1,
    currently_affected_people: 650,
    sphere_contingency_water_l_day: 1209000,
  },
  {
    id: 'cowdray_park',
    name: 'Cowdray Park (Ward 28, Bulawayo)',
    is_metro_total: false,
    latitude: -20.0885,
    longitude: 28.5162,
    match_keys: ['cowdray'],
    census_2022: 75070,
    current_year: 2026,
    current_population_est: 89800,
    target_year: 2031,
    projected_population: 112400,
    added_residents: 22600,
    effective_annual_growth_pct: 4.6,
    cumulative_growth_pct: 25.2,
    vulnerable_children_projected: 42712,
    vulnerable_elderly_projected: 5395,
    active_incidents_count: 2,
    critical_incidents_count: 1,
    currently_affected_people: 420,
    sphere_contingency_water_l_day: 168600,
  },
  {
    id: 'khami_pumula',
    name: 'Khami / Pumula Corridor (Bulawayo West)',
    is_metro_total: false,
    latitude: -20.1492,
    longitude: 28.4981,
    match_keys: ['khami', 'pumula'],
    census_2022: 58420,
    current_year: 2026,
    current_population_est: 65500,
    target_year: 2031,
    projected_population: 75500,
    added_residents: 10000,
    effective_annual_growth_pct: 2.9,
    cumulative_growth_pct: 15.3,
    vulnerable_children_projected: 28690,
    vulnerable_elderly_projected: 3624,
    active_incidents_count: 1,
    critical_incidents_count: 0,
    currently_affected_people: 150,
    sphere_contingency_water_l_day: 113250,
  },
  {
    id: 'tsholotsho',
    name: 'Tsholotsho District (Matabeleland North)',
    is_metro_total: false,
    latitude: -19.77,
    longitude: 27.75,
    match_keys: ['tsholotsho'],
    census_2022: 115782,
    current_year: 2026,
    current_population_est: 124590,
    target_year: 2031,
    projected_population: 136550,
    added_residents: 11960,
    effective_annual_growth_pct: 1.85,
    cumulative_growth_pct: 9.6,
    vulnerable_children_projected: 51889,
    vulnerable_elderly_projected: 6554,
    active_incidents_count: 0,
    critical_incidents_count: 0,
    currently_affected_people: 0,
    sphere_contingency_water_l_day: 204825,
  },
];

function createForecastPayload(regionId = 'cowdray_park', generatedAt = '2026-12-29T10:15:00.000Z') {
  const focus = SAMPLE_REGIONS.find((r) => r.id === regionId) || SAMPLE_REGIONS[1];
  const rainVal = regionId === 'tsholotsho' ? 18.4 : 42.6;
  return {
    generated_at: generatedAt,
    current_year: 2026,
    target_year: 2031,
    horizon_years: 5,
    selected_region: {
      id: focus.id,
      name: focus.name,
      latitude: focus.latitude,
      longitude: focus.longitude,
    },
    scenario: {
      key: 'baseline',
      label: 'Baseline Census & World Bank Trajectory',
    },
    sources: {
      national_population: 'live_world_bank_api',
      subnational_census: 'ZIMSTAT 2022 Population and Housing Census',
      weather_hazard: 'live_open_meteo_api',
    },
    national_summary: {
      country: 'Zimbabwe (ZWE)',
      effective_annual_growth_pct: 2.11,
      current_population_est: 17300000,
      projected_population: 19200000,
      projected_net_increase: 1900000,
    },
    weather_hazard: {
      source: 'live_open_meteo_api',
      region_id: focus.id,
      latitude: focus.latitude,
      longitude: focus.longitude,
      location: `${focus.name} (${focus.latitude.toFixed(2)}, ${focus.longitude.toFixed(2)})`,
      total_7day_rain_mm: rainVal,
      flood_risk_level: regionId === 'tsholotsho' ? 'low' : 'moderate',
      daily: [
        { date: '2026-12-29', rain_mm: rainVal, max_wind_kmh: 15.2, max_temp_c: 30.1 },
      ],
    },
    national_timeline: [
      { year: 2025, historical: 16950795, projected: 16950795 },
      { year: 2031, historical: null, projected: 19200000 },
    ],
    bulawayo_timeline: [
      { year: 2022, bulawayo_metro: 665952, cowdray_park: 75070, is_forecast: false },
      { year: 2031, bulawayo_metro: 806000, cowdray_park: 112400, is_forecast: true },
    ],
    selected_region_timeline: [
      { year: 2022, bulawayo_metro: 665952, selected_region: focus.census_2022, is_forecast: false },
      { year: 2031, bulawayo_metro: 806000, selected_region: focus.projected_population, is_forecast: true },
    ],
    regions: SAMPLE_REGIONS,
  };
}

function mockForecastFetch() {
  return jest.fn((url) => {
    const parsed = new URL(url, 'http://localhost');
    const region = parsed.searchParams.get('region') || 'cowdray_park';
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(createForecastPayload(region)),
    });
  });
}

describe('DemographicsForecast CSV helpers', () => {
  test('escapeCsvCell escapes commas, quotes, and formula-injection prefixes', () => {
    expect(escapeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('Ward 28, Bulawayo')).toBe('"Ward 28, Bulawayo"');
    expect(escapeCsvCell('Quote "test"')).toBe('"Quote ""test"""');
    expect(escapeCsvCell(75070)).toBe('75070');
  });

  test('buildForecastCsv includes headers, scenario/horizon metadata, and all sub-region rows', () => {
    const subRegions = SAMPLE_REGIONS.filter((r) => !r.is_metro_total);
    const csv = buildForecastCsv({
      subRegions,
      scenario: 'urban_surge',
      horizon: 5,
      currentYear: 2026,
      targetYear: 2031,
    });
    const lines = csv.split('\r\n');
    expect(lines.length).toBe(1 + subRegions.length);
    expect(lines[0]).toContain('Ward / District');
    expect(lines[0]).toContain('Sphere Water Reserve (L/day)');
    expect(lines[1]).toContain('"Cowdray Park (Ward 28, Bulawayo)"');
    expect(lines[1]).toContain('urban_surge');
    expect(lines[1]).toContain('168600');
  });
});

describe('DemographicsForecast page', () => {
  let container;
  let root;
  let consoleErrorSpy;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    container = null;
    consoleErrorSpy.mockRestore();
    jest.restoreAllMocks();
  });

  async function renderPage(initialEntries = ['/demographics']) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/demographics" element={<DemographicsForecast />} />
            <Route
              path="/incidents"
              element={
                <IncidentsList
                  incidents={[
                    {
                      id: 1,
                      title: 'Khami Flash Flood',
                      location_name: 'Khami / Pumula West',
                      category: 'flood',
                      severity: 'critical',
                      status: 'responding',
                      reported_by: 'EOC',
                      created_at: '2026-12-28T00:00:00Z',
                    },
                    {
                      id: 2,
                      title: 'Gwanda Drought Alert',
                      location_name: 'Gwanda Rural',
                      category: 'other',
                      severity: 'high',
                      status: 'reported',
                      reported_by: 'EOC',
                      created_at: '2026-12-28T00:00:00Z',
                    },
                  ]}
                  onRefresh={() => {}}
                />
              }
            />
            <Route path="/map" element={<div data-testid="map-route">Map Page</div>} />
          </Routes>
        </MemoryRouter>
      );
    });
  }

  test('switches KPI card, BarChart, and 7-day weather strip via ward selector and table row click', async () => {
    global.fetch = mockForecastFetch();

    await renderPage();

    expect(container.querySelector('[data-testid="forecast-generated-at"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="focus-region-kpi"]').textContent).toContain('Cowdray Park');

    const select = container.querySelector('#region-select');
    expect(select).not.toBeNull();
    expect(select.options.length).toBe(SAMPLE_REGIONS.length);

    await act(async () => {
      const nativeValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        'value'
      ).set;
      nativeValueSetter.call(select, 'tsholotsho');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('region=tsholotsho'));
    expect(container.querySelector('[data-testid="focus-region-kpi"]').textContent).toContain('Tsholotsho District');
    expect(container.querySelector('[data-testid="weather-kpi"]').textContent).toContain('18.4 mm');
    expect(container.querySelector('[data-testid="weather-strip-panel"]').textContent).toContain('Tsholotsho District');
    expect(container.querySelector('[data-testid="bar-selected_region"]').getAttribute('data-bar-name')).toContain('Tsholotsho');

    // Clicking a ward table row selects that ward
    const rows = container.querySelectorAll('tbody tr.ward-row');
    await act(async () => {
      rows[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('region=khami_pumula'));
    expect(container.querySelector('[data-testid="focus-region-kpi"]').textContent).toContain('Khami / Pumula');
  });

  test('drills down from active crisis badge into pre-filtered /incidents and provides /map link with coordinates', async () => {
    global.fetch = mockForecastFetch();

    await renderPage();

    const mapLink = container.querySelector('a[href="/map?lat=-20.1492&lng=28.4981&zoom=12&ward=khami_pumula"]');
    expect(mapLink).not.toBeNull();

    const crisisLink = container.querySelector('a[href="/incidents?search=khami"]');
    expect(crisisLink).not.toBeNull();

    await act(async () => {
      crisisLink.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const searchInput = container.querySelector('.search-input');
    expect(searchInput).not.toBeNull();
    expect(searchInput.value).toBe('khami');
    expect(container.textContent).toContain('Khami Flash Flood');
    expect(container.textContent).not.toContain('Gwanda Drought Alert');
  });

  test('exports properly named CSV file when Export CSV is clicked', async () => {
    global.fetch = mockForecastFetch();
    const createObjectURL = jest.fn(() => 'blob:mock-csv');
    const revokeObjectURL = jest.fn();
    global.URL.createObjectURL = createObjectURL;
    global.URL.revokeObjectURL = revokeObjectURL;

    const clickedDownloads = [];
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function mockClick() {
      clickedDownloads.push({ download: this.getAttribute('download'), href: this.getAttribute('href') });
    };

    try {
      await renderPage();

      const exportBtn = container.querySelector('.demo-export-btn');
      expect(exportBtn).not.toBeNull();

      await act(async () => {
        exportBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickedDownloads).toEqual([
        { download: 'zimstat-forecast-baseline-2031.csv', href: 'blob:mock-csv' },
      ]);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-csv');
    } finally {
      HTMLAnchorElement.prototype.click = origClick;
    }
  });

  test('shows inline error banner with Retry button on refresh failure while preserving loaded data', async () => {
    global.fetch = mockForecastFetch();

    await renderPage();

    expect(container.querySelector('.demo-error-banner')).toBeNull();
    expect(container.querySelector('[data-testid="forecast-generated-at"]')).not.toBeNull();

    // Simulate failed refresh
    global.fetch = jest.fn(() => Promise.reject(new Error('Network offline')));
    const refreshBtn = container.querySelector('.demo-refresh-btn');
    await act(async () => {
      refreshBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const banner = container.querySelector('.demo-error-banner');
    expect(banner).not.toBeNull();
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.textContent).toContain('Failed to load live demographic & hazard forecast.');
    // Previously loaded data and generated_at remain visible
    expect(container.querySelector('[data-testid="focus-region-kpi"]').textContent).toContain('Cowdray Park');
    expect(container.querySelector('[data-testid="forecast-generated-at"]')).not.toBeNull();

    // Retry recovers cleanly
    global.fetch = mockForecastFetch();
    const retryBtn = banner.querySelector('.demo-retry-btn');
    expect(retryBtn).not.toBeNull();
    await act(async () => {
      retryBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('.demo-error-banner')).toBeNull();
  });
});
