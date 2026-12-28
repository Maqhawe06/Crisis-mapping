import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import LocationPicker, { validateLocationFields } from './LocationPicker';
import { forwardGeocode, reverseGeocode } from '../utils/geocoding';

jest.mock('../utils/geocoding', () => {
  const actual = jest.requireActual('../utils/geocoding');
  return {
    ...actual,
    forwardGeocode: jest.fn(),
    reverseGeocode: jest.fn(),
  };
});

jest.mock('../pages/Map', () => {
  return function MockMap({ onLocationSelect, showLocationSelector, selectedPosition }) {
    return (
      <div
        data-testid="mock-map"
        data-selector={String(Boolean(showLocationSelector))}
        data-selected-lat={selectedPosition ? String(selectedPosition.lat) : ''}
        data-selected-lng={selectedPosition ? String(selectedPosition.lng) : ''}
      >
        <button
          type="button"
          data-testid="map-click-1"
          onClick={() => onLocationSelect({ lat: -20.1512, lng: 28.5831 })}
        >
          Click Pin 1
        </button>
        <button
          type="button"
          data-testid="map-click-2"
          onClick={() => onLocationSelect({ lat: -20.1625, lng: 28.5914 })}
        >
          Click Pin 2
        </button>
      </div>
    );
  };
});

function ControlledLocationPicker({ initial = {}, error = '' }) {
  const [state, setState] = useState({
    latitude: '',
    longitude: '',
    location_name: '',
    ...initial,
  });

  return (
    <LocationPicker
      latitude={state.latitude}
      longitude={state.longitude}
      locationName={state.location_name}
      onChange={(updates) => setState((prev) => ({ ...prev, ...updates }))}
      error={error}
    />
  );
}

function setNativeInputValue(input, value) {
  const valueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  ).set;
  valueSetter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('LocationPicker', () => {
  let container;
  let root;
  const originalGeolocation = navigator.geolocation;

  beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: originalGeolocation,
    });
  });

  test('populates latitude, longitude, and location_name on successful address search', async () => {
    forwardGeocode.mockResolvedValue({
      latitude: -20.0885,
      longitude: 28.5162,
      display_name: 'Cowdray Park, Bulawayo, Zimbabwe',
    });

    await act(async () => {
      root.render(<ControlledLocationPicker />);
    });

    const searchInput = container.querySelector('#location-search-input');
    const searchButton = container.querySelector('.btn-location-search');

    await act(async () => {
      setNativeInputValue(searchInput, 'Cowdray Park, Bulawayo');
    });

    await act(async () => {
      searchButton.click();
    });

    expect(forwardGeocode).toHaveBeenCalledWith('Cowdray Park, Bulawayo');
    expect(container.querySelector('#location-latitude-input').value).toBe('-20.0885');
    expect(container.querySelector('#location-longitude-input').value).toBe('28.5162');
    expect(container.querySelector('#location-name-input').value).toBe('Cowdray Park, Bulawayo, Zimbabwe');

    // Open map and verify selectedPosition is passed to Map
    const toggleMapBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Select on Map')
    );
    await act(async () => {
      toggleMapBtn.click();
    });

    const mockMap = container.querySelector('[data-testid="mock-map"]');
    expect(mockMap).not.toBeNull();
    expect(mockMap.getAttribute('data-selected-lat')).toBe('-20.0885');
    expect(mockMap.getAttribute('data-selected-lng')).toBe('28.5162');
  });

  test('shows clear notice when address search returns no match', async () => {
    forwardGeocode.mockResolvedValue(null);

    await act(async () => {
      root.render(
        <ControlledLocationPicker
          initial={{ latitude: -20.15, longitude: 28.58, location_name: 'Existing Place' }}
        />
      );
    });

    const searchInput = container.querySelector('#location-search-input');
    const searchButton = container.querySelector('.btn-location-search');

    await act(async () => {
      setNativeInputValue(searchInput, 'Nonexistent Place XYZ');
    });

    await act(async () => {
      searchButton.click();
    });

    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status.textContent).toMatch(/No matching location found/i);
    // Existing values should remain untouched
    expect(container.querySelector('#location-latitude-input').value).toBe('-20.15');
    expect(container.querySelector('#location-longitude-input').value).toBe('28.58');
    expect(container.querySelector('#location-name-input').value).toBe('Existing Place');
  });

  test('displays inline error when GPS permission is denied', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: jest.fn((success, error) => {
          error({ code: 1, message: 'User denied Geolocation' });
        }),
      },
    });

    await act(async () => {
      root.render(<ControlledLocationPicker />);
    });

    const gpsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Use Current GPS Location')
    );

    await act(async () => {
      gpsBtn.click();
    });

    const alert = container.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert.textContent).toMatch(/Location access was denied/i);
    expect(gpsBtn.disabled).toBe(false);
  });

  test('captures GPS coordinates and falls back to formatted coordinates when reverseGeocode fails', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: jest.fn((success) => {
          success({ coords: { latitude: -20.1434, longitude: 28.5873 } });
        }),
      },
    });
    reverseGeocode.mockResolvedValue(null);

    await act(async () => {
      root.render(<ControlledLocationPicker />);
    });

    const gpsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Use Current GPS Location')
    );

    await act(async () => {
      gpsBtn.click();
    });

    expect(reverseGeocode).toHaveBeenCalledWith(-20.1434, 28.5873);
    expect(container.querySelector('#location-latitude-input').value).toBe('-20.1434');
    expect(container.querySelector('#location-longitude-input').value).toBe('28.5873');
    expect(container.querySelector('#location-name-input').value).toBe('Lat: -20.1434, Lng: 28.5873');
  });

  test('keeps inline map open across repeated pin adjustments until manually hidden', async () => {
    reverseGeocode
      .mockResolvedValueOnce({
        display_name: 'Bulawayo CBD, Zimbabwe',
        city: 'Bulawayo',
        state: 'Bulawayo Province',
        country: 'Zimbabwe',
      })
      .mockResolvedValueOnce({
        display_name: 'Makokoba, Bulawayo, Zimbabwe',
        city: 'Makokoba',
        state: 'Bulawayo Province',
        country: 'Zimbabwe',
      });

    await act(async () => {
      root.render(<ControlledLocationPicker />);
    });

    const toggleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Select on Map')
    );

    await act(async () => {
      toggleBtn.click();
    });

    expect(container.querySelector('[data-testid="mock-map"]')).not.toBeNull();

    // First click on map
    await act(async () => {
      container.querySelector('[data-testid="map-click-1"]').click();
    });

    // Map must stay open!
    expect(container.querySelector('[data-testid="mock-map"]')).not.toBeNull();
    expect(container.querySelector('#location-latitude-input').value).toBe('-20.1512');
    expect(container.querySelector('#location-longitude-input').value).toBe('28.5831');
    expect(container.querySelector('#location-name-input').value).toBe('Bulawayo, Bulawayo Province, Zimbabwe');

    // Second click to refine pin
    await act(async () => {
      container.querySelector('[data-testid="map-click-2"]').click();
    });

    // Map must still stay open and show updated coordinates
    const mockMap = container.querySelector('[data-testid="mock-map"]');
    expect(mockMap).not.toBeNull();
    expect(mockMap.getAttribute('data-selected-lat')).toBe('-20.1625');
    expect(mockMap.getAttribute('data-selected-lng')).toBe('28.5914');
    expect(container.querySelector('#location-name-input').value).toBe('Makokoba, Bulawayo Province, Zimbabwe');

    // Manually close map
    const hideBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent.includes('Hide Map')
    );
    await act(async () => {
      hideBtn.click();
    });
    expect(container.querySelector('[data-testid="mock-map"]')).toBeNull();
  });

  test('validateLocationFields rejects empty, non-numeric, and out-of-range coordinates', () => {
    expect(
      validateLocationFields({ latitude: '', longitude: '', location_name: 'Bulawayo' }).valid
    ).toBe(false);

    expect(
      validateLocationFields({ latitude: -20.15, longitude: '', location_name: 'Bulawayo' }).valid
    ).toBe(false);

    expect(
      validateLocationFields({ latitude: 95, longitude: 28.58, location_name: 'Bulawayo' }).valid
    ).toBe(false);

    expect(
      validateLocationFields({ latitude: -20.15, longitude: 185, location_name: 'Bulawayo' }).valid
    ).toBe(false);

    expect(
      validateLocationFields({ latitude: -20.15, longitude: 28.58, location_name: '   ' }).valid
    ).toBe(false);

    expect(
      validateLocationFields({ latitude: 0, longitude: 0, location_name: 'Null Island' }).valid
    ).toBe(true);

    expect(
      validateLocationFields({ latitude: '-20.15', longitude: '28.5833', location_name: 'Bulawayo' }).valid
    ).toBe(true);
  });
});
