import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import './IncidentDetail.css';
import { FiArrowLeft, FiEdit2, FiTrash2 } from 'react-icons/fi';

function IncidentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [incident, setIncident] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState({});

  useEffect(() => {
    fetchIncident();
  }, [id]);

  const fetchIncident = async () => {
    try {
      const response = await fetch(`/api/incidents/${id}`);
      const data = await response.json();
      setIncident(data);
      setFormData(data);
    } catch (error) {
      console.error('Error fetching incident:', error);
    }
  };

  const handleSave = async () => {
    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const updated = await response.json();
      setIncident(updated);
      setIsEditing(false);
    } catch (error) {
      console.error('Error updating incident:', error);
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

  if (!incident) return <div className="loading">Loading...</div>;

  return (
    <div className="incident-detail">
      <button className="back-btn" onClick={() => navigate('/incidents')}>
        <FiArrowLeft /> Back to Incidents
      </button>

      <div className="detail-header">
        <div>
          <h1>{incident.title}</h1>
          <p className="location">{incident.location_name}</p>
        </div>
        <div className="actions">
          {!isEditing && (
            <>
              <button className="btn-secondary" onClick={() => setIsEditing(true)}>
                <FiEdit2 /> Edit
              </button>
              <button className="btn-danger" onClick={handleDelete}>
                <FiTrash2 /> Delete
              </button>
            </>
          )}
        </div>
      </div>

      {isEditing ? (
        <div className="edit-form">
          <div className="form-group">
            <label>Title</label>
            <input
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Category</label>
              <select value={formData.category} onChange={(e) => setFormData({ ...formData, category: e.target.value })}>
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
              <select value={formData.severity} onChange={(e) => setFormData({ ...formData, severity: e.target.value })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div className="form-group">
              <label>Status</label>
              <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })}>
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
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Latitude</label>
              <input type="number" step="0.00001" value={formData.latitude} onChange={(e) => setFormData({ ...formData, latitude: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Longitude</label>
              <input type="number" step="0.00001" value={formData.longitude} onChange={(e) => setFormData({ ...formData, longitude: e.target.value })} />
            </div>
          </div>
          <div className="form-row">
            <button className="btn-primary" onClick={handleSave}>Save Changes</button>
            <button className="btn-secondary" onClick={() => setIsEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="detail-content">
          <div className="info-grid">
            <div className="info-card">
              <h3>Category</h3>
              <p>{incident.category}</p>
            </div>
            <div className="info-card">
              <h3>Severity</h3>
              <p>{incident.severity}</p>
            </div>
            <div className="info-card">
              <h3>Status</h3>
              <p>{incident.status}</p>
            </div>
            <div className="info-card">
              <h3>Reported By</h3>
              <p>{incident.reported_by}</p>
            </div>
            <div className="info-card">
              <h3>Affected People</h3>
              <p>{incident.affected_people || 'N/A'}</p>
            </div>
            <div className="info-card">
              <h3>Estimated Damage</h3>
              <p>{incident.estimated_damage || 'N/A'}</p>
            </div>
          </div>

          {incident.description && (
            <div className="description-section">
              <h3>Description</h3>
              <p>{incident.description}</p>
            </div>
          )}

          <div className="location-section">
            <h3>Location</h3>
            <p><strong>Name:</strong> {incident.location_name}</p>
            <p><strong>Coordinates:</strong> {incident.latitude}, {incident.longitude}</p>
          </div>

          {incident.photo_url && (
            <div className="photo-section">
              <h3>Photo</h3>
              <img src={incident.photo_url} alt="Incident" />
            </div>
          )}

          {incident.activity && incident.activity.length > 0 && (
            <div className="activity-section">
              <h3>Activity Log</h3>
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
