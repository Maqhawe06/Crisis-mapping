import React, { useState, useEffect, useRef, useCallback } from 'react';
import './ContactModal.css';
import { FiX, FiMail, FiUser, FiCheck } from 'react-icons/fi';

const CATEGORY_OPTIONS = [
  { value: 'flood', label: 'Flood' },
  { value: 'fire', label: 'Fire' },
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'disease', label: 'Disease' },
  { value: 'earthquake', label: 'Earthquake' },
  { value: 'conflict', label: 'Conflict' },
  { value: 'displacement', label: 'Displacement' },
  { value: 'other', label: 'Other' },
];

const SEVERITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

const INITIAL_FORM_DATA = {
  name: '',
  email: '',
  area_filter: '',
  categories: ['flood', 'fire', 'infrastructure', 'disease'],
  min_severity: 'high',
  subscription_type: 'alerts',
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

function formatCategoryLabels(values = []) {
  if (!Array.isArray(values) || values.length === 0) {
    return 'All categories';
  }
  const map = new Map(CATEGORY_OPTIONS.map((c) => [c.value, c.label]));
  return values.map((v) => map.get(v) || v).join(', ');
}

function formatSeverityLabel(value = 'low') {
  const found = SEVERITY_OPTIONS.find((s) => s.value === value);
  return found ? found.label : value;
}

function ContactModal({ isOpen, onClose, onSuccess }) {
  const [formData, setFormData] = useState(INITIAL_FORM_DATA);
  const [mode, setMode] = useState('register'); // 'register' | 'request_link'
  const [manageEmail, setManageEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [successInfo, setSuccessInfo] = useState(null);
  const [error, setError] = useState('');

  const modalRef = useRef(null);
  const previousFocusRef = useRef(null);
  const doneButtonRef = useRef(null);

  const handleClose = useCallback(() => {
    setSuccess(false);
    setSuccessInfo(null);
    setError('');
    setMode('register');
    setManageEmail('');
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
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const toggleCategory = (categoryValue) => {
    setFormData((prev) => {
      const exists = prev.categories.includes(categoryValue);
      return {
        ...prev,
        categories: exists
          ? prev.categories.filter((c) => c !== categoryValue)
          : [...prev.categories, categoryValue],
      };
    });
  };

  const selectSeverity = (severityValue) => {
    setFormData((prev) => ({
      ...prev,
      min_severity: severityValue,
    }));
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
        if (data.already_registered) {
          setSuccessInfo({
            type: 'already_registered',
            heading: 'Preference Link Sent',
            message:
              data.message ||
              'This email is already subscribed. We sent a link to manage your alert preferences or unsubscribe.',
            managePath: data.manage_path || null,
          });
        } else {
          setSuccessInfo({
            type: 'registered',
            heading: 'Thank you for registering!',
            contact: data.contact || formData,
            managePath: data.manage_path || null,
          });
          if (onSuccess) {
            onSuccess(data.contact);
          }
        }
      } else {
        setError(data.error || 'Failed to register. Please try again.');
      }
    } catch (err) {
      console.error('Error registering contact:', err);
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestManageLink = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/contacts/request-manage-link', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: manageEmail }),
      });

      const data = await response.json();
      if (response.ok) {
        setSuccess(true);
        setSuccessInfo({
          type: 'manage_link_requested',
          heading: 'Check Your Email',
          message:
            data.message ||
            'If that email address is registered, we have sent a link to manage preferences or unsubscribe.',
          managePath: data.manage_path || null,
        });
      } else {
        setError(data.error || 'Failed to send management link. Please try again.');
      }
    } catch (err) {
      console.error('Error requesting manage link:', err);
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const activeContact = successInfo?.contact || formData;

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
              <h3>{successInfo?.heading || 'Thank you for registering!'}</h3>
              {successInfo?.type === 'registered' ? (
                <>
                  <p>You will receive targeted crisis alerts matching your selected filters.</p>
                  <div className="active-filters-summary">
                    <div className="filter-summary-row">
                      <strong>Area / Ward:</strong>{' '}
                      <span>{activeContact.area_filter || 'All areas'}</span>
                    </div>
                    <div className="filter-summary-row">
                      <strong>Categories:</strong>{' '}
                      <span>{formatCategoryLabels(activeContact.categories)}</span>
                    </div>
                    <div className="filter-summary-row">
                      <strong>Minimum Severity:</strong>{' '}
                      <span>{formatSeverityLabel(activeContact.min_severity)}</span>
                    </div>
                  </div>
                  <p className="manage-hint-text">
                    Every alert email includes a one-click link to update your preferences or
                    unsubscribe anytime.
                  </p>
                </>
              ) : (
                <p>{successInfo?.message}</p>
              )}
              {successInfo?.managePath && (
                <p className="dry-run-manage-path">
                  Direct preference link (local mode): <code>{successInfo.managePath}</code>
                </p>
              )}
              <button
                type="button"
                className="btn-primary success-done-btn"
                ref={doneButtonRef}
                onClick={handleClose}
              >
                Done
              </button>
            </div>
          ) : mode === 'request_link' ? (
            <>
              <p className="modal-description">
                Enter your subscribed email address and we will send you a link to edit your alert
                filters or unsubscribe in one click.
              </p>

              <form onSubmit={handleRequestManageLink} className="contact-form">
                <div className="form-group">
                  <label htmlFor="manage-email">
                    <FiMail aria-hidden="true" /> Email Address <span className="required-star">*</span>
                  </label>
                  <input
                    id="manage-email"
                    type="email"
                    name="manageEmail"
                    value={manageEmail}
                    onChange={(e) => setManageEmail(e.target.value)}
                    placeholder="your.email@example.com"
                    required
                  />
                </div>

                {error && <div className="error-message">{error}</div>}

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setMode('register');
                      setError('');
                    }}
                  >
                    Back
                  </button>
                  <button type="submit" className="btn-primary" disabled={loading}>
                    {loading ? 'Sending...' : 'Send Manage Link'}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <p className="modal-description">
                Register to receive important updates about crisis situations, emergency alerts,
                and response efforts in your community.
              </p>

              <form onSubmit={handleSubmit} className="contact-form">
                <div className="form-row-two-col">
                  <div className="form-group">
                    <label htmlFor="contact-name">
                      <FiUser aria-hidden="true" /> Full Name{' '}
                      <span className="required-star">*</span>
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
                      <FiMail aria-hidden="true" /> Email Address{' '}
                      <span className="required-star">*</span>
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
                </div>

                <div className="form-group">
                  <label htmlFor="contact-area-filter">Area or Ward</label>
                  <input
                    id="contact-area-filter"
                    type="text"
                    name="area_filter"
                    value={formData.area_filter}
                    onChange={handleChange}
                    placeholder="e.g. Cowdray Park, Khami, Ward 14 (optional)"
                  />
                </div>

                <div className="form-group">
                  <span className="field-label" id="contact-categories-label">
                    Incident Categories
                  </span>
                  <div
                    className="category-pill-grid"
                    role="group"
                    aria-labelledby="contact-categories-label"
                  >
                    {CATEGORY_OPTIONS.map((cat) => {
                      const isSelected = formData.categories.includes(cat.value);
                      return (
                        <button
                          key={cat.value}
                          type="button"
                          className={`category-pill${isSelected ? ' selected' : ''}`}
                          aria-pressed={isSelected}
                          onClick={() => toggleCategory(cat.value)}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="form-group">
                  <span className="field-label" id="contact-severity-label">
                    Minimum Severity
                  </span>
                  <div
                    className="severity-segmented-control"
                    role="group"
                    aria-labelledby="contact-severity-label"
                  >
                    {SEVERITY_OPTIONS.map((sev) => {
                      const isActive = formData.min_severity === sev.value;
                      return (
                        <button
                          key={sev.value}
                          type="button"
                          className={`severity-segment${isActive ? ' active' : ''}`}
                          aria-pressed={isActive}
                          onClick={() => selectSeverity(sev.value)}
                        >
                          {sev.label}
                        </button>
                      );
                    })}
                  </div>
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

                <div className="manage-link-row">
                  <button
                    type="button"
                    className="manage-link-trigger"
                    onClick={() => {
                      setManageEmail(formData.email);
                      setError('');
                      setMode('request_link');
                    }}
                  >
                    Already subscribed? Email me a link to manage or unsubscribe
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
