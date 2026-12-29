import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './IncidentsList.css';
import { FiEdit2, FiTrash2, FiEye } from 'react-icons/fi';

function IncidentsList({ incidents, onRefresh }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [filters, setFilters] = useState(() => ({
    category: searchParams.get('category') || '',
    severity: searchParams.get('severity') || '',
    status: searchParams.get('status') || '',
  }));
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');

  useEffect(() => {
    const nextSearch = searchParams.get('search');
    const nextCategory = searchParams.get('category');
    const nextSeverity = searchParams.get('severity');
    const nextStatus = searchParams.get('status');

    if (nextSearch !== null) {
      setSearchTerm(nextSearch);
    }
    if (nextCategory !== null || nextSeverity !== null || nextStatus !== null) {
      setFilters((prev) => ({
        category: nextCategory !== null ? nextCategory : prev.category,
        severity: nextSeverity !== null ? nextSeverity : prev.severity,
        status: nextStatus !== null ? nextStatus : prev.status,
      }));
    }
  }, [searchParams]);

  const getSeverityColor = (severity) => {
    const colors = {
      critical: '#c0392b',
      high: '#e74c3c',
      medium: '#f39c12',
      low: '#27ae60',
    };
    return colors[severity] || '#3498db';
  };

  const getStatusBadge = (status) => {
    const badges = {
      reported: 'reported',
      verified: 'verified',
      responding: 'responding',
      resolved: 'resolved',
    };
    return badges[status] || status;
  };

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to delete this incident?')) {
      try {
        await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
        onRefresh();
      } catch (error) {
        console.error('Error deleting incident:', error);
      }
    }
  };

  const filteredIncidents = incidents.filter((incident) => {
    const query = searchTerm.toLowerCase();
    const title = String(incident.title || '').toLowerCase();
    const location = String(incident.location_name || '').toLowerCase();
    return (
      (filters.category === '' || incident.category === filters.category) &&
      (filters.severity === '' || incident.severity === filters.severity) &&
      (filters.status === '' || incident.status === filters.status) &&
      (query === '' || title.includes(query) || location.includes(query))
    );
  });

  return (
    <div className="incidents-list">
      <div className="header">
        <h1>Crisis Incidents</h1>
        <button className="btn-primary" onClick={() => navigate('/report')}>+ Report New</button>
      </div>

      {/* Filters */}
      <div className="filters">
        <input
          type="text"
          placeholder="Search by title or location..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="search-input"
        />
        <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
          <option value="">All Categories</option>
          <option value="flood">Flood</option>
          <option value="earthquake">Earthquake</option>
          <option value="fire">Fire</option>
          <option value="conflict">Conflict</option>
          <option value="displacement">Displacement</option>
          <option value="disease">Disease</option>
          <option value="infrastructure">Infrastructure</option>
          <option value="other">Other</option>
        </select>
        <select value={filters.severity} onChange={(e) => setFilters({ ...filters, severity: e.target.value })}>
          <option value="">All Severity Levels</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">All Status</option>
          <option value="reported">Reported</option>
          <option value="verified">Verified</option>
          <option value="responding">Responding</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      {/* Incidents Table */}
      <div className="table-container">
        <table className="incidents-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Location</th>
              <th>Category</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Reported By</th>
              <th>Date</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredIncidents.map((incident) => (
              <tr key={incident.id} className={`severity-${incident.severity}`}>
                <td className="title">{incident.title}</td>
                <td>{incident.location_name}</td>
                <td><span className="badge category">{incident.category}</span></td>
                <td>
                  <span className="badge severity" style={{ background: getSeverityColor(incident.severity) }}>
                    {incident.severity}
                  </span>
                </td>
                <td><span className={`badge status status-${getStatusBadge(incident.status)}`}>{incident.status}</span></td>
                <td>{incident.reported_by}</td>
                <td>{new Date(incident.created_at).toLocaleDateString()}</td>
                <td className="actions">
                  <button onClick={() => navigate(`/incidents/${incident.id}`)} className="btn-icon" title="View">
                    <FiEye />
                  </button>
                  <button onClick={() => navigate(`/incidents/${incident.id}`)} className="btn-icon" title="Edit">
                    <FiEdit2 />
                  </button>
                  <button onClick={() => handleDelete(incident.id)} className="btn-icon delete" title="Delete">
                    <FiTrash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filteredIncidents.length === 0 && (
        <div className="no-results">
          <p>No incidents found matching your criteria</p>
        </div>
      )}
    </div>
  );
}

export default IncidentsList;
