import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  FiFileText,
  FiDownload,
  FiShield,
  FiAlertTriangle,
  FiCheckCircle,
  FiUsers,
  FiRefreshCw,
  FiEdit2,
  FiTrash2,
  FiSend,
  FiX,
  FiSearch,
  FiCheck,
} from 'react-icons/fi';
import { trackOutcome } from '../utils/analytics';
import './CoordinationHub.css';

const RESPONSE_TYPES = [
  'Search & Rescue',
  'Medical & Triage',
  'Firefighting',
  'Infrastructure Repair',
  'Humanitarian Aid',
  'Power Restoration',
];

const RESPONSE_STATUSES = ['active', 'standby', 'completed', 'demobilized'];

function CoordinationHub({ incidents, role, onRefresh }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [agencyFilter, setAgencyFilter] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [verifyingId, setVerifyingId] = useState(null);
  const [downloading, setDownloading] = useState(null);

  // Inline responder edit state
  const [editingResponseId, setEditingResponseId] = useState(null);
  const [editForm, setEditForm] = useState({
    response_type: '',
    resources_deployed: '',
    notes: '',
    status: 'active',
  });
  const [savingResponseId, setSavingResponseId] = useState(null);

  // Quick-dispatch modal state for unserved gaps
  const [dispatchGap, setDispatchGap] = useState(null);
  const [dispatchForm, setDispatchForm] = useState({
    responder_name: '',
    response_type: 'Search & Rescue',
    team_size: 4,
    resources_deployed: '',
    notes: '',
  });
  const [dispatching, setDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState(null);
  const [actionNotice, setActionNotice] = useState(null);

  const isPublic = (role || 'eoc') === 'public';

  const showNotice = useCallback((msg, type = 'success') => {
    setActionNotice({ msg, type });
    setTimeout(() => {
      setActionNotice((prev) => (prev && prev.msg === msg ? null : prev));
    }, 4000);
  }, []);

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
      showNotice('Export failed. Please check that the backend server is running.', 'error');
    } finally {
      setDownloading(null);
    }
  };

  const fetchCoordination = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch('/api/incidents/coordination/3w', {
        headers: { 'x-role': role || 'eoc' },
      });
      if (!res.ok) {
        throw new Error(`Unable to load 3W coordination data (HTTP ${res.status}).`);
      }
      setData(await res.json());
    } catch (err) {
      console.error('Error loading 3W coordination data:', err);
      setError(err.message || 'Unable to load 3W coordination data. Please check backend connectivity.');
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
        headers: {
          'Content-Type': 'application/json',
          'x-role': role || 'eoc',
        },
        body: JSON.stringify({ status: 'verified' }),
      });
      if (res.ok) {
        await fetchCoordination();
        if (onRefresh) onRefresh();
        showNotice('Incident verified.');
      }
    } catch (err) {
      console.error('Verification failed:', err);
      showNotice('Verification failed.', 'error');
    } finally {
      setVerifyingId(null);
    }
  };

  const startEditRow = (deployment) => {
    setEditingResponseId(deployment.response_id);
    setEditForm({
      response_type: deployment.what_sector || 'Search & Rescue',
      resources_deployed: deployment.resources_deployed || '',
      notes: deployment.notes || '',
      status: deployment.response_status || 'active',
    });
  };

  const cancelEditRow = () => {
    setEditingResponseId(null);
  };

  const handleSaveRow = async (deployment) => {
    try {
      setSavingResponseId(deployment.response_id);
      const res = await fetch(
        `/api/incidents/${deployment.incident_id}/responses/${deployment.response_id}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-role': role || 'eoc',
          },
          body: JSON.stringify({
            response_type: editForm.response_type,
            resources_deployed: editForm.resources_deployed,
            notes: editForm.notes,
            status: editForm.status,
          }),
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Update failed (${res.status})`);
      }
      setEditingResponseId(null);
      await fetchCoordination();
      if (onRefresh) onRefresh();
      showNotice(`Updated ${deployment.who_organization} (${editForm.status}).`);
    } catch (err) {
      console.error('Failed to update responder:', err);
      showNotice(err.message || 'Failed to update responder.', 'error');
    } finally {
      setSavingResponseId(null);
    }
  };

  const handleDemobilize = async (deployment) => {
    try {
      setSavingResponseId(deployment.response_id);
      const res = await fetch(
        `/api/incidents/${deployment.incident_id}/responses/${deployment.response_id}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-role': role || 'eoc',
          },
          body: JSON.stringify({ status: 'demobilized' }),
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Demobilize failed (${res.status})`);
      }
      if (editingResponseId === deployment.response_id) {
        setEditingResponseId(null);
      }
      await fetchCoordination();
      if (onRefresh) onRefresh();
      showNotice(`${deployment.who_organization} marked demobilized.`);
    } catch (err) {
      console.error('Failed to demobilize responder:', err);
      showNotice(err.message || 'Failed to demobilize responder.', 'error');
    } finally {
      setSavingResponseId(null);
    }
  };

  const handleDeleteResponse = async (deployment) => {
    if (!window.confirm(`Remove ${deployment.who_organization} from "${deployment.incident_title}"?`)) {
      return;
    }
    try {
      setSavingResponseId(deployment.response_id);
      const res = await fetch(
        `/api/incidents/${deployment.incident_id}/responses/${deployment.response_id}`,
        {
          method: 'DELETE',
          headers: { 'x-role': role || 'eoc' },
        }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Delete failed (${res.status})`);
      }
      if (editingResponseId === deployment.response_id) {
        setEditingResponseId(null);
      }
      await fetchCoordination();
      if (onRefresh) onRefresh();
      showNotice(`Removed ${deployment.who_organization}.`);
    } catch (err) {
      console.error('Failed to delete responder:', err);
      showNotice(err.message || 'Failed to remove responder.', 'error');
    } finally {
      setSavingResponseId(null);
    }
  };

  const openQuickDispatch = (gap) => {
    setDispatchGap(gap);
    setDispatchError(null);
    setDispatchForm({
      responder_name: '',
      response_type: 'Search & Rescue',
      team_size: 4,
      resources_deployed: '',
      notes: '',
    });
  };

  const closeQuickDispatch = () => {
    setDispatchGap(null);
    setDispatchError(null);
  };

  const handleQuickDispatchSubmit = async (e) => {
    e.preventDefault();
    if (!dispatchGap || !dispatchForm.responder_name.trim()) return;
    try {
      setDispatching(true);
      setDispatchError(null);
      const res = await fetch(`/api/incidents/${dispatchGap.id}/responses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': role || 'eoc',
        },
        body: JSON.stringify(dispatchForm),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Dispatch failed (${res.status})`);
      }
      const dispatchedName = dispatchForm.responder_name.trim();
      const targetTitle = dispatchGap.title;
      closeQuickDispatch();
      await fetchCoordination();
      if (onRefresh) onRefresh();
      showNotice(`Dispatched ${dispatchedName} to "${targetTitle}".`);
    } catch (err) {
      console.error('Quick dispatch failed:', err);
      setDispatchError(err.message || 'Failed to dispatch responder unit.');
    } finally {
      setDispatching(false);
    }
  };

  const clearFilters = () => {
    setAgencyFilter('all');
    setSectorFilter('all');
    setLocationFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
  };

  const deploymentsList = useMemo(() => (data && data.deployments ? data.deployments : []), [data]);

  const agencies = useMemo(
    () => Array.from(new Set(deploymentsList.map((d) => d.who_organization).filter(Boolean))).sort(),
    [deploymentsList]
  );
  const sectors = useMemo(
    () => Array.from(new Set(deploymentsList.map((d) => d.what_sector).filter(Boolean))).sort(),
    [deploymentsList]
  );
  const locations = useMemo(
    () => Array.from(new Set(deploymentsList.map((d) => d.where_location).filter(Boolean))).sort(),
    [deploymentsList]
  );
  const statuses = useMemo(() => {
    const present = new Set(RESPONSE_STATUSES);
    deploymentsList.forEach((d) => {
      if (d.response_status) present.add(d.response_status);
    });
    return Array.from(present);
  }, [deploymentsList]);

  const hasActiveFilters =
    agencyFilter !== 'all' ||
    sectorFilter !== 'all' ||
    locationFilter !== 'all' ||
    statusFilter !== 'all' ||
    searchQuery.trim() !== '';

  const filteredDeployments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return deploymentsList.filter((d) => {
      const respStatus = d.response_status || 'active';
      if (agencyFilter !== 'all' && d.who_organization !== agencyFilter) return false;
      if (sectorFilter !== 'all' && d.what_sector !== sectorFilter) return false;
      if (locationFilter !== 'all' && d.where_location !== locationFilter) return false;
      if (statusFilter !== 'all' && respStatus !== statusFilter) return false;
      if (query) {
        const haystack = [
          d.who_organization,
          d.what_sector,
          d.where_location,
          d.incident_title,
          d.resources_deployed,
          d.notes,
          respStatus,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [deploymentsList, agencyFilter, sectorFilter, locationFilter, statusFilter, searchQuery]);

  if (loading && !data) {
    return <div className="loading">Loading 3W Coordination & Compliance Hub...</div>;
  }

  if (error && !data) {
    return (
      <div className="coord-hub">
        <div className="coord-error-panel" role="alert">
          <FiAlertTriangle className="coord-error-icon" />
          <h2>Unable to Load 3W Coordination Hub</h2>
          <p>{error}</p>
          <button type="button" className="export-btn sitrep" onClick={fetchCoordination}>
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  const { summary, deployments, gaps } = data;
  const sadd = summary.sadd || {};
  const unverifiedQueue = (incidents || []).filter((i) => i.status === 'reported');
  const todayStr = new Date().toISOString().split('T')[0];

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
                `/api/incidents/export/sitrep?role=${role || 'eoc'}`,
                `Executive_SitRep_${todayStr}.pdf`,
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
                `/api/incidents/export/hxl-3w?role=${role || 'eoc'}`,
                `crisis_3w_hxl_export_${todayStr}.csv`,
                'text/csv'
              )
            }
            className="export-btn hxl-3w"
          >
            <FiDownload /> {downloading?.startsWith('crisis_3w_') ? 'Exporting 3W CSV...' : 'Export 3W HXL CSV'}
          </button>
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() =>
              handleDownload(
                `/api/incidents/export/hxl?role=${role || 'eoc'}`,
                `crisis_hxl_export_${todayStr}.csv`,
                'text/csv'
              )
            }
            className="export-btn hxl"
          >
            <FiDownload /> {downloading?.startsWith('crisis_hxl_') ? 'Exporting CSV...' : 'Export Incidents HXL'}
          </button>
          <button type="button" className="export-btn refresh" onClick={fetchCoordination} disabled={loading}>
            <FiRefreshCw /> {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && data && (
        <div className="coord-inline-error" role="alert">
          <FiAlertTriangle />
          <span>{error}</span>
          <button type="button" className="coord-retry-inline" onClick={fetchCoordination}>
            <FiRefreshCw /> Retry
          </button>
        </div>
      )}

      {actionNotice && (
        <div className={`coord-toast ${actionNotice.type}`}>
          <FiCheckCircle /> {actionNotice.msg}
        </div>
      )}

      {isPublic && (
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
                  <div className="gap-footer-actions">
                    {!isPublic && (
                      <button
                        type="button"
                        className="gap-quick-dispatch-btn"
                        onClick={() => openQuickDispatch(g)}
                      >
                        <FiSend /> Quick Dispatch
                      </button>
                    )}
                    <Link to={`/incidents/${g.id}`} className="gap-dispatch-link">
                      Inspect →
                    </Link>
                  </div>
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
          <span className="matrix-count">
            Showing {filteredDeployments.length} of {deployments.length} deployments
          </span>
        </div>

        <div className="coord-filter-bar">
          <div className="filter-search-wrap">
            <FiSearch className="filter-search-icon" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search agency, sector, location, resources..."
              aria-label="Search 3W deployments"
              className="filter-search-input"
            />
          </div>

          <select
            value={agencyFilter}
            onChange={(e) => setAgencyFilter(e.target.value)}
            aria-label="Filter by agency"
            className="sector-filter"
          >
            <option value="all">All Agencies ({agencies.length})</option>
            {agencies.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by sector"
            className="sector-filter"
          >
            <option value="all">All Sectors ({sectors.length})</option>
            {sectors.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Filter by location"
            className="sector-filter"
          >
            <option value="all">All Locations ({locations.length})</option>
            {locations.map((loc) => (
              <option key={loc} value={loc}>{loc}</option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by responder status"
            className="sector-filter"
          >
            <option value="all">All Responder Statuses</option>
            {statuses.map((st) => (
              <option key={st} value={st}>{st.charAt(0).toUpperCase() + st.slice(1)}</option>
            ))}
          </select>

          {hasActiveFilters && (
            <button type="button" className="clear-filters-btn" onClick={clearFilters}>
              <FiX /> Clear Filters
            </button>
          )}
        </div>

        <div className="coord-table-wrap">
          <table className="coord-table">
            <thead>
              <tr>
                <th>WHO (Agency / Team)</th>
                <th>WHAT (Sector & Resources)</th>
                <th>WHERE (Location & Incident)</th>
                <th>Affected</th>
                <th>Responder Status</th>
                {!isPublic && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filteredDeployments.length === 0 ? (
                <tr>
                  <td colSpan={isPublic ? 5 : 6} className="empty-cell">
                    {deployments.length === 0
                      ? 'No responder units deployed yet.'
                      : 'No deployments match the current filters.'}
                  </td>
                </tr>
              ) : (
                filteredDeployments.map((d) => {
                  const isEditing = editingResponseId === d.response_id;
                  const isSaving = savingResponseId === d.response_id;
                  const respStatus = d.response_status || 'active';

                  return (
                    <tr key={d.response_id} className={isEditing ? 'editing-row' : ''}>
                      <td><strong>{d.who_organization}</strong></td>
                      <td>
                        {isEditing ? (
                          <div className="inline-edit-stack">
                            <select
                              value={editForm.response_type}
                              onChange={(e) => setEditForm({ ...editForm, response_type: e.target.value })}
                              aria-label="Edit sector"
                              className="inline-edit-input"
                            >
                              {!RESPONSE_TYPES.includes(editForm.response_type) && editForm.response_type && (
                                <option value={editForm.response_type}>{editForm.response_type}</option>
                              )}
                              {RESPONSE_TYPES.map((rt) => (
                                <option key={rt} value={rt}>{rt}</option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={editForm.resources_deployed}
                              onChange={(e) => setEditForm({ ...editForm, resources_deployed: e.target.value })}
                              placeholder="Resources deployed"
                              aria-label="Edit resources"
                              className="inline-edit-input"
                            />
                            <input
                              type="text"
                              value={editForm.notes}
                              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                              placeholder="Field notes"
                              aria-label="Edit notes"
                              className="inline-edit-input"
                            />
                          </div>
                        ) : (
                          <>
                            <span className="sector-tag">{d.what_sector}</span>
                            {d.resources_deployed && <div className="res-sub">{d.resources_deployed}</div>}
                            {d.notes && <div className="res-notes">{d.notes}</div>}
                          </>
                        )}
                      </td>
                      <td>
                        <Link to={`/incidents/${d.incident_id}`} className="inc-link">
                          {d.where_location}
                        </Link>
                        <div className="res-sub">{d.incident_title}</div>
                      </td>
                      <td>{d.affected_people || 0}</td>
                      <td>
                        {isEditing ? (
                          <select
                            value={editForm.status}
                            onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                            aria-label="Edit responder status"
                            className="inline-edit-input"
                          >
                            {RESPONSE_STATUSES.map((st) => (
                              <option key={st} value={st}>{st}</option>
                            ))}
                          </select>
                        ) : (
                          <span className={`status-pill status-${respStatus}`}>{respStatus}</span>
                        )}
                      </td>
                      {!isPublic && (
                        <td>
                          {isEditing ? (
                            <div className="row-actions">
                              <button
                                type="button"
                                className="row-btn save"
                                disabled={isSaving}
                                onClick={() => handleSaveRow(d)}
                              >
                                <FiCheck /> {isSaving ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="row-btn cancel"
                                disabled={isSaving}
                                onClick={cancelEditRow}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="row-actions">
                              <button
                                type="button"
                                className="row-btn edit"
                                disabled={isSaving}
                                onClick={() => startEditRow(d)}
                              >
                                <FiEdit2 /> Edit
                              </button>
                              {respStatus !== 'demobilized' && (
                                <button
                                  type="button"
                                  className="row-btn demobilize"
                                  disabled={isSaving}
                                  onClick={() => handleDemobilize(d)}
                                >
                                  Demobilize
                                </button>
                              )}
                              <button
                                type="button"
                                className="row-btn remove"
                                disabled={isSaving}
                                onClick={() => handleDeleteResponse(d)}
                                title="Remove deployment"
                                aria-label={`Remove ${d.who_organization}`}
                              >
                                <FiTrash2 />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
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
                  {!isPublic && (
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

      {/* Quick Dispatch Modal */}
      {dispatchGap && (
        <div className="dispatch-modal-overlay" role="presentation" onClick={closeQuickDispatch}>
          <div
            className="dispatch-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-dispatch-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dispatch-modal-header">
              <div>
                <h3 id="quick-dispatch-title">Quick Dispatch Responder Unit</h3>
                <p className="dispatch-modal-sub">
                  {dispatchGap.title} — {dispatchGap.location_name}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={closeQuickDispatch}
                aria-label="Close dispatch modal"
              >
                <FiX />
              </button>
            </div>

            {dispatchError && (
              <div className="coord-inline-error" role="alert">
                <FiAlertTriangle />
                <span>{dispatchError}</span>
              </div>
            )}

            <form className="quick-dispatch-form" onSubmit={handleQuickDispatchSubmit}>
              <div className="qd-field">
                <label htmlFor="qd-org">Agency / Responder Unit *</label>
                <input
                  id="qd-org"
                  required
                  placeholder="e.g., Red Cross Mobile Clinic #2"
                  value={dispatchForm.responder_name}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, responder_name: e.target.value })}
                />
              </div>

              <div className="qd-row">
                <div className="qd-field">
                  <label htmlFor="qd-sector">Sector / Response Type</label>
                  <select
                    id="qd-sector"
                    value={dispatchForm.response_type}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, response_type: e.target.value })}
                  >
                    {RESPONSE_TYPES.map((rt) => (
                      <option key={rt} value={rt}>{rt}</option>
                    ))}
                  </select>
                </div>

                <div className="qd-field">
                  <label htmlFor="qd-size">Personnel Count</label>
                  <input
                    id="qd-size"
                    type="number"
                    min="1"
                    max="200"
                    value={dispatchForm.team_size}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, team_size: e.target.value })}
                  />
                </div>
              </div>

              <div className="qd-field">
                <label htmlFor="qd-resources">Resources / Equipment</label>
                <input
                  id="qd-resources"
                  placeholder="e.g., 2 ambulances, trauma kits, satellite radio"
                  value={dispatchForm.resources_deployed}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, resources_deployed: e.target.value })}
                />
              </div>

              <div className="qd-field">
                <label htmlFor="qd-notes">Dispatch Notes</label>
                <input
                  id="qd-notes"
                  placeholder="ETA, staging area, or field instructions"
                  value={dispatchForm.notes}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, notes: e.target.value })}
                />
              </div>

              <div className="dispatch-modal-actions">
                <button type="button" className="export-btn refresh" onClick={closeQuickDispatch}>
                  Cancel
                </button>
                <button type="submit" className="export-btn sitrep" disabled={dispatching}>
                  <FiSend /> {dispatching ? 'Dispatching...' : 'Confirm Dispatch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default CoordinationHub;
