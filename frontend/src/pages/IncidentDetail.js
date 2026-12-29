import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Circle } from 'react-leaflet';
import './IncidentDetail.css';
import { FiArrowLeft, FiEdit2, FiTrash2, FiSend, FiCheckCircle, FiAlertCircle, FiUsers } from 'react-icons/fi';
import { FormField, FormSelect, FormTextarea, FormAlert } from '../components/forms';

const STATUS_STEPS = ['reported', 'verified', 'responding', 'resolved'];

function IncidentDetail({ role = 'eoc' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [dispatchForm, setDispatchForm] = useState({
    responder_name: '',
    response_type: 'Search & Rescue',
    team_size: 4,
    resources_deployed: '',
    notes: '',
  });
  const [dispatching, setDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState('');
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

  const showToast = (msg, type = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaveError('');
    setSaving(true);
    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      if (!response.ok) {
        let errorMessage = `Failed to update incident (HTTP ${response.status}).`;
        try {
          const data = await response.json();
          if (data && (data.error || data.message)) {
            errorMessage = data.error || data.message;
          }
        } catch (_parseErr) {
          // Keep default errorMessage when response is not JSON
        }
        setSaveError(errorMessage);
        return;
      }
      await fetchIncident();
      setIsEditing(false);
      showToast('Incident details updated.');
    } catch (error) {
      console.error('Error updating incident:', error);
      setSaveError('Network error while saving changes. Please try again.');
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
    setDispatchError('');
    try {
      setDispatching(true);
      const response = await fetch(`/api/incidents/${id}/responses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dispatchForm),
      });
      if (!response.ok) {
        let errorMessage = `Failed to dispatch responder (HTTP ${response.status}).`;
        try {
          const data = await response.json();
          if (data && (data.error || data.message)) {
            errorMessage = data.error || data.message;
          }
        } catch (_parseErr) {
          // Keep default errorMessage
        }
        setDispatchError(errorMessage);
        return;
      }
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
      setDispatchError('Network error while dispatching responder. Please try again.');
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
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setSaveError('');
                  setIsEditing(true);
                }}
              >
                <FiEdit2 aria-hidden="true" /> Edit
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
        <form className="edit-form" onSubmit={handleSave}>
          <FormField
            label="Title"
            name="title"
            value={formData.title || ''}
            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            required
          />
          <div className="form-row">
            <FormSelect
              label="Category"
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
            </FormSelect>
            <FormSelect
              label="Severity"
              name="severity"
              value={formData.severity || 'medium'}
              onChange={(e) => setFormData({ ...formData, severity: e.target.value })}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </FormSelect>
            <FormSelect
              label="Status"
              name="status"
              value={formData.status || 'reported'}
              onChange={(e) => setFormData({ ...formData, status: e.target.value })}
            >
              <option value="reported">Reported</option>
              <option value="verified">Verified</option>
              <option value="responding">Responding</option>
              <option value="resolved">Resolved</option>
            </FormSelect>
          </div>
          <FormTextarea
            label="Description"
            name="description"
            value={formData.description || ''}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          />
          <div className="form-row">
            <FormField
              label="Latitude"
              type="number"
              name="latitude"
              step="0.00001"
              value={formData.latitude ?? ''}
              onChange={(e) => setFormData({ ...formData, latitude: e.target.value })}
            />
            <FormField
              label="Longitude"
              type="number"
              name="longitude"
              step="0.00001"
              value={formData.longitude ?? ''}
              onChange={(e) => setFormData({ ...formData, longitude: e.target.value })}
            />
          </div>
          <FormAlert message={saveError} />
          <div className="form-row">
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setSaveError('');
                setIsEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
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
                <FormField
                  label="Unit / Team Name"
                  name="responder_name"
                  required
                  placeholder="e.g., Bulawayo Fire Tender #4"
                  value={dispatchForm.responder_name}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, responder_name: e.target.value })}
                />
                <FormSelect
                  label="Response Type"
                  name="response_type"
                  value={dispatchForm.response_type}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, response_type: e.target.value })}
                >
                  <option value="Search & Rescue">Search & Rescue</option>
                  <option value="Medical & Triage">Medical & Triage</option>
                  <option value="Firefighting">Firefighting</option>
                  <option value="Infrastructure Repair">Infrastructure Repair</option>
                  <option value="Humanitarian Aid">Humanitarian Aid</option>
                  <option value="Power Restoration">Power Restoration</option>
                </FormSelect>
                <FormField
                  label="Personnel Count"
                  name="team_size"
                  type="number"
                  min="1"
                  max="200"
                  value={dispatchForm.team_size}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, team_size: e.target.value })}
                />
              </div>
              <div className="form-row">
                <FormField
                  label="Resources / Equipment"
                  name="resources_deployed"
                  placeholder="e.g., 1 ambulance, medical trauma kits"
                  value={dispatchForm.resources_deployed}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, resources_deployed: e.target.value })}
                />
                <FormField
                  label="Dispatch Notes"
                  name="notes"
                  placeholder="ETA or field instructions"
                  value={dispatchForm.notes}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, notes: e.target.value })}
                />
              </div>
              <FormAlert message={dispatchError} />
              <button type="submit" className="btn-primary dispatch-btn" disabled={dispatching}>
                <FiSend aria-hidden="true" /> {dispatching ? 'Dispatching...' : 'Deploy Responder Unit'}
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
