import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import IncidentDetail from './IncidentDetail';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="mock-map-container">{children}</div>,
  TileLayer: () => null,
  Marker: () => null,
  Circle: () => null,
}));

const BASE_INCIDENT = {
  id: 7,
  title: 'Collapsed bridge at Khami',
  description: 'Bridge deck washed away',
  category: 'flood',
  severity: 'high',
  status: 'reported',
  latitude: -20.15,
  longitude: 28.58,
  location_name: 'Khami, Bulawayo',
  reported_by: 'Nomsa Dube',
  reporter_type: 'individual',
  reporter_organization: null,
  reporter_contact: '+263771234567',
  reporter_email: 'nomsa@example.org',
  affected_people: 24,
  estimated_damage: 'Severe',
  photo_url: '/uploads/existing-photo.jpg',
  responses: [],
  activity: [],
};

describe('IncidentDetail multipart photo editing', () => {
  let container;
  let root;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn();
    URL.createObjectURL = jest.fn(() => 'blob:http://localhost/preview-photo');
    URL.revokeObjectURL = jest.fn();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    jest.resetAllMocks();
  });

  async function renderIncidentDetail(incident = BASE_INCIDENT) {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => incident,
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[`/incidents/${incident.id}`]}>
          <Routes>
            <Route path="/incidents/:id" element={<IncidentDetail />} />
          </Routes>
        </MemoryRouter>
      );
    });
  }

  test('replaces an existing photo in edit mode and submits multipart FormData to PATCH /api/incidents/:id', async () => {
    await renderIncidentDetail();

    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit')
    );
    await act(async () => {
      editBtn.click();
    });

    // Shows existing photo preview card
    const existingPreview = container.querySelector('[data-testid="existing-photo-preview"]');
    expect(existingPreview).not.toBeNull();
    expect(existingPreview.querySelector('img').getAttribute('src')).toBe('/uploads/existing-photo.jpg');

    // Select a new photo
    const fileInput = container.querySelector('#edit-incident-photo-input');
    const newPhoto = new File(['new-jpeg-bytes'], 'updated_bridge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { value: [newPhoto], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const newPreview = container.querySelector('[data-testid="edit-photo-preview"]');
    expect(newPreview).not.toBeNull();
    expect(newPreview.textContent).toContain('updated_bridge.jpg');
    expect(URL.createObjectURL).toHaveBeenCalledWith(newPhoto);

    const updatedIncident = {
      ...BASE_INCIDENT,
      photo_url: '/uploads/updated-bridge.jpg',
    };
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => updatedIncident,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => updatedIncident,
      });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Save Changes')
    );
    await act(async () => {
      saveBtn.click();
    });

    const patchCall = global.fetch.mock.calls.find(([, opts]) => opts && opts.method === 'PATCH');
    expect(patchCall).toBeDefined();
    expect(patchCall[0]).toBe('/api/incidents/7');
    expect(patchCall[1].body).toBeInstanceOf(FormData);
    expect(patchCall[1].body.get('photo')).toBe(newPhoto);
    expect(patchCall[1].body.get('title')).toBe('Collapsed bridge at Khami');
    expect(patchCall[1].body.get('reporter_organization')).toBeNull();

    // Updated photo renders immediately in detail view
    const renderedImg = container.querySelector('.photo-section img');
    expect(renderedImg).not.toBeNull();
    expect(renderedImg.getAttribute('src')).toBe('/uploads/updated-bridge.jpg');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/preview-photo');
  });

  test('removes an existing photo in edit mode by sending remove_photo=true', async () => {
    await renderIncidentDetail();

    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit')
    );
    await act(async () => {
      editBtn.click();
    });

    const removeBtn = container.querySelector('.btn-photo-remove');
    await act(async () => {
      removeBtn.click();
    });

    expect(container.textContent).toContain('Current photo will be removed when you save.');

    const updatedIncident = { ...BASE_INCIDENT, photo_url: null };
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => updatedIncident,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => updatedIncident,
      });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Save Changes')
    );
    await act(async () => {
      saveBtn.click();
    });

    const patchCall = global.fetch.mock.calls.find(([, opts]) => opts && opts.method === 'PATCH');
    expect(patchCall).toBeDefined();
    expect(patchCall[1].body).toBeInstanceOf(FormData);
    expect(patchCall[1].body.get('remove_photo')).toBe('true');
    expect(patchCall[1].body.get('photo')).toBeNull();
  });

  test('rejects invalid file type in edit mode with inline validation error', async () => {
    await renderIncidentDetail({ ...BASE_INCIDENT, photo_url: null });

    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Edit')
    );
    await act(async () => {
      editBtn.click();
    });

    const fileInput = container.querySelector('#edit-incident-photo-input');
    const badFile = new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' });
    Object.defineProperty(fileInput, 'files', { value: [badFile], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const errEl = container.querySelector('.edit-photo-error');
    expect(errEl).not.toBeNull();
    expect(errEl.textContent).toContain('JPEG, PNG, or WebP');
    expect(container.querySelector('[data-testid="edit-photo-preview"]')).toBeNull();
  });
});
