import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import CoordinationHub from './CoordinationHub';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('CoordinationHub GeoJSON export action', () => {
  let container;
  let root;
  const originalFetch = global.fetch;
  const originalCreateObjectURL = window.URL.createObjectURL;
  const originalRevokeObjectURL = window.URL.revokeObjectURL;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    window.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    window.URL.createObjectURL = originalCreateObjectURL;
    window.URL.revokeObjectURL = originalRevokeObjectURL;
    jest.restoreAllMocks();
  });

  test('displays Export GeoJSON button alongside SitRep PDF and HXL CSV and downloads .geojson', async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url === '/api/incidents/coordination/3w') {
        return {
          ok: true,
          json: async () => ({
            summary: {
              active_deployments: 1,
              partner_organizations: 1,
              unserved_gap_incidents: 0,
              sadd: {
                total_affected: 100,
                total_women: 40,
                total_children: 30,
                total_elderly: 10,
                total_disabilities: 5,
              },
            },
            deployments: [],
            gaps: [],
          }),
        };
      }
      return {
        ok: true,
        blob: async () => new Blob(['{"type":"FeatureCollection","features":[]}'], { type: 'application/geo+json' }),
      };
    });
    global.fetch = fetchMock;

    await act(async () => {
      root.render(
        <MemoryRouter>
          <CoordinationHub incidents={[]} role="eoc" onRefresh={jest.fn()} />
        </MemoryRouter>
      );
    });

    const buttons = Array.from(container.querySelectorAll('.coord-export-actions button')).map((b) =>
      b.textContent.trim()
    );
    expect(buttons).toEqual(
      expect.arrayContaining([
        '1-Click Executive SitRep (PDF)',
        'Export HXL CSV (UN OCHA)',
        'Export GeoJSON (GIS)',
      ])
    );

    const geojsonBtn = Array.from(container.querySelectorAll('.coord-export-actions button')).find((b) =>
      b.textContent.includes('Export GeoJSON')
    );
    await act(async () => {
      geojsonBtn.click();
    });

    const geoCall = fetchMock.mock.calls.find(([url]) => url.startsWith('/api/incidents/export/geojson'));
    expect(geoCall).toBeDefined();
    expect(geoCall[0]).toContain('role=eoc');
    expect(geoCall[1].headers.Accept).toBe('application/geo+json');
    expect(geoCall[1].headers['x-role']).toBe('eoc');
  });
});
