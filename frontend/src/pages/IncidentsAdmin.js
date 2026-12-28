import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiDownload, FiFileText, FiFilter, FiSearch, FiEdit, FiTrash2, FiEye } from 'react-icons/fi';
import './IncidentsAdmin.css';

const FILTER_KEYS = ['search', 'category', 'severity', 'status', 'start_date', 'end_date'];

function buildIncidentQueryParams(activeFilters) {
  const queryParams = new URLSearchParams();
  FILTER_KEYS.forEach((key) => {
    const rawValue = activeFilters[key];
    const value = typeof rawValue === 'string' ? rawValue.trim() : rawValue;
    if (value) {
      queryParams.append(key, value);
    }
  });
  return queryParams;
}

function IncidentsAdmin() {
  const navigate = useNavigate();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exportingType, setExportingType] = useState(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    category: '',
    severity: '',
    status: '',
    search: '',
    start_date: '',
    end_date: '',
  });
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(filters.search);
    }, 300);

    return () => clearTimeout(timer);
  }, [filters.search]);

  const fetchIncidents = useCallback(async (activeFilters, signal) => {
    try {
      setError('');
      setLoading(true);
      const queryParams = buildIncidentQueryParams(activeFilters);
      const queryString = queryParams.toString();
      const url = queryString ? `/api/incidents?${queryString}` : '/api/incidents';

      const response = await fetch(url, { signal });
      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }
      const data = await response.json();
      if (!Array.isArray(data)) {
        throw new Error('Unexpected response format');
      }
      setIncidents(data);
    } catch (err) {
      if (err.name === 'AbortError') {
        return;
      }
      console.error('Error fetching incidents:', err);
      setError('Failed to load incidents. Please try again.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchIncidents(
      {
        search: debouncedSearch,
        category: filters.category,
        severity: filters.severity,
        status: filters.status,
        start_date: filters.start_date,
        end_date: filters.end_date,
      },
      controller.signal
    );

    return () => controller.abort();
  }, [
    debouncedSearch,
    filters.category,
    filters.severity,
    filters.status,
    filters.start_date,
    filters.end_date,
    fetchIncidents,
  ]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleExportExcel = async () => {
    if (exportingType) return;
    try {
      setError('');
      setExportingType('excel');
      const queryParams = buildIncidentQueryParams(filters);
      const queryString = queryParams.toString();
      const url = queryString
        ? `/api/incidents/export/excel?${queryString}`
        : '/api/incidents/export/excel';

      const response = await fetch(url);
      if (response.ok) {
        const blob = await response.blob();
        const objectUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `crisis_incidents_${new Date().toISOString().split('T')[0]}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(objectUrl);
      } else {
        setError('Failed to export incidents to Excel. Please try again.');
      }
    } catch (err) {
      console.error('Error exporting incidents:', err);
      setError('Failed to export incidents to Excel. Please try again.');
    } finally {
      setExportingType(null);
    }
  };

  const handleExportPDF = async () => {
    if (exportingType) return;
    try {
      setError('');
      setExportingType('pdf');
      const queryParams = buildIncidentQueryParams(filters);
      const queryString = queryParams.toString();
      const url = queryString
        ? `/api/incidents/export/pdf?${queryString}`
        : '/api/incidents/export/pdf';

      const response = await fetch(url);
      if (response.ok) {
        const blob = await response.blob();
        const objectUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `crisis_incidents_${new Date().toISOString().split('T')[0]}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(objectUrl);
      } else {
        setError('Failed to export incidents to PDF. Please try again.');
      }
    } catch (err) {
      console.error('Error exporting incidents:', err);
      setError('Failed to export incidents to PDF. Please try again.');
    } finally {
      setExportingType(null);
    }
  };

  const handleViewDetails = (id) => {
    navigate(`/incidents/${id}`, { state: { from: '/admin/incidents' } });
  };

  const handleEditIncident = (id) => {
    navigate(`/incidents/${id}?edit=true`, {
      state: { edit: true, from: '/admin/incidents' },
    });
  };

  const handleDeleteIncident = async (id) => {
    if (!window.confirm('Are you sure you want to delete this incident?')) {
      return;
    }

    try {
      setError('');
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setIncidents((prev) => prev.filter((incident) => incident.id !== id));
      } else {
        setError('Failed to delete incident. Please try again.');
      }
    } catch (err) {
      console.error('Error deleting incident:', err);
      setError('Failed to delete incident. Please try again.');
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

  return (
    <div className="incidents-admin">
      <div className="admin-header">
        <h1>Incidents Management</h1>
        <div className="admin-actions">
          <button type="button" onClick={() => setShowFilters(!showFilters)} className="btn-filter">
            <FiFilter /> Filters
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="btn-export"
            disabled={exportingType !== null}
          >
            <FiDownload /> {exportingType === 'excel' ? 'Exporting Excel...' : 'Export Excel'}
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="btn-export"
            disabled={exportingType !== null}
          >
            <FiFileText /> {exportingType === 'pdf' ? 'Exporting PDF...' : 'Export PDF'}
          </button>
        </div>
      </div>

      {error && <div className="error-message" role="alert">{error}</div>}

      {/* Filters */}
      {showFilters && (
        <div className="filters-panel">
          <div className="filters-grid">
            <div className="filter-group">
              <label htmlFor="admin-filter-search">Search</label>
              <input
                id="admin-filter-search"
                type="text"
                name="search"
                value={filters.search}
                onChange={handleFilterChange}
                placeholder="Search by title or location..."
              />
            </div>
            <div className="filter-group">
              <label htmlFor="admin-filter-category">Category</label>
              <select id="admin-filter-category" name="category" value={filters.category} onChange={handleFilterChange}>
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
              <label htmlFor="admin-filter-severity">Severity</label>
              <select id="admin-filter-severity" name="severity" value={filters.severity} onChange={handleFilterChange}>
                <option value="">All Severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div className="filter-group">
              <label htmlFor="admin-filter-status">Status</label>
              <select id="admin-filter-status" name="status" value={filters.status} onChange={handleFilterChange}>
                <option value="">All Statuses</option>
                <option value="reported">Reported</option>
                <option value="verified">Verified</option>
                <option value="responding">Responding</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
            <div className="filter-group">
              <label htmlFor="admin-filter-start-date">Start Date</label>
              <input
                id="admin-filter-start-date"
                type="date"
                name="start_date"
                value={filters.start_date}
                onChange={handleFilterChange}
              />
            </div>
            <div className="filter-group">
              <label htmlFor="admin-filter-end-date">End Date</label>
              <input
                id="admin-filter-end-date"
                type="date"
                name="end_date"
                value={filters.end_date}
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
        {loading && (
          <div className="table-loading-bar" role="status" aria-live="polite">
            Loading incidents...
          </div>
        )}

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
                    <button
                      type="button"
                      className="btn-action"
                      title="View Details"
                      aria-label={`View details for ${incident.title}`}
                      onClick={() => handleViewDetails(incident.id)}
                    >
                      <FiEye />
                    </button>
                    <button
                      type="button"
                      className="btn-action"
                      title="Edit"
                      aria-label={`Edit ${incident.title}`}
                      onClick={() => handleEditIncident(incident.id)}
                    >
                      <FiEdit />
                    </button>
                    <button
                      type="button"
                      className="btn-action delete"
                      title="Delete"
                      aria-label={`Delete ${incident.title}`}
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

        {!loading && incidents.length === 0 && (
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