import React, { useState, useMemo, useRef } from 'react';
import { FiMapPin, FiSearch, FiCrosshair, FiMap } from 'react-icons/fi';
import Map from '../pages/Map';
import { forwardGeocode, reverseGeocode, formatAddress } from '../utils/geocoding';
import './LocationPicker.css';

export function formatCoordinatesFallback(lat, lng) {
  return `Lat: ${Number(lat).toFixed(4)}, Lng: ${Number(lng).toFixed(4)}`;
}

export function validateLocationFields({ latitude, longitude, location_name }) {
  const hasLat = latitude !== '' && latitude !== null && latitude !== undefined;
  const hasLng = longitude !== '' && longitude !== null && longitude !== undefined;

  if (!hasLat || !hasLng) {
    return {
      valid: false,
      error: 'Please provide valid latitude and longitude coordinates (via search, GPS, map pin, or manual entry).',
    };
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return {
      valid: false,
      error: 'Latitude must be a valid number between -90 and 90.',
    };
  }

  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return {
      valid: false,
      error: 'Longitude must be a valid number between -180 and 180.',
    };
  }

  if (!String(location_name || '').trim()) {
    return {
      valid: false,
      error: 'Location name is required.',
    };
  }

  return { valid: true, error: null };
}

function getGeolocationErrorMessage(error) {
  if (!error) {
    return 'Unable to retrieve your current location. Please search or pin a location on the map.';
  }
  switch (error.code) {
    case 1: // PERMISSION_DENIED
      return 'Location access was denied. Enable browser location permissions or search/pin your location manually.';
    case 2: // POSITION_UNAVAILABLE
      return 'Your current location is unavailable. Please search by place name or pick a pin on the map.';
    case 3: // TIMEOUT
      return 'Location request timed out. Please try again or pick a location on the map.';
    default:
      return error.message || 'Unable to retrieve your current location. Please search or pin a location on the map.';
  }
}

function LocationPicker({
  latitude = '',
  longitude = '',
  locationName = '',
  onChange,
  required = true,
  error = '',
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const reverseGeocodeSeqRef = useRef(0);

  const selectedPosition = useMemo(() => {
    const hasLat = latitude !== '' && latitude !== null && latitude !== undefined;
    const hasLng = longitude !== '' && longitude !== null && longitude !== undefined;
    if (!hasLat || !hasLng) return null;

    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

    return { lat, lng };
  }, [latitude, longitude]);

  const emitChange = (updates) => {
    if (onChange) {
      onChange(updates);
    }
  };

  const resolveLocationName = async (lat, lng) => {
    const seq = ++reverseGeocodeSeqRef.current;
    const fallback = formatCoordinatesFallback(lat, lng);

    try {
      const geocodeResult = await reverseGeocode(lat, lng);
      if (seq !== reverseGeocodeSeqRef.current) return;

      const formatted = formatAddress(geocodeResult);
      emitChange({
        location_name: formatted || fallback,
      });
    } catch (err) {
      console.error('Error during reverse geocoding:', err);
      if (seq !== reverseGeocodeSeqRef.current) return;

      emitChange({
        location_name: fallback,
      });
    }
  };

  const handleAddressSearch = async () => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setStatusMessage({
        type: 'warning',
        text: 'Enter an address, suburb, or landmark to search.',
      });
      return;
    }

    setSearching(true);
    setStatusMessage(null);

    try {
      const result = await forwardGeocode(trimmed);
      if (result && Number.isFinite(result.latitude) && Number.isFinite(result.longitude)) {
        // Invalidate any in-flight reverse geocode so it does not overwrite this search result.
        reverseGeocodeSeqRef.current += 1;
        emitChange({
          latitude: result.latitude,
          longitude: result.longitude,
          location_name: result.display_name || trimmed,
        });
        setStatusMessage({
          type: 'success',
          text: `Location found: ${result.display_name || trimmed}`,
        });
      } else {
        setStatusMessage({
          type: 'warning',
          text: `No matching location found for "${trimmed}". Try a nearby landmark or place a pin on the map.`,
        });
      }
    } catch (err) {
      console.error('Address search error:', err);
      setStatusMessage({
        type: 'error',
        text: 'Address search failed. Please try again or pick a location on the map.',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddressSearch();
    }
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
      setStatusMessage({
        type: 'error',
        text: 'Geolocation is not supported by your browser. Please search by address or select on the map.',
      });
      return;
    }

    setLocating(true);
    setStatusMessage(null);

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        emitChange({
          latitude: lat,
          longitude: lng,
        });
        setLocating(false);
        setStatusMessage({
          type: 'success',
          text: `GPS location captured (${lat.toFixed(5)}, ${lng.toFixed(5)}).`,
        });
        await resolveLocationName(lat, lng);
      },
      (geoError) => {
        setLocating(false);
        setStatusMessage({
          type: 'error',
          text: getGeolocationErrorMessage(geoError),
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleMapLocationSelect = async (latlng) => {
    setStatusMessage(null);
    emitChange({
      latitude: latlng.lat,
      longitude: latlng.lng,
    });
    await resolveLocationName(latlng.lat, latlng.lng);
  };

  const handleCoordinateInput = (field, rawValue) => {
    setStatusMessage(null);
    emitChange({ [field]: rawValue });
  };

  return (
    <div className="location-picker">
      <h3>
        <FiMapPin /> Incident Location
      </h3>

      <div className="location-search-row">
        <label htmlFor="location-search-input" className="sr-only">
          Search Address or Place
        </label>
        <input
          id="location-search-input"
          type="text"
          className="location-search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={handleSearchKeyDown}
          placeholder="Search address, suburb, or landmark (e.g., Cowdray Park, Bulawayo)"
          aria-label="Search address or place"
        />
        <button
          type="button"
          className="btn-location-search"
          onClick={handleAddressSearch}
          disabled={searching}
        >
          <FiSearch /> {searching ? 'Searching...' : 'Search'}
        </button>
      </div>

      <div className="location-actions-row">
        <button
          type="button"
          className="btn-secondary location-action-btn"
          onClick={handleGetLocation}
          disabled={locating}
        >
          <FiCrosshair /> {locating ? 'Locating...' : 'Use Current GPS Location'}
        </button>
        <button
          type="button"
          className="btn-secondary location-action-btn"
          onClick={() => setShowMap((prev) => !prev)}
        >
          <FiMap /> {showMap ? 'Hide Map' : 'Select on Map'}
        </button>
      </div>

      {statusMessage && (
        <div
          className={`location-status location-status-${statusMessage.type}`}
          role={statusMessage.type === 'error' ? 'alert' : 'status'}
        >
          {statusMessage.text}
        </div>
      )}

      {error && (
        <div className="location-status location-status-error" role="alert">
          {error}
        </div>
      )}

      {showMap && (
        <div className="map-selector">
          <Map
            incidents={[]}
            onLocationSelect={handleMapLocationSelect}
            showLocationSelector={true}
            selectedPosition={selectedPosition}
          />
          <div className="map-instructions">
            Click anywhere on the map to place or adjust the pin. Click &ldquo;Hide Map&rdquo; when finished.
          </div>
        </div>
      )}

      <div className="form-group location-name-group">
        <label htmlFor="location-name-input">
          Location Name {required ? '*' : ''}
        </label>
        <input
          id="location-name-input"
          type="text"
          name="location_name"
          value={locationName}
          onChange={(e) => emitChange({ location_name: e.target.value })}
          placeholder="e.g., Cowdray Park, Bulawayo"
          required={required}
        />
      </div>

      <div className="form-row location-coords-row">
        <div className="form-group">
          <label htmlFor="location-latitude-input">
            Latitude {required ? '*' : ''}
          </label>
          <input
            id="location-latitude-input"
            type="number"
            name="latitude"
            min="-90"
            max="90"
            step="any"
            value={latitude}
            onChange={(e) => handleCoordinateInput('latitude', e.target.value)}
            placeholder="e.g., -20.1500"
            required={required}
          />
        </div>
        <div className="form-group">
          <label htmlFor="location-longitude-input">
            Longitude {required ? '*' : ''}
          </label>
          <input
            id="location-longitude-input"
            type="number"
            name="longitude"
            min="-180"
            max="180"
            step="any"
            value={longitude}
            onChange={(e) => handleCoordinateInput('longitude', e.target.value)}
            placeholder="e.g., 28.5833"
            required={required}
          />
        </div>
      </div>
    </div>
  );
}

export default LocationPicker;
