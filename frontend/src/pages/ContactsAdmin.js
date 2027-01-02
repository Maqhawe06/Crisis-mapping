import React, { useState, useEffect, useCallback, useMemo } from 'react';
import './ContactsAdmin.css';
import {
  FiDownload,
  FiMail,
  FiUser,
  FiTrash2,
  FiRefreshCw,
  FiSend,
  FiSearch,
  FiToggleLeft,
  FiToggleRight,
  FiMapPin,
} from 'react-icons/fi';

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

function ContactsAdmin() {
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [togglingId, setTogglingId] = useState(null);

  // Table filter controls
  const [areaSearch, setAreaSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Manual Targeted Alert Composer state
  const [showAlertComposer, setShowAlertComposer] = useState(false);
  const [alertForm, setAlertForm] = useState({
    subject: '',
    message: '',
    area: '',
    category: '',
    severity: 'high',
  });
  const [previewCount, setPreviewCount] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertResult, setAlertResult] = useState(null);

  const fetchContacts = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await fetch('/api/contacts?status=all');
      const data = await response.json();
      if (response.ok && Array.isArray(data)) {
        setContacts(data);
      } else {
        setError(data.error || 'Failed to load contacts');
      }
    } catch (err) {
      console.error('Error fetching contacts:', err);
      setError('Failed to load contacts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchContacts();
  }, [fetchContacts]);

  const fetchAlertPreview = useCallback(async (criteria) => {
    try {
      setPreviewLoading(true);
      const response = await fetch('/api/contacts/alerts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          area: criteria.area,
          category: criteria.category,
          severity: criteria.severity,
        }),
      });
      const data = await response.json();
      if (response.ok && typeof data.matched_count === 'number') {
        setPreviewCount(data.matched_count);
      }
    } catch (err) {
      console.error('Error previewing alert recipients:', err);
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!showAlertComposer) return;
    fetchAlertPreview({
      area: alertForm.area,
      category: alertForm.category,
      severity: alertForm.severity,
    });
  }, [
    showAlertComposer,
    alertForm.area,
    alertForm.category,
    alertForm.severity,
    contacts,
    fetchAlertPreview,
  ]);

  const filteredContacts = useMemo(() => {
    const term = areaSearch.trim().toLowerCase();
    return contacts.filter((contact) => {
      const isActive = Boolean(contact.is_active);
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;

      if (categoryFilter) {
        const cats = Array.isArray(contact.categories) ? contact.categories : [];
        if (cats.length > 0 && !cats.includes(categoryFilter)) {
          return false;
        }
      }

      if (term) {
        const nameMatch = String(contact.name || '').toLowerCase().includes(term);
        const emailMatch = String(contact.email || '').toLowerCase().includes(term);
        const areaMatch = String(contact.area_filter || '').toLowerCase().includes(term);
        if (!nameMatch && !emailMatch && !areaMatch) {
          return false;
        }
      }

      return true;
    });
  }, [contacts, areaSearch, categoryFilter, statusFilter]);

  const handleExportExcel = async () => {
    try {
      const response = await fetch('/api/contacts/export');
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `crisis_mapping_contacts_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      } else {
        setError('Failed to export contacts');
      }
    } catch (err) {
      console.error('Error exporting contacts:', err);
      setError('Failed to export contacts');
    }
  };

  const handleToggleActive = async (contact) => {
    const nextActive = !Boolean(contact.is_active);
    setTogglingId(contact.id);
    setError('');
    try {
      const response = await fetch(`/api/contacts/${contact.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: nextActive }),
      });
      const data = await response.json();
      if (response.ok) {
        setContacts((prev) => prev.map((c) => (c.id === contact.id ? data : c)));
      } else {
        setError(data.error || 'Failed to update contact status');
      }
    } catch (err) {
      console.error('Error toggling contact status:', err);
      setError('Failed to update contact status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteContact = async (id) => {
    if (!window.confirm('Are you sure you want to delete this contact?')) {
      return;
    }

    try {
      const response = await fetch(`/api/contacts/${id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setContacts((prev) => prev.filter((contact) => contact.id !== id));
      } else {
        setError('Failed to delete contact');
      }
    } catch (err) {
      console.error('Error deleting contact:', err);
      setError('Failed to delete contact');
    }
  };

  const handleSendAlert = async (e) => {
    e.preventDefault();
    setSendingAlert(true);
    setAlertResult(null);
    setError('');

    try {
      const response = await fetch('/api/contacts/alerts/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alertForm),
      });
      const data = await response.json();
      if (response.ok) {
        setAlertResult({
          type: 'success',
          text: data.message,
          channel: data.channel,
          matchedCount: data.matched_count,
          sentCount: data.sent_count,
        });
        setAlertForm((prev) => ({ ...prev, subject: '', message: '' }));
      } else {
        setAlertResult({
          type: 'error',
          text: data.error || 'Failed to dispatch targeted alert.',
        });
      }
    } catch (err) {
      console.error('Error sending targeted alert:', err);
      setAlertResult({
        type: 'error',
        text: 'Network error while dispatching targeted alert.',
      });
    } finally {
      setSendingAlert(false);
    }
  };

  if (loading) {
    return (
      <div className="contacts-admin">
        <div className="loading">Loading contacts...</div>
      </div>
    );
  }

  const activeCount = contacts.filter((c) => Boolean(c.is_active)).length;
  const inactiveCount = contacts.length - activeCount;

  return (
    <div className="contacts-admin">
      <div className="admin-header">
        <h1>
          <FiMail aria-hidden="true" /> Contact Management
        </h1>
        <div className="admin-actions">
          <button
            type="button"
            onClick={() => {
              setShowAlertComposer((prev) => !prev);
              setAlertResult(null);
            }}
            className="btn-send-alert"
          >
            <FiSend aria-hidden="true" />{' '}
            {showAlertComposer ? 'Close Alert Composer' : 'Send Targeted Alert'}
          </button>
          <button type="button" onClick={handleExportExcel} className="btn-export">
            <FiDownload aria-hidden="true" /> Export to Excel
          </button>
          <button type="button" onClick={fetchContacts} className="btn-refresh">
            <FiRefreshCw aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      <div className="contacts-stats">
        <div className="stat-card">
          <h3>Total Subscribers</h3>
          <span className="stat-number">{contacts.length}</span>
        </div>
        <div className="stat-card">
          <h3>Active Alerts</h3>
          <span className="stat-number stat-active">{activeCount}</span>
        </div>
        <div className="stat-card">
          <h3>Unsubscribed</h3>
          <span className="stat-number stat-inactive">{inactiveCount}</span>
        </div>
        <div className="stat-card">
          <h3>Showing</h3>
          <span className="stat-number">{filteredContacts.length}</span>
        </div>
      </div>

      {showAlertComposer && (
        <section className="targeted-alert-panel" aria-label="Send Targeted Alert">
          <div className="targeted-alert-header">
            <div>
              <h2>
                <FiSend aria-hidden="true" /> Send Targeted Alert
              </h2>
              <p>
                Broadcast a manual warning to active subscribers whose area, category, and minimum
                severity preferences match.
              </p>
            </div>
            <div className="recipient-preview-badge" role="status">
              {previewLoading
                ? 'Calculating recipients...'
                : `Matched recipients: ${previewCount ?? 0}`}
            </div>
          </div>

          <form onSubmit={handleSendAlert} className="targeted-alert-form">
            <div className="alert-targeting-grid">
              <div className="alert-field">
                <label htmlFor="alert-target-area">Target Area / Ward (optional)</label>
                <input
                  id="alert-target-area"
                  type="text"
                  value={alertForm.area}
                  onChange={(e) => setAlertForm((prev) => ({ ...prev, area: e.target.value }))}
                  placeholder="e.g. Cowdray Park, Ward 14"
                />
              </div>

              <div className="alert-field">
                <label htmlFor="alert-target-category">Incident Category</label>
                <select
                  id="alert-target-category"
                  value={alertForm.category}
                  onChange={(e) => setAlertForm((prev) => ({ ...prev, category: e.target.value }))}
                >
                  <option value="">All Categories</option>
                  {CATEGORY_OPTIONS.map((cat) => (
                    <option key={cat.value} value={cat.value}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="alert-field">
                <label htmlFor="alert-target-severity">Alert Severity</label>
                <select
                  id="alert-target-severity"
                  value={alertForm.severity}
                  onChange={(e) => setAlertForm((prev) => ({ ...prev, severity: e.target.value }))}
                >
                  {SEVERITY_OPTIONS.map((sev) => (
                    <option key={sev.value} value={sev.value}>
                      {sev.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="alert-field">
              <label htmlFor="alert-subject">Alert Subject *</label>
              <input
                id="alert-subject"
                type="text"
                value={alertForm.subject}
                onChange={(e) => setAlertForm((prev) => ({ ...prev, subject: e.target.value }))}
                placeholder="e.g. Flash Flood Warning — Cowdray Park Ward 14"
                required
              />
            </div>

            <div className="alert-field">
              <label htmlFor="alert-message">Alert Message *</label>
              <textarea
                id="alert-message"
                rows={3}
                value={alertForm.message}
                onChange={(e) => setAlertForm((prev) => ({ ...prev, message: e.target.value }))}
                placeholder="Provide clear safety instructions and official guidance..."
                required
              />
            </div>

            {alertResult && (
              <div
                className={`alert-dispatch-banner ${alertResult.type}`}
                role="status"
              >
                {alertResult.text}
              </div>
            )}

            <div className="alert-composer-actions">
              <button
                type="submit"
                className="btn-send-alert"
                disabled={sendingAlert || previewCount === 0}
              >
                <FiSend aria-hidden="true" />{' '}
                {sendingAlert
                  ? 'Dispatching...'
                  : `Send Alert to ${previewCount ?? 0} Subscriber${previewCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="contacts-filter-bar">
        <div className="filter-search-box">
          <FiSearch aria-hidden="true" />
          <input
            type="text"
            aria-label="Filter subscribers by name, email, or area"
            value={areaSearch}
            onChange={(e) => setAreaSearch(e.target.value)}
            placeholder="Filter by name, email, or area/ward..."
          />
        </div>

        <select
          aria-label="Filter by incident category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="">All Categories</option>
          {CATEGORY_OPTIONS.map((cat) => (
            <option key={cat.value} value={cat.value}>
              {cat.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by subscription status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active Only</option>
          <option value="inactive">Unsubscribed Only</option>
        </select>
      </div>

      <div className="contacts-table-container">
        <table className="contacts-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Area / Ward</th>
              <th>Categories</th>
              <th>Min Severity</th>
              <th>Status</th>
              <th>Registered</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredContacts.map((contact) => {
              const cats = Array.isArray(contact.categories) ? contact.categories : [];
              const isActive = Boolean(contact.is_active);
              return (
                <tr key={contact.id} className={isActive ? '' : 'contact-row-inactive'}>
                  <td>
                    <div className="contact-name">
                      <FiUser aria-hidden="true" />
                      {contact.name}
                    </div>
                  </td>
                  <td>
                    <div className="contact-email">
                      <FiMail aria-hidden="true" />
                      {contact.email}
                    </div>
                  </td>
                  <td>
                    <div className="contact-area">
                      <FiMapPin aria-hidden="true" />
                      {contact.area_filter || 'All areas'}
                    </div>
                  </td>
                  <td>
                    <div className="category-tags">
                      {cats.length === 0 ? (
                        <span className="category-tag all">All categories</span>
                      ) : (
                        cats.map((cat) => (
                          <span key={cat} className="category-tag">
                            {cat}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`severity-badge ${contact.min_severity || 'low'}`}>
                      {contact.min_severity || 'low'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`status-toggle-btn ${isActive ? 'active' : 'inactive'}`}
                      disabled={togglingId === contact.id}
                      onClick={() => handleToggleActive(contact)}
                      aria-pressed={isActive}
                    >
                      {isActive ? (
                        <>
                          <FiToggleRight aria-hidden="true" /> Active
                        </>
                      ) : (
                        <>
                          <FiToggleLeft aria-hidden="true" /> Paused
                        </>
                      )}
                    </button>
                  </td>
                  <td>{new Date(contact.created_at).toLocaleDateString()}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => handleDeleteContact(contact.id)}
                      className="btn-delete"
                      title="Delete contact"
                      aria-label={`Delete ${contact.name}`}
                    >
                      <FiTrash2 aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {filteredContacts.length === 0 && (
          <div className="no-contacts">
            <FiMail aria-hidden="true" />
            <p>
              {contacts.length === 0
                ? 'No contacts registered yet'
                : 'No subscribers match the current filters'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default ContactsAdmin;
