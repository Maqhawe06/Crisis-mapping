import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import IncidentDetail from './IncidentDetail';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="mock-map">{children}</div>,
  TileLayer: () => null,
  Marker: () => null,
  Circle: () => null,
}));

const SAMPLE_INCIDENT = {
  id: 42,
  title: 'Flash Flooding Along Khami River Crossing',
  description: 'Rapidly rising water levels along the Khami River Crossing.',
  category: 'flood',
  severity: 'critical',
  status: 'verified',
  latitude: -20.1325,
  longitude: 28.4512,
  location_name: 'Khami Dam Bridge, Bulawayo',
  reported_by: 'Ward 14 Coordinator',
  reporter_type: 'government',
  reporter_organization: 'Bulawayo Civil Protection',
  reporter_contact: '+263771234567',
  reporter_email: 'ward14@bulawayo.gov.zw',
  responders_count: 6,
  affected_people: 145,
  affected_women: 52,
  affected_children: 48,
  affected_elderly: 18,
  affected_disabilities: 9,
  estimated_damage: '2 bridges submerged',
  updated_at: '2026-12-28T14:22:00.000Z',
  responses: [
    {
      id: 1,
      responder_name: 'Swift-Water Rescue Unit 4',
      response_type: 'Search & Rescue',
      resources_deployed: '2 inflatable boats',
      notes: 'On scene',
    },
  ],
  activity: [
    {
      id: 2,
      action: 'UPDATED',
      details: '[GIS Telemetry Sync] Updated Affected People (90 -> 145), Children (30 -> 48)',
      created_at: '2026-12-28T13:48:00.000Z',
    },
    {
      id: 1,
      action: 'CREATED',
      details: 'Incident reported by Ward 14 Coordinator',
      created_at: '2026-12-28T12:00:00.000Z',
    },
  ],
};

function createJsonResponse(data, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: () => Promise.resolve(data),
  });
}

function setNativeValue(element, value) {
  const proto = Object.getPrototypeOf(element);
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor.set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('IncidentDetail', () => {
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

  async function renderDetail(role = 'eoc') {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/incidents/42']}>
          <Routes>
            <Route path="/incidents/:id" element={<IncidentDetail role={role} />} />
            <Route path="/incidents" element={<div>Incidents List</div>} />
          </Routes>
        </MemoryRouter>
      );
    });
  }

  test('displays SADD vulnerability counts on read-only dossier summary', async () => {
    global.fetch = jest.fn(() => createJsonResponse(SAMPLE_INCIDENT));

    await renderDetail('eoc');

    const saddSection = container.querySelector('.sadd-summary-card');
    expect(saddSection).not.toBeNull();
    expect(saddSection.textContent).toContain('Women');
    expect(saddSection.textContent).toContain('52');
    expect(saddSection.textContent).toContain('Children');
    expect(saddSection.textContent).toContain('48');
    expect(saddSection.textContent).toContain('Elderly');
    expect(saddSection.textContent).toContain('18');
    expect(saddSection.textContent).toContain('Persons with Disabilities');
    expect(saddSection.textContent).toContain('9');
  });

  test('expands grouped edit form, validates non-negative SADD integers, and persists updates', async () => {
    let currentIncident = { ...SAMPLE_INCIDENT };
    global.fetch = jest.fn((url, options = {}) => {
      if (url.startsWith('/api/incidents/42?role=eoc')) {
        return createJsonResponse(currentIncident);
      }
      if (url === '/api/incidents/42' && options.method === 'PATCH') {
        const body = JSON.parse(options.body);
        currentIncident = { ...currentIncident, ...body };
        return createJsonResponse(currentIncident);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    await renderDetail('eoc');

    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit')
    );
    expect(editBtn).toBeDefined();

    await act(async () => {
      editBtn.click();
    });

    expect(container.textContent).toContain('Core Details');
    expect(container.textContent).toContain('Location');
    expect(container.textContent).toContain('Impact & SADD Vulnerability Counts');
    expect(container.textContent).toContain('Reporter Details');

    const womenInput = container.querySelector('#edit-affected-women');
    const damageInput = container.querySelector('#edit-estimated-damage');
    const locationInput = container.querySelector('#edit-location-name');
    const form = container.querySelector('form.edit-form');

    // Negative integer triggers client-side validation error and blocks PATCH
    await act(async () => {
      setNativeValue(womenInput, '-5');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain('Women must be a non-negative integer.');
    expect(global.fetch.mock.calls.filter(([, o]) => o && o.method === 'PATCH').length).toBe(0);

    // Valid values submit cleanly
    await act(async () => {
      setNativeValue(womenInput, '60');
      setNativeValue(damageInput, '3 bridges damaged');
      setNativeValue(locationInput, 'Khami Bridge North');
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const patchCall = global.fetch.mock.calls.find(([, o]) => o && o.method === 'PATCH');
    expect(patchCall).toBeDefined();
    expect(patchCall[1].headers['x-role']).toBe('eoc');
    const sentBody = JSON.parse(patchCall[1].body);
    expect(sentBody.affected_women).toBe(60);
    expect(sentBody.estimated_damage).toBe('3 bridges damaged');
    expect(sentBody.location_name).toBe('Khami Bridge North');
    expect(sentBody.affected_children).toBe(48);
  });

  test('posts a field note via the inline composer and refreshes activity list', async () => {
    let currentIncident = {
      ...SAMPLE_INCIDENT,
      activity: [...SAMPLE_INCIDENT.activity],
    };

    global.fetch = jest.fn((url, options = {}) => {
      if (url.startsWith('/api/incidents/42?role=eoc')) {
        return createJsonResponse(currentIncident);
      }
      if (url === '/api/incidents/42/notes' && options.method === 'POST') {
        const body = JSON.parse(options.body);
        const createdNote = {
          id: 99,
          incident_id: 42,
          action: 'NOTE',
          details: `[${body.author}] ${body.note}`,
          created_at: '2026-12-28T14:25:00.000Z',
        };
        currentIncident = {
          ...currentIncident,
          activity: [createdNote, ...currentIncident.activity],
        };
        return createJsonResponse(createdNote, true, 201);
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    await renderDetail('eoc');

    const authorInput = container.querySelector('#note-author');
    const noteInput = container.querySelector('#note-body');
    const noteForm = container.querySelector('form.note-composer');

    await act(async () => {
      setNativeValue(authorInput, 'T. Moyo - EOC Desk');
      setNativeValue(noteInput, 'Confirmed water level receding with ward coordinator.');
    });

    await act(async () => {
      noteForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const postCall = global.fetch.mock.calls.find(([u, o]) => u === '/api/incidents/42/notes' && o.method === 'POST');
    expect(postCall).toBeDefined();
    expect(postCall[1].headers['x-role']).toBe('eoc');
    expect(container.textContent).toContain('Confirmed water level receding with ward coordinator.');
    expect(container.textContent).toContain('T. Moyo - EOC Desk');
    expect(container.querySelector('.activity-item-note')).not.toBeNull();
  });

  test('hides Edit, Delete, status pipeline, dispatch form, and note composer in public mode', async () => {
    const redactedIncident = {
      ...SAMPLE_INCIDENT,
      reported_by: 'Redacted (Do No Harm)',
      reporter_contact: null,
      reporter_email: null,
      privacy_redacted: true,
    };
    global.fetch = jest.fn(() => createJsonResponse(redactedIncident));

    await renderDetail('public');

    const buttonTexts = Array.from(container.querySelectorAll('button')).map((b) => b.textContent.trim());
    expect(buttonTexts.some((t) => t.includes('Edit'))).toBe(false);
    expect(buttonTexts.some((t) => t.includes('Delete'))).toBe(false);
    expect(container.querySelector('.workflow-bar')).toBeNull();
    expect(container.querySelector('form.dispatch-form')).toBeNull();
    expect(container.querySelector('form.note-composer')).toBeNull();
    expect(container.textContent).toContain('Redacted (Do No Harm)');
  });
});
