import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { FiDownload, FiFileText, FiFilter, FiSearch, FiEdit, FiTrash2, FiEye, FiCheckCircle, FiX } from 'react-icons/fi';
import './IncidentsAdmin.css';

const FILTER_KEYS = ['category', 'severity', 'status', 'search', 'startDate', 'endDate'];
const STATUS_OPTIONS = ['reported', 'verified', 'responding', 'resolved'];

function IncidentsAdmin() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(
    () => ({
      category: searchParams.get('category') || '',
      severity: searchParams.get('severity') || '',
      status: searchParams.get('status') || '',
      search: searchParams.get('search') || '',
      startDate: searchParams.get('startDate') || '',
      endDate: searchParams.get('endDate') || '',
    }),
    [searchParams]
  );

  const hasActiveFilters = useMemo(
    () => FILTER_KEYS.some((key) => Boolean(filters[key])),
    [filters]
  );

  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [showFilters, setShowFilters] = useState(() => hasActiveFilters);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkStatus, setBulkStatus] = useState('verified');
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const selectAllRef = useRef(null);

  useEffect(() => {
    if (hasActiveFilters) {
      setShowFilters(true);
    }
  }, [hasActiveFilters]);

  useEffect(() => {
    if (location.state?.feedback) {
      setSuccessMessage(location.state.feedback);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  const fetchIncidents = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const queryString = queryParams.toString();
      const response = await fetch(`/api/incidents${queryString ? `?${queryString}` : ''}`);
      const data = await response.json();
      if (!response.ok || !Array.isArray(data)) {
        throw new Error(data?.error || 'Failed to load incidents');
      }
      setIncidents(data);
    } catch (err) {
      console.error('Error fetching incidents:', err);
      setError(err.message || 'Failed to load incidents');
    } finally {
      setLoading(false);
      setHasLoadedOnce(true);
    }
  }, [filters]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  useEffect(() => {
    const visibleIds = new Set(incidents.map((incident) => incident.id));
    setSelectedIds((prev) => prev.filter((id) => visibleIds.has(id)));
  }, [incidents]);

  const allVisibleSelected = incidents.length > 0 && selectedIds.length === incidents.length;
  const someVisibleSelected = selectedIds.length > 0 && selectedIds.length < incidents.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    const nextParams = new URLSearchParams(searchParams);
    if (value) {
      nextParams.set(name, value);
    } else {
      nextParams.delete(name);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleClearFilters = () => {
    const nextParams = new URLSearchParams(searchParams);
    FILTER_KEYS.forEach((key) => nextParams.delete(key));
    setSearchParams(nextParams, { replace: true });
  };

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(incidents.map((incident) => incident.id));
    }
  };

  const handleToggleRow = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkStatusUpdate = async () => {
    if (selectedIds.length === 0 || bulkUpdating) {
      return;
    }

    try {
      setBulkUpdating(true);
      setError('');
      setSuccessMessage('');

      const response = await fetch('/api/incidents/bulk/update-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incident_ids: selectedIds,
          new_status: bulkStatus,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Failed to update selected incidents');
      }

      const updatedCount = typeof data.updated === 'number' ? data.updated : selectedIds.length;
      setSelectedIds([]);
      await fetchIncidents();
      setSuccessMessage(
        `Updated ${updatedCount} ${updatedCount === 1 ? 'incident' : 'incidents'} to "${bulkStatus}".`
      );
    } catch (err) {
      console.error('Error bulk updating incidents:', err);
      setError(err.message || 'Failed to update selected incidents');
    } finally {
      setBulkUpdating(false);
    }
  };

  const getReturnPath = () => `${location.pathname}${location.search}`;

  const handleViewIncident = (id) => {
    navigate(`/incidents/${id}`, {
      state: { from: getReturnPath() },
    });
  };

  const handleEditIncident = (id) => {
    navigate(`/incidents/${id}?edit=true`, {
      state: { from: getReturnPath(), edit: true },
    });
  };

  const handleExportExcel = async () => {
    try {
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const response = await fetch(`/api/incidents/export/excel?${queryParams}`);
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
    } catch (err) {
      console.error('Error exporting incidents:', err);
      setError('Failed to export incidents');
    }
  };

  const handleExportPDF = async () => {
    try {
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const response = await fetch(`/api/incidents/export/pdf?${queryParams}`);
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
    } catch (err) {
      console.error('Error exporting incidents:', err);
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
      });

      if (response.ok) {
        setIncidents((prev) => prev.filter((incident) => incident.id !== id));
        setSelectedIds((prev) => prev.filter((selectedId) => selectedId !== id));
      } else {
        setError('Failed to delete incident');
      }
    } catch (err) {
      console.error('Error deleting incident:', err);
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

  if (loading && !hasLoadedOnce) {
    return <div className="incidents-admin"><div className="loading">Loading incidents...</div></div>;
  }

  return (
    <div className="incidents-admin">
      <div className="admin-header">
        <h1>Incidents Management</h1>
        <div className="admin-actions">
          <button
            type="button"
            onClick={() => setShowFilters(!showFilters)}
            className={`btn-filter ${hasActiveFilters ? 'active' : ''}`}
          >
            <FiFilter /> Filters
          </button>
          <button type="button" onClick={handleExportExcel} className="btn-export">
            <FiDownload /> Export Excel
          </button>
          <button type="button" onClick={handleExportPDF} className="btn-export">
            <FiFileText /> Export PDF
          </button>
        </div>
      </div>

      {error && <div className="error-message" role="alert">{error}</div>}

      {successMessage && (
        <div className="success-message" role="status">
          <span className="success-message-content">
            <FiCheckCircle /> {successMessage}
          </span>
          <button
            type="button"
            className="banner-dismiss"
            aria-label="Dismiss notification"
            onClick={() => setSuccessMessage('')}
          >
            <FiX />
          </button>
        </div>
      )}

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
                placeholder="Search by title, location, or description..."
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
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
              />
            </div>
            <div className="filter-group">
              <label htmlFor="admin-filter-end-date">End Date</label>
              <input
                id="admin-filter-end-date"
                type="date"
                name="endDate"
                value={filters.endDate}
                onChange={handleFilterChange}
              />
            </div>
          </div>
          {hasActiveFilters && (
            <div className="filters-footer">
              <button type="button" className="btn-clear-filters" onClick={handleClearFilters}>
                Clear Filters
              </button>
            </div>
          )}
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
            {incidents.filter((i) => i.severity === 'critical').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>Active</h3>
          <span className="stat-number active">
            {incidents.filter((i) => i.status !== 'resolved').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>Resolved</h3>
          <span className="stat-number resolved">
            {incidents.filter((i) => i.status === 'resolved').length}
          </span>
        </div>
      </div>

      {/* Contextual Bulk Triage Bar */}
      {selectedIds.length > 0 && (
        <div className="bulk-action-bar" role="region" aria-label="Bulk triage actions">
          <div className="bulk-selection-info">
            <span className="bulk-count-badge">{selectedIds.length}</span>
            <span>
              {selectedIds.length === 1 ? 'incident selected' : 'incidents selected'}
            </span>
          </div>
          <div className="bulk-controls">
            <label htmlFor="bulk-status-select" className="bulk-label">
              Mark as:
            </label>
            <select
              id="bulk-status-select"
              className="bulk-status-select"
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
              disabled={bulkUpdating}
            >
              {STATUS_OPTIONS.map((statusOption) => (
                <option key={statusOption} value={statusOption}>
                  {statusOption.charAt(0).toUpperCase() + statusOption.slice(1)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-bulk-apply"
              onClick={handleBulkStatusUpdate}
              disabled={bulkUpdating}
            >
              {bulkUpdating ? 'Applying...' : 'Apply'}
            </button>
            <button
              type="button"
              className="btn-bulk-clear"
              onClick={() => setSelectedIds([])}
              disabled={bulkUpdating}
            >
              Clear Selection
            </button>
          </div>
        </div>
      )}

      {/* Incidents Table */}
      <div className={`incidents-table-container ${loading ? 'is-refreshing' : ''}`}>
        <table className="incidents-table">
          <thead>
            <tr>
              <th className="checkbox-col">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  aria-label="Select all visible incidents"
                  checked={allVisibleSelected}
                  disabled={incidents.length === 0}
                  onChange={handleToggleSelectAll}
                />
              </th>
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
            {incidents.map((incident) => {
              const isSelected = selectedIds.includes(incident.id);
              return (
                <tr key={incident.id} className={isSelected ? 'row-selected' : ''}>
                  <td className="checkbox-col">
                    <input
                      type="checkbox"
                      aria-label={`Select incident ${incident.title}`}
                      checked={isSelected}
                      onChange={() => handleToggleRow(incident.id)}
                    />
                  </td>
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
                        aria-label={`View Details for ${incident.title}`}
                        onClick={() => handleViewIncident(incident.id)}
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
              );
            })}
          </tbody>
        </table>

        {incidents.length === 0 && !loading && (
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