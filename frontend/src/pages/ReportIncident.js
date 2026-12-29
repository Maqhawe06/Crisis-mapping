import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  FiImage,
} from 'react-icons/fi';
import Map from './Map';
import OfflineQueueDrawer, { formatBytes } from '../components/OfflineQueueDrawer';
import { reverseGeocode, formatAddress } from '../utils/geocoding';
import {
  getOfflineQueue,
  enqueueOfflineReport,
  removeOfflineReport,
  syncOfflineQueue,
  syncSingleOfflineReport,
  parseServerErrors,
  MAX_PHOTO_SIZE_BYTES,
} from '../utils/offlineQueue';
import { trackOutcome } from '../utils/analytics';

const SAMPLE_MESSAGES = {
  en: 'URGENT: Flash flood near Tsholotsho bridge, 65 families stranded including 48 children, 35 women and 11 elderly. Need rescue boats and blankets immediately.',
  nd: 'PHUTHUMA: Impophoma zamanzi eKhami River zivale ibholoho! Imuli ezingu-50 zivalelwe phakathi kwazo kulabantwana abangu-32 labogogo abangu-9. Sidinga izikepe lezingubo masinyane!',
  sn: 'CHIMBI CHIMBI: Mvura yakawanda yaputsa pombi huru kuCowdray Park pedyo nechikoro. Vanhu vanosvika 400 kusanganisira madzimai 120 nevana 85 havana mvura yakachena, kune njodzi yekolera!',
};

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

function ReportIncident({ onIncidentCreated }) {
  const navigate = useNavigate();
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
  const [loading, setLoading] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoWarning, setPhotoWarning] = useState(null);
  const [showMap, setShowMap] = useState(false);
  const fileInputRef = useRef(null);

  // Validation & submission feedback (scoped above .form-actions)
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitFeedback, setSubmitFeedback] = useState(null);
  const [editingQueuedId, setEditingQueuedId] = useState(null);

  // WhatsApp / SMS Quick-Ingest state (parseNotice stays scoped to .whatsapp-ingest-card)
  const [rawMessage, setRawMessage] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseNotice, setParseNotice] = useState(null);
  const [parseMeta, setParseMeta] = useState(null);

  // Offline-first state
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const simulateOfflineRef = useRef(false);
  const [queuedReports, setQueuedReports] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [retryingId, setRetryingId] = useState(null);
  const [startedAt] = useState(() => Date.now());

  useEffect(() => {
    simulateOfflineRef.current = simulateOffline;
  }, [simulateOffline]);

  useEffect(() => {
    trackOutcome('report_started');
  }, []);

  // Load persisted offline queue from IndexedDB (and migrate any legacy localStorage items)
  useEffect(() => {
    let active = true;
    getOfflineQueue()
      .then((items) => {
        if (active) setQueuedReports(items);
      })
      .catch((err) => {
        console.error('Failed to load offline queue:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (simulateOfflineRef.current) return;
      const current = await getOfflineQueue();
      const syncableCount = current.filter((item) => item._status !== 'needs_fix').length;
      if (syncableCount > 0) {
        setSyncing(true);
        const res = await syncOfflineQueue();
        setQueuedReports(res.queue);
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
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'number' ? (value === '' ? '' : parseFloat(value)) : value,
    }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files && e.target.files[0] ? e.target.files[0] : null;
    setPhotoFile(file);
    if (file && file.size > MAX_PHOTO_SIZE_BYTES) {
      setPhotoWarning(
        `Selected photo (${formatBytes(file.size)}) exceeds the 5 MB offline storage limit. It can upload online, but will not be stored locally if queued offline.`
      );
    } else {
      setPhotoWarning(null);
    }
  };

  const handleClearPhoto = () => {
    setPhotoFile(null);
    setPhotoWarning(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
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
    setQueuedReports(res.queue);
    setSyncing(false);
    if (res.synced > 0 && onIncidentCreated) {
      onIncidentCreated();
    }
  };

  const handleRetryQueuedItem = async (localId) => {
    setRetryingId(localId);
    const res = await syncSingleOfflineReport(localId);
    setQueuedReports(res.queue);
    setRetryingId(null);
    if (res.ok && onIncidentCreated) {
      onIncidentCreated();
    }
    if (res.ok && editingQueuedId === localId) {
      setEditingQueuedId(null);
    }
  };

  const handleEditQueuedItem = (item) => {
    setFormData({
      title: item.title ?? '',
      description: item.description ?? '',
      category: item.category ?? 'other',
      severity: item.severity ?? 'medium',
      latitude: item.latitude ?? -20.15,
      longitude: item.longitude ?? 28.5833,
      location_name: item.location_name ?? '',
      reported_by: item.reported_by ?? '',
      reporter_type: item.reporter_type ?? 'individual',
      reporter_organization: item.reporter_organization ?? '',
      reporter_contact: item.reporter_contact ?? '',
      reporter_email: item.reporter_email ?? '',
      affected_people: item.affected_people ?? 0,
      affected_women: item.affected_women ?? 0,
      affected_children: item.affected_children ?? 0,
      affected_elderly: item.affected_elderly ?? 0,
      affected_disabilities: item.affected_disabilities ?? 0,
      estimated_damage: item.estimated_damage ?? '',
      source_channel: item.source_channel || 'offline_sync',
    });

    if (item._photo_blob) {
      const restoredFile =
        item._photo_blob instanceof File
          ? item._photo_blob
          : new File(
              [item._photo_blob],
              (item._photo_meta && item._photo_meta.name) || 'incident-photo.jpg',
              { type: (item._photo_meta && item._photo_meta.type) || item._photo_blob.type || 'image/jpeg' }
            );
      setPhotoFile(restoredFile);
      setPhotoWarning(null);
    } else {
      setPhotoFile(null);
      setPhotoWarning(item._photo_dropped_reason || null);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    setFieldErrors(item._field_errors || {});
    if (item._last_error) {
      setSubmitFeedback({
        type: 'validation',
        message: item._last_error,
      });
    } else {
      setSubmitFeedback(null);
    }
    setEditingQueuedId(item._local_id);
    setDrawerOpen(false);
  };

  const handleDeleteQueuedItem = async (localId) => {
    const nextQueue = await removeOfflineReport(localId);
    setQueuedReports(nextQueue);
    if (editingQueuedId === localId) {
      setEditingQueuedId(null);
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

  const saveCurrentReportOffline = useCallback(
    async (prefixMessage) => {
      const result = await enqueueOfflineReport(
        { ...formData, source_channel: 'offline_sync' },
        photoFile,
        editingQueuedId ? { localId: editingQueuedId, status: 'pending', lastError: null, fieldErrors: null } : {}
      );
      setQueuedReports(result.queue);
      setEditingQueuedId(null);
      setFieldErrors({});
      trackOutcome('offline_queued', {
        durationMs: Date.now() - startedAt,
        metadata: { category: formData.category, hasPhoto: Boolean(result.entry._photo_blob) },
      });

      let detail;
      if (result.photoDropped) {
        detail = `${prefixMessage} Saved text only (${result.photoDropReason})`;
      } else if (result.entry._photo_blob) {
        detail = `${prefixMessage} Report and attached photo are saved locally and will auto-sync when connectivity returns.`;
      } else {
        detail = `${prefixMessage} Report is saved locally and will auto-sync when connectivity returns.`;
      }

      setSubmitFeedback({
        type: 'offline_saved',
        message: detail,
      });
    },
    [formData, photoFile, editingQueuedId, startedAt]
  );

  const submitOnline = async () => {
    setLoading(true);
    setFieldErrors({});
    setSubmitFeedback(null);

    try {
      const formDataToSend = new FormData();
      Object.keys(formData).forEach((key) => {
        const val = formData[key];
        if (val !== undefined && val !== null) {
          formDataToSend.append(key, val);
        }
      });
      if (photoFile) {
        formDataToSend.append('photo', photoFile);
      }

      const response = await fetch('/api/incidents', {
        method: 'POST',
        body: formDataToSend,
      });

      if (response.ok) {
        if (editingQueuedId) {
          const nextQueue = await removeOfflineReport(editingQueuedId);
          setQueuedReports(nextQueue);
          setEditingQueuedId(null);
        }
        trackOutcome('report_submitted', {
          durationMs: Date.now() - startedAt,
          metadata: { source: formData.source_channel, category: formData.category },
        });
        if (onIncidentCreated) onIncidentCreated();
        navigate('/incidents');
        return;
      }

      const payload = await response.json().catch(() => ({}));
      const { fieldErrors: parsedFieldErrors, summaryMessage } = parseServerErrors(
        response.status,
        payload
      );

      if (response.status >= 400 && response.status < 500) {
        setFieldErrors(parsedFieldErrors);
        setSubmitFeedback({
          type: 'validation',
          message: summaryMessage,
          details: Object.values(parsedFieldErrors),
        });
        return;
      }

      // HTTP 5xx server error: surface explicit Retry Submit & Save Offline Instead controls
      setSubmitFeedback({
        type: 'server_error',
        message: summaryMessage,
      });
    } catch (error) {
      console.error('Network error — queuing offline:', error);
      await saveCurrentReportOffline('Network unreachable — saved to Offline Queue.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (effectivelyOffline) {
      setLoading(true);
      await saveCurrentReportOffline('Saved to Offline Queue.');
      setLoading(false);
      return;
    }

    await submitOnline();
  };

  const handleSaveOfflineInstead = async () => {
    setLoading(true);
    await saveCurrentReportOffline('Saved to Offline Queue instead.');
    setLoading(false);
  };

  const attentionCount = queuedReports.filter(
    (item) => item._status === 'needs_fix' || item._status === 'server_error'
  ).length;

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

      {/* Slim Single-Row Offline Queue Banner */}
      {queuedReports.length > 0 && (
        <section className="offline-queue-banner" aria-label="Offline Queue Status">
          <div className="offline-banner-summary">
            <span className="offline-banner-dot" aria-hidden="true" />
            <span>
              <strong>
                {queuedReports.length} Report{queuedReports.length > 1 ? 's' : ''} Queued Offline
              </strong>
              {attentionCount > 0 && (
                <span className="offline-banner-attention">
                  {' '}
                  &middot; {attentionCount} needs attention
                </span>
              )}
            </span>
          </div>
          <div className="offline-banner-actions">
            <button
              type="button"
              className="btn-review-queue"
              onClick={() => setDrawerOpen(true)}
            >
              Review Queue
            </button>
            <button
              type="button"
              className="btn-sync-queue"
              disabled={effectivelyOffline || syncing}
              onClick={handleSyncNow}
            >
              <FiRefreshCw aria-hidden="true" /> {syncing ? 'Syncing...' : 'Sync Queue Now'}
            </button>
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
            aria-describedby={fieldErrors.title ? 'title-error' : undefined}
            required
          />
          {fieldErrors.title && (
            <p id="title-error" className="field-error-text">
              {fieldErrors.title}
            </p>
          )}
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
              aria-describedby={fieldErrors.category ? 'category-error' : undefined}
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
            {fieldErrors.category && (
              <p id="category-error" className="field-error-text">
                {fieldErrors.category}
              </p>
            )}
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
              aria-describedby={fieldErrors.severity ? 'severity-error' : undefined}
              required
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            {fieldErrors.severity && (
              <p id="severity-error" className="field-error-text">
                {fieldErrors.severity}
              </p>
            )}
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
          <label htmlFor="location-name">Location Name *</label>
          <input
            id="location-name"
            type="text"
            name="location_name"
            value={formData.location_name}
            onChange={handleChange}
            placeholder="e.g., Tsholotsho Bridge or Cowdray Park"
            className={fieldErrors.location_name ? 'input-error' : ''}
            aria-invalid={Boolean(fieldErrors.location_name)}
            aria-describedby={fieldErrors.location_name ? 'location_name-error' : undefined}
            required
          />
          {fieldErrors.location_name && (
            <p id="location_name-error" className="field-error-text">
              {fieldErrors.location_name}
            </p>
          )}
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
                aria-describedby={fieldErrors.latitude ? 'latitude-error' : undefined}
                required
              />
              {fieldErrors.latitude && (
                <p id="latitude-error" className="field-error-text">
                  {fieldErrors.latitude}
                </p>
              )}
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
                aria-describedby={fieldErrors.longitude ? 'longitude-error' : undefined}
                required
              />
              {fieldErrors.longitude && (
                <p id="longitude-error" className="field-error-text">
                  {fieldErrors.longitude}
                </p>
              )}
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
              aria-describedby={fieldErrors.reporter_type ? 'reporter_type-error' : undefined}
              required
            >
              <option value="individual">Individual Citizen</option>
              <option value="organization">Organization/NGO</option>
              <option value="emergency">Emergency Services</option>
              <option value="government">Government Official</option>
              <option value="media">Media</option>
              <option value="other">Other</option>
            </select>
            {fieldErrors.reporter_type && (
              <p id="reporter_type-error" className="field-error-text">
                {fieldErrors.reporter_type}
              </p>
            )}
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
                aria-describedby={fieldErrors.reported_by ? 'reported_by-error' : undefined}
                required
              />
              {fieldErrors.reported_by && (
                <p id="reported_by-error" className="field-error-text">
                  {fieldErrors.reported_by}
                </p>
              )}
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
                aria-describedby={fieldErrors.reporter_contact ? 'reporter_contact-error' : undefined}
              />
              {fieldErrors.reporter_contact && (
                <p id="reporter_contact-error" className="field-error-text">
                  {fieldErrors.reporter_contact}
                </p>
              )}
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
                aria-describedby={fieldErrors.reporter_email ? 'reporter_email-error' : undefined}
              />
              {fieldErrors.reporter_email && (
                <p id="reporter_email-error" className="field-error-text">
                  {fieldErrors.reporter_email}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="form-group">
          <label htmlFor="incident-photo">Photo (Optional, up to 5 MB for offline storage)</label>
          <input
            ref={fileInputRef}
            id="incident-photo"
            type="file"
            onChange={handleFileChange}
            accept="image/*"
          />
          {photoFile && (
            <div className="attached-photo-pill">
              <FiImage aria-hidden="true" />
              <span>
                {photoFile.name} ({formatBytes(photoFile.size)})
              </span>
              <button
                type="button"
                className="btn-clear-photo"
                onClick={handleClearPhoto}
              >
                Remove
              </button>
            </div>
          )}
          {photoWarning && (
            <p className="field-warning-text">{photoWarning}</p>
          )}
        </div>

        {submitFeedback && (
          <div
            role={submitFeedback.type === 'offline_saved' ? 'status' : 'alert'}
            className={`submit-feedback ${submitFeedback.type}`}
          >
            <p className="submit-feedback-message">{submitFeedback.message}</p>
            {submitFeedback.type === 'server_error' && (
              <div className="submit-feedback-actions">
                <button
                  type="button"
                  className="btn-feedback-retry"
                  disabled={loading}
                  onClick={submitOnline}
                >
                  Retry Submit
                </button>
                <button
                  type="button"
                  className="btn-feedback-offline"
                  disabled={loading}
                  onClick={handleSaveOfflineInstead}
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

      <OfflineQueueDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        items={queuedReports}
        effectivelyOffline={effectivelyOffline}
        retryingId={retryingId}
        onRetry={handleRetryQueuedItem}
        onEdit={handleEditQueuedItem}
        onDelete={handleDeleteQueuedItem}
      />
    </div>
  );
}

export default ReportIncident;
