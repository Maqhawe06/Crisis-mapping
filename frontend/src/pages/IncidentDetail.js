import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Circle } from 'react-leaflet';
import './IncidentDetail.css';
import {
  FiArrowLeft,
  FiEdit2,
  FiTrash2,
  FiSend,
  FiCheckCircle,
  FiAlertCircle,
  FiUsers,
  FiMapPin,
  FiMessageSquare,
} from 'react-icons/fi';

const STATUS_STEPS = ['reported', 'verified', 'responding', 'resolved'];

const INTEGER_COUNT_FIELDS = [
  { key: 'affected_people', label: 'Affected People' },
  { key: 'affected_women', label: 'Women' },
  { key: 'affected_children', label: 'Children' },
  { key: 'affected_elderly', label: 'Elderly' },
  { key: 'affected_disabilities', label: 'Persons with Disabilities' },
];

function buildEditableFormData(data) {
  if (!data) return {};
  return {
    title: data.title || '',
    category: data.category || 'other',
    severity: data.severity || 'medium',
    status: data.status || 'reported',
    description: data.description || '',
    location_name: data.location_name || '',
    latitude: data.latitude ?? '',
    longitude: data.longitude ?? '',
    affected_people: data.affected_people ?? 0,
    affected_women: data.affected_women ?? 0,
    affected_children: data.affected_children ?? 0,
    affected_elderly: data.affected_elderly ?? 0,
    affected_disabilities: data.affected_disabilities ?? 0,
    estimated_damage: data.estimated_damage || '',
    reported_by: data.reported_by || '',
    reporter_type: data.reporter_type || 'individual',
    reporter_organization: data.reporter_organization || '',
    reporter_contact: data.reporter_contact || '',
    reporter_email: data.reporter_email || '',
    updated_by: '',
  };
}

function parseActivityDetails(details) {
  if (typeof details !== 'string') {
    return { author: null, text: '' };
  }
  const match = details.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
  if (match) {
    return { author: match[1].trim(), text: match[2].trim() };
  }
  return { author: null, text: details };
}

function IncidentDetail({ role = 'eoc' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const isPublic = role === 'public';

  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    responder_name: '',
    response_type: 'Search & Rescue',
    team_size: 4,
    resources_deployed: '',
    notes: '',
  });
  const [dispatching, setDispatching] = useState(false);
  const [noteForm, setNoteForm] = useState({ author: '', note: '' });
  const [postingNote, setPostingNote] = useState(false);
  const [noteError, setNoteError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const fetchIncident = useCallback(async () => {
    try {
      setLoading(true);
      setNotFound(false);
      const response = await fetch(`/api/incidents/${id}?role=${role}`, {
        headers: { 'x-role': role },
      });
      if (!response.ok) {
        if (response.status === 404) {
          setNotFound(true);
          setIncident(null);
          return;
        }
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      setIncident(data);
      setFormData(buildEditableFormData(data));
    } catch (error) {
      console.error('Error fetching incident:', error);
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [id, role]);

  useEffect(() => {
    fetchIncident();
  }, [fetchIncident]);

  useEffect(() => {
    if (isPublic && isEditing) {
      setIsEditing(false);
    }
  }, [isPublic, isEditing]);

  const showToast = (msg, type = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleOpenEdit = () => {
    if (isPublic || !incident) return;
    setFormData(buildEditableFormData(incident));
    setFormError(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    if (incident) {
      setFormData(buildEditableFormData(incident));
    }
    setFormError(null);
    setIsEditing(false);
  };

  const handleSave = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (isPublic || saving) return;

    setFormError(null);

    // Client-side validation for required text and non-negative integer counts
    if (!String(formData.title || '').trim()) {
      setFormError('Title is required.');
      return;
    }
    if (!String(formData.location_name || '').trim()) {
      setFormError('Location Name is required.');
      return;
    }
    if (!String(formData.reported_by || '').trim()) {
      setFormError('Reported By is required.');
      return;
    }

    const lat = Number(formData.latitude);
    const lng = Number(formData.longitude);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setFormError('Latitude must be a valid number between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setFormError('Longitude must be a valid number between -180 and 180.');
      return;
    }

    const parsedCounts = {};
    for (const field of INTEGER_COUNT_FIELDS) {
      const raw = formData[field.key];
      const strVal = raw === '' || raw === null || raw === undefined ? '0' : String(raw).trim();
      if (!/^\d+$/.test(strVal)) {
        setFormError(`${field.label} must be a non-negative integer.`);
        return;
      }
      parsedCounts[field.key] = parseInt(strVal, 10);
    }

    const payload = {
      title: String(formData.title).trim(),
      category: formData.category || 'other',
      severity: formData.severity || 'medium',
      status: formData.status || 'reported',
      description: formData.description ?? '',
      location_name: String(formData.location_name).trim(),
      latitude: lat,
      longitude: lng,
      ...parsedCounts,
      estimated_damage: formData.estimated_damage ?? '',
      reported_by: String(formData.reported_by).trim(),
      reporter_type: formData.reporter_type || 'individual',
      reporter_organization: formData.reporter_organization ?? '',
      reporter_contact: formData.reporter_contact ?? '',
      reporter_email: formData.reporter_email ?? '',
    };

    if (String(formData.updated_by || '').trim()) {
      payload.updated_by = String(formData.updated_by).trim();
    }

    try {
      setSaving(true);
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-role': role,
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        const errMsg =
          errBody.error ||
          (Array.isArray(errBody.errors) && errBody.errors[0] && errBody.errors[0].msg) ||
          'Update failed';
        setFormError(errMsg);
        showToast(errMsg, 'error');
        return;
      }
      await fetchIncident();
      setIsEditing(false);
      showToast('Incident details updated.');
    } catch (error) {
      console.error('Error updating incident:', error);
      setFormError('Failed to update incident.');
      showToast('Failed to update incident.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (nextStatus) => {
    if (isPublic || !incident || incident.status === nextStatus || statusUpdating) return;
    try {
      setStatusUpdating(true);
      const response = await fetch(`/api/incidents/${id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-role': role,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!response.ok) throw new Error('Status update failed');
      await fetchIncident();
      showToast(`Status transitioned to ${nextStatus.toUpperCase()}.`);
    } catch (error) {
      console.error('Error updating status:', error);
      showToast('Could not update status.', 'error');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleDispatch = async (e) => {
    e.preventDefault();
    if (isPublic || !dispatchForm.responder_name.trim()) return;
    try {
      setDispatching(true);
      const response = await fetch(`/api/incidents/${id}/responses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': role,
        },
        body: JSON.stringify(dispatchForm),
      });
      if (!response.ok) throw new Error('Dispatch failed');
      setDispatchForm({
        responder_name: '',
        response_type: 'Search & Rescue',
        team_size: 4,
        resources_deployed: '',
        notes: '',
      });
      await fetchIncident();
      showToast('Responder unit dispatched and logged.');
    } catch (error) {
      console.error('Error dispatching responder:', error);
      showToast('Failed to dispatch responder.', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handlePostNote = async (e) => {
    e.preventDefault();
    if (isPublic || postingNote) return;

    const trimmedNote = noteForm.note.trim();
    if (!trimmedNote) {
      setNoteError('Please enter a field note before posting.');
      return;
    }

    setNoteError(null);
    try {
      setPostingNote(true);
      const response = await fetch(`/api/incidents/${id}/notes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': role,
        },
        body: JSON.stringify({
          author: noteForm.author.trim() || undefined,
          note: trimmedNote,
        }),
      });
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to post note');
      }
      setNoteForm((prev) => ({ ...prev, note: '' }));
      await fetchIncident();
      showToast('Field note posted to activity trail.');
    } catch (error) {
      console.error('Error posting field note:', error);
      setNoteError(error.message || 'Failed to post note.');
      showToast('Failed to post field note.', 'error');
    } finally {
      setPostingNote(false);
    }
  };

  const handleDelete = async () => {
    if (isPublic) return;
    if (window.confirm('Are you sure you want to delete this incident?')) {
      try {
        const response = await fetch(`/api/incidents/${id}`, {
          method: 'DELETE',
          headers: { 'x-role': role },
        });
        if (!response.ok) throw new Error('Delete failed');
        navigate('/incidents');
      } catch (error) {
        console.error('Error deleting incident:', error);
        showToast('Failed to delete incident.', 'error');
      }
    }
  };

  if (loading) return <div className="loading">Loading incident dossier...</div>;

  if (notFound || !incident) {
    return (
      <div className="incident-detail">
        <button className="back-btn" onClick={() => navigate('/incidents')}>
          <FiArrowLeft /> Back to Incidents
        </button>
        <div className="not-found-card">
          <FiAlertCircle className="not-found-icon" />
          <h1>Incident Not Found</h1>
          <p>No crisis incident exists with ID <strong>#{id}</strong>. It may have been removed or the link is invalid.</p>
          <div className="not-found-actions">
            <button className="btn-primary" onClick={() => navigate('/incidents')}>Browse All Incidents</button>
            <button className="btn-secondary" onClick={() => navigate('/map')}>Open Crisis Map</button>
          </div>
        </div>
      </div>
    );
  }

  const currentStepIdx = STATUS_STEPS.indexOf(incident.status);
  const hasCoords = Number.isFinite(Number(incident.latitude)) && Number.isFinite(Number(incident.longitude));
  const activityItems = Array.isArray(incident.activity) ? incident.activity : [];

  const renderActivityPanel = () => (
    <section className="activity-section" aria-label="Activity Audit Trail and Field Notes">
      <div className="activity-header">
        <h3>
          <FiMessageSquare /> Activity Audit Trail &amp; Field Notes
        </h3>
        <span className="activity-count">
          {activityItems.length} {activityItems.length === 1 ? 'ENTRY' : 'ENTRIES'}
        </span>
      </div>

      {!isPublic && (
        <form className="note-composer" onSubmit={handlePostNote}>
          <div className="form-group">
            <label htmlFor="note-author">Author</label>
            <input
              id="note-author"
              name="author"
              type="text"
              placeholder="e.g., T. Moyo - EOC Desk"
              value={noteForm.author}
              onChange={(e) => setNoteForm({ ...noteForm, author: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label htmlFor="note-body">Field Note *</label>
            <textarea
              id="note-body"
              name="note"
              rows="2"
              placeholder="Log phone confirmation, field observation, or verification update..."
              value={noteForm.note}
              onChange={(e) => {
                setNoteForm({ ...noteForm, note: e.target.value });
                if (noteError) setNoteError(null);
              }}
            />
          </div>
          {noteError && (
            <div className="inline-error" role="alert">
              {noteError}
            </div>
          )}
          <div className="note-composer-actions">
            <button type="submit" className="btn-primary note-submit-btn" disabled={postingNote}>
              <FiSend /> {postingNote ? 'Posting...' : 'Post Note'}
            </button>
          </div>
        </form>
      )}

      {activityItems.length === 0 ? (
        <p className="activity-empty">No activity entries recorded for this incident yet.</p>
      ) : (
        <div className="activity-list">
          {activityItems.map((act, idx) => {
            const { author, text } = parseActivityDetails(act.details);
            const isNote = act.action === 'NOTE';
            return (
              <article
                key={act.id || idx}
                className={`activity-item ${isNote ? 'activity-item-note' : ''}`}
              >
                <div className="activity-item-top">
                  <span className={`activity-badge action-${String(act.action || '').toLowerCase()}`}>
                    {act.action}
                  </span>
                  <span className="time">{new Date(act.created_at).toLocaleString()}</span>
                </div>
                <p className="details">{text}</p>
                {author && <span className="activity-author">{author}</span>}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="incident-detail">
      <button className="back-btn" onClick={() => navigate('/incidents')}>
        <FiArrowLeft /> Back to Incidents
      </button>

      {feedback && (
        <div className={`detail-toast ${feedback.type}`} role="status">
          <FiCheckCircle /> {feedback.msg}
        </div>
      )}

      <div className={`detail-header sev-border-${incident.severity}`}>
        <div className="detail-title-group">
          <div className="detail-badges">
            <span className={`pill sev-${incident.severity}`}>{incident.severity}</span>
            <span className={`pill status-${incident.status}`}>{incident.status}</span>
            <span className="pill cat">{incident.category}</span>
            {incident.updated_at && (
              <span className="updated-meta">
                Updated {new Date(incident.updated_at).toLocaleString()}
              </span>
            )}
          </div>
          <h1>{incident.title}</h1>
          <p className="location">
            <FiMapPin /> {incident.location_name}
          </p>
        </div>
        {!isPublic && !isEditing && (
          <div className="actions">
            <button type="button" className="btn-secondary" onClick={handleOpenEdit}>
              <FiEdit2 /> Edit
            </button>
            <button type="button" className="btn-danger" onClick={handleDelete}>
              <FiTrash2 /> Delete
            </button>
          </div>
        )}
      </div>

      {/* One-Click Status Workflow (EOC mode only) */}
      {!isPublic && (
        <div className="workflow-bar">
          <span className="workflow-label">Response Pipeline:</span>
          <div className="workflow-steps">
            {STATUS_STEPS.map((step, idx) => (
              <button
                key={step}
                type="button"
                disabled={statusUpdating}
                onClick={() => handleQuickStatus(step)}
                className={`workflow-step ${idx <= currentStepIdx ? 'completed' : ''} ${step === incident.status ? 'current' : ''}`}
              >
                <span className="step-num">{idx + 1}</span>
                {step.charAt(0).toUpperCase() + step.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}

      {isEditing && !isPublic ? (
        <div className="edit-workspace-grid">
          <form className="edit-form" onSubmit={handleSave} noValidate>
            <div className="edit-form-header">
              <h2>Edit Incident Details</h2>
              <span className="editor-badge">INLINE EOC EDITOR</span>
            </div>

            {formError && (
              <div className="inline-error" role="alert">
                {formError}
              </div>
            )}

            {/* Section 1: Core Details */}
            <div className="form-section">
              <h3 className="form-section-title">Core Details</h3>
              <div className="form-group">
                <label htmlFor="edit-title">Title *</label>
                <input
                  id="edit-title"
                  name="title"
                  required
                  value={formData.title || ''}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                />
              </div>
              <div className="form-row form-row-3">
                <div className="form-group">
                  <label htmlFor="edit-category">Category</label>
                  <select
                    id="edit-category"
                    name="category"
                    value={formData.category || 'other'}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  >
                    <option value="flood">Flood</option>
                    <option value="earthquake">Earthquake</option>
                    <option value="fire">Fire</option>
                    <option value="conflict">Conflict</option>
                    <option value="displacement">Displacement</option>
                    <option value="disease">Disease</option>
                    <option value="infrastructure">Infrastructure</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="edit-severity">Severity</label>
                  <select
                    id="edit-severity"
                    name="severity"
                    value={formData.severity || 'medium'}
                    onChange={(e) => setFormData({ ...formData, severity: e.target.value })}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="edit-status">Status</label>
                  <select
                    id="edit-status"
                    name="status"
                    value={formData.status || 'reported'}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option value="reported">Reported</option>
                    <option value="verified">Verified</option>
                    <option value="responding">Responding</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="edit-description">Description</label>
                <textarea
                  id="edit-description"
                  name="description"
                  rows="3"
                  value={formData.description || ''}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </div>
            </div>

            {/* Section 2: Location */}
            <div className="form-section">
              <h3 className="form-section-title">Location</h3>
              <div className="form-row form-row-location">
                <div className="form-group">
                  <label htmlFor="edit-location-name">Location Name *</label>
                  <input
                    id="edit-location-name"
                    name="location_name"
                    required
                    value={formData.location_name || ''}
                    onChange={(e) => setFormData({ ...formData, location_name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-latitude">Latitude *</label>
                  <input
                    id="edit-latitude"
                    name="latitude"
                    type="number"
                    step="0.00001"
                    required
                    value={formData.latitude ?? ''}
                    onChange={(e) => setFormData({ ...formData, latitude: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-longitude">Longitude *</label>
                  <input
                    id="edit-longitude"
                    name="longitude"
                    type="number"
                    step="0.00001"
                    required
                    value={formData.longitude ?? ''}
                    onChange={(e) => setFormData({ ...formData, longitude: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Impact & SADD Vulnerability Counts */}
            <div className="form-section">
              <h3 className="form-section-title">Impact &amp; SADD Vulnerability Counts</h3>
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="edit-affected-people">Affected People</label>
                  <input
                    id="edit-affected-people"
                    name="affected_people"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.affected_people ?? 0}
                    onChange={(e) => setFormData({ ...formData, affected_people: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-estimated-damage">Estimated Damage</label>
                  <input
                    id="edit-estimated-damage"
                    name="estimated_damage"
                    type="text"
                    placeholder="e.g., 2 bridges submerged"
                    value={formData.estimated_damage || ''}
                    onChange={(e) => setFormData({ ...formData, estimated_damage: e.target.value })}
                  />
                </div>
              </div>
              <div className="sadd-input-grid">
                <div className="form-group">
                  <label htmlFor="edit-affected-women">Women</label>
                  <input
                    id="edit-affected-women"
                    name="affected_women"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.affected_women ?? 0}
                    onChange={(e) => setFormData({ ...formData, affected_women: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-affected-children">Children</label>
                  <input
                    id="edit-affected-children"
                    name="affected_children"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.affected_children ?? 0}
                    onChange={(e) => setFormData({ ...formData, affected_children: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-affected-elderly">Elderly</label>
                  <input
                    id="edit-affected-elderly"
                    name="affected_elderly"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.affected_elderly ?? 0}
                    onChange={(e) => setFormData({ ...formData, affected_elderly: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-affected-disabilities">Persons with Disabilities</label>
                  <input
                    id="edit-affected-disabilities"
                    name="affected_disabilities"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.affected_disabilities ?? 0}
                    onChange={(e) => setFormData({ ...formData, affected_disabilities: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Section 4: Reporter Details */}
            <div className="form-section">
              <h3 className="form-section-title">Reporter Details</h3>
              <div className="form-row form-row-3">
                <div className="form-group">
                  <label htmlFor="edit-reported-by">Reported By *</label>
                  <input
                    id="edit-reported-by"
                    name="reported_by"
                    required
                    value={formData.reported_by || ''}
                    onChange={(e) => setFormData({ ...formData, reported_by: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-reporter-type">Reporter Type</label>
                  <select
                    id="edit-reporter-type"
                    name="reporter_type"
                    value={formData.reporter_type || 'individual'}
                    onChange={(e) => setFormData({ ...formData, reporter_type: e.target.value })}
                  >
                    <option value="individual">Individual</option>
                    <option value="organization">Organization</option>
                    <option value="emergency">Emergency Services</option>
                    <option value="government">Government</option>
                    <option value="media">Media</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="edit-reporter-organization">Organization</label>
                  <input
                    id="edit-reporter-organization"
                    name="reporter_organization"
                    value={formData.reporter_organization || ''}
                    onChange={(e) => setFormData({ ...formData, reporter_organization: e.target.value })}
                  />
                </div>
              </div>
              <div className="form-row form-row-3">
                <div className="form-group">
                  <label htmlFor="edit-reporter-contact">Contact Phone</label>
                  <input
                    id="edit-reporter-contact"
                    name="reporter_contact"
                    value={formData.reporter_contact || ''}
                    onChange={(e) => setFormData({ ...formData, reporter_contact: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-reporter-email">Reporter Email</label>
                  <input
                    id="edit-reporter-email"
                    name="reporter_email"
                    type="email"
                    value={formData.reporter_email || ''}
                    onChange={(e) => setFormData({ ...formData, reporter_email: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-updated-by">Edited By (Optional)</label>
                  <input
                    id="edit-updated-by"
                    name="updated_by"
                    placeholder="e.g., T. Moyo - EOC Desk"
                    value={formData.updated_by || ''}
                    onChange={(e) => setFormData({ ...formData, updated_by: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="edit-form-actions">
              <button type="button" className="btn-secondary" onClick={handleCancelEdit} disabled={saving}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>

          {renderActivityPanel()}
        </div>
      ) : (
        <div className="detail-content">
          <div className="info-grid">
            <div className="info-card">
              <h3>Responders Deployed</h3>
              <p>{incident.responders_count || 0}</p>
            </div>
            <div className="info-card">
              <h3>Affected People</h3>
              <p>{incident.affected_people || 0}</p>
            </div>
            <div className="info-card">
              <h3>Estimated Damage</h3>
              <p>{incident.estimated_damage || 'N/A'}</p>
            </div>
            <div className="info-card">
              <h3>Reported By</h3>
              <p>{incident.reported_by}</p>
              {incident.reporter_organization && (
                <span className="info-sub">{incident.reporter_organization}</span>
              )}
            </div>
          </div>

          {/* Read-Only SADD Vulnerability Summary */}
          <section className="sadd-summary-card" aria-label="SADD Vulnerability Breakdown">
            <div className="sadd-summary-header">
              <h3>SADD Vulnerability Breakdown</h3>
              <span className="sadd-summary-tag">Sex, Age &amp; Disability Disaggregated</span>
            </div>
            <div className="sadd-summary-grid">
              <div className="sadd-stat">
                <span className="sadd-stat-label">Women</span>
                <strong className="sadd-stat-value">{incident.affected_women || 0}</strong>
              </div>
              <div className="sadd-stat">
                <span className="sadd-stat-label">Children</span>
                <strong className="sadd-stat-value">{incident.affected_children || 0}</strong>
              </div>
              <div className="sadd-stat">
                <span className="sadd-stat-label">Elderly</span>
                <strong className="sadd-stat-value">{incident.affected_elderly || 0}</strong>
              </div>
              <div className="sadd-stat">
                <span className="sadd-stat-label">Persons with Disabilities</span>
                <strong className="sadd-stat-value">{incident.affected_disabilities || 0}</strong>
              </div>
            </div>
          </section>

          <div className="detail-two-col">
            <div className="description-section">
              <h3>Situation Report</h3>
              <p>{incident.description || 'No detailed description provided.'}</p>
              {incident.reporter_contact && (
                <p className="contact-line">
                  <strong>Contact:</strong> {incident.reporter_contact}{' '}
                  {incident.reporter_email ? `• ${incident.reporter_email}` : ''}
                </p>
              )}
            </div>

            <div className="location-section">
              <h3>Location &amp; Coordinates</h3>
              <p><strong>Site:</strong> {incident.location_name}</p>
              <p><strong>Coordinates:</strong> {Number(incident.latitude).toFixed(5)}, {Number(incident.longitude).toFixed(5)}</p>
              {hasCoords && (
                <div className="mini-map-box">
                  <MapContainer
                    center={[Number(incident.latitude), Number(incident.longitude)]}
                    zoom={13}
                    scrollWheelZoom={false}
                    className="mini-map"
                  >
                    <TileLayer
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      attribution="&copy; OpenStreetMap"
                    />
                    <Circle
                      center={[Number(incident.latitude), Number(incident.longitude)]}
                      radius={650}
                      pathOptions={{ color: '#e74c3c', fillColor: '#e74c3c', fillOpacity: 0.2 }}
                    />
                    <Marker position={[Number(incident.latitude), Number(incident.longitude)]} />
                  </MapContainer>
                </div>
              )}
            </div>
          </div>

          {incident.photo_url && (
            <div className="photo-section">
              <h3>Field Photo</h3>
              <img src={incident.photo_url} alt="Incident" />
            </div>
          )}

          {/* Responder Dispatch Panel */}
          <div className="dispatch-section">
            <div className="dispatch-header">
              <h3><FiUsers /> Deployed Responder Units ({incident.responses ? incident.responses.length : 0})</h3>
            </div>

            {incident.responses && incident.responses.length > 0 ? (
              <div className="responses-list">
                {incident.responses.map((resp) => (
                  <div key={resp.id} className="response-card">
                    <div className="response-top">
                      <strong>{resp.responder_name}</strong>
                      <span className="response-type-tag">{resp.response_type}</span>
                    </div>
                    {resp.resources_deployed && (
                      <p className="response-meta"><strong>Resources:</strong> {resp.resources_deployed}</p>
                    )}
                    {resp.notes && <p className="response-notes">{resp.notes}</p>}
                  </div>
                ))}
              </div>
            ) : (
              isPublic && <p className="activity-empty">No responder units logged yet.</p>
            )}

            {!isPublic && (
              <form className="dispatch-form" onSubmit={handleDispatch}>
                <h4>Dispatch New Unit</h4>
                <div className="form-row">
                  <div className="form-group">
                    <label>Unit / Team Name *</label>
                    <input
                      required
                      placeholder="e.g., Bulawayo Fire Tender #4"
                      value={dispatchForm.responder_name}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, responder_name: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label>Response Type</label>
                    <select
                      value={dispatchForm.response_type}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, response_type: e.target.value })}
                    >
                      <option value="Search & Rescue">Search &amp; Rescue</option>
                      <option value="Medical & Triage">Medical &amp; Triage</option>
                      <option value="Firefighting">Firefighting</option>
                      <option value="Infrastructure Repair">Infrastructure Repair</option>
                      <option value="Humanitarian Aid">Humanitarian Aid</option>
                      <option value="Power Restoration">Power Restoration</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Personnel Count</label>
                    <input
                      type="number"
                      min="1"
                      max="200"
                      value={dispatchForm.team_size}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, team_size: e.target.value })}
                    />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label>Resources / Equipment</label>
                    <input
                      placeholder="e.g., 1 ambulance, medical trauma kits"
                      value={dispatchForm.resources_deployed}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, resources_deployed: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label>Dispatch Notes</label>
                    <input
                      placeholder="ETA or field instructions"
                      value={dispatchForm.notes}
                      onChange={(e) => setDispatchForm({ ...dispatchForm, notes: e.target.value })}
                    />
                  </div>
                </div>
                <button type="submit" className="btn-primary dispatch-btn" disabled={dispatching}>
                  <FiSend /> {dispatching ? 'Dispatching...' : 'Deploy Responder Unit'}
                </button>
              </form>
            )}
          </div>

          {renderActivityPanel()}
        </div>
      )}
    </div>
  );
}

export default IncidentDetail;
