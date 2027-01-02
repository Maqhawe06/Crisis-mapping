import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { FiMail, FiCheckCircle, FiBellOff, FiBell, FiAlertCircle, FiArrowLeft } from 'react-icons/fi';
import './ManageSubscription.css';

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

function ManageSubscription() {
  const { token } = useParams();
  const [searchParams] = useSearchParams();
  const actionParam = searchParams.get('action');

  const [contact, setContact] = useState(null);
  const [areaFilter, setAreaFilter] = useState('');
  const [categories, setCategories] = useState([]);
  const [minSeverity, setMinSeverity] = useState('low');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');

  const applyUpdate = useCallback(
    async (payload) => {
      setSaving(true);
      setError('');
      setStatusMessage('');

      try {
        const response = await fetch(`/api/contacts/manage/${encodeURIComponent(token)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await response.json();

        if (!response.ok) {
          setError(data.error || 'Failed to update subscription preferences.');
          return;
        }

        setContact(data.contact);
        setAreaFilter(data.contact.area_filter || '');
        setCategories(Array.isArray(data.contact.categories) ? data.contact.categories : []);
        setMinSeverity(data.contact.min_severity || 'low');
        setStatusMessage(data.message || 'Your alert preferences have been updated.');
      } catch (err) {
        console.error('Error updating subscription:', err);
        setError('Network error while saving preferences.');
      } finally {
        setSaving(false);
      }
    },
    [token]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadSubscription() {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/contacts/manage/${encodeURIComponent(token)}`);
        const data = await response.json();

        if (cancelled) return;

        if (!response.ok) {
          setError(data.error || 'Subscription management link is invalid or expired.');
          setContact(null);
          return;
        }

        const loaded = data.contact;
        setContact(loaded);
        setAreaFilter(loaded.area_filter || '');
        setCategories(Array.isArray(loaded.categories) ? loaded.categories : []);
        setMinSeverity(loaded.min_severity || 'low');

        if (actionParam === 'unsubscribe' && loaded.is_active) {
          await applyUpdate({ is_active: false });
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading subscription:', err);
          setError('Unable to load your subscription details. Please try again.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadSubscription();
    return () => {
      cancelled = true;
    };
  }, [token, actionParam, applyUpdate]);

  const toggleCategory = (value) => {
    setCategories((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const handleSavePreferences = (e) => {
    e.preventDefault();
    applyUpdate({
      area_filter: areaFilter,
      categories,
      min_severity: minSeverity,
      is_active: true,
    });
  };

  const handleUnsubscribe = () => {
    applyUpdate({ is_active: false });
  };

  const handleResubscribe = () => {
    applyUpdate({
      area_filter: areaFilter,
      categories,
      min_severity: minSeverity,
      is_active: true,
    });
  };

  if (loading) {
    return (
      <div className="manage-subscription-page">
        <div className="manage-card">
          <p className="manage-loading">Loading your alert preferences...</p>
        </div>
      </div>
    );
  }

  if (!contact) {
    return (
      <div className="manage-subscription-page">
        <div className="manage-card manage-error-card">
          <FiAlertCircle className="manage-error-icon" aria-hidden="true" />
          <h1>Invalid Management Link</h1>
          <p>{error || 'We could not find a subscription matching this link.'}</p>
          <Link to="/" className="manage-back-link">
            <FiArrowLeft aria-hidden="true" /> Return to Crisis Mapping
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="manage-subscription-page">
      <div className="manage-card">
        <div className="manage-header">
          <div>
            <h1>
              <FiMail aria-hidden="true" /> Alert Preferences
            </h1>
            <p className="manage-subscriber-meta">
              {contact.name} ({contact.email})
            </p>
          </div>
          <span className={`manage-status-badge ${contact.is_active ? 'active' : 'inactive'}`}>
            {contact.is_active ? 'Active' : 'Unsubscribed'}
          </span>
        </div>

        {statusMessage && (
          <div className="manage-status-banner" role="status">
            <FiCheckCircle aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {error && (
          <div className="manage-error-banner" role="alert">
            <FiAlertCircle aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {!contact.is_active && (
          <div className="manage-unsubscribed-notice">
            <FiBellOff aria-hidden="true" />
            <div>
              <strong>Alerts are currently paused for this email.</strong>
              <p>You will not receive crisis alert emails unless you reactivate below.</p>
            </div>
          </div>
        )}

        <form onSubmit={handleSavePreferences} className="manage-form">
          <div className="manage-field">
            <label htmlFor="manage-area-filter">Area or Ward</label>
            <input
              id="manage-area-filter"
              type="text"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              placeholder="e.g. Cowdray Park, Khami, Ward 14 (leave blank for all areas)"
            />
          </div>

          <div className="manage-field">
            <span className="manage-field-label" id="manage-categories-label">
              Incident Categories (leave all unselected for all categories)
            </span>
            <div
              className="manage-category-grid"
              role="group"
              aria-labelledby="manage-categories-label"
            >
              {CATEGORY_OPTIONS.map((cat) => {
                const isSelected = categories.includes(cat.value);
                return (
                  <button
                    key={cat.value}
                    type="button"
                    className={`manage-category-pill${isSelected ? ' selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => toggleCategory(cat.value)}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="manage-field">
            <span className="manage-field-label" id="manage-severity-label">
              Minimum Severity
            </span>
            <div
              className="manage-severity-control"
              role="group"
              aria-labelledby="manage-severity-label"
            >
              {SEVERITY_OPTIONS.map((sev) => {
                const isActive = minSeverity === sev.value;
                return (
                  <button
                    key={sev.value}
                    type="button"
                    className={`manage-severity-btn${isActive ? ' active' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => setMinSeverity(sev.value)}
                  >
                    {sev.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="manage-actions">
            {contact.is_active ? (
              <>
                <button type="submit" className="btn-save-prefs" disabled={saving}>
                  <FiBell aria-hidden="true" /> {saving ? 'Saving...' : 'Save Preferences'}
                </button>
                <button
                  type="button"
                  className="btn-unsubscribe"
                  disabled={saving}
                  onClick={handleUnsubscribe}
                >
                  <FiBellOff aria-hidden="true" /> Unsubscribe
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn-save-prefs"
                disabled={saving}
                onClick={handleResubscribe}
              >
                <FiBell aria-hidden="true" /> {saving ? 'Updating...' : 'Resubscribe & Save Filters'}
              </button>
            )}
          </div>
        </form>

        <div className="manage-footer">
          <Link to="/" className="manage-back-link">
            <FiArrowLeft aria-hidden="true" /> Back to Crisis Mapping
          </Link>
        </div>
      </div>
    </div>
  );
}

export default ManageSubscription;
