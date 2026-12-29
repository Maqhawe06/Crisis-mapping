import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIncidentFilters } from '../hooks/useIncidentFilters';
import { filterIncidents } from '../utils/incidentFilters';
import './IncidentsList.css';
import { FiEdit2, FiTrash2, FiEye } from 'react-icons/fi';

function IncidentsList({ incidents, onRefresh }) {
  const navigate = useNavigate();
  const { filters, setFilter, clearFilters, hasActiveFilters } = useIncidentFilters();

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

  const filteredIncidents = useMemo(
    () => filterIncidents(incidents, filters),
    [incidents, filters]
  );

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
          value={filters.q}
          onChange={(e) => setFilter('q', e.target.value)}
          className="search-input"
          aria-label="Search incidents by title or location"
        />
        <select
          value={filters.category}
          onChange={(e) => setFilter('category', e.target.value)}
          aria-label="Filter by category"
        >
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
        <select
          value={filters.severity}
          onChange={(e) => setFilter('severity', e.target.value)}
          aria-label="Filter by severity"
        >
          <option value="">All Severity Levels</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
        <select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All Status</option>
          <option value="reported">Reported</option>
          <option value="verified">Verified</option>
          <option value="responding">Responding</option>
          <option value="resolved">Resolved</option>
        </select>
        <div className="date-filter-field">
          <label htmlFor="incidents-from-date">From:</label>
          <input
            id="incidents-from-date"
            type="date"
            value={filters.from}
            onChange={(e) => setFilter('from', e.target.value)}
            aria-label="Filter from start date"
          />
        </div>
        <div className="date-filter-field">
          <label htmlFor="incidents-to-date">To:</label>
          <input
            id="incidents-to-date"
            type="date"
            value={filters.to}
            onChange={(e) => setFilter('to', e.target.value)}
            aria-label="Filter to end date"
          />
        </div>
        <button
          type="button"
          onClick={clearFilters}
          className="btn-clear-filters"
          disabled={!hasActiveFilters}
          title="Clear all active filters"
        >
          Clear All
        </button>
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
