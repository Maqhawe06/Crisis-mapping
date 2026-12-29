import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Circle } from 'react-leaflet';
import { useLanguage } from '../context/LanguageContext';
import './IncidentDetail.css';
import { FiArrowLeft, FiEdit2, FiTrash2, FiSend, FiCheckCircle, FiAlertCircle, FiUsers } from 'react-icons/fi';

const STATUS_STEPS = ['reported', 'verified', 'responding', 'resolved'];

function IncidentDetail({ role = 'eoc' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, formatText } = useLanguage();
  const [incident, setIncident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({});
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

  const showToast = (msg, type = 'success') => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleSave = async () => {
    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      if (!response.ok) throw new Error('Update failed');
      await fetchIncident();
      setIsEditing(false);
      showToast(t.incidentDetail.toastUpdated);
    } catch (error) {
      console.error('Error updating incident:', error);
      showToast(t.incidentDetail.toastUpdateFailed, 'error');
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
      showToast(formatText(t.incidentDetail.toastStatusUpdated, { status: (t.common.statuses[nextStatus] || nextStatus).toUpperCase() }));
    } catch (error) {
      console.error('Error updating status:', error);
      showToast(t.incidentDetail.toastStatusFailed, 'error');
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
      showToast(t.incidentDetail.toastDispatched);
    } catch (error) {
      console.error('Error dispatching responder:', error);
      showToast(t.incidentDetail.toastDispatchFailed, 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleDelete = async () => {
    if (window.confirm(t.incidentDetail.deleteConfirm)) {
      try {
        await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
        navigate('/incidents');
      } catch (error) {
        console.error('Error deleting incident:', error);
      }
    }
  };

  if (loading) return <div className="loading">{t.incidentDetail.loading}</div>;

  if (notFound || !incident) {
    return (
      <div className="incident-detail">
        <button className="back-btn" onClick={() => navigate('/incidents')}>
          <FiArrowLeft /> {t.incidentDetail.backBtn}
        </button>
        <div className="not-found-card">
          <FiAlertCircle className="not-found-icon" />
          <h1>{t.incidentDetail.notFoundTitle}</h1>
          <p>{formatText(t.incidentDetail.notFoundBody, { id })}</p>
          <div className="not-found-actions">
            <button className="btn-primary" onClick={() => navigate('/incidents')}>{t.incidentDetail.browseAllBtn}</button>
            <button className="btn-secondary" onClick={() => navigate('/map')}>{t.incidentDetail.openMapBtn}</button>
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
        <FiArrowLeft /> {t.incidentDetail.backBtn}
      </button>

      {feedback && (
        <div className={`detail-toast ${feedback.type}`}>
          <FiCheckCircle /> {feedback.msg}
        </div>
      )}

      <div className="detail-header">
        <div className="detail-title-group">
          <div className="detail-badges">
            <span className={`pill sev-${incident.severity}`}>{t.common.severities[incident.severity] || incident.severity}</span>
            <span className={`pill status-${incident.status}`}>{t.common.statuses[incident.status] || incident.status}</span>
            <span className="pill cat">{t.common.categories[incident.category] || incident.category}</span>
          </div>
          <h1>{incident.title}</h1>
          <p className="location">{incident.location_name}</p>
        </div>
        <div className="actions">
          {!isEditing && (
            <>
              <button className="btn-secondary" onClick={() => setIsEditing(true)}>
                <FiEdit2 /> {t.common.edit}
              </button>
              <button className="btn-danger" onClick={handleDelete}>
                <FiTrash2 /> {t.common.delete}
              </button>
            </>
          )}
        </div>
      </div>

      {/* One-Click Status Workflow */}
      {!isEditing && (
        <div className="workflow-bar">
          <span className="workflow-label">{t.incidentDetail.pipelineLabel}</span>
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
                {t.common.statuses[step] || step}
              </button>
            ))}
          </div>
        </div>
      )}

      {isEditing ? (
        <div className="edit-form">
          <div className="form-group">
            <label>{t.common.title}</label>
            <input
              value={formData.title || ''}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>{t.common.category}</label>
              <select value={formData.category || 'other'} onChange={(e) => setFormData({ ...formData, category: e.target.value })}>
                <option value="flood">{t.common.categories.flood}</option>
                <option value="earthquake">{t.common.categories.earthquake}</option>
                <option value="fire">{t.common.categories.fire}</option>
                <option value="conflict">{t.common.categories.conflict}</option>
                <option value="displacement">{t.common.categories.displacement}</option>
                <option value="disease">{t.common.categories.disease}</option>
                <option value="infrastructure">{t.common.categories.infrastructure}</option>
                <option value="other">{t.common.categories.other}</option>
              </select>
            </div>
            <div className="form-group">
              <label>{t.common.severity}</label>
              <select value={formData.severity || 'medium'} onChange={(e) => setFormData({ ...formData, severity: e.target.value })}>
                <option value="low">{t.common.severities.low}</option>
                <option value="medium">{t.common.severities.medium}</option>
                <option value="high">{t.common.severities.high}</option>
                <option value="critical">{t.common.severities.critical}</option>
              </select>
            </div>
            <div className="form-group">
              <label>{t.common.status}</label>
              <select value={formData.status || 'reported'} onChange={(e) => setFormData({ ...formData, status: e.target.value })}>
                <option value="reported">{t.common.statuses.reported}</option>
                <option value="verified">{t.common.statuses.verified}</option>
                <option value="responding">{t.common.statuses.responding}</option>
                <option value="resolved">{t.common.statuses.resolved}</option>
              </select>
            </div>
          </div>
          <div className="form-group">
            <label>{t.common.description}</label>
            <textarea
              value={formData.description || ''}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>{t.map.latitude}</label>
              <input type="number" step="0.00001" value={formData.latitude ?? ''} onChange={(e) => setFormData({ ...formData, latitude: e.target.value })} />
            </div>
            <div className="form-group">
              <label>{t.map.longitude}</label>
              <input type="number" step="0.00001" value={formData.longitude ?? ''} onChange={(e) => setFormData({ ...formData, longitude: e.target.value })} />
            </div>
          </div>
          <div className="form-row">
            <button className="btn-primary" onClick={handleSave}>{t.incidentDetail.saveChangesBtn}</button>
            <button className="btn-secondary" onClick={() => setIsEditing(false)}>{t.common.cancel}</button>
          </div>
        </div>
      ) : (
        <div className="detail-content">
          <div className="info-grid">
            <div className="info-card">
              <h3>{t.incidentDetail.respondersDeployed}</h3>
              <p>{incident.responders_count || 0}</p>
            </div>
            <div className="info-card">
              <h3>{t.incidentDetail.affectedPeople}</h3>
              <p>{incident.affected_people || 0}</p>
            </div>
            <div className="info-card">
              <h3>{t.incidentDetail.estimatedDamage}</h3>
              <p>{incident.estimated_damage || t.incidentDetail.na}</p>
            </div>
            <div className="info-card">
              <h3>{t.common.reportedBy}</h3>
              <p>{incident.reported_by}</p>
              {incident.reporter_organization && (
                <span className="info-sub">{incident.reporter_organization}</span>
              )}
            </div>
          </div>

          <div className="detail-two-col">
            <div className="description-section">
              <h3>{t.incidentDetail.situationReport}</h3>
              <p>{incident.description || t.incidentDetail.noDescription}</p>
              {incident.reporter_contact && (
                <p className="contact-line"><strong>{t.incidentDetail.contactLabel}</strong> {incident.reporter_contact} {incident.reporter_email ? `• ${incident.reporter_email}` : ''}</p>
              )}
            </div>

            <div className="location-section">
              <h3>{t.incidentDetail.locationAndCoords}</h3>
              <p><strong>{t.incidentDetail.siteLabel}</strong> {incident.location_name}</p>
              <p><strong>{t.incidentDetail.coordinatesLabel}</strong> {Number(incident.latitude).toFixed(5)}, {Number(incident.longitude).toFixed(5)}</p>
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
              <h3>{t.incidentDetail.fieldPhoto}</h3>
              <img src={incident.photo_url} alt={incident.title} />
            </div>
          )}

          {/* Responder Dispatch Panel */}
          <div className="dispatch-section">
            <div className="dispatch-header">
              <h3><FiUsers /> {formatText(t.incidentDetail.deployedUnitsTitle, { count: incident.responses ? incident.responses.length : 0 })}</h3>
            </div>

            {incident.responses && incident.responses.length > 0 && (
              <div className="responses-list">
                {incident.responses.map((resp) => (
                  <div key={resp.id} className="response-card">
                    <div className="response-top">
                      <strong>{resp.responder_name}</strong>
                      <span className="response-type-tag">{t.incidentDetail.responseTypes[resp.response_type] || resp.response_type}</span>
                    </div>
                    {resp.resources_deployed && (
                      <p className="response-meta"><strong>{t.incidentDetail.resourcesLabel}</strong> {resp.resources_deployed}</p>
                    )}
                    {resp.notes && <p className="response-notes">{resp.notes}</p>}
                  </div>
                ))}
              </div>
            )}

            <form className="dispatch-form" onSubmit={handleDispatch}>
              <h4>{t.incidentDetail.dispatchHeading}</h4>
              <div className="form-row">
                <div className="form-group">
                  <label>{t.incidentDetail.unitNameLabel}</label>
                  <input
                    required
                    placeholder={t.incidentDetail.unitNamePlaceholder}
                    value={dispatchForm.responder_name}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, responder_name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>{t.incidentDetail.responseTypeLabel}</label>
                  <select
                    value={dispatchForm.response_type}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, response_type: e.target.value })}
                  >
                    <option value="Search & Rescue">{t.incidentDetail.responseTypes['Search & Rescue']}</option>
                    <option value="Medical & Triage">{t.incidentDetail.responseTypes['Medical & Triage']}</option>
                    <option value="Firefighting">{t.incidentDetail.responseTypes.Firefighting}</option>
                    <option value="Infrastructure Repair">{t.incidentDetail.responseTypes['Infrastructure Repair']}</option>
                    <option value="Humanitarian Aid">{t.incidentDetail.responseTypes['Humanitarian Aid']}</option>
                    <option value="Power Restoration">{t.incidentDetail.responseTypes['Power Restoration']}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>{t.incidentDetail.personnelCountLabel}</label>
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
                  <label>{t.incidentDetail.resourcesEquipmentLabel}</label>
                  <input
                    placeholder={t.incidentDetail.resourcesPlaceholder}
                    value={dispatchForm.resources_deployed}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, resources_deployed: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>{t.incidentDetail.dispatchNotesLabel}</label>
                  <input
                    placeholder={t.incidentDetail.dispatchNotesPlaceholder}
                    value={dispatchForm.notes}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, notes: e.target.value })}
                  />
                </div>
              </div>
              <button type="submit" className="btn-primary dispatch-btn" disabled={dispatching}>
                <FiSend /> {dispatching ? t.incidentDetail.dispatchingBtn : t.incidentDetail.deployUnitBtn}
              </button>
            </form>
          </div>

          {incident.activity && incident.activity.length > 0 && (
            <div className="activity-section">
              <h3>{t.incidentDetail.activityTrailTitle}</h3>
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
