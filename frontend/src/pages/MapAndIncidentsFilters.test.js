import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { LanguageProvider } from '../context/LanguageContext';
import Navbar from '../components/Navbar';
import Map, { getHighestClusterSeverity, createClusterCustomIcon } from './Map';
import IncidentsList from './IncidentsList';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('leaflet.heat', () => {});

jest.mock('leaflet', () => {
  class MockDivIcon {
    constructor(options) {
      this.options = options;
    }
  }
  return {
    Icon: {
      Default: {
        prototype: { _getIconUrl: () => {} },
        mergeOptions: jest.fn(),
      },
    },
    DivIcon: MockDivIcon,
    divIcon: (options) => new MockDivIcon(options),
    point: (x, y) => ({ x, y }),
    latLngBounds: jest.fn(() => ({})),
    heatLayer: jest.fn(() => ({ addTo: jest.fn() })),
  };
});

jest.mock('react-leaflet', () => {
  const mockMap = {
    removeLayer: jest.fn(),
    fitBounds: jest.fn(),
  };
  return {
    MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
    TileLayer: () => <div data-testid="tile-layer" />,
    Marker: ({ children, position, icon }) => (
      <div
        data-testid="map-marker"
        data-position={JSON.stringify(position)}
        data-severity={icon?.options?.severity || ''}
      >
        {children}
      </div>
    ),
    Popup: ({ children }) => <div data-testid="map-popup">{children}</div>,
    Circle: ({ center, radius }) => (
      <div data-testid="impact-zone" data-center={JSON.stringify(center)} data-radius={radius} />
    ),
    useMapEvents: () => null,
    useMap: () => mockMap,
  };
});

jest.mock('react-leaflet-cluster', () => {
  return function MockMarkerClusterGroup({
    children,
    chunkedLoading,
    zoomToBoundsOnClick,
    spiderfyOnMaxZoom,
    iconCreateFunction,
  }) {
    return (
      <div
        data-testid="marker-cluster-group"
        data-chunked={String(Boolean(chunkedLoading))}
        data-zoom-on-click={String(Boolean(zoomToBoundsOnClick))}
        data-spiderfy={String(Boolean(spiderfyOnMaxZoom))}
        data-has-icon-fn={String(typeof iconCreateFunction === 'function')}
      >
        {children}
      </div>
    );
  };
});

const SAMPLE_INCIDENTS = [
  {
    id: 1,
    title: 'Flash Flooding Along Khami River',
    location_name: 'Khami District, Bulawayo',
    category: 'flood',
    severity: 'critical',
    status: 'reported',
    latitude: -20.1492,
    longitude: 28.4981,
    reported_by: 'Thabo Ncube',
    affected_people: 320,
    responders_count: 14,
    created_at: '2026-12-20T09:00:00',
  },
  {
    id: 2,
    title: 'Khami Bridge Approach Submerged',
    location_name: 'Khami District, Bulawayo',
    category: 'flood',
    severity: 'high',
    status: 'responding',
    latitude: -20.1492,
    longitude: 28.4981,
    reported_by: 'Sipho Dlamini',
    affected_people: 140,
    responders_count: 6,
    created_at: '2026-12-24T12:00:00',
  },
  {
    id: 3,
    title: 'Grassland Wildfire Near Matobo',
    location_name: 'Matobo Hills',
    category: 'fire',
    severity: 'medium',
    status: 'verified',
    latitude: -20.431,
    longitude: 28.512,
    reported_by: 'Nomsa Moyo',
    affected_people: 45,
    responders_count: 8,
    created_at: '2026-12-28T16:30:00',
  },
];

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
}

function setInputValue(input, value) {
  const proto =
    input.tagName === 'SELECT'
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Map clustering and URL-synced shared filters', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.setItem('crisis_lang', 'en');
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    container = null;
    localStorage.clear();
  });

  async function renderApp(initialEntries = ['/map'], mapProps = {}) {
    await act(async () => {
      root.render(
        <LanguageProvider>
          <MemoryRouter initialEntries={initialEntries}>
            <Navbar onContactClick={() => {}} role="eoc" onRoleChange={() => {}} />
            <LocationProbe />
            <Routes>
              <Route path="/map" element={<Map incidents={SAMPLE_INCIDENTS} {...mapProps} />} />
              <Route
                path="/incidents"
                element={<IncidentsList incidents={SAMPLE_INCIDENTS} onRefresh={() => {}} />}
              />
              <Route path="/incidents/:id" element={<div>Incident Dossier</div>} />
            </Routes>
          </MemoryRouter>
        </LanguageProvider>
      );
    });
  }

  test('computes highest severity cluster icon with count badge', () => {
    const fakeMarkers = [
      { options: { icon: { options: { severity: 'low' } } } },
      { options: { icon: { options: { severity: 'high' } } } },
      { options: { icon: { options: { severity: 'medium' } } } },
    ];

    expect(getHighestClusterSeverity(fakeMarkers)).toBe('high');

    const clusterIcon = createClusterCustomIcon({
      getChildCount: () => 3,
      getAllChildMarkers: () => fakeMarkers,
    });
    expect(clusterIcon.options.className).toBe('crisis-cluster-icon');
    expect(clusterIcon.options.html).toContain('cluster-sev-high');
    expect(clusterIcon.options.html).toContain('<span>3</span>');

    const criticalIcon = createClusterCustomIcon({
      getChildCount: () => 12,
      getAllChildMarkers: () => [
        ...fakeMarkers,
        { options: { icon: { options: { severity: 'critical' } } } },
      ],
    });
    expect(criticalIcon.options.html).toContain('cluster-sev-critical');
    expect(criticalIcon.options.html).toContain('cluster-md');
    expect(criticalIcon.options.html).toContain('<span>12</span>');
  });

  test('enables clustering by default on /map and toggles between clustered and individual markers', async () => {
    await renderApp(['/map']);

    const clusterGroup = container.querySelector('[data-testid="marker-cluster-group"]');
    expect(clusterGroup).not.toBeNull();
    expect(clusterGroup.getAttribute('data-zoom-on-click')).toBe('true');
    expect(clusterGroup.getAttribute('data-spiderfy')).toBe('true');
    expect(clusterGroup.getAttribute('data-has-icon-fn')).toBe('true');
    expect(container.querySelectorAll('[data-testid="map-marker"]').length).toBe(3);

    const clustersBtn = Array.from(container.querySelectorAll('.map-controls button')).find(
      (btn) => btn.textContent.trim() === 'Clusters'
    );
    expect(clustersBtn).not.toBeNull();
    expect(clustersBtn.classList.contains('active')).toBe(true);

    await act(async () => {
      clustersBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="marker-cluster-group"]')).toBeNull();
    expect(container.querySelectorAll('[data-testid="map-marker"]').length).toBe(3);
    expect(clustersBtn.classList.contains('active')).toBe(false);
  });

  test('hides triage filter bar and clustering controls in showLocationSelector mode', async () => {
    await renderApp(['/map'], { showLocationSelector: true });

    expect(container.querySelector('.map-filter-bar')).toBeNull();
    expect(container.querySelector('[data-testid="marker-cluster-group"]')).toBeNull();
    const clustersBtn = Array.from(container.querySelectorAll('.map-controls button')).find(
      (btn) => btn.textContent.trim() === 'Clusters'
    );
    expect(clustersBtn).toBeUndefined();
    expect(container.querySelector('.coordinate-display')).not.toBeNull();
  });

  test('synchronizes all six filters to URL and preserves them across /map and /incidents via Navbar', async () => {
    await renderApp(['/map']);

    const searchInput = container.querySelector('input[aria-label="Search incidents by title or location"]');
    const categorySelect = container.querySelector('select[aria-label="Filter by category"]');
    const statusSelect = container.querySelector('select[aria-label="Filter by status"]');
    const fromInput = container.querySelector('#map-from-date');
    const toInput = container.querySelector('#map-to-date');
    const criticalPill = container.querySelector('.sev-pill.sev-critical');

    await act(async () => {
      criticalPill.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      setInputValue(categorySelect, 'flood');
    });
    await act(async () => {
      setInputValue(statusSelect, 'reported');
    });
    await act(async () => {
      setInputValue(searchInput, 'Khami');
    });
    await act(async () => {
      setInputValue(fromInput, '2026-12-19');
    });
    await act(async () => {
      setInputValue(toInput, '2026-12-21');
    });

    const probe = container.querySelector('[data-testid="location-probe"]');
    expect(probe.textContent).toBe(
      '/map?severity=critical&category=flood&status=reported&q=Khami&from=2026-12-19&to=2026-12-21'
    );
    expect(container.querySelector('.incident-count').textContent).toContain('1 of 3 incidents');
    expect(container.querySelectorAll('[data-testid="map-marker"]').length).toBe(1);
    expect(container.querySelectorAll('[data-testid="impact-zone"]').length).toBe(1);

    // Navigate to /incidents via Navbar link
    const incidentsLink = Array.from(container.querySelectorAll('.navbar a')).find((a) =>
      a.getAttribute('href')?.startsWith('/incidents')
    );
    expect(incidentsLink.getAttribute('href')).toBe(
      '/incidents?severity=critical&category=flood&status=reported&q=Khami&from=2026-12-19&to=2026-12-21'
    );

    await act(async () => {
      incidentsLink.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(probe.textContent).toBe(
      '/incidents?severity=critical&category=flood&status=reported&q=Khami&from=2026-12-19&to=2026-12-21'
    );
    const rows = container.querySelectorAll('.incidents-table tbody tr');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Flash Flooding Along Khami River');

    // Clear all filters on /incidents and verify URL becomes clean
    const clearBtn = container.querySelector('.btn-clear-filters');
    await act(async () => {
      clearBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(probe.textContent).toBe('/incidents');
    expect(container.querySelectorAll('.incidents-table tbody tr').length).toBe(3);
  });

  test('restores active filters and results when loading /incidents or /map directly with query params', async () => {
    await renderApp(['/incidents?category=flood&from=2026-12-23&to=2026-12-26']);

    expect(container.querySelector('select[aria-label="Filter by category"]').value).toBe('flood');
    expect(container.querySelector('#incidents-from-date').value).toBe('2026-12-23');
    expect(container.querySelector('#incidents-to-date').value).toBe('2026-12-26');
    const rows = container.querySelectorAll('.incidents-table tbody tr');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Khami Bridge Approach Submerged');

    // Navigate back to /map via Navbar and confirm same incident is shown
    const mapLink = Array.from(container.querySelectorAll('.navbar a')).find((a) =>
      a.getAttribute('href')?.startsWith('/map')
    );
    await act(async () => {
      mapLink.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('[data-testid="location-probe"]').textContent).toBe(
      '/map?category=flood&from=2026-12-23&to=2026-12-26'
    );
    expect(container.querySelector('.incident-count').textContent).toContain('1 of 3 incidents');
    expect(container.querySelectorAll('[data-testid="map-marker"]').length).toBe(1);
  });
});
