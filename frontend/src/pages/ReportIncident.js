import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import './ReportIncident.css';
import {
  FiMapPin,
  FiUser,
  FiPhone,
  FiMail,
  FiMessageSquare,
  FiWifiOff,
  FiWifi,
  FiRefreshCw,
  FiUsers,
  FiCamera,
} from 'react-icons/fi';
import Map from './Map';
import { reverseGeocode, formatAddress } from '../utils/geocoding';
import {
  getOfflineQueue,
  enqueueOfflineReportWithPhoto,
  restoreOfflinePhotoFile,
  removeOfflineReport,
  syncOfflineQueue,
  parseApiErrorResponse,
  isClientErrorStatus,
} from '../utils/offlineQueue';
import {
  ALLOWED_PHOTO_ACCEPT,
  validatePhotoFile,
  formatFileSize,
  formatPhotoType,
} from '../utils/photoValidation';
import { trackOutcome } from '../utils/analytics';

const INITIAL_FORM_DATA = {
  title: '',
  description: '',
  category: 'other',
  severity: 'medium',
  latitude: -20.15,
  longitude: 28.5833,
  location_name: '',
  reported_by: '',
  reporter_type: 'individual',
  reporter_organization: '',
  reporter_contact: '',
  reporter_email: '',
  affected_people: 0,
  affected_women: 0,
  affected_children: 0,
  affected_elderly: 0,
  affected_disabilities: 0,
  estimated_damage: '',
  source_channel: 'web',
};

const SAMPLE_MESSAGES = {
  en: 'URGENT: Flash flood near Tsholotsho bridge, 65 families stranded including 48 children, 35 women and 11 elderly. Need rescue boats and blankets immediately.',
  nd: 'PHUTHUMA: Impophoma zamanzi eKhami River zivale ibholoho! Imuli ezingu-50 zivalelwe phakathi kwazo kulabantwana abangu-32 labogogo abangu-9. Sidinga izikepe lezingubo masinyane!',
  sn: 'CHIMBI CHIMBI: Mvura yakawanda yaputsa pombi huru kuCowdray Park pedyo nechikoro. Vanhu vanosvika 400 kusanganisira madzimai 120 nevana 85 havana mvura yakachena, kune njodzi yekolera!',
};

function ReportIncident({ onIncidentCreated }) {
  const navigate = useNavigate();
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
  const [loading, setLoading] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState(null);
  const [photoError, setPhotoError] = useState(null);
  const fileInputRef = useRef(null);
  const loadRequestIdRef = useRef(0);
  const [showMap, setShowMap] = useState(false);
  const [submitAlert, setSubmitAlert] = useState(null);
  const [editingQueueId, setEditingQueueId] = useState(null);

  // WhatsApp / SMS Quick-Ingest state
  const [rawMessage, setRawMessage] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseNotice, setParseNotice] = useState(null);
  const [parseMeta, setParseMeta] = useState(null);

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
      const hasRetryableItems = getOfflineQueue().some((item) => !isClientErrorStatus(item._last_status));
      if (hasRetryableItems) {
        setSyncing(true);
        const res = await syncOfflineQueue({ skipClientErrors: true });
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

  useEffect(() => {
    if (!photoFile || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setPhotoPreviewUrl(null);
      return undefined;
    }
    const objectUrl = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(objectUrl);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [photoFile]);

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    setFormData({
      ...formData,
      [name]: type === 'number' ? (value === '' ? 0 : parseFloat(value)) : value,
    });
  };

  const handleFileChange = (e) => {
    const selected = e.target.files && e.target.files[0];
    if (!selected) return;

    const validation = validatePhotoFile(selected);
    if (!validation.valid) {
      setPhotoError(validation.error);
      if (e.target) {
        e.target.value = '';
      }
      return;
    }

    setPhotoError(null);
    setPhotoFile(selected);
  };

  const handleRemovePhoto = () => {
    setPhotoFile(null);
    setPhotoError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleReplacePhotoClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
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
      setParseMeta({
        engine: parsed.parser_engine,
        model: parsed.parser_model,
        language: parsed.detected_language || 'English',
        translated: parsed.translated_summary || null,
      });
      setParseNotice(
        `Auto-extracted (${parsed.detected_language || 'English'}): ${parsed.category.toUpperCase()} (${parsed.severity.toUpperCase()}) • ${parsed.location_name} • ${parsed.affected_people} affected.`
      );
      trackOutcome('whatsapp_parsed', {
        metadata: {
          category: parsed.category,
          severity: parsed.severity,
          language: parsed.detected_language || 'English',
          engine: parsed.parser_engine || 'unknown',
        },
      });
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

  const handleLoadQueuedReport = async (item) => {
    const requestId = ++loadRequestIdRef.current;
    const restored = { ...INITIAL_FORM_DATA };
    Object.keys(INITIAL_FORM_DATA).forEach((key) => {
      if (item[key] !== undefined && item[key] !== null) {
        restored[key] = item[key];
      }
    });
    setFormData(restored);
    setEditingQueueId(item._local_id || null);
    setSubmitAlert(null);
    setPhotoError(null);

    if (item._photo_saved && item._local_id) {
      const restoredPhoto = await restoreOfflinePhotoFile(item._local_id);
      if (loadRequestIdRef.current !== requestId) return;
      setPhotoFile(restoredPhoto);
    } else {
      setPhotoFile(null);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemoveQueuedReport = (localId) => {
    const updated = removeOfflineReport(localId);
    setQueuedReports(updated);
    if (editingQueueId === localId) {
      setEditingQueueId(null);
    }
  };

  const handleGetLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((position) => {
        setFormData({
          ...formData,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      });
    }
  };

  const handleMapLocationSelect = async (latlng) => {
    setFormData((prev) => ({
      ...prev,
      latitude: latlng.lat,
      longitude: latlng.lng,
    }));

    try {
      const geocodeResult = await reverseGeocode(latlng.lat, latlng.lng);
      if (geocodeResult) {
        const locationName = formatAddress(geocodeResult);
        setFormData((prev) => ({
          ...prev,
          location_name: locationName || `Lat: ${latlng.lat.toFixed(4)}, Lng: ${latlng.lng.toFixed(4)}`,
        }));
      }
    } catch (error) {
      console.error('Error during reverse geocoding:', error);
      setFormData((prev) => ({
        ...prev,
        location_name: `Lat: ${latlng.lat.toFixed(4)}, Lng: ${latlng.lng.toFixed(4)}`,
      }));
    }

    setShowMap(false);
  };

  const effectivelyOffline = !isOnline || simulateOffline;

  const saveCurrentReportOffline = async (headline) => {
    if (editingQueueId) {
      removeOfflineReport(editingQueueId);
      setEditingQueueId(null);
    }
    const { photoWarning } = await enqueueOfflineReportWithPhoto(formData, photoFile);
    setQueuedReports(getOfflineQueue());
    trackOutcome('offline_queued', { durationMs: Date.now() - startedAt, metadata: { category: formData.category } });
    setSubmitAlert({
      type: 'queued',
      title: headline,
      photoWarning,
    });
  };

  const submitReport = async () => {
    setLoading(true);
    setSubmitAlert(null);

    if (effectivelyOffline) {
      await saveCurrentReportOffline('Saved to Offline Queue! It will auto-sync as soon as connectivity is restored.');
      setLoading(false);
      return;
    }

    try {
      const formDataToSend = new FormData();
      Object.keys(formData).forEach((key) => {
        formDataToSend.append(key, formData[key]);
      });
      if (photoFile) {
        formDataToSend.append('photo', photoFile);
      }

      const response = await fetch('/api/incidents', {
        method: 'POST',
        body: formDataToSend,
      });

      if (response.ok) {
        if (editingQueueId) {
          removeOfflineReport(editingQueueId);
          setQueuedReports(getOfflineQueue());
          setEditingQueueId(null);
        }
        trackOutcome('report_submitted', {
          durationMs: Date.now() - startedAt,
          metadata: { source: formData.source_channel, category: formData.category },
        });
        if (onIncidentCreated) onIncidentCreated();
        navigate('/incidents');
        return;
      }

      const parsedError = await parseApiErrorResponse(response);

      if (isClientErrorStatus(response.status)) {
        setSubmitAlert({
          type: 'validation',
          title: `Could not submit report. Please fix the following: ${parsedError.summary}.`,
          messages: parsedError.messages,
          note: 'Note: This report was not queued offline. Please resolve the validation errors above and try again.',
        });
      } else {
        setSubmitAlert({
          type: 'server',
          title: `Server error (HTTP ${response.status}): ${parsedError.summary}`,
          messages: parsedError.messages,
          note: 'Your form entries are still intact. You can retry submitting now or save this report offline.',
        });
      }
    } catch (error) {
      console.error('Network error — queuing offline:', error);
      await saveCurrentReportOffline('Network unreachable — report safely queued offline and will sync automatically.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await submitReport();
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
        <section className="offline-queue-banner" aria-label="Offline Queue">
          <div className="offline-queue-header">
            <div className="offline-queue-title">
              <span className="queue-status-dot" aria-hidden="true" />
              <strong>
                {queuedReports.length} Report{queuedReports.length > 1 ? 's' : ''} Queued Offline
              </strong>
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
          <div className="offline-queue-list">
            {queuedReports.map((item, idx) => {
              const hasError = Boolean(item._last_error);
              const isClientError = isClientErrorStatus(item._last_status);
              const itemKey = item._local_id || `queued-${idx}`;
              const statusLabel = isClientError
                ? `Needs fix: ${item._last_error}`
                : item._last_status
                  ? `Sync failed (HTTP ${item._last_status}): ${item._last_error}`
                  : `Sync failed: ${item._last_error}`;

              return (
                <div className="offline-queue-item" key={itemKey}>
                  <div className="offline-queue-item-info">
                    <span className="offline-queue-item-title">
                      {item.title || 'Untitled Incident'}
                    </span>
                    <div className="offline-queue-item-meta">
                      {item._photo_saved && (
                        <span className="queue-photo-badge">
                          <FiCamera aria-hidden="true" />
                          Photo saved offline ({formatFileSize(item._photo_size)})
                        </span>
                      )}
                      {hasError ? (
                        <span className="queue-error-tag">{statusLabel}</span>
                      ) : (
                        <span className="queue-waiting-text">
                          {item._photo_saved
                            ? '· Waiting to sync'
                            : item._had_photo
                              ? 'Saved offline without photo · Waiting to sync'
                              : 'Waiting to sync'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="offline-queue-item-actions">
                    <button
                      type="button"
                      className="btn-queue-edit"
                      onClick={() => handleLoadQueuedReport(item)}
                    >
                      Load to Edit
                    </button>
                    <button
                      type="button"
                      className="btn-queue-remove"
                      onClick={() => handleRemoveQueuedReport(item._local_id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* WhatsApp / SMS Quick-Ingest Card */}
      <div className="whatsapp-ingest-card">
        <div className="ingest-header">
          <div>
            <h3><FiMessageSquare /> AI Multilingual WhatsApp / SMS Quick-Ingest ("Paste-to-Pin")</h3>
            <p>Paste a field alert in <strong>English, IsiNdebele, or ChiShona</strong> — powered by OpenRouter AI with automatic offline fallback.</p>
          </div>
          <div className="sample-wa-group">
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.en)}>
              Sample (English)
            </button>
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.nd)}>
              Sample (IsiNdebele)
            </button>
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.sn)}>
              Sample (ChiShona)
            </button>
          </div>
        </div>
        <div className="ingest-body">
          <textarea
            rows="2"
            value={rawMessage}
            onChange={(e) => setRawMessage(e.target.value)}
            placeholder="Paste field alert in English, IsiNdebele, or ChiShona (e.g., PHUTHUMA: Impophoma zamanzi eKhami River...)"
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
        {parseNotice && (
          <div className="parse-notice">
            <div className="parse-notice-top">
              <span>{parseNotice}</span>
              {parseMeta && (
                <div className="parse-badges">
                  <span className="parse-pill lang">{parseMeta.language}</span>
                  <span className={`parse-pill ${parseMeta.engine === 'openrouter_ai' ? 'ai' : 'fallback'}`}>
                    {parseMeta.engine === 'openrouter_ai'
                      ? `OpenRouter AI (${parseMeta.model || 'free'})`
                      : 'Offline Multilingual Engine'}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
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
              <label>Latitude *</label>
              <input
                type="number"
                name="latitude"
                step="0.00001"
                value={formData.latitude}
                onChange={handleChange}
                required
              />
            </div>
            <div className="form-group">
              <label>Longitude *</label>
              <input
                type="number"
                name="longitude"
                step="0.00001"
                value={formData.longitude}
                onChange={handleChange}
                required
              />
            </div>
          </div>
          <div className="location-buttons">
            <button type="button" className="btn-secondary" onClick={handleGetLocation}>
              Get Current Location
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowMap(!showMap)}>
              {showMap ? 'Hide Map' : 'Select on Map'}
            </button>
          </div>

          {showMap && (
            <div className="map-selector">
              <Map
                incidents={[]}
                onLocationSelect={handleMapLocationSelect}
                showLocationSelector={true}
              />
              <div className="map-instructions">
                Click on the map to select the exact location of the incident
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

        <div className="form-group photo-upload-group">
          <label htmlFor="incident-photo-input">Photo (Optional)</label>
          <input
            ref={fileInputRef}
            id="incident-photo-input"
            type="file"
            onChange={handleFileChange}
            accept={ALLOWED_PHOTO_ACCEPT}
            className={photoFile ? 'photo-file-input-hidden' : 'photo-file-input'}
          />
          {photoFile && (
            <div className="photo-preview-card" data-testid="report-photo-preview">
              <div className="photo-preview-main">
                {photoPreviewUrl ? (
                  <img
                    src={photoPreviewUrl}
                    alt={`Selected incident preview: ${photoFile.name}`}
                    className="photo-preview-thumb"
                  />
                ) : (
                  <div className="photo-preview-thumb photo-preview-placeholder" aria-hidden="true">
                    <FiCamera />
                  </div>
                )}
                <div className="photo-preview-meta">
                  <p className="photo-preview-name">{photoFile.name}</p>
                  <p className="photo-preview-details">
                    {formatPhotoType(photoFile.type)} · {formatFileSize(photoFile.size)} · Saved locally if offline
                  </p>
                </div>
              </div>
              <div className="photo-preview-actions">
                <button
                  type="button"
                  className="btn-photo-replace"
                  onClick={handleReplacePhotoClick}
                >
                  Replace Photo
                </button>
                <button
                  type="button"
                  className="btn-photo-remove"
                  onClick={handleRemovePhoto}
                >
                  Remove
                </button>
              </div>
            </div>
          )}
          <p className="photo-helper-text">Accepted: JPEG, PNG, WebP up to 5 MB</p>
          {photoError && (
            <p className="photo-error-text" role="alert">
              {photoError}
            </p>
          )}
        </div>

        {submitAlert && (
          <div
            role="alert"
            className={`submit-alert submit-alert-${submitAlert.type}`}
          >
            <p className="submit-alert-title">{submitAlert.title}</p>
            {submitAlert.messages && submitAlert.messages.length > 1 && (
              <ul className="submit-alert-list">
                {submitAlert.messages.map((msg, idx) => (
                  <li key={`${msg}-${idx}`}>{msg}</li>
                ))}
              </ul>
            )}
            {submitAlert.note && (
              <p className="submit-alert-note">{submitAlert.note}</p>
            )}
            {submitAlert.photoWarning && (
              <p className="submit-alert-note submit-alert-photo-warning">
                {submitAlert.photoWarning}
              </p>
            )}
            {submitAlert.type === 'server' && (
              <div className="submit-alert-actions">
                <button
                  type="button"
                  className="btn-alert-retry"
                  disabled={loading}
                  onClick={submitReport}
                >
                  Retry Submit
                </button>
                <button
                  type="button"
                  className="btn-alert-offline"
                  disabled={loading}
                  onClick={() =>
                    saveCurrentReportOffline(
                      'Saved to Offline Queue! It will auto-sync as soon as the server is available.'
                    )
                  }
                >
                  Save Offline Instead
                </button>
              </div>
            )}
          </div>
        )}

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
