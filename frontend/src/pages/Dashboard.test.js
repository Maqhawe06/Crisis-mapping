import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Dashboard from './Dashboard';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('recharts', () => {
  const MockContainer = ({ children }) => <div data-testid="recharts-container">{children}</div>;
  const MockChart = ({ children }) => <div data-testid="recharts-chart">{children}</div>;
  const MockEmpty = () => null;

  return {
    ResponsiveContainer: MockContainer,
    PieChart: MockChart,
    Pie: MockChart,
    Cell: MockEmpty,
    BarChart: MockChart,
    Bar: MockChart,
    LineChart: MockChart,
    Line: MockEmpty,
    XAxis: MockEmpty,
    YAxis: MockEmpty,
    CartesianGrid: MockEmpty,
    Tooltip: MockEmpty,
    Legend: MockEmpty,
  };
});

const POPULATED_SUMMARY = {
  total_incidents: 3,
  active_incidents: 2,
  critical_incidents: 1,
  resolved_incidents: 1,
  affected_regions: 2,
  responders_deployed: 12,
};

const ZERO_SUMMARY = {
  total_incidents: 0,
  active_incidents: 0,
  critical_incidents: 0,
  resolved_incidents: 0,
  affected_regions: 0,
  responders_deployed: 0,
};

const POPULATED_CATEGORIES = [
  { category: 'flood', count: 2 },
  { category: 'fire', count: 1 },
];
const POPULATED_SEVERITIES = [
  { severity: 'critical', count: 1 },
  { severity: 'high', count: 2 },
];
const POPULATED_TRENDS = [{ date: '2026-12-27', count: 3 }];
const POPULATED_REGIONS = [
  { location_name: 'Cape Town', incident_count: 2, critical_incidents: 1 },
];

const SAMPLE_INCIDENTS = [
  {
    id: 1,
    title: 'Riverbank Flood',
    severity: 'critical',
    status: 'responding',
    location_name: 'Cape Town',
    responders_count: 8,
  },
];

function createJsonResponse(data, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(data),
  });
}

function mockDashboardSuccess({
  summary = POPULATED_SUMMARY,
  categories = POPULATED_CATEGORIES,
  severities = POPULATED_SEVERITIES,
  trends = POPULATED_TRENDS,
  regions = POPULATED_REGIONS,
} = {}) {
  return jest.fn((url) => {
    if (url === '/api/dashboard/summary') return createJsonResponse(summary);
    if (url === '/api/dashboard/by-category') return createJsonResponse(categories);
    if (url === '/api/dashboard/by-severity') return createJsonResponse(severities);
    if (url === '/api/dashboard/trends') return createJsonResponse(trends);
    if (url === '/api/dashboard/top-regions') return createJsonResponse(regions);
    return Promise.reject(new Error(`Unexpected URL: ${url}`));
  });
}

describe('Dashboard', () => {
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

  async function renderDashboard(incidents = [], initialEntries = ['/']) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/" element={<Dashboard incidents={incidents} />} />
            <Route path="/report" element={<div>Report Incident Page</div>} />
            <Route path="/map" element={<div>Tactical Map Page</div>} />
          </Routes>
        </MemoryRouter>
      );
    });
  }

  test('renders loading indicator while dashboard requests are pending', async () => {
    global.fetch = jest.fn(() => new Promise(() => {}));

    await renderDashboard();

    expect(container.textContent).toContain('Loading dashboard...');
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  test('renders error panel on network failure and recovers when Retry is clicked', async () => {
    global.fetch = jest.fn(() => Promise.reject(new Error('Network down')));

    await renderDashboard();

    expect(container.textContent).toContain('Unable to load dashboard');
    expect(container.textContent).toContain('Network down');
    const retryButton = container.querySelector('button.retry-btn');
    expect(retryButton).not.toBeNull();

    global.fetch = mockDashboardSuccess();

    await act(async () => {
      retryButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('Crisis Mapping Command Dashboard');
    expect(container.textContent).toContain('Incidents by Category');
    expect(container.querySelector('.dashboard-error-panel')).toBeNull();
  });

  test('handles HTTP 500 error responses without storing error objects in state', async () => {
    global.fetch = jest.fn((url) => {
      if (url === '/api/dashboard/by-category') {
        return createJsonResponse({ error: 'Database unavailable' }, false, 500);
      }
      return createJsonResponse(POPULATED_SUMMARY);
    });

    await renderDashboard();

    expect(container.querySelector('.dashboard-error-panel')).not.toBeNull();
    expect(container.textContent).toContain('Unable to load dashboard');
    expect(container.textContent).toContain('500');
    expect(container.textContent).toContain('Database unavailable');
  });

  test('shows non-blocking error banner and preserves metrics on background refresh failure', async () => {
    global.fetch = mockDashboardSuccess();

    await renderDashboard(SAMPLE_INCIDENTS);

    expect(container.textContent).toContain('Total Incidents');
    expect(container.textContent).toContain('Cape Town');
    expect(container.querySelector('.dashboard-error-banner')).toBeNull();

    global.fetch = jest.fn(() => Promise.reject(new Error('Transient timeout')));

    await renderDashboard([...SAMPLE_INCIDENTS]);

    expect(container.querySelector('.loading')).toBeNull();
    expect(container.querySelector('.dashboard-error-panel')).toBeNull();
    const banner = container.querySelector('.dashboard-error-banner');
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain('Unable to refresh dashboard data.');
    expect(banner.textContent).toContain('Transient timeout');
    expect(container.textContent).toContain('Cape Town');

    global.fetch = mockDashboardSuccess();
    const retryButton = banner.querySelector('button.retry-btn');
    await act(async () => {
      retryButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('.dashboard-error-banner')).toBeNull();
  });

  test('renders empty-state onboarding card with CTA navigation when zero incidents exist (including string "0")', async () => {
    global.fetch = mockDashboardSuccess({
      summary: {
        ...ZERO_SUMMARY,
        total_incidents: '0',
      },
      categories: [],
      severities: [],
      trends: [],
      regions: [],
    });

    await renderDashboard([]);

    const emptyCard = container.querySelector('.dashboard-empty-state');
    expect(emptyCard).not.toBeNull();
    expect(emptyCard.textContent).toContain('No incidents reported yet');
    expect(container.textContent).not.toContain('Incidents by Category');

    const reportLink = emptyCard.querySelector('a[href="/report"]');
    const mapLink = emptyCard.querySelector('a[href="/map"]');
    expect(reportLink).not.toBeNull();
    expect(mapLink).not.toBeNull();

    await act(async () => {
      reportLink.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('Report Incident Page');
  });

  test('renders summary cards, charts, live feed, and top regions when incidents exist', async () => {
    global.fetch = mockDashboardSuccess();

    await renderDashboard(SAMPLE_INCIDENTS);

    expect(container.querySelector('.dashboard-empty-state')).toBeNull();
    expect(container.textContent).toContain('Incidents by Category');
    expect(container.textContent).toContain('Incidents by Severity');
    expect(container.textContent).toContain('Incident Trends (Last 30 Days)');
    expect(container.textContent).toContain('Live Incident Feed');
    expect(container.textContent).toContain('Riverbank Flood');
    expect(container.textContent).toContain('Top Affected Regions');
    expect(container.textContent).toContain('Cape Town');
    expect(container.querySelectorAll('[data-testid="recharts-container"]').length).toBe(3);
  });
});
