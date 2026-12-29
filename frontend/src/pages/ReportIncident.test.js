import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ReportIncident from './ReportIncident';
import * as geocoding from '../utils/geocoding';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let mockMapClickHandler = null;
let lastMapContainerProps = null;

jest.mock('leaflet', () => ({
  Icon: {
    Default: {
      prototype: { _getIconUrl: jest.fn() },
      mergeOptions: jest.fn(),
    },
  },
}));

jest.mock('react-leaflet', () => ({
  MapContainer: ({ children, ...props }) => {
    lastMapContainerProps = props;
    return (
      <div data-testid="mock-map-container" data-center={JSON.stringify(props.center)}>
        {children}
      </div>
    );
  },
  TileLayer: () => <div data-testid="mock-tile-layer" />,
  Marker: ({ position, children }) => (
    <div data-testid="mock-marker" data-position={JSON.stringify(position)}>
      {children}
    </div>
  ),
  Popup: ({ children }) => <div data-testid="mock-popup">{children}</div>,
  useMapEvents: (handlers) => {
    mockMapClickHandler = handlers.click;
    return null;
  },
}));

jest.mock('../utils/analytics', () => ({
  trackOutcome: jest.fn(),
}));

const QUEUE_KEY = 'crisis_mapping_offline_queue_v1';

const setInputValue = (input, value) => {
  const prototype =
    input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : input.tagName === 'SELECT'
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
  nativeSetter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('ReportIncident location capture', () => {
  let container;
  let root;
  const originalFetch = global.fetch;
  const originalGeolocation = navigator.geolocation;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockMapClickHandler = null;
    lastMapContainerProps = null;
    localStorage.clear();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 1 }),
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: originalGeolocation,
    });
    jest.restoreAllMocks();
  });

  const renderForm = (props = {}) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <ReportIncident {...props} />
        </MemoryRouter>
      );
    });
  };

  test('initializes latitude, longitude, and affected_people to empty strings and preserves empty state when cleared', () => {
    renderForm();

    const latInput = container.querySelector('input[name="latitude"]');
    const lngInput = container.querySelector('input[name="longitude"]');
    const affectedInput = container.querySelector('input[name="affected_people"]');

    expect(latInput.value).toBe('');
    expect(lngInput.value).toBe('');
    expect(affectedInput.value).toBe('');
    expect(latInput.getAttribute('min')).toBe('-90');
    expect(latInput.getAttribute('max')).toBe('90');
    expect(lngInput.getAttribute('min')).toBe('-180');
    expect(lngInput.getAttribute('max')).toBe('180');

    act(() => {
      setInputValue(affectedInput, '42');
    });
    expect(affectedInput.value).toBe('42');

    act(() => {
      setInputValue(affectedInput, '');
    });
    expect(affectedInput.value).toBe('');
    expect(affectedInput.value).not.toBe('NaN');
  });

  test('blocks submission when coordinates are empty and allows valid 0 coordinates while defaulting empty affected_people to 0', async () => {
    renderForm();

    const form = container.querySelector('form.report-form');
    const titleInput = container.querySelector('input[name="title"]');
    const locationNameInput = container.querySelector('input[name="location_name"]');
    const reportedByInput = container.querySelector('input[name="reported_by"]');
    const latInput = container.querySelector('input[name="latitude"]');
    const lngInput = container.querySelector('input[name="longitude"]');

    act(() => {
      setInputValue(titleInput, 'Bridge washed out');
      setInputValue(locationNameInput, 'Equator Crossing');
      setInputValue(reportedByInput, 'Jane Doe');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(global.fetch).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/valid coordinates/i);

    act(() => {
      setInputValue(latInput, '0');
      setInputValue(lngInput, '0');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('/api/incidents');
    expect(options.method).toBe('POST');
    expect(options.body.get('latitude')).toBe('0');
    expect(options.body.get('longitude')).toBe('0');
    expect(options.body.get('affected_people')).toBe('0');
  });

  test('shows inline geolocation error notices for denied permission and unsupported browsers', () => {
    const getCurrentPosition = jest.fn((_success, errorCb, options) => {
      expect(options).toEqual(expect.objectContaining({ timeout: 10000 }));
      errorCb({ code: 1, message: 'User denied Geolocation' });
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    renderForm();

    const getLocationBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Get Current Location')
    );

    act(() => {
      getLocationBtn.click();
    });

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/permission denied/i);

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });

    act(() => {
      getLocationBtn.click();
    });

    expect(container.querySelector('[role="alert"]').textContent).toMatch(/not supported/i);
  });

  test('mounts lightweight LocationPickerMap without /api/incidents calls, handles geocoding fallback, and ignores stale rapid clicks', async () => {
    let resolveFirst;
    let rejectSecond;
    const firstPromise = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const secondPromise = new Promise((_resolve, reject) => {
      rejectSecond = reject;
    });

    const reverseSpy = jest
      .spyOn(geocoding, 'reverseGeocode')
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    renderForm();

    const selectMapBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Select on Map')
    );

    act(() => {
      selectMapBtn.click();
    });

    expect(container.querySelector('[data-testid="mock-map-container"]')).not.toBeNull();
    expect(lastMapContainerProps.center).toEqual([-20.1434, 28.5873]);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Heatmap');
    expect(container.textContent).not.toContain('Tactical Crisis Map');

    // Rapid click #1 followed immediately by click #2 before #1 resolves
    act(() => {
      mockMapClickHandler({ latlng: { lat: -20.1111, lng: 28.2222 } });
    });

    expect(container.querySelector('[role="status"]').textContent).toMatch(/Looking up address/i);

    act(() => {
      mockMapClickHandler({ latlng: { lat: -19.5, lng: 29.25 } });
    });

    // Reject second (latest) request -> should apply fallback for click #2
    await act(async () => {
      rejectSecond(new Error('Network error'));
      await Promise.resolve();
    });

    const locationNameInput = container.querySelector('input[name="location_name"]');
    expect(locationNameInput.value).toBe('Lat: -19.5000, Lng: 29.2500');
    expect(container.querySelector('[role="status"]').textContent).toMatch(/using coordinates instead/i);

    // Now resolve the stale first request -> must NOT overwrite click #2's location_name
    await act(async () => {
      resolveFirst({
        display_name: 'Old Location',
        city: 'Old City',
        state: '',
        country: 'Zimbabwe',
      });
      await Promise.resolve();
    });

    expect(reverseSpy).toHaveBeenCalledTimes(2);
    expect(locationNameInput.value).toBe('Lat: -19.5000, Lng: 29.2500');
    expect(global.fetch).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  test('applies coordinate fallback when reverseGeocode returns null and shows timeout notice on geolocation timeout', async () => {
    jest.spyOn(geocoding, 'reverseGeocode').mockResolvedValue(null);

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: jest.fn((_success, errorCb) => {
          errorCb({ code: 3, message: 'Timeout expired' });
        }),
      },
    });

    renderForm();

    const getLocationBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Get Current Location')
    );
    act(() => {
      getLocationBtn.click();
    });
    expect(container.querySelector('[role="alert"]').textContent).toMatch(/timed out/i);

    const selectMapBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Select on Map')
    );
    act(() => {
      selectMapBtn.click();
    });

    await act(async () => {
      mockMapClickHandler({ latlng: { lat: 0, lng: 0 } });
      await Promise.resolve();
    });

    const locationNameInput = container.querySelector('input[name="location_name"]');
    expect(locationNameInput.value).toBe('Lat: 0.0000, Lng: 0.0000');
    expect(container.querySelector('input[name="latitude"]').value).toBe('0');
    expect(container.querySelector('input[name="longitude"]').value).toBe('0');
  });
});

describe('ReportIncident HTTP error handling and offline queue controls', () => {
  let container;
  let root;
  const originalFetch = global.fetch;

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
    global.fetch = originalFetch;
    jest.restoreAllMocks();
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
    const latInput = container.querySelector('input[name="latitude"]');
    const lngInput = container.querySelector('input[name="longitude"]');
    const reporterInput = container.querySelector('input[name="reported_by"]');
    const emailInput = container.querySelector('input[name="reporter_email"]');

    await act(async () => {
      setInputValue(titleInput, 'Flash flood near Tsholotsho bridge');
      setInputValue(locationInput, 'Tsholotsho, Matabeleland North');
      setInputValue(latInput, '-19.77');
      setInputValue(lngInput, '27.75');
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
