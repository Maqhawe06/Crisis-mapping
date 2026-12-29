import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import './IncidentsList.css';
import { FiEdit2, FiTrash2, FiEye } from 'react-icons/fi';

function IncidentsList({ incidents, onRefresh }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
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
    if (window.confirm(t.incidentsList.deleteConfirm)) {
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
        <h1>{t.incidentsList.title}</h1>
        <button className="btn-primary" onClick={() => navigate('/report')}>{t.incidentsList.reportNewBtn}</button>
      </div>

      {/* Filters */}
      <div className="filters">
        <input
          type="text"
          placeholder={t.incidentsList.searchPlaceholder}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="search-input"
        />
        <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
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
        <select value={filters.severity} onChange={(e) => setFilters({ ...filters, severity: e.target.value })}>
          <option value="">{t.common.allSeverities}</option>
          <option value="low">{t.common.severities.low}</option>
          <option value="medium">{t.common.severities.medium}</option>
          <option value="high">{t.common.severities.high}</option>
          <option value="critical">{t.common.severities.critical}</option>
        </select>
        <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">{t.common.allStatuses}</option>
          <option value="reported">{t.common.statuses.reported}</option>
          <option value="verified">{t.common.statuses.verified}</option>
          <option value="responding">{t.common.statuses.responding}</option>
          <option value="resolved">{t.common.statuses.resolved}</option>
        </select>
      </div>

      {/* Incidents Table */}
      <div className="table-container">
        <table className="incidents-table">
          <thead>
            <tr>
              <th>{t.common.title}</th>
              <th>{t.common.location}</th>
              <th>{t.common.category}</th>
              <th>{t.common.severity}</th>
              <th>{t.common.status}</th>
              <th>{t.common.reportedBy}</th>
              <th>{t.common.date}</th>
              <th>{t.common.actions}</th>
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
                <td><span className={`badge status status-${getStatusBadge(incident.status)}`}>{t.common.statuses[incident.status] || incident.status}</span></td>
                <td>{incident.reported_by}</td>
                <td>{new Date(incident.created_at).toLocaleDateString()}</td>
                <td className="actions">
                  <button onClick={() => navigate(`/incidents/${incident.id}`)} className="btn-icon" title={t.common.view}>
                    <FiEye />
                  </button>
                  <button onClick={() => navigate(`/incidents/${incident.id}`)} className="btn-icon" title={t.common.edit}>
                    <FiEdit2 />
                  </button>
                  <button onClick={() => handleDelete(incident.id)} className="btn-icon delete" title={t.common.delete}>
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
          <p>{t.incidentsList.noResults}</p>
        </div>
      )}
    </div>
  );
}

export default IncidentsList;
