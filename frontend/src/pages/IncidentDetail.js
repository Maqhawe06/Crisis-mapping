import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Circle } from 'react-leaflet';
import './IncidentDetail.css';
import { FiArrowLeft, FiEdit2, FiTrash2, FiSend, FiCheckCircle, FiAlertCircle, FiUsers, FiCamera } from 'react-icons/fi';
import {
  ALLOWED_PHOTO_ACCEPT,
  validatePhotoFile,
  formatFileSize,
  formatPhotoType,
} from '../utils/photoValidation';
import { parseApiErrorResponse } from '../utils/offlineQueue';

const STATUS_STEPS = ['reported', 'verified', 'responding', 'resolved'];
const EDITABLE_INCIDENT_FIELDS = [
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

function IncidentDetail({ role = 'eoc' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({});
  const [editPhotoFile, setEditPhotoFile] = useState(null);
  const [editPhotoPreviewUrl, setEditPhotoPreviewUrl] = useState(null);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [editPhotoError, setEditPhotoError] = useState(null);
  const [saving, setSaving] = useState(false);
  const editFileInputRef = useRef(null);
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
      setFormData(data);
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
    if (!editPhotoFile || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setEditPhotoPreviewUrl(null);
      return undefined;
    }
    const objectUrl = URL.createObjectURL(editPhotoFile);
    setEditPhotoPreviewUrl(objectUrl);
    return () => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [editPhotoFile]);

  const showToast = (msg, type = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  const resetPhotoEditState = () => {
    setEditPhotoFile(null);
    setRemoveExistingPhoto(false);
    setEditPhotoError(null);
    if (editFileInputRef.current) {
      editFileInputRef.current.value = '';
    }
  };

  const handleStartEditing = () => {
    setFormData(incident || {});
    resetPhotoEditState();
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    setFormData(incident || {});
    resetPhotoEditState();
    setIsEditing(false);
  };

  const handleEditPhotoChange = (e) => {
    const selected = e.target.files && e.target.files[0];
    if (!selected) return;

    const validation = validatePhotoFile(selected);
    if (!validation.valid) {
      setEditPhotoError(validation.error);
      if (e.target) {
        e.target.value = '';
      }
      return;
    }

    setEditPhotoError(null);
    setEditPhotoFile(selected);
    setRemoveExistingPhoto(false);
  };

  const handleRemoveEditPhoto = () => {
    if (editPhotoFile) {
      setEditPhotoFile(null);
      setEditPhotoError(null);
      if (editFileInputRef.current) {
        editFileInputRef.current.value = '';
      }
      return;
    }
    if (incident?.photo_url) {
      setRemoveExistingPhoto(true);
      setEditPhotoError(null);
    }
  };

  const handleReplaceEditPhotoClick = () => {
    if (editFileInputRef.current) {
      editFileInputRef.current.click();
    }
  };

  const handleSave = async () => {
    if (saving) return;
    try {
      setSaving(true);
      const payload = new FormData();
      EDITABLE_INCIDENT_FIELDS.forEach((field) => {
        const val = formData[field];
        if (val !== undefined && val !== null) {
          payload.append(field, val);
        }
      });

      if (editPhotoFile) {
        payload.append('photo', editPhotoFile);
      } else if (removeExistingPhoto) {
        payload.append('remove_photo', 'true');
      }

      const response = await fetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        body: payload,
      });

      if (!response.ok) {
        const parsedError = await parseApiErrorResponse(response);
        showToast(parsedError.summary || 'Failed to update incident.', 'error');
        return;
      }

      const updatedIncident = await response.json();
      setIncident((prev) => ({
        ...(prev || {}),
        ...updatedIncident,
      }));
      resetPhotoEditState();
      await fetchIncident();
      setIsEditing(false);
      showToast('Incident details updated.');
    } catch (error) {
      console.error('Error updating incident:', error);
      showToast('Failed to update incident.', 'error');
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

  return (
    <div className="incident-detail">
      <button className="back-btn" onClick={() => navigate('/incidents')}>
        <FiArrowLeft /> Back to Incidents
      </button>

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
              <button className="btn-secondary" onClick={handleStartEditing}>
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
          <div className="form-group">
            <label>Title</label>
            <input
              value={formData.title || ''}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Category</label>
              <select value={formData.category || 'other'} onChange={(e) => setFormData({ ...formData, category: e.target.value })}>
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
              <label>Severity</label>
              <select value={formData.severity || 'medium'} onChange={(e) => setFormData({ ...formData, severity: e.target.value })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div className="form-group">
              <label>Status</label>
              <select value={formData.status || 'reported'} onChange={(e) => setFormData({ ...formData, status: e.target.value })}>
                <option value="reported">Reported</option>
                <option value="verified">Verified</option>
                <option value="responding">Responding</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
          </div>
          <div className="form-group">
            <label>Description</label>
            <textarea
              value={formData.description || ''}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Latitude</label>
              <input type="number" step="0.00001" value={formData.latitude ?? ''} onChange={(e) => setFormData({ ...formData, latitude: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Longitude</label>
              <input type="number" step="0.00001" value={formData.longitude ?? ''} onChange={(e) => setFormData({ ...formData, longitude: e.target.value })} />
            </div>
          </div>
          <div className="form-group edit-photo-group">
            <label htmlFor="edit-incident-photo-input">Field Photo (Optional)</label>
            <input
              ref={editFileInputRef}
              id="edit-incident-photo-input"
              type="file"
              accept={ALLOWED_PHOTO_ACCEPT}
              onChange={handleEditPhotoChange}
              className={
                editPhotoFile || (incident.photo_url && !removeExistingPhoto)
                  ? 'edit-photo-input-hidden'
                  : 'edit-photo-input'
              }
            />
            {editPhotoFile ? (
              <div className="edit-photo-preview-card" data-testid="edit-photo-preview">
                <div className="edit-photo-preview-main">
                  {editPhotoPreviewUrl ? (
                    <img
                      src={editPhotoPreviewUrl}
                      alt={`New incident preview: ${editPhotoFile.name}`}
                      className="edit-photo-thumb"
                    />
                  ) : (
                    <div className="edit-photo-thumb edit-photo-placeholder" aria-hidden="true">
                      <FiCamera />
                    </div>
                  )}
                  <div className="edit-photo-meta">
                    <p className="edit-photo-name">{editPhotoFile.name}</p>
                    <p className="edit-photo-details">
                      {formatPhotoType(editPhotoFile.type)} · {formatFileSize(editPhotoFile.size)} · Ready to upload
                    </p>
                  </div>
                </div>
                <div className="edit-photo-actions">
                  <button
                    type="button"
                    className="btn-photo-replace"
                    onClick={handleReplaceEditPhotoClick}
                  >
                    Replace Photo
                  </button>
                  <button
                    type="button"
                    className="btn-photo-remove"
                    onClick={handleRemoveEditPhoto}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : incident.photo_url && !removeExistingPhoto ? (
              <div className="edit-photo-preview-card" data-testid="existing-photo-preview">
                <div className="edit-photo-preview-main">
                  <img
                    src={incident.photo_url}
                    alt="Current incident"
                    className="edit-photo-thumb"
                  />
                  <div className="edit-photo-meta">
                    <p className="edit-photo-name">Current incident photo</p>
                    <p className="edit-photo-details">Saved on server · Replace or remove below</p>
                  </div>
                </div>
                <div className="edit-photo-actions">
                  <button
                    type="button"
                    className="btn-photo-replace"
                    onClick={handleReplaceEditPhotoClick}
                  >
                    Replace Photo
                  </button>
                  <button
                    type="button"
                    className="btn-photo-remove"
                    onClick={handleRemoveEditPhoto}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ) : (
              removeExistingPhoto &&
              incident.photo_url && (
                <div className="edit-photo-removed-notice">
                  <span>Current photo will be removed when you save.</span>
                  <button
                    type="button"
                    className="btn-photo-undo"
                    onClick={() => setRemoveExistingPhoto(false)}
                  >
                    Keep Current Photo
                  </button>
                </div>
              )
            )}
            <p className="edit-photo-helper">Accepted: JPEG, PNG, WebP up to 5 MB</p>
            {editPhotoError && (
              <p className="edit-photo-error" role="alert">
                {editPhotoError}
              </p>
            )}
          </div>
          <div className="form-row">
            <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button type="button" className="btn-secondary" onClick={handleCancelEditing} disabled={saving}>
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
