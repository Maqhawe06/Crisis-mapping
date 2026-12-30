import React, { useState, useEffect, useRef } from 'react';
import { FiShield, FiLock, FiX } from 'react-icons/fi';
import { loginEoc } from '../utils/auth';
import './EocLoginModal.css';

function EocLoginModal({ isOpen, onClose, onAuthenticated }) {
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setPasscode('');
      setError('');
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
        }
      }, 0);
    }
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!passcode.trim() || submitting) {
      return;
    }

    try {
      setSubmitting(true);
      setError('');
      await loginEoc(passcode.trim());
      if (onAuthenticated) {
        onAuthenticated();
      }
      onClose();
    } catch (err) {
      setError(err?.message || 'Unable to verify EOC credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="eoc-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="eoc-login-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="eoc-modal-content">
        <div className="eoc-modal-header">
          <h2 id="eoc-login-title">
            <FiShield /> EOC Commander Authentication
          </h2>
          <button
            type="button"
            className="eoc-close-btn"
            aria-label="Close EOC login dialog"
            onClick={onClose}
            disabled={submitting}
          >
            <FiX />
          </button>
        </div>

        <div className="eoc-modal-body">
          <p className="eoc-modal-description">
            Public View enforces Do No Harm privacy redaction by default. Enter the server-verified
            EOC access code to unlock full operational details and exact coordinates.
          </p>

          <form onSubmit={handleSubmit} className="eoc-login-form">
            <div className="eoc-form-group">
              <label htmlFor="eoc-access-code">
                <FiLock /> EOC Access Code
              </label>
              <input
                ref={inputRef}
                id="eoc-access-code"
                type="password"
                autoComplete="current-password"
                placeholder="Enter EOC access code"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                disabled={submitting}
                required
              />
            </div>

            {error && (
              <div className="eoc-error-message" role="alert">
                {error}
              </div>
            )}

            <div className="eoc-form-actions">
              <button
                type="button"
                className="eoc-btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Stay in Public View
              </button>
              <button
                type="submit"
                className="eoc-btn-primary"
                disabled={submitting || !passcode.trim()}
              >
                {submitting ? 'Verifying...' : 'Unlock EOC Mode'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export default EocLoginModal;
