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
  FiSave,
  FiTrash2,
} from 'react-icons/fi';
import Map from './Map';
import { reverseGeocode, formatAddress } from '../utils/geocoding';
import {
  getOfflineQueue,
  enqueueOfflineReport,
  removeOfflineReport,
  syncOfflineQueue,
  parseApiErrorResponse,
  isClientErrorStatus,
} from '../utils/offlineQueue';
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

const DRAFT_STORAGE_KEY = 'crisis_mapping_report_draft_v1';
const ALLOWED_CATEGORIES = ['flood', 'earthquake', 'fire', 'conflict', 'displacement', 'disease', 'infrastructure', 'other'];
const ALLOWED_SEVERITIES = ['low', 'medium', 'high', 'critical'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hasDraftContent(data) {
  return Object.keys(INITIAL_FORM_DATA).some(
    (key) => String(data[key] ?? '') !== String(INITIAL_FORM_DATA[key] ?? '')
  );
}

function loadSavedDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.formData) {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      return null;
    }
    const mergedFormData = { ...INITIAL_FORM_DATA, ...parsed.formData };
    if (!hasDraftContent(mergedFormData) && !parsed.hadPhoto) {
      return null;
    }
    return {
      formData: mergedFormData,
      hadPhoto: Boolean(parsed.hadPhoto),
      photoName: typeof parsed.photoName === 'string' ? parsed.photoName : null,
      savedAt: parsed.savedAt || null,
    };
  } catch {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup errors
    }
    return null;
  }
}

function clearSavedDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function validateReportForm(data) {
  const errors = {};

  if (!String(data.title || '').trim()) {
    errors.title = 'Incident title is required.';
  }
  if (!ALLOWED_CATEGORIES.includes(data.category)) {
    errors.category = 'Please select a valid category.';
  }
  if (!ALLOWED_SEVERITIES.includes(data.severity)) {
    errors.severity = 'Please select a valid severity.';
  }
  if (!String(data.location_name || '').trim()) {
    errors.location_name = 'Location name is required.';
  }

  const latStr = String(data.latitude ?? '').trim();
  const latNum = Number(latStr);
  if (latStr === '' || !Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
    errors.latitude = 'Latitude must be a number between -90 and 90.';
  }

  const lngStr = String(data.longitude ?? '').trim();
  const lngNum = Number(lngStr);
  if (lngStr === '' || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
    errors.longitude = 'Longitude must be a number between -180 and 180.';
  }

  if (!String(data.reported_by || '').trim()) {
    errors.reported_by = 'Reporter name is required.';
  }

  const contact = String(data.reporter_contact || '').trim();
  if (contact && contact.length > 20) {
    errors.reporter_contact = 'Contact number must be 20 characters or fewer.';
  }

  const email = String(data.reporter_email || '').trim();
  if (email && !EMAIL_REGEX.test(email)) {
    errors.reporter_email = 'Please enter a valid email address.';
  }

  return errors;
}

function ReportIncident({ onIncidentCreated }) {
  const navigate = useNavigate();
  const photoInputRef = useRef(null);
  const [initialDraft] = useState(() => loadSavedDraft());

  const [formData, setFormData] = useState(() =>
    initialDraft ? initialDraft.formData : { ...INITIAL_FORM_DATA }
  );
  const [draftRestored, setDraftRestored] = useState(() => Boolean(initialDraft));
  const [photoReattachPrompt, setPhotoReattachPrompt] = useState(() =>
    initialDraft && initialDraft.hadPhoto
      ? initialDraft.photoName || 'your previously selected photo'
      : null
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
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

  // Autosave form text fields and photo metadata (never binary data) to localStorage
  useEffect(() => {
    const shouldPersist = hasDraftContent(formData) || Boolean(photoFile) || Boolean(photoReattachPrompt);
    if (!shouldPersist) {
      clearSavedDraft();
      return;
    }
    try {
      const payload = {
        formData,
        hadPhoto: Boolean(photoFile || photoReattachPrompt),
        photoName: photoFile
          ? photoFile.name
          : typeof photoReattachPrompt === 'string'
            ? photoReattachPrompt
            : null,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      console.warn('Could not save draft to localStorage:', err);
    }
  }, [formData, photoFile, photoReattachPrompt]);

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

  const clearFieldError = (fieldName) => {
    setFieldErrors((prev) => {
      if (!prev[fieldName]) return prev;
      const next = { ...prev };
      delete next[fieldName];
      return next;
    });
  };

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    const isCoordField = name === 'latitude' || name === 'longitude';
    const nextValue =
      type === 'number' && !isCoordField
        ? value === ''
          ? 0
          : parseFloat(value)
        : value;

    setFormData((prev) => ({
      ...prev,
      [name]: nextValue,
    }));
    clearFieldError(name);
  };

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0] ? e.target.files[0] : null;
    setPhotoFile(file);
    if (file) {
      setPhotoReattachPrompt(null);
    }
  };

  const handleClearDraft = () => {
    clearSavedDraft();
    setFormData({ ...INITIAL_FORM_DATA });
    setPhotoFile(null);
    setDraftRestored(false);
    setPhotoReattachPrompt(null);
    setFieldErrors({});
    setSubmitAlert(null);
    setEditingQueueId(null);
    setParseNotice(null);
    setParseMeta(null);
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const handleParseWhatsApp = async () => {
    if (!rawMessage.trim()) return;
    setParsing(true);
    setParseNotice(null);
    setParseMeta(null);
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
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.title;
        delete next.category;
        delete next.severity;
        delete next.latitude;
        delete next.longitude;
        delete next.location_name;
        return next;
      });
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

  const handleLoadQueuedReport = (item) => {
    const restored = { ...INITIAL_FORM_DATA };
    Object.keys(INITIAL_FORM_DATA).forEach((key) => {
      if (item[key] !== undefined && item[key] !== null) {
        restored[key] = item[key];
      }
    });
    setFormData(restored);
    setEditingQueueId(item._local_id || null);
    setFieldErrors({});
    setSubmitAlert(null);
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
        setFormData((prev) => ({
          ...prev,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }));
        clearFieldError('latitude');
        clearFieldError('longitude');
      });
    }
  };

  const handleMapLocationSelect = async (latlng) => {
    setFormData((prev) => ({
      ...prev,
      latitude: latlng.lat,
      longitude: latlng.lng,
    }));
    clearFieldError('latitude');
    clearFieldError('longitude');

    try {
      const geocodeResult = await reverseGeocode(latlng.lat, latlng.lng);
      if (geocodeResult) {
        const locationName = formatAddress(geocodeResult);
        setFormData((prev) => ({
          ...prev,
          location_name: locationName || `Lat: ${latlng.lat.toFixed(4)}, Lng: ${latlng.lng.toFixed(4)}`,
        }));
        clearFieldError('location_name');
      }
    } catch (error) {
      console.error('Error during reverse geocoding:', error);
      setFormData((prev) => ({
        ...prev,
        location_name: `Lat: ${latlng.lat.toFixed(4)}, Lng: ${latlng.lng.toFixed(4)}`,
      }));
      clearFieldError('location_name');
    }

    setShowMap(false);
  };

  const effectivelyOffline = !isOnline || simulateOffline;

  const saveCurrentReportOffline = (headline) => {
    if (editingQueueId) {
      removeOfflineReport(editingQueueId);
      setEditingQueueId(null);
    }
    const hadPhoto = Boolean(photoFile);
    enqueueOfflineReport(formData, { hadPhoto });
    setQueuedReports(getOfflineQueue());
    trackOutcome('offline_queued', { durationMs: Date.now() - startedAt, metadata: { category: formData.category } });
    setSubmitAlert({
      type: 'queued',
      title: headline,
      photoWarning: hadPhoto,
    });
  };

  const submitReport = async () => {
    const validationErrors = validateReportForm(formData);
    if (Object.keys(validationErrors).length > 0) {
      const errorMessages = Object.values(validationErrors);
      setFieldErrors(validationErrors);
      setSubmitAlert({
        type: 'validation',
        title: `Please fix the highlighted fields before submitting your report: ${errorMessages.join('; ')}.`,
        messages: errorMessages,
      });
      return;
    }

    setFieldErrors({});
    setLoading(true);
    setSubmitAlert(null);

    if (effectivelyOffline) {
      saveCurrentReportOffline('Saved to Offline Queue! It will auto-sync as soon as connectivity is restored.');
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
        clearSavedDraft();
        setDraftRestored(false);
        setPhotoReattachPrompt(null);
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
      setFieldErrors(parsedError.fieldErrors || {});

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
      saveCurrentReportOffline('Network unreachable — report safely queued offline and will sync automatically.');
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

      {/* Draft Restored Notice */}
      {draftRestored && (
        <div className="draft-restored-banner" role="status">
          <div className="draft-restored-text">
            <strong><FiSave /> Draft restored from this browser.</strong>
            <span> Your previous text entries were recovered automatically.</span>
            {photoReattachPrompt && (
              <div className="draft-photo-reminder">
                Previously selected photo ({photoReattachPrompt}) cannot be stored across page reloads — please attach it again.
              </div>
            )}
          </div>
          <button
            type="button"
            className="btn-clear-draft"
            onClick={handleClearDraft}
          >
            <FiTrash2 /> Clear Draft
          </button>
        </div>
      )}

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
                    {hasError ? (
                      <span className="queue-error-tag">{statusLabel}</span>
                    ) : (
                      <span className="queue-waiting-text">
                        {item._had_photo
                          ? 'Saved offline without photo · Waiting to sync'
                          : 'Waiting to sync'}
                      </span>
                    )}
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

      <form onSubmit={handleSubmit} className="report-form" noValidate>
        <div className="form-group">
          <label htmlFor="incident-title">Incident Title *</label>
          <input
            id="incident-title"
            type="text"
            name="title"
            value={formData.title}
            onChange={handleChange}
            placeholder="Brief description of the incident"
            className={fieldErrors.title ? 'input-error' : ''}
            aria-invalid={Boolean(fieldErrors.title)}
            required
          />
          {fieldErrors.title && <span className="field-error">{fieldErrors.title}</span>}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="incident-category">Category *</label>
            <select
              id="incident-category"
              name="category"
              value={formData.category}
              onChange={handleChange}
              className={fieldErrors.category ? 'input-error' : ''}
              aria-invalid={Boolean(fieldErrors.category)}
              required
            >
              <option value="flood">Flood</option>
              <option value="earthquake">Earthquake</option>
              <option value="fire">Fire</option>
              <option value="conflict">Conflict</option>
              <option value="displacement">Displacement</option>
              <option value="disease">Disease</option>
              <option value="infrastructure">Infrastructure</option>
              <option value="other">Other</option>
            </select>
            {fieldErrors.category && <span className="field-error">{fieldErrors.category}</span>}
          </div>

          <div className="form-group">
            <label htmlFor="incident-severity">Severity *</label>
            <select
              id="incident-severity"
              name="severity"
              value={formData.severity}
              onChange={handleChange}
              className={fieldErrors.severity ? 'input-error' : ''}
              aria-invalid={Boolean(fieldErrors.severity)}
              required
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            {fieldErrors.severity && <span className="field-error">{fieldErrors.severity}</span>}
          </div>
        </div>

        <div className="form-group">
          <label htmlFor="incident-description">Description</label>
          <textarea
            id="incident-description"
            name="description"
            value={formData.description}
            onChange={handleChange}
            placeholder="Provide detailed information about the incident"
            rows="4"
          />
        </div>

        <div className="form-group">
          <label htmlFor="incident-location-name">Location Name *</label>
          <input
            id="incident-location-name"
            type="text"
            name="location_name"
            value={formData.location_name}
            onChange={handleChange}
            placeholder="e.g., Cowdray Park, Bulawayo"
            className={fieldErrors.location_name ? 'input-error' : ''}
            aria-invalid={Boolean(fieldErrors.location_name)}
            required
          />
          {fieldErrors.location_name && <span className="field-error">{fieldErrors.location_name}</span>}
        </div>

        <div className="location-section">
          <h3><FiMapPin /> Location Coordinates</h3>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="incident-latitude">Latitude *</label>
              <input
                id="incident-latitude"
                type="number"
                name="latitude"
                step="0.00001"
                value={formData.latitude}
                onChange={handleChange}
                className={fieldErrors.latitude ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.latitude)}
                required
              />
              {fieldErrors.latitude && <span className="field-error">{fieldErrors.latitude}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="incident-longitude">Longitude *</label>
              <input
                id="incident-longitude"
                type="number"
                name="longitude"
                step="0.00001"
                value={formData.longitude}
                onChange={handleChange}
                className={fieldErrors.longitude ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.longitude)}
                required
              />
              {fieldErrors.longitude && <span className="field-error">{fieldErrors.longitude}</span>}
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
            <label htmlFor="reporter-type">Reporter Type *</label>
            <select
              id="reporter-type"
              name="reporter_type"
              value={formData.reporter_type}
              onChange={handleChange}
              className={fieldErrors.reporter_type ? 'input-error' : ''}
              aria-invalid={Boolean(fieldErrors.reporter_type)}
              required
            >
              <option value="individual">Individual Citizen</option>
              <option value="organization">Organization/NGO</option>
              <option value="emergency">Emergency Services</option>
              <option value="government">Government Official</option>
              <option value="media">Media</option>
              <option value="other">Other</option>
            </select>
            {fieldErrors.reporter_type && <span className="field-error">{fieldErrors.reporter_type}</span>}
          </div>

          <div className="form-row">
            <div className="form-group">
              <label htmlFor="reported-by">Reported By *</label>
              <input
                id="reported-by"
                type="text"
                name="reported_by"
                value={formData.reported_by}
                onChange={handleChange}
                placeholder="Your full name"
                className={fieldErrors.reported_by ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.reported_by)}
                required
              />
              {fieldErrors.reported_by && <span className="field-error">{fieldErrors.reported_by}</span>}
            </div>
            {(formData.reporter_type === 'organization' || formData.reporter_type === 'emergency' || formData.reporter_type === 'government') && (
              <div className="form-group">
                <label htmlFor="reporter-organization">Organization</label>
                <input
                  id="reporter-organization"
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
              <label htmlFor="reporter-contact"><FiPhone /> Contact Number</label>
              <input
                id="reporter-contact"
                type="tel"
                name="reporter_contact"
                value={formData.reporter_contact}
                onChange={handleChange}
                placeholder="+263 77 XXX XXXX"
                className={fieldErrors.reporter_contact ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.reporter_contact)}
              />
              {fieldErrors.reporter_contact && <span className="field-error">{fieldErrors.reporter_contact}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="reporter-email"><FiMail /> Email</label>
              <input
                id="reporter-email"
                type="email"
                name="reporter_email"
                value={formData.reporter_email}
                onChange={handleChange}
                placeholder="your.email@example.com"
                className={fieldErrors.reporter_email ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.reporter_email)}
              />
              {fieldErrors.reporter_email && <span className="field-error">{fieldErrors.reporter_email}</span>}
            </div>
          </div>
        </div>

        <div className="form-group">
          <label htmlFor="incident-photo">Photo (Optional)</label>
          <input
            id="incident-photo"
            ref={photoInputRef}
            type="file"
            onChange={handleFileChange}
            accept="image/*"
          />
          {photoReattachPrompt && !photoFile && (
            <div className="photo-reattach-notice" role="status">
              Please re-attach your photo ({photoReattachPrompt}) — browser drafts only save text fields.
            </div>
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
                Photo not saved offline: Offline storage saves text fields only. Please re-attach your photo when you are back online.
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
