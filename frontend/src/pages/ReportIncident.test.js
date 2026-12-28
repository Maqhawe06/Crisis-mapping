import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import ReportIncident from './ReportIncident';
import * as geocoding from '../utils/geocoding';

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

const setInputValue = (input, value) => {
  const prototype =
    input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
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
