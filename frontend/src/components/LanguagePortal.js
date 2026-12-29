import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiGlobe, FiMessageCircle, FiSend, FiCheckCircle, FiArrowRight, FiAlertTriangle } from 'react-icons/fi';
import { useLanguage, TRANSLATIONS } from '../context/LanguageContext';
import { trackOutcome } from '../utils/analytics';
import './LanguagePortal.css';

function LanguagePortal({ onIncidentCreated }) {
  const navigate = useNavigate();
  const { language, selectLanguage, isPortalOpen, completeGateAndEnter, t, translate } = useLanguage();

  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [activeDraft, setActiveDraft] = useState(null);
  const [reporterName, setReporterName] = useState('');
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  if (!isPortalOpen) return null;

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
        setActiveDraft(data.draft_report);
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
          text: translate('portal.connectionError'),
          engine: 'offline',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmitDraft = async () => {
    if (!activeDraft || submittingDraft) return;
    setSubmittingDraft(true);
    try {
      const formData = new FormData();
      formData.append('title', activeDraft.title);
      formData.append('description', activeDraft.description);
      formData.append('category', activeDraft.category);
      formData.append('severity', activeDraft.severity);
      formData.append('latitude', activeDraft.latitude);
      formData.append('longitude', activeDraft.longitude);
      formData.append('location_name', activeDraft.location_name);
      formData.append('reported_by', reporterName.trim() || `AI Portal (${t.label})`);
      formData.append('reporter_type', 'individual');
      formData.append('affected_people', activeDraft.affected_people || 0);
      formData.append('affected_women', activeDraft.affected_women || 0);
      formData.append('affected_children', activeDraft.affected_children || 0);
      formData.append('affected_elderly', activeDraft.affected_elderly || 0);
      formData.append('affected_disabilities', activeDraft.affected_disabilities || 0);
      formData.append('source_channel', 'whatsapp');

      const res = await fetch('/api/incidents', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) throw new Error('Submission failed');

      setSubmitSuccess(true);
      setActiveDraft(null);
      if (onIncidentCreated) onIncidentCreated();
      setTimeout(() => {
        completeGateAndEnter(language);
        navigate('/incidents');
      }, 900);
    } catch (err) {
      console.error('Error submitting portal draft:', err);
    } finally {
      setSubmittingDraft(false);
    }
  };

  return (
    <div className="ai-portal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ai-portal-title">
      <div className="ai-portal-card">
        {/* Header */}
        <div className="ai-portal-header">
          <span className="ai-portal-badge">
            <FiGlobe /> {t.portalBadge}
          </span>
          <h1 id="ai-portal-title">{t.portalWelcomeTitle}</h1>
          <p>{t.portalWelcomeSub}</p>
        </div>

        {/* Language Selection Cards */}
        <div className="lang-cards-grid" role="radiogroup" aria-label={translate('portal.preferredLanguageAria')}>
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
                  {selected && <FiCheckCircle className="lang-check-icon" />}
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
            {t.enterAppBtn} <FiArrowRight />
          </button>
        </div>

        {/* Embedded AI Crisis Assistant inside the Portal */}
        <div className="portal-ai-box">
          <div className="portal-ai-header">
            <h3><FiMessageCircle /> {t.askAiHeading}</h3>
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
                <FiAlertTriangle /> {translate('portal.sosDemoBtn', { language: t.label })}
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
                        ? translate('portal.engineOpenRouter', { model: m.model || 'free' })
                        : translate('portal.engineMultilingual')}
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
                <span className={`draft-sev sev-${activeDraft.severity}`}>
                  {t.common.severities[activeDraft.severity] || activeDraft.severity}
                </span>
              </div>
              <p className="portal-draft-summary">
                <strong>{(t.common.categories[activeDraft.category] || activeDraft.category).toUpperCase()}</strong> • {activeDraft.location_name} • {translate('portal.draftAffected', { count: activeDraft.affected_people })}
                {activeDraft.affected_children > 0
                  ? translate('portal.draftChildren', { count: activeDraft.affected_children })
                  : ''}
              </p>
              <div className="portal-draft-actions">
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder={translate('portal.reporterInputPlaceholder')}
                  className="portal-reporter-input"
                />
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
            <div className="portal-submit-ok">
              <FiCheckCircle /> {t.draftSubmittedMsg}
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
              <FiSend /> {sending ? t.sendingBtn : t.sendBtn}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default LanguagePortal;
