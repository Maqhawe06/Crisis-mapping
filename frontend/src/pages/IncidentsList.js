import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import './IncidentsList.css';
import { FiEdit2, FiTrash2, FiEye } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';

function IncidentsList({ incidents, onRefresh }) {
  const navigate = useNavigate();
  const { t, translate } = useLanguage();
  const [filters, setFilters] = useState({ category: '', severity: '', status: '' });
  const [searchTerm, setSearchTerm] = useState('');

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
    if (window.confirm(translate('incidents.confirmDelete'))) {
      try {
        await fetch(`/api/incidents/${id}`, { method: 'DELETE' });
        onRefresh();
      } catch (error) {
        console.error('Error deleting incident:', error);
      }
    }
  };

  const filteredIncidents = incidents.filter((incident) => {
    return (
      (filters.category === '' || incident.category === filters.category) &&
      (filters.severity === '' || incident.severity === filters.severity) &&
      (filters.status === '' || incident.status === filters.status) &&
      (searchTerm === '' || incident.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        incident.location_name.toLowerCase().includes(searchTerm.toLowerCase()))
    );
  });

  return (
    <div className="incidents-list">
      <div className="header">
        <h1>{translate('incidents.title')}</h1>
        <button className="btn-primary" onClick={() => navigate('/report')}>{translate('incidents.reportNewBtn')}</button>
      </div>

      {/* Filters */}
      <div className="filters">
        <input
          type="text"
          placeholder={translate('incidents.searchPlaceholder')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="search-input"
        />
        <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
          <option value="">{translate('incidents.allCategories')}</option>
          <option value="flood">{translate('common.categories.flood')}</option>
          <option value="earthquake">{translate('common.categories.earthquake')}</option>
          <option value="fire">{translate('common.categories.fire')}</option>
          <option value="conflict">{translate('common.categories.conflict')}</option>
          <option value="displacement">{translate('common.categories.displacement')}</option>
          <option value="disease">{translate('common.categories.disease')}</option>
          <option value="infrastructure">{translate('common.categories.infrastructure')}</option>
          <option value="other">{translate('common.categories.other')}</option>
        </select>
        <select value={filters.severity} onChange={(e) => setFilters({ ...filters, severity: e.target.value })}>
          <option value="">{translate('incidents.allSeverities')}</option>
          <option value="low">{translate('common.severities.low')}</option>
          <option value="medium">{translate('common.severities.medium')}</option>
          <option value="high">{translate('common.severities.high')}</option>
          <option value="critical">{translate('common.severities.critical')}</option>
        </select>
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">{translate('incidents.allStatuses')}</option>
          <option value="reported">{translate('common.statuses.reported')}</option>
          <option value="verified">{translate('common.statuses.verified')}</option>
          <option value="responding">{translate('common.statuses.responding')}</option>
          <option value="resolved">{translate('common.statuses.resolved')}</option>
        </select>
      </div>

      {/* Incidents Table */}
      <div className="table-container">
        <table className="incidents-table">
          <thead>
            <tr>
              <th>{translate('incidents.colTitle')}</th>
              <th>{translate('incidents.colLocation')}</th>
              <th>{translate('incidents.colCategory')}</th>
              <th>{translate('incidents.colSeverity')}</th>
              <th>{translate('incidents.colStatus')}</th>
              <th>{translate('incidents.colReportedBy')}</th>
              <th>{translate('incidents.colDate')}</th>
              <th>{translate('incidents.colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredIncidents.map((incident) => (
              <tr key={incident.id} className={`severity-${incident.severity}`}>
                <td className="title">{incident.title}</td>
                <td>{incident.location_name}</td>
                <td><span className="badge category">{t.common.categories[incident.category] || incident.category}</span></td>
                <td>
                  <span className="badge severity" style={{ background: getSeverityColor(incident.severity) }}>
                    {t.common.severities[incident.severity] || incident.severity}
                  </span>
                </td>
                <td>
                  <span className={`badge status status-${getStatusBadge(incident.status)}`}>
                    {t.common.statuses[incident.status] || incident.status}
                  </span>
                </td>
                <td>{incident.reported_by}</td>
                <td>{new Date(incident.created_at).toLocaleDateString()}</td>
                <td className="actions">
                  <button onClick={() => navigate(`/incidents/${incident.id}`)} className="btn-icon" title={translate('common.view')}>
                    <FiEye />
                  </button>
                  <button onClick={() => navigate(`/incidents/${incident.id}`)} className="btn-icon" title={translate('common.edit')}>
                    <FiEdit2 />
                  </button>
                  <button onClick={() => handleDelete(incident.id)} className="btn-icon delete" title={translate('common.delete')}>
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
          <p>{translate('incidents.noResults')}</p>
        </div>
      )}
    </div>
  );
}

export default IncidentsList;
