import React, { useState, useEffect, useCallback } from 'react';
import { FiDownload, FiFileText, FiFilter, FiSearch, FiEdit, FiTrash2, FiEye } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';
import './IncidentsAdmin.css';

function IncidentsAdmin() {
  const { t, translate } = useLanguage();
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
      setError(translate('admin.incidents.loadError'));
    } finally {
      setLoading(false);
    }
  }, [filters, translate]);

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
        setError(translate('admin.incidents.exportError'));
      }
    } catch (error) {
      console.error('Error exporting incidents:', error);
      setError(translate('admin.incidents.exportError'));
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
        setError(translate('admin.incidents.exportError'));
      }
    } catch (error) {
      console.error('Error exporting incidents:', error);
      setError(translate('admin.incidents.exportError'));
    }
  };

  const handleDeleteIncident = async (id) => {
    if (!window.confirm(translate('admin.incidents.deleteConfirm'))) {
      return;
    }

    try {
      const response = await fetch(`/api/incidents/${id}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setIncidents(incidents.filter(incident => incident.id !== id));
      } else {
        setError(translate('admin.incidents.deleteError'));
      }
    } catch (error) {
      console.error('Error deleting incident:', error);
      setError(translate('admin.incidents.deleteError'));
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
    return <div className="incidents-admin"><div className="loading">{translate('admin.incidents.loading')}</div></div>;
  }

  return (
    <div className="incidents-admin">
      <div className="admin-header">
        <h1>{translate('admin.incidents.title')}</h1>
        <div className="admin-actions">
          <button onClick={() => setShowFilters(!showFilters)} className="btn-filter">
            <FiFilter /> {translate('admin.incidents.filtersBtn')}
          </button>
          <button onClick={handleExportExcel} className="btn-export">
            <FiDownload /> {translate('admin.incidents.exportExcelBtn')}
          </button>
          <button onClick={handleExportPDF} className="btn-export">
            <FiFileText /> {translate('admin.incidents.exportPdfBtn')}
          </button>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}

      {/* Filters */}
      {showFilters && (
        <div className="filters-panel">
          <div className="filters-grid">
            <div className="filter-group">
              <label>{translate('admin.incidents.filterSearch')}</label>
              <input
                type="text"
                name="search"
                value={filters.search}
                onChange={handleFilterChange}
                placeholder={translate('admin.incidents.filterSearchPlaceholder')}
              />
            </div>
            <div className="filter-group">
              <label>{translate('admin.incidents.filterCategory')}</label>
              <select name="category" value={filters.category} onChange={handleFilterChange}>
                <option value="">{translate('admin.incidents.allCategories')}</option>
                <option value="flood">{translate('common.categories.flood')}</option>
                <option value="earthquake">{translate('common.categories.earthquake')}</option>
                <option value="fire">{translate('common.categories.fire')}</option>
                <option value="conflict">{translate('common.categories.conflict')}</option>
                <option value="displacement">{translate('common.categories.displacement')}</option>
                <option value="disease">{translate('common.categories.disease')}</option>
                <option value="infrastructure">{translate('common.categories.infrastructure')}</option>
                <option value="other">{translate('common.categories.other')}</option>
              </select>
            </div>
            <div className="filter-group">
              <label>{translate('admin.incidents.filterSeverity')}</label>
              <select name="severity" value={filters.severity} onChange={handleFilterChange}>
                <option value="">{translate('admin.incidents.allSeverities')}</option>
                <option value="critical">{translate('common.severities.critical')}</option>
                <option value="high">{translate('common.severities.high')}</option>
                <option value="medium">{translate('common.severities.medium')}</option>
                <option value="low">{translate('common.severities.low')}</option>
              </select>
            </div>
            <div className="filter-group">
              <label>{translate('admin.incidents.filterStatus')}</label>
              <select name="status" value={filters.status} onChange={handleFilterChange}>
                <option value="">{translate('admin.incidents.allStatuses')}</option>
                <option value="reported">{translate('common.statuses.reported')}</option>
                <option value="verified">{translate('common.statuses.verified')}</option>
                <option value="responding">{translate('common.statuses.responding')}</option>
                <option value="resolved">{translate('common.statuses.resolved')}</option>
              </select>
            </div>
            <div className="filter-group">
              <label>{translate('admin.incidents.filterStartDate')}</label>
              <input
                type="date"
                name="startDate"
                value={filters.startDate}
                onChange={handleFilterChange}
              />
            </div>
            <div className="filter-group">
              <label>{translate('admin.incidents.filterEndDate')}</label>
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
          <h3>{translate('admin.incidents.statTotal')}</h3>
          <span className="stat-number">{incidents.length}</span>
        </div>
        <div className="stat-card">
          <h3>{translate('admin.incidents.statCritical')}</h3>
          <span className="stat-number critical">
            {incidents.filter(i => i.severity === 'critical').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>{translate('admin.incidents.statActive')}</h3>
          <span className="stat-number active">
            {incidents.filter(i => i.status !== 'resolved').length}
          </span>
        </div>
        <div className="stat-card">
          <h3>{translate('admin.incidents.statResolved')}</h3>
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
              <th>{translate('admin.incidents.colTitle')}</th>
              <th>{translate('admin.incidents.colCategory')}</th>
              <th>{translate('admin.incidents.colSeverity')}</th>
              <th>{translate('admin.incidents.colStatus')}</th>
              <th>{translate('admin.incidents.colLocation')}</th>
              <th>{translate('admin.incidents.colReportedBy')}</th>
              <th>{translate('admin.incidents.colCreated')}</th>
              <th>{translate('admin.incidents.colActions')}</th>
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
                    <button className="btn-action" title={translate('admin.incidents.viewDetailsTooltip')}>
                      <FiEye />
                    </button>
                    <button className="btn-action" title={translate('common.edit')}>
                      <FiEdit />
                    </button>
                    <button
                      className="btn-action delete"
                      title={translate('common.delete')}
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
            <p>{translate('admin.incidents.empty')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default IncidentsAdmin;