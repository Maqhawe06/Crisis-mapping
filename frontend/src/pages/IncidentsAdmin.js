import React, { useState, useEffect, useCallback } from 'react';
import { FiDownload, FiFileText, FiFilter, FiSearch, FiEdit, FiTrash2, FiEye } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';
import './IncidentsAdmin.css';

function IncidentsAdmin() {
  const { t } = useLanguage();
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

  const fetchIncidents = useCallback(async () => {
    try {
      setLoading(true);
      const queryParams = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) queryParams.append(key, value);
      });

      const response = await fetch(`/api/incidents?${queryParams}`);
      const data = await response.json();
      setIncidents(data);
    } catch (error) {
      console.error('Error fetching incidents:', error);
      setError(t.incidentsAdmin.loadError);
    } finally {
      setLoading(false);
    }
  }, [filters, t.incidentsAdmin.loadError]);

  useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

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
        setError(t.incidentsAdmin.exportError);
      }
    } catch (error) {
      console.error('Error exporting incidents:', error);
      setError(t.incidentsAdmin.exportError);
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
        setError(t.incidentsAdmin.exportError);
      }
    } catch (error) {
      console.error('Error exporting incidents:', error);
      setError(t.incidentsAdmin.exportError);
    }
  };

  const handleDeleteIncident = async (id) => {
    if (!window.confirm(t.incidentsAdmin.deleteConfirm)) {
      return;
    }

    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setIncidents(incidents.filter(incident => incident.id !== id));
      } else {
        setError(t.incidentsAdmin.deleteError);
      }
    } catch (error) {
      console.error('Error deleting incident:', error);
      setError(t.incidentsAdmin.deleteError);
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

  if (loading) {
    return <div className="incidents-admin"><div className="loading">{t.incidentsAdmin.loading}</div></div>;
  }

  return (
    <div className="incidents-admin">
      <div className="admin-header">
        <h1>{t.incidentsAdmin.title}</h1>
        <div className="admin-actions">
          <button onClick={() => setShowFilters(!showFilters)} className="btn-filter">
            <FiFilter /> {t.incidentsAdmin.filtersBtn}
          </button>
          <button onClick={handleExportExcel} className="btn-export">
            <FiDownload /> {t.incidentsAdmin.exportExcel}
          </button>
          <button onClick={handleExportPDF} className="btn-export">
            <FiFileText /> {t.incidentsAdmin.exportPdf}
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {/* Filters */}
      {showFilters && (
        <div className="filters-panel">
          <div className="filters-grid">
            <div className="filter-group">
              <label>{t.incidentsAdmin.searchLabel}</label>
              <input
                type="text"
                name="search"
                value={filters.search}
                onChange={handleFilterChange}
                placeholder={t.incidentsAdmin.searchPlaceholder}
              />
            </div>
            <div className="filter-group">
              <label>{t.common.category}</label>
              <select name="category" value={filters.category} onChange={handleFilterChange}>
                <option value="">{t.common.allCategories}</option>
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
            <div className="filter-group">
              <label>{t.common.severity}</label>
              <select name="severity" value={filters.severity} onChange={handleFilterChange}>
                <option value="">{t.common.allSeverities}</option>
                <option value="critical">{t.common.severities.critical}</option>
                <option value="high">{t.common.severities.high}</option>
                <option value="medium">{t.common.severities.medium}</option>
                <option value="low">{t.common.severities.low}</option>
              </select>
            </div>
            <div className="filter-group">
              <label>{t.common.status}</label>
              <select name="status" value={filters.status} onChange={handleFilterChange}>
                <option value="">{t.common.allStatuses}</option>
                <option value="reported">{t.common.statuses.reported}</option>
                <option value="verified">{t.common.statuses.verified}</option>
                <option value="responding">{t.common.statuses.responding}</option>
                <option value="resolved">{t.common.statuses.resolved}</option>
              </select>
            </div>
            <div className="filter-group">
              <label>{t.incidentsAdmin.startDate}</label>
              <input
                type="date"
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
              />
            </div>
            <div className="filter-group">
              <label>{t.incidentsAdmin.endDate}</label>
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
          <h3>{t.incidentsAdmin.totalIncidents}</h3>
          <span className="stat-number">{incidents.length}</span>
        </div>
        <div className="stat-card">
          <h3>{t.incidentsAdmin.critical}</h3>
          <span className="stat-number critical">
            {incidents.filter(i => i.severity === 'critical').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>{t.incidentsAdmin.active}</h3>
          <span className="stat-number active">
            {incidents.filter(i => i.status !== 'resolved').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>{t.incidentsAdmin.resolved}</h3>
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
              <th>{t.common.title}</th>
              <th>{t.common.category}</th>
              <th>{t.common.severity}</th>
              <th>{t.common.status}</th>
              <th>{t.common.location}</th>
              <th>{t.common.reportedBy}</th>
              <th>{t.incidentsAdmin.colCreated}</th>
              <th>{t.common.actions}</th>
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
                <td>{t.common.categories[incident.category] || incident.category}</td>
                <td>
                  <span
                    className="severity-badge"
                    style={{ backgroundColor: getSeverityColor(incident.severity) }}
                  >
                    {t.common.severities[incident.severity] || incident.severity}
                  </span>
                </td>
                <td>
                  <span
                    className="status-badge"
                    style={{ backgroundColor: getStatusColor(incident.status) }}
                  >
                    {t.common.statuses[incident.status] || incident.status}
                  </span>
                </td>
                <td>{incident.location_name}</td>
                <td>{incident.reported_by}</td>
                <td>{new Date(incident.created_at).toLocaleDateString()}</td>
                <td>
                  <div className="action-buttons">
                    <button className="btn-action" title={t.incidentsAdmin.viewDetails}>
                      <FiEye />
                    </button>
                    <button className="btn-action" title={t.common.edit}>
                      <FiEdit />
                    </button>
                    <button
                      className="btn-action delete"
                      title={t.common.delete}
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
            <p>{t.incidentsAdmin.empty}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default IncidentsAdmin;