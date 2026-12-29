import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { FiFileText, FiDownload, FiShield, FiAlertTriangle, FiCheckCircle, FiUsers, FiRefreshCw } from 'react-icons/fi';
import { trackOutcome } from '../utils/analytics';
import { useLanguage } from '../context/LanguageContext';
import './CoordinationHub.css';

function CoordinationHub({ incidents, role, onRefresh }) {
  const { t, translate } = useLanguage();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sectorFilter, setSectorFilter] = useState('all');
  const [verifyingId, setVerifyingId] = useState(null);
  const [downloading, setDownloading] = useState(null);

  const handleDownload = async (endpoint, filename, acceptType) => {
    try {
      setDownloading(filename);
      const res = await fetch(endpoint, {
        headers: {
          Accept: acceptType,
          'x-role': role || 'eoc',
        },
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      trackOutcome(filename.endsWith('.pdf') ? 'sitrep_exported' : 'hxl_exported');
    } catch (err) {
      console.error('Export error:', err);
      alert(translate('coordination.exportErrorAlert'));
    } finally {
      setDownloading(null);
    }
  };

  const fetchCoordination = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/incidents/coordination/3w', {
        headers: { 'x-role': role || 'eoc' },
      });
      if (res.ok) {
        setData(await res.json());
      }
    } catch (err) {
      console.error('Error loading 3W coordination data:', err);
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    fetchCoordination();
  }, [fetchCoordination, incidents]);

  const handleQuickVerify = async (incidentId) => {
    try {
      setVerifyingId(incidentId);
      const res = await fetch(`/api/incidents/${incidentId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'verified' }),
      });
      if (res.ok) {
        await fetchCoordination();
        if (onRefresh) onRefresh();
      }
    } catch (err) {
      console.error('Verification failed:', err);
    } finally {
      setVerifyingId(null);
    }
  };

  if (loading || !data) {
    return <div className="loading">{translate('coordination.loading')}</div>;
  }

  const { summary, deployments, gaps } = data;
  const sadd = summary.sadd || {};
  const unverifiedQueue = (incidents || []).filter((i) => i.status === 'reported');
  const sectors = Array.from(new Set(deployments.map((d) => d.what_sector).filter(Boolean)));
  const filteredDeployments = sectorFilter === 'all'
    ? deployments
    : deployments.filter((d) => d.what_sector === sectorFilter);

  return (
    <div className="coord-hub">
      <div className="coord-header">
        <div>
          <h1>{translate('coordination.title')}</h1>
          <p className="coord-subtitle">
            {translate('coordination.subtitle')}
          </p>
        </div>

        <div className="coord-export-actions">
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() =>
              handleDownload(
                '/api/incidents/export/sitrep',
                `Executive_SitRep_${new Date().toISOString().split('T')[0]}.pdf`,
                'application/pdf'
              )
            }
            className="export-btn sitrep"
          >
            <FiFileText /> {downloading?.endsWith('.pdf') ? translate('coordination.generatingPdf') : translate('coordination.exportSitrepBtn')}
          </button>
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() =>
              handleDownload(
                `/api/incidents/export/hxl?role=${role || 'eoc'}`,
                `crisis_hxl_export_${new Date().toISOString().split('T')[0]}.csv`,
                'text/csv'
              )
            }
            className="export-btn hxl"
          >
            <FiDownload /> {downloading?.endsWith('.csv') ? translate('coordination.exportingCsv') : translate('coordination.exportHxlBtn')}
          </button>
          <button type="button" className="export-btn refresh" onClick={fetchCoordination}>
            <FiRefreshCw /> {translate('common.refresh')}
          </button>
        </div>
      </div>

      {role === 'public' && (
        <div className="privacy-notice-banner">
          <FiShield />
          <span>
            <strong>{translate('coordination.privacyPrefix')}</strong>
            {translate('coordination.privacyBody')}
            <strong>{translate('coordination.privacyRoleName')}</strong>
            {translate('coordination.privacySuffix')}
          </span>
        </div>
      )}

      {/* KPI + SADD Row */}
      <div className="coord-kpi-grid">
        <div className="coord-kpi blue">
          <span>{translate('coordination.kpiPartnerUnits')}</span>
          <strong>{summary.active_deployments}</strong>
          <small>{translate('coordination.kpiActiveAgencies', { count: summary.partner_organizations })}</small>
        </div>
        <div className="coord-kpi orange">
          <span>{translate('coordination.kpiUnservedGaps')}</span>
          <strong>{summary.unserved_gap_incidents}</strong>
          <small>{translate('coordination.kpiZeroUnits')}</small>
        </div>
        <div className="coord-kpi purple">
          <span>{translate('coordination.kpiActiveAffected')}</span>
          <strong>{(sadd.total_affected || 0).toLocaleString()}</strong>
          <small>
            {translate('coordination.kpiSaddBreakdown', {
              women: sadd.total_women || 0,
              children: sadd.total_children || 0,
              elderly: sadd.total_elderly || 0,
              pwd: sadd.total_disabilities || 0,
            })}
          </small>
        </div>
        <div className="coord-kpi red">
          <span>{translate('coordination.kpiAwaitingVerification')}</span>
          <strong>{unverifiedQueue.length}</strong>
          <small>{translate('coordination.kpiTriagePending')}</small>
        </div>
      </div>

      {/* Unserved Coverage Gaps */}
      <div className="coord-panel">
        <div className="panel-title-row">
          <h2><FiAlertTriangle /> {translate('coordination.gapsHeading')}</h2>
        </div>
        {gaps.length === 0 ? (
          <p className="empty-ok"><FiCheckCircle /> {translate('coordination.gapsEmpty')}</p>
        ) : (
          <div className="gaps-grid">
            {gaps.map((g) => (
              <div key={g.id} className={`gap-card sev-${g.severity}`}>
                <div className="gap-top">
                  <span className={`gap-sev sev-${g.severity}`}>{t.common.severities[g.severity] || g.severity}</span>
                  <span className="gap-cat">{t.common.categories[g.category] || g.category}</span>
                </div>
                <h3>{g.title}</h3>
                <p className="gap-loc">{g.location_name}</p>
                <div className="gap-footer">
                  <span>{translate('coordination.affectedLabel')} <strong>{g.affected_people || 0}</strong></span>
                  <Link to={`/incidents/${g.id}`} className="gap-dispatch-link">
                    {translate('coordination.dispatchTeamLink')}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3W Matrix Table */}
      <div className="coord-panel">
        <div className="panel-title-row">
          <h2><FiUsers /> {translate('coordination.matrixHeading')}</h2>
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="sector-filter"
          >
            <option value="all">{translate('coordination.allSectors', { count: deployments.length })}</option>
            {sectors.map((s) => (
              <option key={s} value={s}>{t.common.responseTypes[s] || s}</option>
            ))}
          </select>
        </div>

        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>{translate('coordination.colWho')}</th>
                <th>{translate('coordination.colWhat')}</th>
                <th>{translate('coordination.colWhere')}</th>
                <th>{translate('coordination.colAffected')}</th>
                <th>{translate('coordination.colStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredDeployments.length === 0 ? (
                <tr>
                  <td colSpan="5" className="empty-cell">{translate('coordination.noUnitsDeployed')}</td>
                </tr>
              ) : (
                filteredDeployments.map((d) => (
                  <tr key={d.response_id}>
                    <td><strong>{d.who_organization}</strong></td>
                    <td>
                      <span className="sector-tag">{t.common.responseTypes[d.what_sector] || d.what_sector}</span>
                      {d.resources_deployed && <div className="res-sub">{d.resources_deployed}</div>}
                    </td>
                    <td>
                      <Link to={`/incidents/${d.incident_id}`} className="inc-link">
                        {d.where_location}
                      </Link>
                      <div className="res-sub">{d.incident_title}</div>
                    </td>
                    <td>{d.affected_people || 0}</td>
                    <td>
                      <span className={`status-pill status-${d.incident_status}`}>
                        {t.common.statuses[d.incident_status] || d.incident_status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Verification Triage Queue */}
      <div className="coord-panel">
        <div className="panel-title-row">
          <h2><FiCheckCircle /> {translate('coordination.triageHeading', { count: unverifiedQueue.length })}</h2>
        </div>
        {unverifiedQueue.length === 0 ? (
          <p className="empty-ok"><FiCheckCircle /> {translate('coordination.triageEmpty')}</p>
        ) : (
          <div className="triage-list">
            {unverifiedQueue.map((item) => (
              <div key={item.id} className="triage-item">
                <div>
                  <strong>{item.title}</strong>
                  <div className="res-sub">
                    {item.location_name} • {t.common.categories[item.category] || item.category} • {(t.common.severities[item.severity] || item.severity).toUpperCase()} • {translate('coordination.sourceLabel', { source: item.source_channel || 'web' })}
                  </div>
                </div>
                <div className="triage-actions">
                  <Link to={`/incidents/${item.id}`} className="triage-inspect">{translate('coordination.inspectBtn')}</Link>
                  {role !== 'public' && (
                    <button
                      type="button"
                      className="triage-verify-btn"
                      disabled={verifyingId === item.id}
                      onClick={() => handleQuickVerify(item.id)}
                    >
                      {verifyingId === item.id ? translate('coordination.verifyingBtn') : translate('coordination.verifyReportBtn')}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default CoordinationHub;
