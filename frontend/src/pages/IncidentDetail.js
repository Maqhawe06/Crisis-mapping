import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Circle } from 'react-leaflet';
import './IncidentDetail.css';
import { FiArrowLeft, FiEdit2, FiTrash2, FiSend, FiCheckCircle, FiAlertCircle, FiUsers } from 'react-icons/fi';

const STATUS_STEPS = ['reported', 'verified', 'responding', 'resolved'];

const EDITABLE_FIELDS = [
  'title',
  'description',
  'category',
  'severity',
  'status',
  'latitude',
  'longitude',
  'location_name',
  'reported_by',
  'reporter_type',
  'reporter_organization',
  'reporter_contact',
  'reporter_email',
  'affected_people',
  'estimated_damage',
];

function buildPatchPayload(data) {
  const payload = {};
  EDITABLE_FIELDS.forEach((key) => {
    if (data[key] !== undefined && data[key] !== null) {
      payload[key] = data[key];
    }
  });
  return payload;
}

async function parseErrorResponse(response, fallbackMessage) {
  const fieldErrors = {};
  let message = fallbackMessage;

  try {
    const data = await response.json();
    if (data && typeof data === 'object') {
      if (data.message) {
        message = data.message;
      } else if (data.error) {
        message = data.error;
      }

      if (data.fieldErrors && typeof data.fieldErrors === 'object') {
        Object.assign(fieldErrors, data.fieldErrors);
      }

      if (Array.isArray(data.errors)) {
        data.errors.forEach((err) => {
          const field = err.field || err.path || err.param;
          const msg = err.message || err.msg;
          if (field && msg && !fieldErrors[field]) {
            fieldErrors[field] = msg;
          }
        });
      }
    }
  } catch {
    // Non-JSON response; keep fallback message
  }

  return { message, fieldErrors };
}

function IncidentDetail({ role = 'eoc' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    responder_name: '',
    response_type: 'Search & Rescue',
    team_size: 4,
    resources_deployed: '',
    notes: '',
  });
  const [dispatching, setDispatching] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const fetchIncident = useCallback(
    async ({ silent = false } = {}) => {
      try {
        if (!silent) {
          setLoading(true);
        }
        setFetchError(null);
        const response = await fetch(`/api/incidents/${id}?role=${role}`, {
          headers: { 'x-role': role },
        });
        if (!response.ok) {
          if (response.status === 404) {
            setNotFound(true);
            setIncident(null);
            return;
          }
          const parsed = await parseErrorResponse(
            response,
            `Failed to load incident details (HTTP ${response.status}).`
          );
          setFetchError(parsed.message);
          return;
        }
        const data = await response.json();
        setNotFound(false);
        setIncident(data);
        setFormData(data);
      } catch (error) {
        console.error('Error fetching incident:', error);
        setFetchError('Unable to reach the server to load incident details. Please try again.');
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [id, role]
  );

  useEffect(() => {
    fetchIncident();
  }, [fetchIncident]);

  const showToast = (msg, type = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleStartEdit = () => {
    setFormData({ ...incident });
    setSaveError(null);
    setFieldErrors({});
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setFormData({ ...incident });
    setSaveError(null);
    setFieldErrors({});
    setIsEditing(false);
  };

  const handleEditFieldChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setFieldErrors({});

    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPatchPayload(formData)),
      });

      if (!response.ok) {
        const fallbackMsg =
          response.status >= 500
            ? 'Server error while saving changes. Your edits have been preserved — please try again.'
            : 'Could not save changes. Please review the highlighted fields.';
        const parsed = await parseErrorResponse(response, fallbackMsg);
        setSaveError(parsed.message);
        setFieldErrors(parsed.fieldErrors);
        return;
      }

      const updated = await response.json();
      setIncident((prev) => (prev ? { ...prev, ...updated } : updated));
      setFormData((prev) => ({ ...prev, ...updated }));
      setIsEditing(false);
      showToast('Incident details updated.');
      fetchIncident({ silent: true });
    } catch (error) {
      console.error('Error updating incident:', error);
      setSaveError('Network error while saving changes. Your edits have been preserved — please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (nextStatus) => {
    if (!incident || incident.status === nextStatus || statusUpdating) return;
    try {
      setStatusUpdating(true);
      const response = await fetch(`/api/incidents/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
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
    if (!dispatchForm.responder_name.trim()) return;
    try {
      setDispatching(true);
      const response = await fetch(`/api/incidents/${id}/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

  const handleDelete = async () => {
    if (window.confirm('Are you sure you want to delete this incident?')) {
      try {
        await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
        navigate('/incidents');
      } catch (error) {
        console.error('Error deleting incident:', error);
      }
    }
  };

  if (loading) return <div className="loading">Loading incident dossier...</div>;

  if (notFound) {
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

  if (!incident) {
    return (
      <div className="incident-detail">
        <button className="back-btn" onClick={() => navigate('/incidents')}>
          <FiArrowLeft /> Back to Incidents
        </button>
        <div className="not-found-card" role="alert">
          <FiAlertCircle className="not-found-icon" />
          <h1>Unable to Load Incident</h1>
          <p>{fetchError || 'An unexpected error occurred while loading this incident.'}</p>
          <div className="not-found-actions">
            <button className="btn-primary" onClick={() => fetchIncident()}>Try Again</button>
            <button className="btn-secondary" onClick={() => navigate('/incidents')}>Browse All Incidents</button>
          </div>
        </div>
      </div>
    );
  }

  const currentStepIdx = STATUS_STEPS.indexOf(incident.status);
  const hasCoords = Number.isFinite(Number(incident.latitude)) && Number.isFinite(Number(incident.longitude));
  const editErrorList = Object.entries(fieldErrors);

  return (
    <div className="incident-detail">
      <button className="back-btn" onClick={() => navigate('/incidents')}>
        <FiArrowLeft /> Back to Incidents
      </button>

      {fetchError && (
        <div className="edit-error-banner" role="alert">
          <div className="edit-error-header">
            <FiAlertCircle />
            <strong>{fetchError}</strong>
          </div>
        </div>
      )}

      {feedback && (
        <div className={`detail-toast ${feedback.type}`}>
          <FiCheckCircle /> {feedback.msg}
        </div>
      )}

      <div className="detail-header">
        <div className="detail-title-group">
          <div className="detail-badges">
            <span className={`pill sev-${incident.severity}`}>{incident.severity}</span>
            <span className={`pill status-${incident.status}`}>{incident.status}</span>
            <span className="pill cat">{incident.category}</span>
          </div>
          <h1>{incident.title}</h1>
          <p className="location">{incident.location_name}</p>
        </div>
        <div className="actions">
          {!isEditing && (
            <>
              <button className="btn-secondary" onClick={handleStartEdit}>
                <FiEdit2 /> Edit
              </button>
              <button className="btn-danger" onClick={handleDelete}>
                <FiTrash2 /> Delete
              </button>
            </>
          )}
        </div>
      </div>

      {/* One-Click Status Workflow */}
      {!isEditing && (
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

      {isEditing ? (
        <div className="edit-form">
          {saveError && (
            <div className="edit-error-banner" role="alert">
              <div className="edit-error-header">
                <FiAlertCircle />
                <strong>{saveError}</strong>
              </div>
              {editErrorList.length > 0 && (
                <ul className="edit-error-list">
                  {editErrorList.map(([field, msg]) => (
                    <li key={field}>{msg}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="form-group">
            <label htmlFor="edit-title">Title</label>
            <input
              id="edit-title"
              value={formData.title ?? ''}
              onChange={(e) => handleEditFieldChange('title', e.target.value)}
              className={fieldErrors.title ? 'input-error' : ''}
              aria-invalid={Boolean(fieldErrors.title)}
            />
            {fieldErrors.title && <span className="field-error">{fieldErrors.title}</span>}
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="edit-category">Category</label>
              <select
                id="edit-category"
                value={formData.category || 'other'}
                onChange={(e) => handleEditFieldChange('category', e.target.value)}
                className={fieldErrors.category ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.category)}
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
              {fieldErrors.category && <span className="field-error">{fieldErrors.category}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="edit-severity">Severity</label>
              <select
                id="edit-severity"
                value={formData.severity || 'medium'}
                onChange={(e) => handleEditFieldChange('severity', e.target.value)}
                className={fieldErrors.severity ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.severity)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              {fieldErrors.severity && <span className="field-error">{fieldErrors.severity}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="edit-status">Status</label>
              <select
                id="edit-status"
                value={formData.status || 'reported'}
                onChange={(e) => handleEditFieldChange('status', e.target.value)}
                className={fieldErrors.status ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.status)}
              >
                <option value="reported">Reported</option>
                <option value="verified">Verified</option>
                <option value="responding">Responding</option>
                <option value="resolved">Resolved</option>
              </select>
              {fieldErrors.status && <span className="field-error">{fieldErrors.status}</span>}
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="edit-description">Description</label>
            <textarea
              id="edit-description"
              value={formData.description ?? ''}
              onChange={(e) => handleEditFieldChange('description', e.target.value)}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="edit-latitude">Latitude</label>
              <input
                id="edit-latitude"
                type="number"
                step="0.00001"
                value={formData.latitude ?? ''}
                onChange={(e) => handleEditFieldChange('latitude', e.target.value)}
                className={fieldErrors.latitude ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.latitude)}
              />
              {fieldErrors.latitude && <span className="field-error">{fieldErrors.latitude}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="edit-longitude">Longitude</label>
              <input
                id="edit-longitude"
                type="number"
                step="0.00001"
                value={formData.longitude ?? ''}
                onChange={(e) => handleEditFieldChange('longitude', e.target.value)}
                className={fieldErrors.longitude ? 'input-error' : ''}
                aria-invalid={Boolean(fieldErrors.longitude)}
              />
              {fieldErrors.longitude && <span className="field-error">{fieldErrors.longitude}</span>}
            </div>
          </div>
          <div className="form-row">
            <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button type="button" className="btn-secondary" onClick={handleCancelEdit} disabled={saving}>
              Cancel
            </button>
          </div>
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

          <div className="detail-two-col">
            <div className="description-section">
              <h3>Situation Report</h3>
              <p>{incident.description || 'No detailed description provided.'}</p>
              {incident.reporter_contact && (
                <p className="contact-line"><strong>Contact:</strong> {incident.reporter_contact} {incident.reporter_email ? `• ${incident.reporter_email}` : ''}</p>
              )}
            </div>

            <div className="location-section">
              <h3>Location & Coordinates</h3>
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

            {incident.responses && incident.responses.length > 0 && (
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
            )}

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
                    <option value="Search & Rescue">Search & Rescue</option>
                    <option value="Medical & Triage">Medical & Triage</option>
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
          </div>

          {incident.activity && incident.activity.length > 0 && (
            <div className="activity-section">
              <h3>Activity Audit Trail</h3>
              <div className="activity-list">
                {incident.activity.map((act, idx) => (
                  <div key={idx} className="activity-item">
                    <span className="action">{act.action}</span>
                    <span className="details">{act.details}</span>
                    <span className="time">{new Date(act.created_at).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default IncidentDetail;
