import React, { useState, useEffect, useRef, useCallback } from 'react';
import './ContactModal.css';
import { FiX, FiMail, FiUser, FiCheck } from 'react-icons/fi';

const INITIAL_FORM_DATA = {
  name: '',
  email: '',
  subscription_type: 'newsletter',
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (el.closest('[hidden]')) {
      return false;
    }
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function ContactModal({ isOpen, onClose, onSuccess }) {
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const modalRef = useRef(null);
  const previousFocusRef = useRef(null);
  const doneButtonRef = useRef(null);

  const handleClose = useCallback(() => {
    setSuccess(false);
    setError('');
    setFormData(INITIAL_FORM_DATA);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const modalElement = modalRef.current;
    if (modalElement) {
      const focusable = getFocusableElements(modalElement);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        modalElement.focus();
      }
    }

    return () => {
      const trigger = previousFocusRef.current;
      previousFocusRef.current = null;
      if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
        trigger.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
        return;
      }

      if (e.key === 'Tab') {
        const modalElement = modalRef.current;
        if (!modalElement) return;

        const focusable = getFocusableElements(modalElement);
        if (focusable.length === 0) {
          e.preventDefault();
          modalElement.focus();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const insideModal = modalElement.contains(active) && active !== modalElement;

        if (e.shiftKey) {
          if (!insideModal || active === first) {
            e.preventDefault();
            last.focus();
          }
        } else if (!insideModal || active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleClose]);

  useEffect(() => {
    if (isOpen && success && doneButtonRef.current) {
      doneButtonRef.current.focus();
    }
  }, [isOpen, success]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData({
      ...formData,
      [name]: value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      if (response.ok) {
        setSuccess(true);
        if (onSuccess) {
          onSuccess(data.contact);
        }
      } else {
        setError(data.error || 'Failed to register. Please try again.');
      }
    } catch (error) {
      console.error('Error registering contact:', error);
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={handleClose}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-modal-title"
        ref={modalRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="contact-modal-title">
            <FiMail aria-hidden="true" /> Stay Informed
          </h2>
          <button
            type="button"
            className="close-button"
            aria-label="Close modal"
            onClick={handleClose}
          >
            <FiX aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          {success ? (
            <div className="success-message" role="status">
              <FiCheck className="success-icon" aria-hidden="true" />
              <h3>Thank you for registering!</h3>
              <p>You will receive updates about crisis situations in your area.</p>
              <button
                type="button"
                className="btn-primary success-done-btn"
                ref={doneButtonRef}
                onClick={handleClose}
              >
                Done
              </button>
            </div>
          ) : (
            <>
              <p className="modal-description">
                Register to receive important updates about crisis situations, emergency alerts, and
                response efforts in your community.
              </p>

              <form onSubmit={handleSubmit} className="contact-form">
                <div className="form-group">
                  <label htmlFor="contact-name">
                    <FiUser aria-hidden="true" /> Full Name *
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleChange}
                    placeholder="Enter your full name"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="contact-email">
                    <FiMail aria-hidden="true" /> Email Address *
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder="your.email@example.com"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="contact-subscription-type">Subscription Type</label>
                  <select
                    id="contact-subscription-type"
                    name="subscription_type"
                    value={formData.subscription_type}
                    onChange={handleChange}
                  >
                    <option value="newsletter">Newsletter Updates</option>
                    <option value="alerts">Emergency Alerts Only</option>
                    <option value="updates">Response Updates</option>
                    <option value="all">All Communications</option>
                  </select>
                </div>

                {error && <div className="error-message">{error}</div>}

                <div className="form-actions">
                  <button type="button" className="btn-secondary" onClick={handleClose}>
                    Cancel
                  </button>
                  <button type="submit" className="btn-primary" disabled={loading}>
                    {loading ? 'Registering...' : 'Register'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default ContactModal;
