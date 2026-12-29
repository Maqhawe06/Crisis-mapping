import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import IncidentsAdmin from './IncidentsAdmin';
import IncidentDetail from './IncidentDetail';

jest.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="mock-map">{children}</div>,
  TileLayer: () => null,
  Marker: () => null,
  Circle: () => null,
}));

function LocationSpy({ onLocation }) {
  const location = useLocation();
  React.useEffect(() => {
    onLocation(location);
  }, [location, onLocation]);
  return null;
}

const sampleIncidents = [
  {
    id: 101,
    title: 'Mbare Flash Flood',
    category: 'flood',
    severity: 'critical',
    status: 'reported',
    location_name: 'Mbare District',
    reported_by: 'Coord A',
    description: 'Water rising near bridge',
    latitude: -17.86,
    longitude: 31.04,
    created_at: '2026-12-27T10:00:00Z',
  },
  {
    id: 102,
    title: 'Khami Dam Overflow',
    category: 'flood',
    severity: 'high',
    status: 'reported',
    location_name: 'Bulawayo West',
    reported_by: 'Coord B',
    description: 'Overflow warning issued',
    latitude: -20.15,
    longitude: 28.43,
    created_at: '2026-12-28T12:00:00Z',
  },
];

describe('IncidentsAdmin bulk triage and route-linked editing', () => {
  let container;
  let root;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    jest.restoreAllMocks();
  });

  test('selects all visible rows, applies bulk status update, and shows confirmation', async () => {
    let currentRows = sampleIncidents.map((item) => ({ ...item }));
    const fetchMock = jest.fn(async (url, options = {}) => {
      if (url === '/api/incidents/bulk/update-status' && options.method === 'POST') {
        const body = JSON.parse(options.body);
        currentRows = currentRows.map((item) =>
          body.incident_ids.includes(item.id) ? { ...item, status: body.new_status } : item
        );
        return {
          ok: true,
          json: async () => ({
            updated: body.incident_ids.length,
            incidents: body.incident_ids.map((id) => ({ id, status: body.new_status })),
          }),
        };
      }
      if (String(url).startsWith('/api/incidents')) {
        return {
          ok: true,
          json: async () => currentRows,
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    global.fetch = fetchMock;

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/admin/incidents']}>
          <Routes>
            <Route path="/admin/incidents" element={<IncidentsAdmin />} />
          </Routes>
        </MemoryRouter>
      );
    });

    // Bulk action bar is hidden until a row is selected
    expect(container.querySelector('.bulk-action-bar')).toBeNull();

    // Select all visible incidents
    const selectAll = container.querySelector('input[aria-label="Select all visible incidents"]');
    expect(selectAll).not.toBeNull();
    await act(async () => {
      selectAll.click();
    });

    const bulkBar = container.querySelector('.bulk-action-bar');
    expect(bulkBar).not.toBeNull();
    expect(bulkBar.textContent).toContain('2');
    expect(bulkBar.textContent).toContain('incidents selected');

    // Apply bulk status update (defaults to 'verified')
    const applyBtn = container.querySelector('.btn-bulk-apply');
    await act(async () => {
      applyBtn.click();
    });

    const bulkCall = fetchMock.mock.calls.find(([url]) => url === '/api/incidents/bulk/update-status');
    expect(bulkCall).toBeDefined();
    expect(JSON.parse(bulkCall[1].body)).toEqual({
      incident_ids: [101, 102],
      new_status: 'verified',
    });

    // Selection cleared, confirmation shown, badges updated
    expect(container.querySelector('.bulk-action-bar')).toBeNull();
    expect(container.querySelector('.success-message').textContent).toContain('Updated 2 incidents to "verified"');
    const statusBadges = Array.from(container.querySelectorAll('.status-badge')).map((el) => el.textContent);
    expect(statusBadges).toEqual(['verified', 'verified']);
  });

  test('navigates to View Details and Edit mode and returns to /admin/incidents with preserved filters', async () => {
    let latestLocation = null;
    const fetchMock = jest.fn(async (url) => {
      if (String(url).startsWith('/api/incidents/101')) {
        return {
          ok: true,
          json: async () => ({ ...sampleIncidents[0], responses: [], activity: [] }),
        };
      }
      if (String(url).startsWith('/api/incidents')) {
        return {
          ok: true,
          json: async () => [sampleIncidents[0]],
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    global.fetch = fetchMock;

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/admin/incidents?category=flood&search=Mbare']}>
          <LocationSpy onLocation={(loc) => { latestLocation = loc; }} />
          <Routes>
            <Route path="/admin/incidents" element={<IncidentsAdmin />} />
            <Route path="/incidents/:id" element={<IncidentDetail />} />
          </Routes>
        </MemoryRouter>
      );
    });

    // Initial fetch includes URL query params
    expect(fetchMock.mock.calls[0][0]).toContain('category=flood');
    expect(fetchMock.mock.calls[0][0]).toContain('search=Mbare');

    // Click Edit button -> opens IncidentDetail directly in edit mode
    const editBtn = container.querySelector('button[title="Edit"]');
    expect(editBtn).not.toBeNull();
    await act(async () => {
      editBtn.click();
    });

    expect(latestLocation.pathname).toBe('/incidents/101');
    expect(latestLocation.search).toBe('?edit=true');
    expect(container.querySelector('.edit-form')).not.toBeNull();

    // Click Back -> returns to /admin/incidents with previous filters intact
    const backBtn = container.querySelector('.back-btn');
    expect(backBtn.textContent).toContain('Back to Incidents Management');
    await act(async () => {
      backBtn.click();
    });

    expect(latestLocation.pathname).toBe('/admin/incidents');
    expect(latestLocation.search).toBe('?category=flood&search=Mbare');

    // Click View Details -> opens IncidentDetail in read mode (not edit form)
    const viewBtn = container.querySelector('button[title="View Details"]');
    await act(async () => {
      viewBtn.click();
    });

    expect(latestLocation.pathname).toBe('/incidents/101');
    expect(container.querySelector('.edit-form')).toBeNull();
    expect(container.querySelector('.detail-content')).not.toBeNull();
  });
});
