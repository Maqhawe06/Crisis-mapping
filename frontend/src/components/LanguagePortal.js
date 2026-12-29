import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiGlobe,
  FiMessageCircle,
  FiSend,
  FiCheckCircle,
  FiArrowRight,
  FiAlertTriangle,
  FiX,
  FiExternalLink,
} from 'react-icons/fi';
import { useLanguage, TRANSLATIONS } from '../context/LanguageContext';
import { trackOutcome } from '../utils/analytics';
import {
  parseApiErrorResponse,
  isClientErrorStatus,
  enqueueOfflineReport,
} from '../utils/offlineQueue';
import './LanguagePortal.css';

const CATEGORY_OPTIONS = [
  { value: 'flood', label: 'Flood' },
  { value: 'earthquake', label: 'Earthquake' },
  { value: 'fire', label: 'Fire' },
  { value: 'conflict', label: 'Conflict' },
  { value: 'displacement', label: 'Displacement' },
  { value: 'disease', label: 'Disease' },
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'other', label: 'Other' },
];

const SEVERITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

function clampNonNegInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.floor(num);
}

function normalizeDraft(draft) {
  return {
    ...draft,
    title: draft.title ?? '',
    description: draft.description ?? '',
    category: draft.category || 'other',
    severity: draft.severity || 'medium',
    location_name: draft.location_name ?? '',
    latitude: draft.latitude ?? -20.15,
    longitude: draft.longitude ?? 28.5833,
    affected_people: clampNonNegInt(draft.affected_people),
    affected_women: clampNonNegInt(draft.affected_women),
    affected_children: clampNonNegInt(draft.affected_children),
    affected_elderly: clampNonNegInt(draft.affected_elderly),
    affected_disabilities: clampNonNegInt(draft.affected_disabilities),
  };
}

function LanguagePortal({ onIncidentCreated }) {
  const navigate = useNavigate();
  const { language, selectLanguage, isPortalOpen, closePortal, completeGateAndEnter, t } = useLanguage();

  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [activeDraft, setActiveDraft] = useState(null);
  const [reporterName, setReporterName] = useState('');
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  useEffect(() => {
    if (!isPortalOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePortal();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPortalOpen, closePortal]);

  if (!isPortalOpen) return null;

  const handleDraftFieldChange = (field, value) => {
    setActiveDraft((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleAffectedChange = (field, rawValue) => {
    const nextVal = rawValue === '' ? 0 : clampNonNegInt(rawValue);
    setActiveDraft((prev) => (prev ? { ...prev, [field]: nextVal } : prev));
  };

  const buildDraftPayload = (draft) => {
    const lat = Number(draft.latitude);
    const lng = Number(draft.longitude);
    return {
      title: String(draft.title || '').trim(),
      description: String(draft.description || ''),
      category: draft.category || 'other',
      severity: draft.severity || 'medium',
      latitude: lat,
      longitude: lng,
      location_name: String(draft.location_name || '').trim(),
      reported_by: reporterName.trim() || `AI Portal (${t.label})`,
      reporter_type: 'individual',
      affected_people: clampNonNegInt(draft.affected_people),
      affected_women: clampNonNegInt(draft.affected_women),
      affected_children: clampNonNegInt(draft.affected_children),
      affected_elderly: clampNonNegInt(draft.affected_elderly),
      affected_disabilities: clampNonNegInt(draft.affected_disabilities),
      source_channel: 'ai_portal',
    };
  };

  const validateDraft = (draft) => {
    const errors = [];
    if (!String(draft.title || '').trim()) {
      errors.push('Title is required');
    }
    if (!String(draft.location_name || '').trim()) {
      errors.push('Location Name is required');
    }
    const latRaw = String(draft.latitude ?? '').trim();
    const lngRaw = String(draft.longitude ?? '').trim();
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (!latRaw || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      errors.push('Latitude must be a number between -90 and 90');
    }
    if (!lngRaw || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      errors.push('Longitude must be a number between -180 and 180');
    }
    return errors;
  };

  const handleAskAi = async (textOverride) => {
    const promptText = (textOverride !== undefined ? textOverride : chatInput).trim();
    if (!promptText || sending) return;

    const userMsg = { role: 'user', text: promptText };
    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === undefined) setChatInput('');
    setSending(true);
    setSubmitSuccess(false);

    try {
      const response = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: promptText, language }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Assistant error');

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply,
          engine: data.engine,
          model: data.model,
        },
      ]);

      if (data.draft_report) {
        setActiveDraft(normalizeDraft(data.draft_report));
        setSubmitError(null);
      }

      trackOutcome('ai_portal_chat', {
        metadata: {
          language,
          engine: data.engine,
          has_draft: Boolean(data.draft_report),
        },
      });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: 'Connection issue reaching AI assistant — you can still enter the app and queue reports offline.',
          engine: 'offline',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSaveDraftOffline = (headline) => {
    if (!activeDraft) return;
    const validationErrors = validateDraft(activeDraft);
    if (validationErrors.length > 0) {
      setSubmitError({
        type: 'validation',
        title: `Could not queue report. Please fix the following: ${validationErrors.join('; ')}.`,
        messages: validationErrors,
        note: 'Note: This report was not queued offline. Please resolve the validation errors above and try again.',
      });
      return;
    }

    const payload = buildDraftPayload(activeDraft);
    enqueueOfflineReport(payload);
    setSubmitError({
      type: 'queued',
      title: headline || 'Saved to Offline Queue! It will auto-sync as soon as connectivity is restored.',
      messages: [],
      note: 'You can inspect or sync queued reports anytime from the Report Incident page.',
    });
  };

  const handleEditInFullForm = () => {
    if (!activeDraft) return;
    const prefillDraft = {
      ...activeDraft,
      affected_people: clampNonNegInt(activeDraft.affected_people),
      affected_women: clampNonNegInt(activeDraft.affected_women),
      affected_children: clampNonNegInt(activeDraft.affected_children),
      affected_elderly: clampNonNegInt(activeDraft.affected_elderly),
      affected_disabilities: clampNonNegInt(activeDraft.affected_disabilities),
      source_channel: 'ai_portal',
    };
    completeGateAndEnter(language);
    navigate('/report', {
      state: {
        prefillDraft,
        reporterName: reporterName.trim(),
      },
    });
  };

  const handleSubmitDraft = async () => {
    if (!activeDraft || submittingDraft) return;

    const validationErrors = validateDraft(activeDraft);
    if (validationErrors.length > 0) {
      setSubmitError({
        type: 'validation',
        title: `Could not submit report. Please fix the following: ${validationErrors.join('; ')}.`,
        messages: validationErrors,
        note: 'Note: This report was not queued offline. Please resolve the validation errors above and try again.',
      });
      return;
    }

    setSubmittingDraft(true);
    setSubmitError(null);

    const payload = buildDraftPayload(activeDraft);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueOfflineReport(payload);
      setSubmitError({
        type: 'queued',
        title: 'You are offline — report saved to Offline Queue and will auto-sync when connectivity returns.',
        messages: [],
        note: 'Your draft remains visible above if you want to review it or open the full form.',
      });
      setSubmittingDraft(false);
      return;
    }

    try {
      const formData = new FormData();
      Object.entries(payload).forEach(([key, val]) => {
        formData.append(key, val);
      });

      const res = await fetch('/api/incidents', {
        method: 'POST',
        body: formData,
      });

      if (res.ok) {
        setSubmitSuccess(true);
        setSubmitError(null);
        setActiveDraft(null);
        if (onIncidentCreated) onIncidentCreated();
        setTimeout(() => {
          completeGateAndEnter(language);
          navigate('/incidents');
        }, 900);
        return;
      }

      const parsedError = await parseApiErrorResponse(res);
      if (isClientErrorStatus(res.status)) {
        setSubmitError({
          type: 'validation',
          title: `Could not submit report. Please fix the following: ${parsedError.summary}.`,
          messages: parsedError.messages,
          note: 'Note: This report was not queued offline. Please resolve the validation errors above and try again.',
        });
      } else {
        setSubmitError({
          type: 'server',
          title: `Server error (HTTP ${res.status}): ${parsedError.summary}`,
          messages: parsedError.messages,
          note: 'Your draft edits are preserved. You can retry submitting now or save this report offline.',
        });
      }
    } catch (err) {
      console.error('Error submitting portal draft — queuing offline:', err);
      enqueueOfflineReport(payload);
      setSubmitError({
        type: 'queued',
        title: 'Network unreachable — report safely queued offline and will sync automatically.',
        messages: [],
        note: 'You can inspect or sync queued reports anytime from the Report Incident page.',
      });
    } finally {
      setSubmittingDraft(false);
    }
  };

  return (
    <div className="ai-portal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ai-portal-title">
      <div className="ai-portal-card">
        {/* Header */}
        <div className="ai-portal-header">
          <button
            type="button"
            className="ai-portal-close-btn"
            aria-label={t.closePortalLabel || 'Close AI Portal'}
            onClick={closePortal}
          >
            <FiX aria-hidden="true" />
          </button>
          <span className="ai-portal-badge">
            <FiGlobe aria-hidden="true" /> {t.portalBadge}
          </span>
          <h1 id="ai-portal-title">{t.portalWelcomeTitle}</h1>
          <p>{t.portalWelcomeSub}</p>
        </div>

        {/* Language Selection Cards */}
        <div className="lang-cards-grid" role="radiogroup" aria-label="Preferred language">
          {Object.values(TRANSLATIONS).map((opt) => {
            const selected = language === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => selectLanguage(opt.code)}
                className={`lang-choice-card ${selected ? 'selected' : ''}`}
              >
                <div className="lang-choice-top">
                  <span className="lang-code-pill">{opt.shortLabel}</span>
                  {selected && <FiCheckCircle className="lang-check-icon" aria-hidden="true" />}
                </div>
                <strong>{opt.label}</strong>
                <small>{opt.tagline}</small>
              </button>
            );
          })}
        </div>

        {/* Primary CTA to enter the app in chosen language */}
        <div className="portal-enter-row">
          <button
            type="button"
            className="btn-enter-app"
            onClick={() => completeGateAndEnter(language)}
          >
            {t.enterAppBtn} <FiArrowRight aria-hidden="true" />
          </button>
        </div>

        {/* Embedded AI Crisis Assistant inside the Portal */}
        <div className="portal-ai-box">
          <div className="portal-ai-header">
            <h3><FiMessageCircle aria-hidden="true" /> {t.askAiHeading}</h3>
            <div className="portal-quick-chips">
              <button
                type="button"
                className="portal-chip"
                onClick={() => handleAskAi(t.quickAskStatus)}
              >
                {t.quickAskStatus}
              </button>
              <button
                type="button"
                className="portal-chip urgent"
                onClick={() => handleAskAi(t.quickSampleReport)}
              >
                <FiAlertTriangle aria-hidden="true" /> {t.label} SOS Demo
              </button>
            </div>
          </div>

          {messages.length > 0 && (
            <div className="portal-chat-log" aria-live="polite">
              {messages.map((m, idx) => (
                <div key={idx} className={`portal-msg ${m.role}`}>
                  <div className="portal-msg-text">{m.text}</div>
                  {m.role === 'assistant' && m.engine && (
                    <span className="portal-msg-meta">
                      {m.engine === 'openrouter_ai'
                        ? `OpenRouter AI (${m.model || 'free'})`
                        : 'Multilingual Crisis Engine'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {activeDraft && (
            <div className="portal-draft-card">
              <div className="portal-draft-top">
                <strong>{t.draftDetectedTitle}</strong>
                <span className={`draft-sev sev-${activeDraft.severity}`}>{activeDraft.severity}</span>
              </div>

              {activeDraft.location_matched === false && (
                <div className="portal-location-warning" role="status">
                  <FiAlertTriangle aria-hidden="true" />
                  <span>
                    {t.unpinnedLocationWarning ||
                      'Location was not matched to a known place — defaulting to Bulawayo (-20.1500, 28.5833). Please verify coordinates below or open the full form to pin on the map.'}
                  </span>
                </div>
              )}

              <div className="portal-draft-fields">
                <div className="portal-draft-field">
                  <label htmlFor="portal-draft-title">Incident Title *</label>
                  <input
                    id="portal-draft-title"
                    name="title"
                    type="text"
                    value={activeDraft.title}
                    onChange={(e) => handleDraftFieldChange('title', e.target.value)}
                  />
                </div>

                <div className="portal-draft-grid">
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-category">Category</label>
                    <select
                      id="portal-draft-category"
                      name="category"
                      value={activeDraft.category}
                      onChange={(e) => handleDraftFieldChange('category', e.target.value)}
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-severity">Severity</label>
                    <select
                      id="portal-draft-severity"
                      name="severity"
                      value={activeDraft.severity}
                      onChange={(e) => handleDraftFieldChange('severity', e.target.value)}
                    >
                      {SEVERITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="portal-draft-field">
                  <label htmlFor="portal-draft-description">Description</label>
                  <textarea
                    id="portal-draft-description"
                    name="description"
                    rows="2"
                    value={activeDraft.description}
                    onChange={(e) => handleDraftFieldChange('description', e.target.value)}
                  />
                </div>

                <div className="portal-draft-field">
                  <label htmlFor="portal-draft-location">Location Name *</label>
                  <input
                    id="portal-draft-location"
                    name="location_name"
                    type="text"
                    value={activeDraft.location_name}
                    onChange={(e) => handleDraftFieldChange('location_name', e.target.value)}
                  />
                </div>

                <div className="portal-draft-grid">
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-lat">Latitude *</label>
                    <input
                      id="portal-draft-lat"
                      name="latitude"
                      type="number"
                      step="0.00001"
                      min="-90"
                      max="90"
                      value={activeDraft.latitude}
                      onChange={(e) => handleDraftFieldChange('latitude', e.target.value)}
                    />
                  </div>
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-lng">Longitude *</label>
                    <input
                      id="portal-draft-lng"
                      name="longitude"
                      type="number"
                      step="0.00001"
                      min="-180"
                      max="180"
                      value={activeDraft.longitude}
                      onChange={(e) => handleDraftFieldChange('longitude', e.target.value)}
                    />
                  </div>
                </div>

                <div className="portal-sadd-grid">
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-affected-people">Affected</label>
                    <input
                      id="portal-draft-affected-people"
                      name="affected_people"
                      type="number"
                      min="0"
                      value={activeDraft.affected_people}
                      onChange={(e) => handleAffectedChange('affected_people', e.target.value)}
                    />
                  </div>
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-affected-women">Women</label>
                    <input
                      id="portal-draft-affected-women"
                      name="affected_women"
                      type="number"
                      min="0"
                      value={activeDraft.affected_women}
                      onChange={(e) => handleAffectedChange('affected_women', e.target.value)}
                    />
                  </div>
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-affected-children">Children</label>
                    <input
                      id="portal-draft-affected-children"
                      name="affected_children"
                      type="number"
                      min="0"
                      value={activeDraft.affected_children}
                      onChange={(e) => handleAffectedChange('affected_children', e.target.value)}
                    />
                  </div>
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-affected-elderly">Elderly</label>
                    <input
                      id="portal-draft-affected-elderly"
                      name="affected_elderly"
                      type="number"
                      min="0"
                      value={activeDraft.affected_elderly}
                      onChange={(e) => handleAffectedChange('affected_elderly', e.target.value)}
                    />
                  </div>
                  <div className="portal-draft-field">
                    <label htmlFor="portal-draft-affected-pwd">PWD</label>
                    <input
                      id="portal-draft-affected-pwd"
                      name="affected_disabilities"
                      type="number"
                      min="0"
                      value={activeDraft.affected_disabilities}
                      onChange={(e) => handleAffectedChange('affected_disabilities', e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className={`portal-submit-alert portal-submit-alert-${submitError.type}`}
                >
                  <p className="portal-submit-alert-title">{submitError.title}</p>
                  {submitError.messages && submitError.messages.length > 1 && (
                    <ul className="portal-submit-alert-list">
                      {submitError.messages.map((msg, idx) => (
                        <li key={`${msg}-${idx}`}>{msg}</li>
                      ))}
                    </ul>
                  )}
                  {submitError.note && (
                    <p className="portal-submit-alert-note">{submitError.note}</p>
                  )}
                  {submitError.type === 'server' && (
                    <div className="portal-submit-alert-actions">
                      <button
                        type="button"
                        className="btn-portal-retry"
                        disabled={submittingDraft}
                        onClick={handleSubmitDraft}
                      >
                        Retry Submit
                      </button>
                      <button
                        type="button"
                        className="btn-portal-save-offline"
                        disabled={submittingDraft}
                        onClick={() =>
                          handleSaveDraftOffline(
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

              <div className="portal-draft-actions">
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder="Your name / organization (optional)"
                  aria-label="Your name or organization"
                  className="portal-reporter-input"
                />
                <button
                  type="button"
                  className="btn-edit-full-form"
                  disabled={submittingDraft}
                  onClick={handleEditInFullForm}
                >
                  <FiExternalLink aria-hidden="true" /> {t.editInFullFormBtn || 'Edit in Full Form'}
                </button>
                <button
                  type="button"
                  className="btn-submit-draft"
                  disabled={submittingDraft}
                  onClick={handleSubmitDraft}
                >
                  {submittingDraft ? t.submittingDraftBtn : t.submitDraftBtn}
                </button>
              </div>
            </div>
          )}

          {submitSuccess && (
            <div className="portal-submit-ok" role="status">
              <FiCheckCircle aria-hidden="true" /> {t.draftSubmittedMsg}
            </div>
          )}

          <form
            className="portal-chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              handleAskAi();
            }}
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={t.aiPlaceholder}
              aria-label={t.aiPlaceholder}
            />
            <button type="submit" disabled={sending || !chatInput.trim()}>
              <FiSend aria-hidden="true" /> {sending ? t.sendingBtn : t.sendBtn}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default LanguagePortal;
