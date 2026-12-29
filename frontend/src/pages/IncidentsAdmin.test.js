import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import IncidentsAdmin from './IncidentsAdmin';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('IncidentsAdmin CSV import and filtered exports', () => {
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

  async function renderAsync(ui) {
    await act(async () => {
      root.render(ui);
    });
  }

  test('renders Import CSV, Export HXL CSV, and Export GeoJSON actions and passes active filters + role header', async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.startsWith('/api/incidents?')) {
        return {
          ok: true,
          json: async () => [
            {
              id: 1,
              title: 'River Flood',
              category: 'flood',
              severity: 'high',
              status: 'reported',
              location_name: 'Delta District',
              reported_by: 'Field Team',
              created_at: '2026-12-28T10:00:00Z',
            },
          ],
        };
      }
      return {
        ok: true,
        blob: async () => new Blob(['{"type":"FeatureCollection","features":[]}'], { type: 'application/geo+json' }),
      };
    });
    global.fetch = fetchMock;

    await renderAsync(<IncidentsAdmin role="public" />);

    const buttons = Array.from(container.querySelectorAll('button')).map((b) => b.textContent.trim());
    expect(buttons).toEqual(
      expect.arrayContaining([
        'Filters',
        'Import CSV',
        'Export Excel',
        'Export PDF',
        'Export HXL CSV',
        'Export GeoJSON',
      ])
    );

    // Open filters and select category=flood
    const filtersBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes('Filters'));
    await act(async () => {
      filtersBtn.click();
    });

    const categorySelect = container.querySelector('select[name="category"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(categorySelect, 'flood');
      categorySelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const geojsonBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Export GeoJSON')
    );
    await act(async () => {
      geojsonBtn.click();
    });

    const geoCall = fetchMock.mock.calls.find(([url]) => url.startsWith('/api/incidents/export/geojson'));
    expect(geoCall).toBeDefined();
    expect(geoCall[0]).toContain('category=flood');
    expect(geoCall[0]).toContain('role=public');
    expect(geoCall[1].headers['x-role']).toBe('public');
  });

  test('opens CSV import modal, previews dry-run validation, and commits valid rows', async () => {
    const onRefresh = jest.fn();
    const fetchMock = jest.fn(async (url, opts) => {
      if (url.startsWith('/api/incidents?')) {
        return { ok: true, json: async () => [] };
      }
      if (url === '/api/incidents/import/csv' && opts?.method === 'POST') {
        const dryRun = opts.body.get('dry_run');
        if (dryRun === 'true') {
          return {
            ok: true,
            json: async () => ({
              dry_run: true,
              headers: ['Event', 'Type', 'Urgency', 'Lat', 'Lon', 'Place', 'Author'],
              hxl_row_detected: false,
              suggested_mapping: {
                title: 'Event',
                category: 'Type',
                severity: 'Urgency',
                latitude: 'Lat',
                longitude: 'Lon',
                location_name: 'Place',
                reported_by: 'Author',
              },
              applied_mapping: {
                title: 'Event',
                category: 'Type',
                severity: 'Urgency',
                latitude: 'Lat',
                longitude: 'Lon',
                location_name: 'Place',
                reported_by: 'Author',
              },
              total_rows: 2,
              valid_rows: 1,
              invalid_rows: 1,
              preview: [
                {
                  row: 2,
                  valid: true,
                  incident: {
                    title: 'Bridge Collapse',
                    category: 'infrastructure',
                    severity: 'critical',
                    location_name: 'North Sector',
                    latitude: -1.29,
                    longitude: 36.82,
                    reported_by: 'OCHA',
                  },
                  errors: [],
                },
                {
                  row: 3,
                  valid: false,
                  incident: {
                    title: 'Bad Coord Row',
                    category: 'flood',
                    severity: 'high',
                    location_name: 'South Sector',
                    latitude: 120,
                    longitude: 36.82,
                    reported_by: 'OCHA',
                  },
                  errors: [{ field: 'latitude', message: 'Latitude must be a number between -90 and 90' }],
                },
              ],
              errors: [
                { row: 3, errors: [{ field: 'latitude', message: 'Latitude must be a number between -90 and 90' }] },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            dry_run: false,
            total_rows: 2,
            imported_count: 1,
            skipped_count: 1,
            imported_ids: [42],
            errors: [
              { row: 3, errors: [{ field: 'latitude', message: 'Latitude must be a number between -90 and 90' }] },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    global.fetch = fetchMock;

    await renderAsync(<IncidentsAdmin role="eoc" onRefresh={onRefresh} />);

    const importBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Import CSV')
    );
    await act(async () => {
      importBtn.click();
    });

    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const fileInput = container.querySelector('input[type="file"]');
    const csvFile = new File(
      ['Event,Type,Urgency,Lat,Lon,Place,Author\nBridge Collapse,infrastructure,critical,-1.29,36.82,North Sector,OCHA\n'],
      'incidents.csv',
      { type: 'text/csv' }
    );
    await act(async () => {
      Object.defineProperty(fileInput, 'files', { value: [csvFile], configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(container.textContent).toContain('Total Rows: 2');
    expect(container.textContent).toContain('Valid: 1');
    expect(container.textContent).toContain('Invalid: 1');
    expect(container.textContent).toContain('Bridge Collapse');
    expect(container.textContent).toContain('Latitude must be a number between -90 and 90');

    const commitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Import 1 Valid Incident')
    );
    await act(async () => {
      commitBtn.click();
    });

    expect(container.textContent).toContain('Import complete: 1 incident(s) imported');
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
