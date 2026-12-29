import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ReportIncident from './ReportIncident';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('./Map', () => function MockMap() {
  return <div data-testid="mock-map" />;
});

jest.mock('../utils/analytics', () => ({
  trackOutcome: jest.fn(),
}));

const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

function setInputValue(input, value) {
  const prototype =
    input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : input.tagName === 'SELECT'
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  descriptor.set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('ReportIncident HTTP error handling and offline queue controls', () => {
  let container;
  let root;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn();
    Object.defineProperty(window.navigator, 'onLine', {
      value: true,
      configurable: true,
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    jest.resetAllMocks();
  });

  async function renderReportIncident(props = {}) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/report']}>
          <Routes>
            <Route path="/report" element={<ReportIncident {...props} />} />
            <Route path="/incidents" element={<div data-testid="incidents-page">Incidents Page</div>} />
          </Routes>
        </MemoryRouter>
      );
    });
  }

  async function fillRequiredFields() {
    const titleInput = container.querySelector('input[name="title"]');
    const locationInput = container.querySelector('input[name="location_name"]');
    const latitudeInput = container.querySelector('input[name="latitude"]');
    const longitudeInput = container.querySelector('input[name="longitude"]');
    const reporterInput = container.querySelector('input[name="reported_by"]');
    const emailInput = container.querySelector('input[name="reporter_email"]');

    await act(async () => {
      setInputValue(titleInput, 'Flash flood near Tsholotsho bridge');
      setInputValue(locationInput, 'Tsholotsho, Matabeleland North');
      setInputValue(latitudeInput, '-19.77');
      setInputValue(longitudeInput, '27.75');
      setInputValue(reporterInput, 'Sipho Ndlovu');
      setInputValue(emailInput, 'sipho@example.org');
    });
  }

  test('HTTP 400 validation error displays inline alert above Submit Report, preserves form inputs, and does not queue offline', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        errors: [
          { msg: 'Location Name is required', path: 'location_name' },
          { msg: 'Invalid value', path: 'reporter_email' },
        ],
      }),
    });

    await renderReportIncident();
    await fillRequiredFields();

    const form = container.querySelector('form.report-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Location Name is required');
    expect(alert.textContent).toContain('Email is invalid');
    expect(alert.textContent).toContain('not queued offline');

    // Alert is positioned directly above .form-actions inside the form
    const formActions = container.querySelector('.form-actions');
    expect(alert.nextElementSibling).toBe(formActions);

    // Form inputs are preserved
    expect(container.querySelector('input[name="title"]').value).toBe('Flash flood near Tsholotsho bridge');
    expect(container.querySelector('input[name="reported_by"]').value).toBe('Sipho Ndlovu');

    // Never queued in localStorage
    expect(localStorage.getItem(QUEUE_KEY)).toBeNull();
    expect(container.querySelector('.offline-queue-banner')).toBeNull();
  });

  test('HTTP 500 server error displays Retry Submit and Save Offline Instead actions', async () => {
    global.fetch
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Database write failed' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({ id: 42 }),
      });

    const onIncidentCreated = jest.fn();
    await renderReportIncident({ onIncidentCreated });
    await fillRequiredFields();

    const form = container.querySelector('form.report-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Database write failed');
    expect(localStorage.getItem(QUEUE_KEY)).toBeNull();

    const retryBtn = container.querySelector('.btn-alert-retry');
    const saveOfflineBtn = container.querySelector('.btn-alert-offline');
    expect(retryBtn).not.toBeNull();
    expect(saveOfflineBtn).not.toBeNull();

    // Retry Submit succeeds on second attempt
    await act(async () => {
      retryBtn.click();
    });

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(onIncidentCreated).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="incidents-page"]')).not.toBeNull();
  });

  test('HTTP 500 Save Offline Instead queues the report and warns if photo was attached', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Service temporarily unavailable' }),
    });

    await renderReportIncident();
    await fillRequiredFields();

    const fileInput = container.querySelector('input[type="file"]');
    const photo = new File(['image-bytes'], 'flood.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { value: [photo] });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const form = container.querySelector('form.report-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const saveOfflineBtn = container.querySelector('.btn-alert-offline');
    await act(async () => {
      saveOfflineBtn.click();
    });

    const stored = JSON.parse(localStorage.getItem(QUEUE_KEY));
    expect(stored).toHaveLength(1);
    expect(stored[0]._had_photo).toBe(true);

    const alert = container.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('Photo not saved offline');
    expect(container.querySelector('.offline-queue-banner').textContent).toContain('Saved offline without photo');
  });

  test('Offline submission with a photo warns inline above Submit Report instead of parseNotice', async () => {
    await renderReportIncident();
    await fillRequiredFields();

    // Enable Simulate Offline
    const simCheckbox = container.querySelector('.offline-sim-toggle input[type="checkbox"]');
    await act(async () => {
      simCheckbox.click();
    });

    // Attach a photo
    const fileInput = container.querySelector('input[type="file"]');
    const photo = new File(['photo-data'], 'bridge.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [photo] });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const form = container.querySelector('form.report-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toContain('Saved to Offline Queue');
    expect(alert.textContent).toContain('Photo not saved offline');
    expect(container.querySelector('.parse-notice')).toBeNull();
  });

  test('Sync Queue Now records HTTP 400 _last_error in banner, and Load to Edit / Remove controls work', async () => {
    localStorage.setItem(
      QUEUE_KEY,
      JSON.stringify([
        {
          _local_id: 'queued_1',
          title: 'Flash flood near Tsholotsho bridge',
          location_name: 'Tsholotsho',
          reported_by: 'Thandi',
          reporter_email: 'invalid-email',
          category: 'flood',
          severity: 'high',
          latitude: -19.77,
          longitude: 27.75,
          source_channel: 'offline_sync',
        },
      ])
    );

    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({
        errors: [{ msg: 'Email format is invalid', path: 'reporter_email' }],
      }),
    });

    await renderReportIncident();

    const syncBtn = container.querySelector('.btn-sync-queue');
    await act(async () => {
      syncBtn.click();
    });

    const errorTag = container.querySelector('.queue-error-tag');
    expect(errorTag).not.toBeNull();
    expect(errorTag.textContent).toContain('Needs fix: Email format is invalid');

    // Firing window online should NOT automatically retry a 4xx item
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Load to Edit populates the form
    const editBtn = container.querySelector('.btn-queue-edit');
    await act(async () => {
      editBtn.click();
    });
    expect(container.querySelector('input[name="title"]').value).toBe('Flash flood near Tsholotsho bridge');
    expect(container.querySelector('input[name="reporter_email"]').value).toBe('invalid-email');
    expect(container.querySelector('select[name="category"]').value).toBe('flood');

    // Remove deletes the item from localStorage and hides the banner
    const removeBtn = container.querySelector('.btn-queue-remove');
    await act(async () => {
      removeBtn.click();
    });

    expect(JSON.parse(localStorage.getItem(QUEUE_KEY))).toEqual([]);
    expect(container.querySelector('.offline-queue-banner')).toBeNull();
  });
});
