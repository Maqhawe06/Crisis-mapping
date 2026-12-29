import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { FiFileText, FiDownload, FiShield, FiAlertTriangle, FiCheckCircle, FiUsers, FiRefreshCw, FiMap } from 'react-icons/fi';
import { trackOutcome } from '../utils/analytics';
import './CoordinationHub.css';

function CoordinationHub({ incidents, role, onRefresh }) {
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
      const outcomeEvent = filename.endsWith('.pdf')
        ? 'sitrep_exported'
        : filename.endsWith('.geojson')
          ? 'geojson_exported'
          : 'hxl_exported';
      trackOutcome(outcomeEvent);
    } catch (err) {
      console.error('Export error:', err);
      alert('Export failed. Please check that the backend server is running.');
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
    return <div className="loading">Loading 3W Coordination & Compliance Hub...</div>;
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
          <h1>3W Coordination & Donor Compliance Hub</h1>
          <p className="coord-subtitle">
            Who does What, Where (3W) • SADD Vulnerability Tracking • 1-Click SitRep & HXL Exports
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
            <FiFileText /> {downloading?.endsWith('.pdf') ? 'Generating PDF...' : '1-Click Executive SitRep (PDF)'}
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
            <FiDownload /> {downloading?.endsWith('.csv') ? 'Exporting CSV...' : 'Export HXL CSV (UN OCHA)'}
          </button>
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() =>
              handleDownload(
                `/api/incidents/export/geojson?role=${role || 'eoc'}`,
                `crisis_incidents_${new Date().toISOString().split('T')[0]}.geojson`,
                'application/geo+json'
              )
            }
            className="export-btn geojson"
          >
            <FiMap /> {downloading?.endsWith('.geojson') ? 'Exporting GeoJSON...' : 'Export GeoJSON (GIS)'}
          </button>
          <button type="button" className="export-btn refresh" onClick={fetchCoordination}>
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {role === 'public' && (
        <div className="privacy-notice-banner">
          <FiShield />
          <span>
            <strong>Do No Harm Privacy Mode Active:</strong> Reporter phone numbers, emails, and sensitive conflict/displacement exact coordinates are automatically redacted. Switch to <strong>EOC Commander</strong> in the top bar for full operational access.
          </span>
        </div>
      )}

      {/* KPI + SADD Row */}
      <div className="coord-kpi-grid">
        <div className="coord-kpi blue">
          <span>Partner Units Deployed</span>
          <strong>{summary.active_deployments}</strong>
          <small>{summary.partner_organizations} active agencies</small>
        </div>
        <div className="coord-kpi orange">
          <span>Unserved Gap Zones</span>
          <strong>{summary.unserved_gap_incidents}</strong>
          <small>Active incidents with 0 units</small>
        </div>
        <div className="coord-kpi purple">
          <span>Active Affected (SADD)</span>
          <strong>{(sadd.total_affected || 0).toLocaleString()}</strong>
          <small>
            Women: {sadd.total_women || 0} • Children: {sadd.total_children || 0} • Elderly: {sadd.total_elderly || 0} • PWD: {sadd.total_disabilities || 0}
          </small>
        </div>
        <div className="coord-kpi red">
          <span>Awaiting Verification</span>
          <strong>{unverifiedQueue.length}</strong>
          <small>Triage queue pending review</small>
        </div>
      </div>

      {/* Unserved Coverage Gaps */}
      <div className="coord-panel">
        <div className="panel-title-row">
          <h2><FiAlertTriangle /> Unserved Coverage Gaps (Active Incidents Without Dispatched Units)</h2>
        </div>
        {gaps.length === 0 ? (
          <p className="empty-ok"><FiCheckCircle /> All active incidents currently have responder coverage.</p>
        ) : (
          <div className="gaps-grid">
            {gaps.map((g) => (
              <div key={g.id} className={`gap-card sev-${g.severity}`}>
                <div className="gap-top">
                  <span className={`gap-sev sev-${g.severity}`}>{g.severity}</span>
                  <span className="gap-cat">{g.category}</span>
                </div>
                <h3>{g.title}</h3>
                <p className="gap-loc">{g.location_name}</p>
                <div className="gap-footer">
                  <span>Affected: <strong>{g.affected_people || 0}</strong></span>
                  <Link to={`/incidents/${g.id}`} className="gap-dispatch-link">
                    Dispatch Team →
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
          <h2><FiUsers /> 3W Coordination Matrix (Who Does What, Where)</h2>
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            className="sector-filter"
          >
            <option value="all">All Sectors ({deployments.length})</option>
            {sectors.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>WHO (Agency / Team)</th>
                <th>WHAT (Sector & Resources)</th>
                <th>WHERE (Location & Incident)</th>
                <th>Affected</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredDeployments.length === 0 ? (
                <tr>
                  <td colSpan="5" className="empty-cell">No responder units deployed yet.</td>
                </tr>
              ) : (
                filteredDeployments.map((d) => (
                  <tr key={d.response_id}>
                    <td><strong>{d.who_organization}</strong></td>
                    <td>
                      <span className="sector-tag">{d.what_sector}</span>
                      {d.resources_deployed && <div className="res-sub">{d.resources_deployed}</div>}
                    </td>
                    <td>
                      <Link to={`/incidents/${d.incident_id}`} className="inc-link">
                        {d.where_location}
                      </Link>
                      <div className="res-sub">{d.incident_title}</div>
                    </td>
                    <td>{d.affected_people || 0}</td>
                    <td><span className={`status-pill status-${d.incident_status}`}>{d.incident_status}</span></td>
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
          <h2><FiCheckCircle /> Verification Triage Queue ({unverifiedQueue.length} Unverified Reports)</h2>
        </div>
        {unverifiedQueue.length === 0 ? (
          <p className="empty-ok"><FiCheckCircle /> Triage queue is clear — all incoming reports have been verified.</p>
        ) : (
          <div className="triage-list">
            {unverifiedQueue.map((item) => (
              <div key={item.id} className="triage-item">
                <div>
                  <strong>{item.title}</strong>
                  <div className="res-sub">
                    {item.location_name} • {item.category} • {item.severity.toUpperCase()} • Source: {item.source_channel || 'web'}
                  </div>
                </div>
                <div className="triage-actions">
                  <Link to={`/incidents/${item.id}`} className="triage-inspect">Inspect</Link>
                  {role !== 'public' && (
                    <button
                      type="button"
                      className="triage-verify-btn"
                      disabled={verifyingId === item.id}
                      onClick={() => handleQuickVerify(item.id)}
                    >
                      {verifyingId === item.id ? 'Verifying...' : 'Verify Report'}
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
