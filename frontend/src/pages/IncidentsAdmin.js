import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FiDownload, FiFileText, FiFilter, FiSearch, FiEdit, FiTrash2, FiEye } from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import './IncidentsAdmin.css';

function IncidentsAdmin() {
  const { user, loading: authLoading, clearUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    category: '',
    severity: '',
    status: '',
    search: '',
    startDate: '',
    endDate: '',
  });
  const [showFilters, setShowFilters] = useState(false);

  const handleUnauthorized = useCallback(() => {
    clearUser();
    navigate('/login', { replace: true, state: { from: location } });
  }, [clearUser, navigate, location]);

  const fetchIncidents = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const response = await fetch(`/api/incidents?${queryParams}`, {
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!response.ok) {
        throw new Error('Failed to load incidents');
      }
      const data = await response.json();
      setIncidents(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error('Error fetching incidents:', error);
      setError('Failed to load incidents');
    } finally {
      setLoading(false);
    }
  }, [filters, handleUnauthorized]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login', { replace: true, state: { from: location } });
      return;
    }
    if (user.role !== 'admin') {
      setLoading(false);
      setError('Access denied: Administrator privileges are required to manage incidents.');
      return;
    }
    fetchIncidents();
  }, [authLoading, user, navigate, location, fetchIncidents]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleExportExcel = async () => {
    try {
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const response = await fetch(`/api/incidents/export/excel?${queryParams}`, {
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 403) {
        setError('Access denied: Administrator privileges are required to export incidents.');
        return;
      }
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `crisis_incidents_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      } else {
        setError('Failed to export incidents');
      }
    } catch (error) {
      console.error('Error exporting incidents:', error);
      setError('Failed to export incidents');
    }
  };

  const handleExportPDF = async () => {
    try {
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const response = await fetch(`/api/incidents/export/pdf?${queryParams}`, {
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 403) {
        setError('Access denied: Administrator privileges are required to export incidents.');
        return;
      }
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `crisis_incidents_${new Date().toISOString().split('T')[0]}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      } else {
        setError('Failed to export incidents');
      }
    } catch (error) {
      console.error('Error exporting incidents:', error);
      setError('Failed to export incidents');
    }
  };

  const handleDeleteIncident = async (id) => {
    if (!window.confirm('Are you sure you want to delete this incident?')) {
      return;
    }

    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 403) {
        setError('Access denied: Administrator privileges are required to delete incidents.');
        return;
      }

      if (response.ok) {
        setIncidents(incidents.filter(incident => incident.id !== id));
      } else {
        setError('Failed to delete incident');
      }
    } catch (error) {
      console.error('Error deleting incident:', error);
      setError('Failed to delete incident');
    }
  };

  const getSeverityColor = (severity) => {
    const colors = {
      critical: '#e74c3c',
      high: '#f39c12',
      medium: '#f1c40f',
      low: '#27ae60',
    };
    return colors[severity] || '#95a5a6';
  };

  const getStatusColor = (status) => {
    const colors = {
      reported: '#3498db',
      verified: '#9b59b6',
      responding: '#e67e22',
      resolved: '#27ae60',
    };
    return colors[status] || '#95a5a6';
  };

  if (authLoading || loading) {
    return <div className="incidents-admin"><div className="loading">Loading incidents...</div></div>;
  }

  return (
    <div className="incidents-admin">
      <div className="admin-header">
        <h1>Incidents Management</h1>
        <div className="admin-actions">
          <button onClick={() => setShowFilters(!showFilters)} className="btn-filter">
            <FiFilter /> Filters
          </button>
          <button onClick={handleExportExcel} className="btn-export">
            <FiDownload /> Export Excel
          </button>
          <button onClick={handleExportPDF} className="btn-export">
            <FiFileText /> Export PDF
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {/* Filters */}
      {showFilters && (
        <div className="filters-panel">
          <div className="filters-grid">
            <div className="filter-group">
              <label>Search</label>
              <input
                type="text"
                name="search"
                value={filters.search}
                onChange={handleFilterChange}
                placeholder="Search by title or location..."
              />
            </div>
            <div className="filter-group">
              <label>Category</label>
              <select name="category" value={filters.category} onChange={handleFilterChange}>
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
            </div>
            <div className="filter-group">
              <label>Severity</label>
              <select name="severity" value={filters.severity} onChange={handleFilterChange}>
                <option value="">All Severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div className="filter-group">
              <label>Status</label>
              <select name="status" value={filters.status} onChange={handleFilterChange}>
                <option value="">All Statuses</option>
                <option value="reported">Reported</option>
                <option value="verified">Verified</option>
                <option value="responding">Responding</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
            <div className="filter-group">
              <label>Start Date</label>
              <input
                type="date"
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
              />
            </div>
            <div className="filter-group">
              <label>End Date</label>
              <input
                type="date"
                name="endDate"
                value={filters.endDate}
                onChange={handleFilterChange}
              />
            </div>
          </div>
        </div>
      )}

      {/* Statistics */}
      <div className="incidents-stats">
        <div className="stat-card">
          <h3>Total Incidents</h3>
          <span className="stat-number">{incidents.length}</span>
        </div>
        <div className="stat-card">
          <h3>Critical</h3>
          <span className="stat-number critical">
            {incidents.filter(i => i.severity === 'critical').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>Active</h3>
          <span className="stat-number active">
            {incidents.filter(i => i.status !== 'resolved').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>Resolved</h3>
          <span className="stat-number resolved">
            {incidents.filter(i => i.status === 'resolved').length}
          </span>
        </div>
      </div>

      {/* Incidents Table */}
      <div className="incidents-table-container">
        <table className="incidents-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Category</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Location</th>
              <th>Reported By</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((incident) => (
              <tr key={incident.id}>
                <td>
                  <div className="incident-title">
                    {incident.title}
                    {incident.photo_url && <span className="photo-indicator">📷</span>}
                  </div>
                </td>
                <td>{incident.category}</td>
                <td>
                  <span
                    className="severity-badge"
                    style={{ backgroundColor: getSeverityColor(incident.severity) }}
                  >
                    {incident.severity}
                  </span>
                </td>
                <td>
                  <span
                    className="status-badge"
                    style={{ backgroundColor: getStatusColor(incident.status) }}
                  >
                    {incident.status}
                  </span>
                </td>
                <td>{incident.location_name}</td>
                <td>{incident.reported_by}</td>
                <td>{new Date(incident.created_at).toLocaleDateString()}</td>
                <td>
                  <div className="action-buttons">
                    <button className="btn-action" title="View Details">
                      <FiEye />
                    </button>
                    <button className="btn-action" title="Edit">
                      <FiEdit />
                    </button>
                    <button
                      className="btn-action delete"
                      title="Delete"
                      onClick={() => handleDeleteIncident(incident.id)}
                    >
                      <FiTrash2 />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {incidents.length === 0 && (
          <div className="no-incidents">
            <FiSearch />
            <p>No incidents found matching your criteria</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default IncidentsAdmin;