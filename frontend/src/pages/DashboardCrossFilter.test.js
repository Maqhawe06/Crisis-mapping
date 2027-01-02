import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import Dashboard from './Dashboard';
import IncidentsList from './IncidentsList';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('recharts', () => {
  const mockReact = require('react');
  const MockContainer = ({ children }) => <div data-testid="recharts-container">{children}</div>;
  const MockPie = ({ data = [], onClick, children }) => (
    <div data-testid="mock-pie">
      {data.map((entry) => (
        <button
          key={entry.category}
          type="button"
          data-testid={`pie-slice-${entry.category}`}
          onClick={() => onClick && onClick(entry)}
        >
          {entry.category}: {entry.count}
        </button>
      ))}
      {children}
    </div>
  );
  const MockBar = ({ children }) => <div data-testid="mock-bar">{children}</div>;
  const MockBarChart = ({ data = [], children }) => (
    <div data-testid="mock-bar-chart">
      {mockReact.Children.map(children, (child) => {
        if (child && child.props && typeof child.props.onClick === 'function') {
          return (
            <div>
              {data.map((entry) => (
                <button
                  key={entry.severity}
                  type="button"
                  data-testid={`bar-${entry.severity}`}
                  onClick={() => child.props.onClick(entry)}
                >
                  {entry.severity}: {entry.count}
                </button>
              ))}
            </div>
          );
        }
        return child;
      })}
    </div>
  );
  const MockLineChart = ({ data = [], onClick, children }) => (
    <div data-testid="mock-line-chart">
      {data.map((entry) => (
        <button
          key={entry.date}
          type="button"
          data-testid={`trend-point-${entry.date}`}
          onClick={() => onClick && onClick({ activeLabel: entry.date, activePayload: [{ payload: entry }] })}
        >
          {entry.date}: {entry.count}
        </button>
      ))}
      {children}
    </div>
  );
  const MockChart = ({ children }) => <div data-testid="recharts-chart">{children}</div>;
  const MockEmpty = () => null;

  return {
    ResponsiveContainer: MockContainer,
    PieChart: MockChart,
    Pie: MockPie,
    Cell: MockEmpty,
    BarChart: MockBarChart,
    Bar: MockBar,
    LineChart: MockLineChart,
    Line: MockEmpty,
    XAxis: MockEmpty,
    YAxis: MockEmpty,
    CartesianGrid: MockEmpty,
    Tooltip: MockEmpty,
    Legend: MockEmpty,
  };
});

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
}

function createJsonResponse(data, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(data),
    blob: () => Promise.resolve(new Blob(['csv-content'], { type: 'text/csv' })),
  });
}

describe('Dashboard cross-filtering and drill-down', () => {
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

  function createMockApi({ emptyWhenFiltered = false } = {}) {
    return jest.fn((url) => {
      const parsed = new URL(url, 'http://localhost');
      const isFiltered = parsed.searchParams.toString().length > 0;
      if (parsed.pathname === '/api/dashboard/summary') {
        if (emptyWhenFiltered && isFiltered) {
          return createJsonResponse({
            total_incidents: 0,
            active_incidents: 0,
            critical_incidents: 0,
            resolved_incidents: 0,
            affected_regions: 0,
            responders_deployed: 0,
          });
        }
        return createJsonResponse({
          total_incidents: isFiltered ? 1 : 4,
          active_incidents: isFiltered ? 1 : 3,
          critical_incidents: isFiltered ? 1 : 2,
          resolved_incidents: isFiltered ? 0 : 1,
          affected_regions: isFiltered ? 1 : 2,
          responders_deployed: isFiltered ? 8 : 16,
        });
      }
      if (parsed.pathname === '/api/dashboard/by-category') {
        return createJsonResponse([{ category: 'flood', count: 2 }, { category: 'fire', count: 1 }]);
      }
      if (parsed.pathname === '/api/dashboard/by-severity') {
        return createJsonResponse([{ severity: 'critical', count: 2 }, { severity: 'high', count: 1 }]);
      }
      if (parsed.pathname === '/api/dashboard/trends') {
        return createJsonResponse([{ date: '2026-12-30', count: 2 }]);
      }
      if (parsed.pathname === '/api/dashboard/top-regions') {
        return createJsonResponse([
          { location_name: 'Cape Town', incident_count: 3, critical_incidents: 2 },
          { location_name: 'Harare', incident_count: 1, critical_incidents: 0 },
        ]);
      }
      if (parsed.pathname === '/api/dashboard/recent-activity') {
        return createJsonResponse([
          {
            id: 99,
            title: 'Filtered Critical Flood',
            category: 'flood',
            severity: 'critical',
            status: 'responding',
            location_name: 'Cape Town',
            responders_count: 8,
            created_at: '2026-12-30T09:00:00Z',
          },
        ]);
      }
      if (parsed.pathname === '/api/incidents/export/hxl') {
        return createJsonResponse({}, true, 200);
      }
      if (parsed.pathname === '/api/incidents') {
        return createJsonResponse([
          {
            id: 55,
            title: 'Beyond-50 Matching Incident',
            category: 'flood',
            severity: 'critical',
            status: 'responding',
            location_name: 'Cape Town',
            reported_by: 'Field Ops',
            created_at: '2026-12-30T09:00:00Z',
          },
        ]);
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });
  }

  test('toggles KPI card, chart elements, and region rows, syncs URL, and clears filters', async () => {
    const fetchMock = createMockApi();
    global.fetch = fetchMock;

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <LocationProbe />
          <Routes>
            <Route path="/" element={<Dashboard incidents={[]} role="public" />} />
            <Route path="/incidents" element={<IncidentsList incidents={[]} role="public" />} />
            <Route path="/map" element={<div>Map View</div>} />
          </Routes>
        </MemoryRouter>
      );
    });

    // Click Critical Incidents KPI card
    const criticalCard = container.querySelector('.card.critical');
    await act(async () => {
      criticalCard.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="location-probe"]').textContent).toBe('/?severity=critical');
    expect(criticalCard.classList.contains('selected')).toBe(true);
    expect(container.textContent).toContain('Filtered Critical Flood');

    // Keyboard activate Cape Town region row with Enter
    const regionRows = container.querySelectorAll('.region-item');
    await act(async () => {
      regionRows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="location-probe"]').textContent).toContain('severity=critical');
    expect(container.querySelector('[data-testid="location-probe"]').textContent).toContain('region=Cape+Town');

    // Click flood slice in PieChart
    const floodSlice = container.querySelector('[data-testid="pie-slice-flood"]');
    await act(async () => {
      floodSlice.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="location-probe"]').textContent).toContain('category=flood');

    // Click trend date point
    const trendPoint = container.querySelector('[data-testid="trend-point-2026-12-30"]');
    await act(async () => {
      trendPoint.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const currentUrl = container.querySelector('[data-testid="location-probe"]').textContent;
    expect(currentUrl).toContain('start_date=2026-12-30');
    expect(currentUrl).toContain('end_date=2026-12-30');

    // Verify Export CSV calls HXL export with active filters & role=public
    const origCreateObjectURL = window.URL.createObjectURL;
    const origRevokeObjectURL = window.URL.revokeObjectURL;
    window.URL.createObjectURL = jest.fn(() => 'blob:mock-csv');
    window.URL.revokeObjectURL = jest.fn();

    const exportBtn = container.querySelector('.export-csv-btn');
    await act(async () => {
      exportBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const exportCall = fetchMock.mock.calls.find(([u]) => String(u).startsWith('/api/incidents/export/hxl'));
    expect(exportCall).toBeDefined();
    expect(exportCall[0]).toContain('severity=critical');
    expect(exportCall[0]).toContain('region=Cape+Town');
    expect(exportCall[0]).toContain('category=flood');
    expect(exportCall[0]).toContain('role=public');

    window.URL.createObjectURL = origCreateObjectURL;
    window.URL.revokeObjectURL = origRevokeObjectURL;

    // Click Clear All button
    const clearAllBtn = container.querySelector('.clear-all-btn');
    await act(async () => {
      clearAllBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="location-probe"]').textContent).toBe('/');
  });

  test('renders filtered empty state with Clear Filters button when filters match zero incidents', async () => {
    global.fetch = createMockApi({ emptyWhenFiltered: true });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?category=earthquake&severity=critical']}>
          <LocationProbe />
          <Routes>
            <Route path="/" element={<Dashboard incidents={[]} />} />
          </Routes>
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain('No incidents match the active filters');
    expect(container.textContent).not.toContain('No incidents reported yet');

    const clearBtn = container.querySelector('.filtered-empty-state button');
    expect(clearBtn).not.toBeNull();

    await act(async () => {
      clearBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="location-probe"]').textContent).toBe('/');
    expect(container.textContent).toContain('Incidents by Category');
  });

  test('drills down to /incidents with active filters preserved and fetches matching records', async () => {
    const fetchMock = createMockApi();
    global.fetch = fetchMock;

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?severity=critical&region=Cape+Town']}>
          <LocationProbe />
          <Routes>
            <Route path="/" element={<Dashboard incidents={[]} role="eoc" />} />
            <Route path="/incidents" element={<IncidentsList incidents={[]} role="eoc" />} />
          </Routes>
        </MemoryRouter>
      );
    });

    const drilldownLink = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent.trim() === 'View Matching Incidents'
    );
    expect(drilldownLink).not.toBeNull();

    await act(async () => {
      drilldownLink.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const locText = container.querySelector('[data-testid="location-probe"]').textContent;
    expect(locText).toContain('/incidents?');
    expect(locText).toContain('severity=critical');
    expect(locText).toContain('region=Cape+Town');
    expect(container.textContent).toContain('Beyond-50 Matching Incident');

    const incidentsFetch = fetchMock.mock.calls.find(([u]) => String(u).startsWith('/api/incidents?'));
    expect(incidentsFetch).toBeDefined();
    expect(incidentsFetch[0]).toContain('limit=500');
    expect(incidentsFetch[0]).toContain('severity=critical');
    expect(incidentsFetch[0]).toContain('region=Cape+Town');
  });
});
