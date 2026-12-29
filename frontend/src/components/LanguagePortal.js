import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiMessageCircle,
  FiSend,
  FiCheckCircle,
  FiAlertTriangle,
  FiAlertCircle,
  FiX,
  FiRefreshCw,
} from 'react-icons/fi';
import { useLanguage, TRANSLATIONS } from '../context/LanguageContext';
import { trackOutcome } from '../utils/analytics';
import './LanguagePortal.css';

function LanguagePortal({ onIncidentCreated }) {
  const navigate = useNavigate();
  const { language, selectLanguage, isPortalOpen, closePortal, t, formatText } = useLanguage();

  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [activeDraft, setActiveDraft] = useState(null);
  const [reporterName, setReporterName] = useState('');
  const [submittingDraft, setSubmittingDraft] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);
  const previousFocusRef = useRef(null);
  const chatEndRef = useRef(null);

  const handleClose = useCallback(() => {
    closePortal();
  }, [closePortal]);

  // Manage focus into the drawer on open and return focus to trigger on close
  useEffect(() => {
    if (!isPortalOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (closeBtnRef.current) {
      closeBtnRef.current.focus();
    } else if (drawerRef.current) {
      drawerRef.current.focus();
    }

    return () => {
      const trigger = previousFocusRef.current;
      previousFocusRef.current = null;
      if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
        trigger.focus();
      }
    };
  }, [isPortalOpen]);

  // Close drawer on Escape key
  useEffect(() => {
    if (!isPortalOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPortalOpen, handleClose]);

  useEffect(() => {
    if (chatEndRef.current && typeof chatEndRef.current.scrollIntoView === 'function') {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeDraft, submitError, submitSuccess]);

  if (!isPortalOpen) return null;

  const handleAskAi = async (textOverride) => {
    const promptText = (textOverride !== undefined ? textOverride : chatInput).trim();
    if (!promptText || sending) return;

    const userMsg = { role: 'user', text: promptText };
    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === undefined) setChatInput('');
    setSending(true);
    setSubmitSuccess(false);
    setSubmitError('');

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
        setSubmitError('');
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
          text: t.portal.connectionError,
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
    setSubmitError('');

    try {
      const formData = new FormData();
      formData.append('title', activeDraft.title);
      formData.append('description', activeDraft.description);
      formData.append('category', activeDraft.category);
      formData.append('severity', activeDraft.severity);
      formData.append('latitude', activeDraft.latitude);
      formData.append('longitude', activeDraft.longitude);
      formData.append('location_name', activeDraft.location_name);
      formData.append('reported_by', reporterName.trim() || `${t.portal.drawerTitle} (${t.label})`);
      formData.append('reporter_type', 'individual');
      formData.append('affected_people', activeDraft.affected_people || 0);
      formData.append('affected_women', activeDraft.affected_women || 0);
      formData.append('affected_children', activeDraft.affected_children || 0);
      formData.append('affected_elderly', activeDraft.affected_elderly || 0);
      formData.append('affected_disabilities', activeDraft.affected_disabilities || 0);
      formData.append('source_channel', 'web_ai_portal');

      const res = await fetch('/api/incidents', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      setSubmitSuccess(true);
      setActiveDraft(null);
      setSubmitError('');
      if (onIncidentCreated) onIncidentCreated();
      setTimeout(() => {
        closePortal();
        navigate('/incidents');
      }, 900);
    } catch (err) {
      console.error('Error submitting portal draft:', err);
      setSubmitError(t.portal.submitError);
    } finally {
      setSubmittingDraft(false);
    }
  };

  const localizedCategory = activeDraft
    ? (t.common.categories[activeDraft.category] || activeDraft.category).toUpperCase()
    : '';
  const localizedSeverity = activeDraft
    ? t.common.severities[activeDraft.severity] || activeDraft.severity
    : '';

  return (
    <div
      className="ai-drawer-backdrop"
      onClick={handleClose}
      data-testid="ai-drawer-backdrop"
    >
      <aside
        id="ai-assistant-drawer"
        className="ai-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-drawer-title"
        ref={drawerRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="ai-drawer-header">
          <div className="ai-drawer-title-group">
            <FiMessageCircle className="ai-drawer-icon" aria-hidden="true" />
            <h2 id="ai-drawer-title">{t.portal.drawerTitle}</h2>
          </div>

          <div className="ai-drawer-header-actions">
            <div className="ai-drawer-lang-pills" role="group" aria-label={t.portal.languageLabel}>
              {Object.values(TRANSLATIONS).map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => selectLanguage(opt.code)}
                  className={`ai-lang-pill ${language === opt.code ? 'active' : ''}`}
                  aria-pressed={language === opt.code}
                >
                  {opt.shortLabel}
                </button>
              ))}
            </div>
            <button
              type="button"
              ref={closeBtnRef}
              className="ai-drawer-close-btn"
              aria-label={t.portal.closeDrawer}
              onClick={handleClose}
            >
              <FiX aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Drawer Body */}
        <div className="ai-drawer-body">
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
              <FiAlertTriangle aria-hidden="true" /> {t.portal.sosDemoLabel}
            </button>
          </div>

          {messages.length === 0 && (
            <div className="ai-drawer-welcome">
              <p>{t.portal.welcomeHint}</p>
            </div>
          )}

          {messages.length > 0 && (
            <div className="portal-chat-log" aria-live="polite">
              {messages.map((m, idx) => (
                <div key={idx} className={`portal-msg ${m.role}`}>
                  <div className="portal-msg-text">{m.text}</div>
                  {m.role === 'assistant' && m.engine && (
                    <span className="portal-msg-meta">
                      {m.engine === 'openrouter_ai'
                        ? formatText(t.portal.engineOpenRouter, { model: m.model || 'free' })
                        : t.portal.engineLocal}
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
                <span className={`draft-sev sev-${activeDraft.severity}`}>{localizedSeverity}</span>
              </div>
              <p className="portal-draft-summary">
                <strong>{localizedCategory}</strong> • {activeDraft.location_name} • {t.portal.affectedLabel}: {activeDraft.affected_people}
                {activeDraft.affected_children > 0
                  ? ` (${t.portal.childrenLabel}: ${activeDraft.affected_children})`
                  : ''}
              </p>

              {submitError && (
                <div className="portal-submit-error" role="alert">
                  <div className="portal-submit-error-msg">
                    <FiAlertCircle aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                  <button
                    type="button"
                    className="btn-retry-draft"
                    disabled={submittingDraft}
                    onClick={handleSubmitDraft}
                  >
                    <FiRefreshCw aria-hidden="true" /> {t.portal.retrySubmitBtn}
                  </button>
                </div>
              )}

              <div className="portal-draft-actions">
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder={t.portal.reporterPlaceholder}
                  aria-label={t.portal.reporterPlaceholder}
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
            <div className="portal-submit-ok" role="status">
              <FiCheckCircle aria-hidden="true" /> {t.draftSubmittedMsg}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>

        {/* Sticky Bottom Chat Input Bar */}
        <div className="ai-drawer-footer">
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
      </aside>
    </div>
  );
}

export default LanguagePortal;
