import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import CoordinationHub from './CoordinationHub';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_3W_DATA = {
  summary: {
    active_deployments: 2,
    partner_organizations: 2,
    unserved_gap_incidents: 1,
    sadd: {
      total_affected: 450,
      total_women: 150,
      total_children: 180,
      total_elderly: 70,
      total_disabilities: 50,
    },
  },
  deployments: [
    {
      response_id: 10,
      who_organization: 'Red Cross Medical Team',
      what_sector: 'Medical & Triage',
      resources_deployed: '2 ambulances, trauma kits',
      response_status: 'active',
      notes: 'Triage tent set up',
      incident_id: 1,
      incident_title: 'District 4 Flood',
      where_location: 'Harare North',
      incident_status: 'responding',
      affected_people: 300,
    },
    {
      response_id: 11,
      who_organization: 'Civil Protection Fire Unit',
      what_sector: 'Search & Rescue',
      resources_deployed: 'Rescue boat',
      response_status: 'standby',
      notes: 'Staging at bridge',
      incident_id: 2,
      incident_title: 'River Bridge Collapse',
      where_location: 'Bulawayo East',
      incident_status: 'verified',
      affected_people: 150,
    },
  ],
  gaps: [
    {
      id: 3,
      title: 'Clinic Power Outage',
      location_name: 'Mutare Central',
      category: 'infrastructure',
      severity: 'critical',
      affected_people: 120,
      status: 'reported',
    },
  ],
};

function jsonResponse(body, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(body),
  });
}

function setNativeValue(element, value) {
  const proto = Object.getPrototypeOf(element);
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor.set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('CoordinationHub', () => {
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
    consoleErrorSpy.mockRestore();
    jest.restoreAllMocks();
  });

  test('filters 3W deployments by agency, sector, location, responder status, and search text with Clear Filters', async () => {
    global.fetch = jest.fn(() => jsonResponse(SAMPLE_3W_DATA));

    await act(async () => {
      root.render(
        <MemoryRouter>
          <CoordinationHub incidents={[]} role="eoc" />
        </MemoryRouter>
      );
    });

    // Shows response_status ('active', 'standby'), NOT incident_status ('responding', 'verified')
    const statusPills = Array.from(container.querySelectorAll('.coord-table .status-pill')).map((el) => el.textContent);
    expect(statusPills).toEqual(['active', 'standby']);

    // Filter by agency
    const agencySelect = container.querySelector('select[aria-label="Filter by agency"]');
    await act(async () => {
      setNativeValue(agencySelect, 'Red Cross Medical Team');
    });
    expect(container.querySelectorAll('.coord-table tbody tr')).toHaveLength(1);
    expect(container.querySelector('.coord-table tbody').textContent).toContain('Red Cross Medical Team');
    expect(container.querySelector('.coord-table tbody').textContent).not.toContain('Civil Protection Fire Unit');

    // Clear Filters button appears and restores all rows
    const clearBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes('Clear Filters'));
    expect(clearBtn).toBeTruthy();
    await act(async () => {
      clearBtn.click();
    });
    expect(container.querySelectorAll('.coord-table tbody tr')).toHaveLength(2);

    // Filter by responder status
    const statusSelect = container.querySelector('select[aria-label="Filter by responder status"]');
    await act(async () => {
      setNativeValue(statusSelect, 'standby');
    });
    expect(container.querySelectorAll('.coord-table tbody tr')).toHaveLength(1);
    expect(container.querySelector('.coord-table tbody').textContent).toContain('Civil Protection Fire Unit');

    // Clear and filter by keyword search
    await act(async () => {
      container.querySelector('.clear-filters-btn').click();
    });
    const searchInput = container.querySelector('input[aria-label="Search 3W deployments"]');
    await act(async () => {
      setNativeValue(searchInput, 'trauma kits');
    });
    expect(container.querySelectorAll('.coord-table tbody tr')).toHaveLength(1);
    expect(container.querySelector('.coord-table tbody').textContent).toContain('Red Cross Medical Team');
  });

  test('renders retryable error panel when fetchCoordination fails and recovers on Retry', async () => {
    let attempt = 0;
    global.fetch = jest.fn(() => {
      attempt += 1;
      if (attempt === 1) {
        return jsonResponse({ error: 'Database unavailable' }, false, 503);
      }
      return jsonResponse(SAMPLE_3W_DATA);
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <CoordinationHub incidents={[]} role="eoc" />
        </MemoryRouter>
      );
    });

    const alertPanel = container.querySelector('[role="alert"]');
    expect(alertPanel).toBeTruthy();
    expect(alertPanel.textContent).toContain('HTTP 503');
    expect(container.textContent).not.toContain('Loading 3W Coordination');

    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes('Retry'));
    expect(retryBtn).toBeTruthy();
    await act(async () => {
      retryBtn.click();
    });

    expect(container.querySelector('.coord-table')).toBeTruthy();
    expect(container.textContent).toContain('Red Cross Medical Team');
  });

  test('hides edit, demobilize, remove, and quick-dispatch controls in public mode', async () => {
    global.fetch = jest.fn(() => jsonResponse(SAMPLE_3W_DATA));

    await act(async () => {
      root.render(
        <MemoryRouter>
          <CoordinationHub incidents={[]} role="public" />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain('Do No Harm Privacy Mode Active');
    expect(container.querySelector('.row-btn.edit')).toBeNull();
    expect(container.querySelector('.row-btn.demobilize')).toBeNull();
    expect(container.querySelector('.gap-quick-dispatch-btn')).toBeNull();
  });

  test('supports inline demobilize and quick-dispatch modal for EOC role', async () => {
    const calls = [];
    global.fetch = jest.fn((url, opts = {}) => {
      calls.push({ url, method: opts.method || 'GET', body: opts.body, headers: opts.headers });
      if (url.includes('/responses/10') && opts.method === 'PATCH') {
        return jsonResponse({ id: 10, status: 'demobilized' });
      }
      if (url.includes('/api/incidents/3/responses') && opts.method === 'POST') {
        return jsonResponse({ id: 12, status: 'active' }, true, 201);
      }
      return jsonResponse(SAMPLE_3W_DATA);
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <CoordinationHub incidents={[]} role="eoc" />
        </MemoryRouter>
      );
    });

    // Click Demobilize on first row
    const demobBtn = container.querySelector('.row-btn.demobilize');
    await act(async () => {
      demobBtn.click();
    });

    const patchCall = calls.find((c) => c.method === 'PATCH' && c.url === '/api/incidents/1/responses/10');
    expect(patchCall).toBeTruthy();
    expect(JSON.parse(patchCall.body)).toEqual({ status: 'demobilized' });

    // Open Quick Dispatch modal on gap card
    const quickDispatchBtn = container.querySelector('.gap-quick-dispatch-btn');
    await act(async () => {
      quickDispatchBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')).toBeTruthy();

    const orgInput = container.querySelector('#qd-org');
    await act(async () => {
      setNativeValue(orgInput, 'ZESA Emergency Crew');
    });

    const form = container.querySelector('.quick-dispatch-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const postCall = calls.find((c) => c.method === 'POST' && c.url === '/api/incidents/3/responses');
    expect(postCall).toBeTruthy();
    expect(JSON.parse(postCall.body).responder_name).toBe('ZESA Emergency Crew');
  });
});
