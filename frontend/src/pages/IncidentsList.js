import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import './IncidentsList.css';
import { FiEdit2, FiTrash2, FiEye } from 'react-icons/fi';

const ACTIVE_STATUSES = ['reported', 'verified', 'responding'];

function IncidentsList({ incidents: initialIncidents = [], role = 'eoc', onRefresh }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [incidents, setIncidents] = useState(initialIncidents);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('q') || '');
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  const category = searchParams.get('category') || '';
  const severity = searchParams.get('severity') || '';
  const status = searchParams.get('status') || '';
  const region = searchParams.get('region') || '';
  const startDate = searchParams.get('start_date') || '';
  const endDate = searchParams.get('end_date') || '';

  const hasActiveFilters = Boolean(category || severity || status || region || startDate || endDate || searchTerm);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const updateFilter = useCallback(
    (key, value) => {
      const next = new URLSearchParams(searchParams);
      if (!value) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const clearAllFilters = useCallback(() => {
    setSearchTerm('');
    setSearchParams({});
  }, [setSearchParams]);

  const fetchFilteredIncidents = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', '500');
      if (role) params.set('role', role);
      if (category) params.set('category', category);
      if (severity) params.set('severity', severity);
      if (status) params.set('status', status);
      if (region) params.set('region', region);
      if (startDate) params.set('start_date', startDate);
      if (endDate) params.set('end_date', endDate);

      const response = await fetch(`/api/incidents?${params.toString()}`, {
        headers: { 'x-role': role },
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch incidents (HTTP ${response.status})`);
      }
      const data = await response.json();
      if (isMountedRef.current && requestId === requestIdRef.current && Array.isArray(data)) {
        setIncidents(data);
      }
    } catch (error) {
      console.error('Error fetching filtered incidents:', error);
      if (isMountedRef.current && requestId === requestIdRef.current && Array.isArray(initialIncidents)) {
        setIncidents(initialIncidents);
      }
    } finally {
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [category, severity, status, region, startDate, endDate, role, initialIncidents]);

  useEffect(() => {
    fetchFilteredIncidents();
  }, [fetchFilteredIncidents]);

  const getSeverityColor = (sev) => {
    const colors = {
      critical: '#c0392b',
      high: '#e74c3c',
      medium: '#f39c12',
      low: '#27ae60',
    };
    return colors[sev] || '#3498db';
  };

  const getStatusBadge = (st) => {
    const badges = {
      reported: 'reported',
      verified: 'verified',
      responding: 'responding',
      resolved: 'resolved',
    };
    return badges[st] || st;
  };

  const handleDelete = async (id) => {
    if (window.confirm('Are you sure you want to delete this incident?')) {
      try {
        await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
        if (onRefresh) onRefresh();
        fetchFilteredIncidents();
      } catch (error) {
        console.error('Error deleting incident:', error);
      }
    }
  };

  const filteredIncidents = incidents.filter((incident) => {
    const matchesCategory = category === '' || incident.category === category;
    const matchesSeverity = severity === '' || incident.severity === severity;
    const matchesStatus =
      status === '' ||
      (status === 'active' ? ACTIVE_STATUSES.includes(incident.status) : incident.status === status);
    const matchesRegion = region === '' || incident.location_name === region;
    const matchesSearch =
      searchTerm === '' ||
      String(incident.title || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(incident.location_name || '').toLowerCase().includes(searchTerm.toLowerCase());
    return matchesCategory && matchesSeverity && matchesStatus && matchesRegion && matchesSearch;
  });

  return (
    <div className="incidents-list">
      <div className="header">
        <div>
          <h1>Crisis Incidents</h1>
          <p className="incidents-count-subtitle">
            {isLoading
              ? 'Loading matching incidents...'
              : `Showing ${filteredIncidents.length} matching ${filteredIncidents.length === 1 ? 'incident' : 'incidents'}`}
          </p>
        </div>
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
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => updateFilter('category', e.target.value)}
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
          aria-label="Filter by severity"
          value={severity}
          onChange={(e) => updateFilter('severity', e.target.value)}
        >
          <option value="">All Severity Levels</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </select>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => updateFilter('status', e.target.value)}
        >
          <option value="">All Status</option>
          <option value="active">Active (Open)</option>
          <option value="reported">Reported</option>
          <option value="verified">Verified</option>
          <option value="responding">Responding</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      {hasActiveFilters && (
        <div className="incidents-active-filters">
          <div className="incidents-filter-chips">
            {region && (
              <span className="incidents-chip">
                Region: {region}
                <button type="button" onClick={() => updateFilter('region', '')} aria-label="Clear region filter">×</button>
              </span>
            )}
            {startDate && (
              <span className="incidents-chip">
                From: {startDate}
                <button type="button" onClick={() => updateFilter('start_date', '')} aria-label="Clear start date filter">×</button>
              </span>
            )}
            {endDate && (
              <span className="incidents-chip">
                To: {endDate}
                <button type="button" onClick={() => updateFilter('end_date', '')} aria-label="Clear end date filter">×</button>
              </span>
            )}
            {category && (
              <span className="incidents-chip">
                Category: {category}
                <button type="button" onClick={() => updateFilter('category', '')} aria-label="Clear category filter">×</button>
              </span>
            )}
            {severity && (
              <span className="incidents-chip">
                Severity: {severity}
                <button type="button" onClick={() => updateFilter('severity', '')} aria-label="Clear severity filter">×</button>
              </span>
            )}
            {status && (
              <span className="incidents-chip">
                Status: {status}
                <button type="button" onClick={() => updateFilter('status', '')} aria-label="Clear status filter">×</button>
              </span>
            )}
          </div>
          <button type="button" className="clear-incidents-filters-btn" onClick={clearAllFilters}>
            Clear Filters
          </button>
        </div>
      )}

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

      {filteredIncidents.length === 0 && !isLoading && (
        <div className="no-results">
          <p>No incidents found matching your criteria</p>
        </div>
      )}
    </div>
  );
}

export default IncidentsList;
