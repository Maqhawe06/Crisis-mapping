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
  const { t, translate } = useLanguage();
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
        translate('report.parseSuccess', {
          language: parsed.detected_language || 'English',
          category: (t.common.categories[parsed.category] || parsed.category).toUpperCase(),
          severity: (t.common.severities[parsed.severity] || parsed.severity).toUpperCase(),
          location: parsed.location_name,
          affected: parsed.affected_people,
        })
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
      setParseNotice(translate('report.parseError'));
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
      saveCurrentReportOffline(translate('report.savedOfflineHeadline'));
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
          title: translate('report.validationAlertTitle', { summary: parsedError.summary }),
          messages: parsedError.messages,
          note: translate('report.validationAlertNote'),
        });
      } else {
        setSubmitAlert({
          type: 'server',
          title: translate('report.serverAlertTitle', { status: response.status, summary: parsedError.summary }),
          messages: parsedError.messages,
          note: translate('report.serverAlertNote'),
        });
      }
    } catch (error) {
      console.error('Network error — queuing offline:', error);
      saveCurrentReportOffline(translate('report.networkUnreachableHeadline'));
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
        <h1>{translate('report.pageTitle')}</h1>
        <div className="connectivity-controls">
          <span className={`conn-badge ${effectivelyOffline ? 'offline' : 'online'}`}>
            {effectivelyOffline ? <FiWifiOff /> : <FiWifi />}
            {effectivelyOffline ? translate('report.offlineModeBadge') : translate('report.onlineModeBadge')}
          </span>
          <label className="offline-sim-toggle">
            <input
              type="checkbox"
              checked={simulateOffline}
              onChange={(e) => setSimulateOffline(e.target.checked)}
            />
            {translate('report.simulateOffline')}
          </label>
        </div>
      </div>

      {/* Offline Queue Banner */}
      {queuedReports.length > 0 && (
        <section className="offline-queue-banner" aria-label={translate('report.offlineQueueAria')}>
          <div className="offline-queue-header">
            <div className="offline-queue-title">
              <span className="queue-status-dot" aria-hidden="true" />
              <strong>
                {queuedReports.length === 1
                  ? translate('report.queuedSingle', { count: queuedReports.length })
                  : translate('report.queuedPlural', { count: queuedReports.length })}
              </strong>
            </div>
            <button
              type="button"
              className="btn-sync-queue"
              disabled={effectivelyOffline || syncing}
              onClick={handleSyncNow}
            >
              <FiRefreshCw /> {syncing ? translate('report.syncingBtn') : translate('report.syncQueueBtn')}
            </button>
          </div>
          <div className="offline-queue-list">
            {queuedReports.map((item, idx) => {
              const hasError = Boolean(item._last_error);
              const isClientError = isClientErrorStatus(item._last_status);
              const itemKey = item._local_id || `queued-${idx}`;
              const statusLabel = isClientError
                ? translate('report.needsFixStatus', { error: item._last_error })
                : item._last_status
                  ? translate('report.syncFailedWithHttp', { status: item._last_status, error: item._last_error })
                  : translate('report.syncFailed', { error: item._last_error });

              return (
                <div className="offline-queue-item" key={itemKey}>
                  <div className="offline-queue-item-info">
                    <span className="offline-queue-item-title">
                      {item.title || translate('report.untitledIncident')}
                    </span>
                    {hasError ? (
                      <span className="queue-error-tag">{statusLabel}</span>
                    ) : (
                      <span className="queue-waiting-text">
                        {item._had_photo
                          ? translate('report.savedOfflineNoPhoto')
                          : translate('report.waitingToSync')}
                      </span>
                    )}
                  </div>
                  <div className="offline-queue-item-actions">
                    <button
                      type="button"
                      className="btn-queue-edit"
                      onClick={() => handleLoadQueuedReport(item)}
                    >
                      {translate('report.loadToEdit')}
                    </button>
                    <button
                      type="button"
                      className="btn-queue-remove"
                      onClick={() => handleRemoveQueuedReport(item._local_id)}
                    >
                      {translate('report.remove')}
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
            <h3><FiMessageSquare /> {translate('report.whatsappTitle')}</h3>
            <p>
              {translate('report.whatsappSubtitlePrefix')}
              <strong>{translate('report.whatsappLanguages')}</strong>
              {translate('report.whatsappSubtitleSuffix')}
            </p>
          </div>
          <div className="sample-wa-group">
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.en)}>
              {translate('report.sampleEn')}
            </button>
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.nd)}>
              {translate('report.sampleNd')}
            </button>
            <button type="button" className="btn-sample-wa" onClick={() => setRawMessage(SAMPLE_MESSAGES.sn)}>
              {translate('report.sampleSn')}
            </button>
          </div>
        </div>
        <div className="ingest-body">
          <textarea
            rows="2"
            value={rawMessage}
            onChange={(e) => setRawMessage(e.target.value)}
            placeholder={translate('report.whatsappPlaceholder')}
          />
          <button
            type="button"
            className="btn-parse-wa"
            disabled={parsing || !rawMessage.trim()}
            onClick={handleParseWhatsApp}
          >
            {parsing ? translate('report.parsingBtn') : translate('report.parseBtn')}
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
                      ? translate('portal.engineOpenRouter', { model: parseMeta.model || 'free' })
                      : translate('report.engineOffline')}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="report-form">
        <div className="form-group">
          <label>{translate('report.titleLabel')}</label>
          <input
            type="text"
            name="title"
            value={formData.title}
            onChange={handleChange}
            placeholder={translate('report.titlePlaceholder')}
            required
          />
        </div>

        <div className="form-row">
          <div className="form-group">
            <label>{translate('report.categoryLabel')}</label>
            <select name="category" value={formData.category} onChange={handleChange} required>
              <option value="flood">{translate('common.categories.flood')}</option>
              <option value="earthquake">{translate('common.categories.earthquake')}</option>
              <option value="fire">{translate('common.categories.fire')}</option>
              <option value="conflict">{translate('common.categories.conflict')}</option>
              <option value="displacement">{translate('common.categories.displacement')}</option>
              <option value="disease">{translate('common.categories.disease')}</option>
              <option value="infrastructure">{translate('common.categories.infrastructure')}</option>
              <option value="other">{translate('common.categories.other')}</option>
            </select>
          </div>

          <div className="form-group">
            <label>{translate('report.severityLabel')}</label>
            <select name="severity" value={formData.severity} onChange={handleChange} required>
              <option value="low">{translate('common.severities.low')}</option>
              <option value="medium">{translate('common.severities.medium')}</option>
              <option value="high">{translate('common.severities.high')}</option>
              <option value="critical">{translate('common.severities.critical')}</option>
            </select>
          </div>
        </div>

        <div className="form-group">
          <label>{translate('report.descriptionLabel')}</label>
          <textarea
            name="description"
            value={formData.description}
            onChange={handleChange}
            placeholder={translate('report.descriptionPlaceholder')}
            rows="4"
          />
        </div>

        <div className="form-group">
          <label>{translate('report.locationNameLabel')}</label>
          <input
            type="text"
            name="location_name"
            value={formData.location_name}
            onChange={handleChange}
            placeholder={translate('report.locationNamePlaceholder')}
            required
          />
        </div>

        <div className="location-section">
          <h3><FiMapPin /> {translate('report.locationCoordsHeading')}</h3>
          <div className="form-row">
            <div className="form-group">
              <label>{translate('report.latitudeLabel')}</label>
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
              <label>{translate('report.longitudeLabel')}</label>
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
              {translate('report.getCurrentLocationBtn')}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowMap(!showMap)}>
              {showMap ? translate('report.hideMapBtn') : translate('report.selectOnMapBtn')}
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
                {translate('report.mapInstructions')}
              </div>
            </div>
          )}
        </div>

        {/* SADD Humanitarian Impact Section */}
        <div className="sadd-section">
          <h3><FiUsers /> {translate('report.saddHeading')}</h3>
          <div className="form-row">
            <div className="form-group">
              <label>{translate('report.totalAffectedLabel')}</label>
              <input
                type="number"
                min="0"
                name="affected_people"
                value={formData.affected_people}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{translate('report.womenLabel')}</label>
              <input
                type="number"
                min="0"
                name="affected_women"
                value={formData.affected_women}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{translate('report.childrenLabel')}</label>
              <input
                type="number"
                min="0"
                name="affected_children"
                value={formData.affected_children}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{translate('report.elderlyLabel')}</label>
              <input
                type="number"
                min="0"
                name="affected_elderly"
                value={formData.affected_elderly}
                onChange={handleChange}
              />
            </div>
            <div className="form-group">
              <label>{translate('report.disabilitiesLabel')}</label>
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
            <label>{translate('report.estimatedDamageLabel')}</label>
            <input
              type="text"
              name="estimated_damage"
              value={formData.estimated_damage}
              onChange={handleChange}
              placeholder={translate('report.estimatedDamagePlaceholder')}
            />
          </div>
        </div>

        <div className="reporter-section">
          <h3><FiUser /> {translate('report.reporterHeading')}</h3>

          <div className="form-group">
            <label>{translate('report.reporterTypeLabel')}</label>
            <select name="reporter_type" value={formData.reporter_type} onChange={handleChange} required>
              <option value="individual">{translate('common.reporterTypes.individual')}</option>
              <option value="organization">{translate('common.reporterTypes.organization')}</option>
              <option value="emergency">{translate('common.reporterTypes.emergency')}</option>
              <option value="government">{translate('common.reporterTypes.government')}</option>
              <option value="media">{translate('common.reporterTypes.media')}</option>
              <option value="other">{translate('common.reporterTypes.other')}</option>
            </select>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>{translate('report.reportedByLabel')}</label>
              <input
                type="text"
                name="reported_by"
                value={formData.reported_by}
                onChange={handleChange}
                placeholder={translate('report.reportedByPlaceholder')}
                required
              />
            </div>
            {(formData.reporter_type === 'organization' || formData.reporter_type === 'emergency' || formData.reporter_type === 'government') && (
              <div className="form-group">
                <label>{translate('report.organizationLabel')}</label>
                <input
                  type="text"
                  name="reporter_organization"
                  value={formData.reporter_organization}
                  onChange={handleChange}
                  placeholder={translate('report.organizationPlaceholder')}
                />
              </div>
            )}
          </div>

          <div className="form-row">
            <div className="form-group">
              <label><FiPhone /> {translate('report.contactNumberLabel')}</label>
              <input
                type="tel"
                name="reporter_contact"
                value={formData.reporter_contact}
                onChange={handleChange}
                placeholder={translate('report.contactNumberPlaceholder')}
              />
            </div>
            <div className="form-group">
              <label><FiMail /> {translate('report.emailLabel')}</label>
              <input
                type="email"
                name="reporter_email"
                value={formData.reporter_email}
                onChange={handleChange}
                placeholder={translate('report.emailPlaceholder')}
              />
            </div>
          </div>
        </div>

        <div className="form-group">
          <label>{translate('report.photoLabel')}</label>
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
                {translate('report.photoNotSavedWarning')}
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
                  {translate('report.retrySubmitBtn')}
                </button>
                <button
                  type="button"
                  className="btn-alert-offline"
                  disabled={loading}
                  onClick={() =>
                    saveCurrentReportOffline(translate('report.savedOfflineServerHeadline'))
                  }
                >
                  {translate('report.saveOfflineInsteadBtn')}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading
              ? translate('report.submittingBtn')
              : effectivelyOffline
                ? translate('report.saveOfflineBtn')
                : translate('report.submitReportBtn')}
          </button>
          <button type="button" className="btn-secondary" onClick={() => navigate('/incidents')}>
            {translate('common.cancel')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default ReportIncident;
