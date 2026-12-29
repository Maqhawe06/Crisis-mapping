import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import './ReportIncident.css';
import { FiMapPin, FiUser, FiPhone, FiMail, FiMessageSquare, FiWifiOff, FiWifi, FiRefreshCw, FiUsers } from 'react-icons/fi';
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
import { useLanguage } from '../context/LanguageContext';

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
  const { t, formatText } = useLanguage();
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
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

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    setFormData({
      ...formData,
      [name]: type === 'number' ? (value === '' ? 0 : parseFloat(value)) : value,
    });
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
      setParseNotice(t.reportIncident.parseError);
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
    setLoading(true);
    setSubmitAlert(null);

    if (effectivelyOffline) {
      saveCurrentReportOffline(t.reportIncident.offlineSavedNotice);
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
      saveCurrentReportOffline(t.reportIncident.offlineFallbackNotice);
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
        <h1>{t.reportIncident.title}</h1>
        <div className="connectivity-controls">
          <span className={`conn-badge ${effectivelyOffline ? 'offline' : 'online'}`}>
            {effectivelyOffline ? <FiWifiOff /> : <FiWifi />}
            {effectivelyOffline ? t.reportIncident.offlineMode : t.reportIncident.onlineMode}
          </span>
          <label className="offline-sim-toggle">
            <input
              type="checkbox"
              checked={simulateOffline}
              onChange={(e) => setSimulateOffline(e.target.checked)}
            />
            {t.reportIncident.simulateOffline}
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
                {queuedReports.length === 1
                  ? t.reportIncident.queuedBannerSingle
                  : formatText(t.reportIncident.queuedBannerPlural, { count: queuedReports.length })}
              </strong>
            </div>
            <button
              type="button"
              className="btn-sync-queue"
              disabled={effectivelyOffline || syncing}
              onClick={handleSyncNow}
            >
              <FiRefreshCw /> {syncing ? t.reportIncident.syncingBtn : t.reportIncident.syncNowBtn}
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
            <h3><FiMessageSquare /> {t.reportIncident.ingestTitle}</h3>
            <p>{t.reportIncident.ingestSub}</p>
          </div>
          <div className="sample-wa-group">
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.en)}>
              {t.reportIncident.sampleEn}
            </button>
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.nd)}>
              {t.reportIncident.sampleNd}
            </button>
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.sn)}>
              {t.reportIncident.sampleSn}
            </button>
          </div>
        </div>
        <div className="ingest-body">
          <textarea
            rows="2"
            value={rawMessage}
            onChange={(e) => setRawMessage(e.target.value)}
            placeholder={t.reportIncident.ingestPlaceholder}
          />
          <button
            type="button"
            className="btn-parse-wa"
            disabled={parsing || !rawMessage.trim()}
            onClick={handleParseWhatsApp}
          >
            {parsing ? t.reportIncident.parsingBtn : t.reportIncident.parseBtn}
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
                      ? formatText(t.portal.engineOpenRouter, { model: parseMeta.model || 'free' })
                      : t.reportIncident.offlineEngine}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="report-form">
        <div className="form-group">
          <label>{t.reportIncident.titleLabel}</label>
          <input
            type="text"
            name="title"
            value={formData.title}
            onChange={handleChange}
            placeholder={t.reportIncident.titlePlaceholder}
            required
          />
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>{t.reportIncident.categoryLabel}</label>
            <select name="category" value={formData.category} onChange={handleChange} required>
              <option value="flood">{t.common.categories.flood}</option>
              <option value="earthquake">{t.common.categories.earthquake}</option>
              <option value="fire">{t.common.categories.fire}</option>
              <option value="conflict">{t.common.categories.conflict}</option>
              <option value="displacement">{t.common.categories.displacement}</option>
              <option value="disease">{t.common.categories.disease}</option>
              <option value="infrastructure">{t.common.categories.infrastructure}</option>
              <option value="other">{t.common.categories.other}</option>
            </select>
          </div>

          <div className="form-group">
            <label>{t.reportIncident.severityLabel}</label>
            <select name="severity" value={formData.severity} onChange={handleChange} required>
              <option value="low">{t.common.severities.low}</option>
              <option value="medium">{t.common.severities.medium}</option>
              <option value="high">{t.common.severities.high}</option>
              <option value="critical">{t.common.severities.critical}</option>
            </select>
          </div>
        </div>

        <div className="form-group">
          <label>{t.reportIncident.descriptionLabel}</label>
          <textarea
            name="description"
            value={formData.description}
            onChange={handleChange}
            placeholder={t.reportIncident.descriptionPlaceholder}
            rows="4"
          />
        </div>

        <div className="form-group">
          <label>{t.reportIncident.locationNameLabel}</label>
          <input
            type="text"
            name="location_name"
            value={formData.location_name}
            onChange={handleChange}
            placeholder={t.reportIncident.locationNamePlaceholder}
            required
          />
        </div>

        <div className="location-section">
          <h3><FiMapPin /> {t.reportIncident.coordsHeading}</h3>
          <div className="form-row">
            <div className="form-group">
              <label>{t.reportIncident.latitudeLabel}</label>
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
              <label>{t.reportIncident.longitudeLabel}</label>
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
              {t.reportIncident.getLocationBtn}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowMap(!showMap)}>
              {showMap ? t.reportIncident.hideMapBtn : t.reportIncident.selectOnMapBtn}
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
                {t.reportIncident.mapInstructions}
              </div>
            </div>
          )}
        </div>

        {/* SADD Humanitarian Impact Section */}
        <div className="sadd-section">
          <h3><FiUsers /> {t.reportIncident.saddHeading}</h3>
          <div className="form-row">
            <div className="form-group">
              <label>{t.reportIncident.totalAffected}</label>
              <input
                type="number"
                min="0"
                name="affected_people"
                value={formData.affected_people}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{t.reportIncident.women}</label>
              <input
                type="number"
                min="0"
                name="affected_women"
                value={formData.affected_women}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{t.reportIncident.children}</label>
              <input
                type="number"
                min="0"
                name="affected_children"
                value={formData.affected_children}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{t.reportIncident.elderly}</label>
              <input
                type="number"
                min="0"
                name="affected_elderly"
                value={formData.affected_elderly}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{t.reportIncident.disabilities}</label>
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
            <label>{t.reportIncident.estimatedDamage}</label>
            <input
              type="text"
              name="estimated_damage"
              value={formData.estimated_damage}
              onChange={handleChange}
              placeholder={t.reportIncident.estimatedDamagePlaceholder}
            />
          </div>
        </div>

        <div className="reporter-section">
          <h3><FiUser /> {t.reportIncident.reporterHeading}</h3>

          <div className="form-group">
            <label>{t.reportIncident.reporterTypeLabel}</label>
            <select name="reporter_type" value={formData.reporter_type} onChange={handleChange} required>
              <option value="individual">{t.reportIncident.reporterTypes.individual}</option>
              <option value="organization">{t.reportIncident.reporterTypes.organization}</option>
              <option value="emergency">{t.reportIncident.reporterTypes.emergency}</option>
              <option value="government">{t.reportIncident.reporterTypes.government}</option>
              <option value="media">{t.reportIncident.reporterTypes.media}</option>
              <option value="other">{t.reportIncident.reporterTypes.other}</option>
            </select>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>{t.reportIncident.reportedByLabel}</label>
              <input
                type="text"
                name="reported_by"
                value={formData.reported_by}
                onChange={handleChange}
                placeholder={t.reportIncident.reportedByPlaceholder}
                required
              />
            </div>
            {(formData.reporter_type === 'organization' || formData.reporter_type === 'emergency' || formData.reporter_type === 'government') && (
              <div className="form-group">
                <label>{t.reportIncident.organizationLabel}</label>
                <input
                  type="text"
                  name="reporter_organization"
                  value={formData.reporter_organization}
                  onChange={handleChange}
                  placeholder={t.reportIncident.organizationPlaceholder}
                />
              </div>
            )}
          </div>

          <div className="form-row">
            <div className="form-group">
              <label><FiPhone /> {t.reportIncident.contactNumberLabel}</label>
              <input
                type="tel"
                name="reporter_contact"
                value={formData.reporter_contact}
                onChange={handleChange}
                placeholder="+263 77 XXX XXXX"
              />
            </div>
            <div className="form-group">
              <label><FiMail /> {t.reportIncident.emailLabel}</label>
              <input
                type="email"
                name="reporter_email"
                value={formData.reporter_email}
                onChange={handleChange}
                placeholder={t.contactModal.emailPlaceholder}
              />
            </div>
          </div>
        </div>

        <div className="form-group">
          <label>{t.reportIncident.photoLabel}</label>
          <input type="file" onChange={handleFileChange} accept="image/*" />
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
              ? t.reportIncident.submittingBtn
              : effectivelyOffline
                ? t.reportIncident.saveOfflineBtn
                : t.reportIncident.submitBtn}
          </button>
          <button type="button" className="btn-secondary" onClick={() => navigate('/incidents')}>
            {t.common.cancel}
          </button>
        </div>
      </form>
    </div>
  );
}

export default ReportIncident;
