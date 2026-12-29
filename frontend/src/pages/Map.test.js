import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const mockSetView = jest.fn();
const mockFitBounds = jest.fn();
const mockAddTo = jest.fn();
const mockRemoveLayer = jest.fn();

jest.mock('leaflet', () => ({
  Icon: {
    Default: {
      prototype: { _getIconUrl: jest.fn() },
      mergeOptions: jest.fn(),
    },
  },
  DivIcon: jest.fn(() => ({})),
  heatLayer: jest.fn(() => ({ addTo: mockAddTo })),
  latLngBounds: jest.fn(() => ({})),
}));

jest.mock('leaflet.heat', () => ({}));

jest.mock('react-leaflet', () => ({
  MapContainer: ({ center, zoom, children }) => (
    <div
      data-testid="leaflet-map"
      data-center={JSON.stringify(center)}
      data-zoom={String(zoom)}
    >
      {children}
    </div>
  ),
  TileLayer: () => null,
  Marker: ({ children }) => <div data-testid="leaflet-marker">{children}</div>,
  Popup: ({ children }) => <div>{children}</div>,
  Circle: () => null,
  useMapEvents: () => null,
  useMap: () => ({
    setView: mockSetView,
    fitBounds: mockFitBounds,
    removeLayer: mockRemoveLayer,
  }),
}));

import Map from './Map';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Map URL search parameter drill-down', () => {
  let container;
  let root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockSetView.mockClear();
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve([]),
      })
    );
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    container = null;
    jest.restoreAllMocks();
  });

  test('centers and zooms map on lat, lng, zoom, and displays ward badge from URL query params', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/map?lat=-20.1492&lng=28.4981&zoom=12&ward=khami_pumula']}>
          <Map incidents={[]} />
        </MemoryRouter>
      );
    });

    const mapEl = container.querySelector('[data-testid="leaflet-map"]');
    expect(mapEl).not.toBeNull();
    expect(JSON.parse(mapEl.getAttribute('data-center'))).toEqual([-20.1492, 28.4981]);
    expect(mapEl.getAttribute('data-zoom')).toBe('12');
    expect(mockSetView).toHaveBeenCalledWith([-20.1492, 28.4981], 12);

    const badge = container.querySelector('[data-testid="focused-ward-badge"]');
    expect(badge).not.toBeNull();
    expect(badge.textContent).toContain('khami pumula');
  });

  test('falls back to default center and zoom 11 when URL query params are absent', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/map']}>
          <Map incidents={[]} />
        </MemoryRouter>
      );
    });

    const mapEl = container.querySelector('[data-testid="leaflet-map"]');
    expect(JSON.parse(mapEl.getAttribute('data-center'))).toEqual([-20.1434, 28.5873]);
    expect(mapEl.getAttribute('data-zoom')).toBe('11');
    expect(mockSetView).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="focused-ward-badge"]')).toBeNull();
  });
});
