import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import './ReportIncident.css';
import { FiMapPin, FiUser, FiPhone, FiMail, FiMessageSquare, FiWifiOff, FiWifi, FiRefreshCw, FiUsers } from 'react-icons/fi';
import LocationPickerMap from '../components/LocationPickerMap';
import { reverseGeocode, formatAddress } from '../utils/geocoding';
import { getOfflineQueue, enqueueOfflineReport, syncOfflineQueue } from '../utils/offlineQueue';
import { trackOutcome } from '../utils/analytics';

const SAMPLE_WHATSAPP =
  'URGENT: Flash flood near Tsholotsho bridge, 65 families stranded including 48 children, 35 women and 11 elderly. Need rescue boats and blankets immediately.';

const parseCoordinate = (value) => {
  if (value === '' || value === null || value === undefined) {
    return NaN;
  }
  return typeof value === 'number' ? value : parseFloat(value);
};

const formatFallbackLocation = (lat, lng) => `Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`;

function ReportIncident({ onIncidentCreated }) {
  const navigate = useNavigate();
  const geocodeRequestIdRef = useRef(0);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    category: 'other',
    severity: 'medium',
    latitude: '',
    longitude: '',
    location_name: '',
    reported_by: '',
    reporter_type: 'individual',
    reporter_organization: '',
    reporter_contact: '',
    reporter_email: '',
    affected_people: '',
    affected_women: 0,
    affected_children: 0,
    affected_elderly: 0,
    affected_disabilities: 0,
    estimated_damage: '',
    source_channel: 'web',
  });
  const [loading, setLoading] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [locationError, setLocationError] = useState(null);
  const [locationNotice, setLocationNotice] = useState(null);

  // WhatsApp / SMS Quick-Ingest state
  const [rawMessage, setRawMessage] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseNotice, setParseNotice] = useState(null);

  // Offline-first state
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [queuedReports, setQueuedReports] = useState(() => getOfflineQueue());
  const [syncing, setSyncing] = useState(false);
  const [startedAt] = useState(() => Date.now());

  useEffect(() => {
    trackOutcome('report_started');
  }, []);

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (getOfflineQueue().length > 0) {
        setSyncing(true);
        const res = await syncOfflineQueue();
        setQueuedReports(getOfflineQueue());
        setSyncing(false);
        if (res.synced > 0 && onIncidentCreated) onIncidentCreated();
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [onIncidentCreated]);

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    let nextValue = value;
    if (type === 'number') {
      if (value === '') {
        nextValue = '';
      } else {
        const parsed = parseFloat(value);
        nextValue = Number.isNaN(parsed) ? '' : parsed;
      }
    }
    if (name === 'latitude' || name === 'longitude') {
      setLocationError(null);
    }
    setFormData((prev) => ({
      ...prev,
      [name]: nextValue,
    }));
  };

  const handleFileChange = (e) => {
    setPhotoFile(e.target.files[0]);
  };

  const handleParseWhatsApp = async () => {
    if (!rawMessage.trim()) return;
    setParsing(true);
    setParseNotice(null);
    try {
      const response = await fetch('/api/incidents/parse-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: rawMessage }),
      });
      if (!response.ok) throw new Error('Failed to parse message');
      const parsed = await response.json();
      setFormData((prev) => ({
        ...prev,
        title: parsed.title || prev.title,
        description: parsed.description || prev.description,
        category: parsed.category || prev.category,
        severity: parsed.severity || prev.severity,
        latitude: parsed.latitude ?? prev.latitude,
        longitude: parsed.longitude ?? prev.longitude,
        location_name: parsed.location_name || prev.location_name,
        affected_people: parsed.affected_people ?? prev.affected_people,
        affected_women: parsed.affected_women ?? prev.affected_women,
        affected_children: parsed.affected_children ?? prev.affected_children,
        affected_elderly: parsed.affected_elderly ?? prev.affected_elderly,
        affected_disabilities: parsed.affected_disabilities ?? prev.affected_disabilities,
        source_channel: 'whatsapp',
      }));
      setParseNotice(
        `Auto-extracted: ${parsed.category.toUpperCase()} (${parsed.severity.toUpperCase()}) • ${parsed.location_name} • ${parsed.affected_people} affected.`
      );
      trackOutcome('whatsapp_parsed', { metadata: { category: parsed.category, severity: parsed.severity } });
    } catch (error) {
      console.error('Parse error:', error);
      setParseNotice('Could not reach parser API — you can still fill the form offline.');
    } finally {
      setParsing(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    const res = await syncOfflineQueue();
    setQueuedReports(getOfflineQueue());
    setSyncing(false);
    if (res.synced > 0 && onIncidentCreated) {
      onIncidentCreated();
    }
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      setLocationNotice(null);
      setLocationError('Geolocation is not supported by your browser. Enter coordinates manually or select a location on the map.');
      return;
    }

    setLocating(true);
    setLocationError(null);
    setLocationNotice('Detecting your current location...');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFormData((prev) => ({
          ...prev,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }));
        setLocating(false);
        setLocationError(null);
        setLocationNotice('Current coordinates captured.');
      },
      (error) => {
        setLocating(false);
        setLocationNotice(null);
        let message = 'Unable to retrieve your current location. Please enter coordinates manually or select on the map.';
        if (error && error.code === 1) {
          message = 'Location permission denied. Please allow location access or select a location on the map.';
        } else if (error && error.code === 2) {
          message = 'Location information is unavailable. Please enter coordinates manually or select on the map.';
        } else if (error && error.code === 3) {
          message = 'Location request timed out. Please try again or select a location on the map.';
        }
        setLocationError(message);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  };

  const handleMapLocationSelect = async (latlng) => {
    const requestId = ++geocodeRequestIdRef.current;
    const fallbackName = formatFallbackLocation(latlng.lat, latlng.lng);

    setLocationError(null);
    setGeocoding(true);
    setLocationNotice('Looking up address for selected coordinates...');
    setFormData((prev) => ({
      ...prev,
      latitude: latlng.lat,
      longitude: latlng.lng,
    }));

    try {
      const geocodeResult = await reverseGeocode(latlng.lat, latlng.lng);
      if (requestId !== geocodeRequestIdRef.current) {
        return;
      }

      const locationName = formatAddress(geocodeResult);
      setFormData((prev) => ({
        ...prev,
        location_name: locationName || fallbackName,
      }));
      setLocationNotice(
        locationName
          ? `Selected location: ${locationName}`
          : 'Address unavailable — using coordinates as location name.'
      );
    } catch (error) {
      if (requestId !== geocodeRequestIdRef.current) {
        return;
      }
      console.error('Error during reverse geocoding:', error);
      setFormData((prev) => ({
        ...prev,
        location_name: fallbackName,
      }));
      setLocationNotice('Could not look up address name — using coordinates instead.');
    } finally {
      if (requestId === geocodeRequestIdRef.current) {
        setGeocoding(false);
        setShowMap(false);
      }
    }
  };

  const effectivelyOffline = !isOnline || simulateOffline;

  const handleSubmit = async (e) => {
    e.preventDefault();

    const lat = parseCoordinate(formData.latitude);
    const lng = parseCoordinate(formData.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setLocationError('Please provide valid coordinates (latitude between -90 and 90, longitude between -180 and 180).');
      return;
    }

    const normalizedData = {
      ...formData,
      latitude: lat,
      longitude: lng,
      affected_people: formData.affected_people === '' ? 0 : formData.affected_people,
      affected_women: formData.affected_women === '' ? 0 : formData.affected_women,
      affected_children: formData.affected_children === '' ? 0 : formData.affected_children,
      affected_elderly: formData.affected_elderly === '' ? 0 : formData.affected_elderly,
      affected_disabilities: formData.affected_disabilities === '' ? 0 : formData.affected_disabilities,
    };

    setLocationError(null);
    setLoading(true);

    if (effectivelyOffline) {
      enqueueOfflineReport(normalizedData);
      setQueuedReports(getOfflineQueue());
      trackOutcome('offline_queued', { durationMs: Date.now() - startedAt, metadata: { category: normalizedData.category } });
      setLoading(false);
      setParseNotice('Saved to Offline Queue! It will auto-sync as soon as connectivity is restored.');
      return;
    }

    try {
      const formDataToSend = new FormData();
      Object.keys(normalizedData).forEach((key) => {
        formDataToSend.append(key, normalizedData[key]);
      });
      if (photoFile) {
        formDataToSend.append('photo', photoFile);
      }

      const response = await fetch('/api/incidents', {
        method: 'POST',
        body: formDataToSend,
      });

      if (response.ok) {
        trackOutcome('report_submitted', {
          durationMs: Date.now() - startedAt,
          metadata: { source: normalizedData.source_channel, category: normalizedData.category },
        });
        if (onIncidentCreated) onIncidentCreated();
        navigate('/incidents');
      } else {
        throw new Error('Submission rejected by server');
      }
    } catch (error) {
      console.error('Network error — queuing offline:', error);
      enqueueOfflineReport(normalizedData);
      setQueuedReports(getOfflineQueue());
      setParseNotice('Network unreachable — report safely queued offline and will sync automatically.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="report-incident">
      <div className="report-top-row">
        <h1>Report New Crisis Incident</h1>
        <div className="connectivity-controls">
          <span className={`conn-badge ${effectivelyOffline ? 'offline' : 'online'}`}>
            {effectivelyOffline ? <FiWifiOff /> : <FiWifi />}
            {effectivelyOffline ? 'Offline Queue Mode' : 'Online — Live Sync'}
          </span>
          <label className="offline-sim-toggle">
            <input
              type="checkbox"
              checked={simulateOffline}
              onChange={(e) => setSimulateOffline(e.target.checked)}
            />
            Simulate Offline
          </label>
        </div>
      </div>

      {/* Offline Queue Banner */}
      {queuedReports.length > 0 && (
        <div className="offline-queue-banner">
          <div>
            <strong>{queuedReports.length} Report{queuedReports.length > 1 ? 's' : ''} Queued Offline</strong>
            <span className="queue-sub"> Stored locally on this device until network is restored.</span>
          </div>
          <button
            type="button"
            className="btn-sync-queue"
            disabled={effectivelyOffline || syncing}
            onClick={handleSyncNow}
          >
            <FiRefreshCw /> {syncing ? 'Syncing...' : 'Sync Queue Now'}
          </button>
        </div>
      )}

      {/* WhatsApp / SMS Quick-Ingest Card */}
      <div className="whatsapp-ingest-card">
        <div className="ingest-header">
          <div>
            <h3><FiMessageSquare /> WhatsApp / SMS Quick-Ingest ("Paste-to-Pin")</h3>
            <p>Paste an unstructured field alert from WhatsApp or SMS to auto-extract category, severity, location, and SADD counts.</p>
          </div>
          <button
            type="button"
            className="btn-sample-wa"
            onClick={() => setRawMessage(SAMPLE_WHATSAPP)}
          >
            Load Sample Alert
          </button>
        </div>
        <div className="ingest-body">
          <textarea
            rows="2"
            value={rawMessage}
            onChange={(e) => setRawMessage(e.target.value)}
            placeholder="e.g., URGENT: Khami bridge flooded, 200 residents stranded including 40 children, need rescue boats..."
          />
          <button
            type="button"
            className="btn-parse-wa"
            disabled={parsing || !rawMessage.trim()}
            onClick={handleParseWhatsApp}
          >
            {parsing ? 'Parsing...' : 'Parse & Auto-Fill Form'}
          </button>
        </div>
        {parseNotice && <div className="parse-notice">{parseNotice}</div>}
      </div>

      <form onSubmit={handleSubmit} className="report-form">
        <div className="form-group">
          <label>Incident Title *</label>
          <input
            type="text"
            name="title"
            value={formData.title}
            onChange={handleChange}
            placeholder="Brief description of the incident"
            required
          />
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>Category *</label>
            <select name="category" value={formData.category} onChange={handleChange} required>
              <option value="flood">Flood</option>
              <option value="earthquake">Earthquake</option>
              <option value="fire">Fire</option>
              <option value="conflict">Conflict</option>
              <option value="displacement">Displacement</option>
              <option value="disease">Disease</option>
              <option value="infrastructure">Infrastructure</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="form-group">
            <label>Severity *</label>
            <select name="severity" value={formData.severity} onChange={handleChange} required>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>

        <div className="form-group">
          <label>Description</label>
          <textarea
            name="description"
            value={formData.description}
            onChange={handleChange}
            placeholder="Provide detailed information about the incident"
            rows="4"
          />
        </div>

        <div className="form-group">
          <label>Location Name *</label>
          <input
            type="text"
            name="location_name"
            value={formData.location_name}
            onChange={handleChange}
            placeholder="e.g., Cowdray Park, Bulawayo"
            required
          />
        </div>

        <div className="location-section">
          <h3><FiMapPin /> Location Coordinates</h3>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="latitude">Latitude *</label>
              <input
                id="latitude"
                type="number"
                name="latitude"
                min="-90"
                max="90"
                step="0.00001"
                placeholder="e.g., -20.1434"
                value={formData.latitude}
                onChange={handleChange}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="longitude">Longitude *</label>
              <input
                id="longitude"
                type="number"
                name="longitude"
                min="-180"
                max="180"
                step="0.00001"
                placeholder="e.g., 28.5873"
                value={formData.longitude}
                onChange={handleChange}
                required
              />
            </div>
          </div>
          <div className="location-buttons">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleGetLocation}
              disabled={locating}
            >
              {locating ? 'Getting Location...' : 'Get Current Location'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowMap((prev) => !prev)}
            >
              {showMap ? 'Hide Map' : 'Select on Map'}
            </button>
          </div>

          <div className="location-feedback" aria-live="polite">
            {locationError && (
              <div className="location-error" role="alert">
                {locationError}
              </div>
            )}
            {!locationError && (geocoding || locating || locationNotice) && (
              <div className="location-notice" role="status">
                {locationNotice || (geocoding ? 'Looking up address...' : 'Detecting your current location...')}
              </div>
            )}
          </div>

          {showMap && (
            <div className="map-selector">
              <LocationPickerMap
                latitude={formData.latitude}
                longitude={formData.longitude}
                onLocationSelect={handleMapLocationSelect}
              />
              <div className="map-instructions">
                {geocoding
                  ? 'Looking up address for selected coordinates...'
                  : 'Click on the map to select the exact location of the incident'}
              </div>
            </div>
          )}
        </div>

        {/* SADD Humanitarian Impact Section */}
        <div className="sadd-section">
          <h3><FiUsers /> Affected Population & SADD Breakdown (UN / Donor Standard)</h3>
          <div className="form-row">
            <div className="form-group">
              <label>Total Affected</label>
              <input
                type="number"
                min="0"
                name="affected_people"
                value={formData.affected_people}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>Women</label>
              <input
                type="number"
                min="0"
                name="affected_women"
                value={formData.affected_women}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>Children (&lt;18)</label>
              <input
                type="number"
                min="0"
                name="affected_children"
                value={formData.affected_children}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>Elderly (60+)</label>
              <input
                type="number"
                min="0"
                name="affected_elderly"
                value={formData.affected_elderly}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>Persons w/ Disabilities</label>
              <input
                type="number"
                min="0"
                name="affected_disabilities"
                value={formData.affected_disabilities}
                onChange={handleChange}
              />
            </div>
          </div>
          <div className="form-group" style={{ marginTop: '12px' }}>
            <label>Estimated Damage</label>
            <input
              type="text"
              name="estimated_damage"
              value={formData.estimated_damage}
              onChange={handleChange}
              placeholder="e.g., $45,000 — Moderate structural damage"
            />
          </div>
        </div>

        <div className="reporter-section">
          <h3><FiUser /> Reporter Information</h3>

          <div className="form-group">
            <label>Reporter Type *</label>
            <select name="reporter_type" value={formData.reporter_type} onChange={handleChange} required>
              <option value="individual">Individual Citizen</option>
              <option value="organization">Organization/NGO</option>
              <option value="emergency">Emergency Services</option>
              <option value="government">Government Official</option>
              <option value="media">Media</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>Reported By *</label>
              <input
                type="text"
                name="reported_by"
                value={formData.reported_by}
                onChange={handleChange}
                placeholder="Your full name"
                required
              />
            </div>
            {(formData.reporter_type === 'organization' || formData.reporter_type === 'emergency' || formData.reporter_type === 'government') && (
              <div className="form-group">
                <label>Organization</label>
                <input
                  type="text"
                  name="reporter_organization"
                  value={formData.reporter_organization}
                  onChange={handleChange}
                  placeholder="Organization name"
                />
              </div>
            )}
          </div>

          <div className="form-row">
            <div className="form-group">
              <label><FiPhone /> Contact Number</label>
              <input
                type="tel"
                name="reporter_contact"
                value={formData.reporter_contact}
                onChange={handleChange}
                placeholder="+263 77 XXX XXXX"
              />
            </div>
            <div className="form-group">
              <label><FiMail /> Email</label>
              <input
                type="email"
                name="reporter_email"
                value={formData.reporter_email}
                onChange={handleChange}
                placeholder="your.email@example.com"
              />
            </div>
          </div>
        </div>

        <div className="form-group">
          <label>Photo (Optional)</label>
          <input type="file" onChange={handleFileChange} accept="image/*" />
        </div>

        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading
              ? 'Submitting...'
              : effectivelyOffline
                ? 'Save to Offline Queue'
                : 'Submit Report'}
          </button>
          <button type="button" className="btn-secondary" onClick={() => navigate('/incidents')}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

export default ReportIncident;
