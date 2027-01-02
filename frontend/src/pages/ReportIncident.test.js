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
    const reporterInput = container.querySelector('input[name="reported_by"]');
    const emailInput = container.querySelector('input[name="reporter_email"]');

    await act(async () => {
      setInputValue(titleInput, 'Flash flood near Tsholotsho bridge');
      setInputValue(locationInput, 'Tsholotsho, Matabeleland North');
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

  test('validates photo file type and size inline, renders thumbnail preview, and revokes object URL on remove', async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:http://localhost/report-preview');
    URL.revokeObjectURL = jest.fn();

    try {
      await renderReportIncident();

      const fileInput = container.querySelector('#incident-photo-input');

      // Invalid MIME type
      const badFile = new File(['not-an-image'], 'notes.txt', { type: 'text/plain' });
      Object.defineProperty(fileInput, 'files', { value: [badFile], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(container.querySelector('.photo-error-text').textContent).toContain('JPEG, PNG, or WebP');
      expect(container.querySelector('[data-testid="report-photo-preview"]')).toBeNull();

      // Valid JPEG
      const validPhoto = new File(['jpeg-bytes'], 'culvert_flood.jpg', { type: 'image/jpeg' });
      Object.defineProperty(fileInput, 'files', { value: [validPhoto], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });

      const preview = container.querySelector('[data-testid="report-photo-preview"]');
      expect(preview).not.toBeNull();
      expect(preview.textContent).toContain('culvert_flood.jpg');
      expect(preview.textContent).toContain('JPEG');
      expect(preview.querySelector('img').getAttribute('src')).toBe('blob:http://localhost/report-preview');
      expect(container.querySelector('.photo-error-text')).toBeNull();

      // Remove clears preview and revokes object URL
      const removeBtn = container.querySelector('.btn-photo-remove');
      await act(async () => {
        removeBtn.click();
      });

      expect(container.querySelector('[data-testid="report-photo-preview"]')).toBeNull();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/report-preview');
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  test('offline submission with IndexedDB persists photo badge in banner and restores preview on Load to Edit', async () => {
    const storeData = new Map();
    const makeRequest = (executor) => {
      const req = {};
      Promise.resolve().then(() => executor(req));
      return req;
    };
    const mockIdb = {
      open: jest.fn(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: jest.fn(),
          close: jest.fn(),
          transaction: () => {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: () => ({
                put: (record) =>
                  makeRequest((req) => {
                    storeData.set(record.localId, record);
                    if (req.onsuccess) req.onsuccess();
                    if (tx.oncomplete) tx.oncomplete();
                  }),
                get: (key) =>
                  makeRequest((req) => {
                    req.result = storeData.get(key) || undefined;
                    if (req.onsuccess) req.onsuccess();
                    if (tx.oncomplete) tx.oncomplete();
                  }),
                delete: (key) =>
                  makeRequest((req) => {
                    storeData.delete(key);
                    if (req.onsuccess) req.onsuccess();
                    if (tx.oncomplete) tx.oncomplete();
                  }),
              }),
            };
            return tx;
          },
        };
        return makeRequest((req) => {
          req.result = db;
          if (req.onupgradeneeded) req.onupgradeneeded();
          if (req.onsuccess) req.onsuccess();
        });
      }),
    };

    const originalIdb = window.indexedDB;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(window, 'indexedDB', { value: mockIdb, configurable: true });
    URL.createObjectURL = jest.fn(() => 'blob:http://localhost/restored-photo');
    URL.revokeObjectURL = jest.fn();

    try {
      await renderReportIncident();
      await fillRequiredFields();

      // Enable Simulate Offline
      const simCheckbox = container.querySelector('.offline-sim-toggle input[type="checkbox"]');
      await act(async () => {
        simCheckbox.click();
      });

      // Attach valid photo
      const fileInput = container.querySelector('#incident-photo-input');
      const photo = new File(['photo-bytes-1234'], 'tsholotsho_bridge.png', { type: 'image/png' });
      Object.defineProperty(fileInput, 'files', { value: [photo], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });

      // Submit offline
      const form = container.querySelector('form.report-form');
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      // Banner displays photo saved badge and no warning in submit alert
      const badge = container.querySelector('.queue-photo-badge');
      expect(badge).not.toBeNull();
      expect(badge.textContent).toContain('Photo saved offline');
      expect(container.querySelector('.submit-alert-photo-warning')).toBeNull();

      // Remove current form photo, then click Load to Edit and verify photo preview is restored
      await act(async () => {
        container.querySelector('.btn-photo-remove').click();
      });
      expect(container.querySelector('[data-testid="report-photo-preview"]')).toBeNull();

      const loadEditBtn = container.querySelector('.btn-queue-edit');
      await act(async () => {
        loadEditBtn.click();
      });

      const restoredPreview = container.querySelector('[data-testid="report-photo-preview"]');
      expect(restoredPreview).not.toBeNull();
      expect(restoredPreview.textContent).toContain('tsholotsho_bridge.png');
    } finally {
      Object.defineProperty(window, 'indexedDB', { value: originalIdb, configurable: true });
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });
});
