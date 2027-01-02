import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import './Dashboard.css';

const CATEGORY_COLORS = ['#e74c3c', '#f39c12', '#3498db', '#27ae60', '#9b59b6', '#e67e22', '#1abc9c', '#34495e'];
const SEVERITY_COLORS = {
  critical: '#c0392b',
  high: '#e67e22',
  medium: '#f1c40f',
  low: '#27ae60',
};

const CATEGORY_OPTIONS = [
  'flood',
  'earthquake',
  'fire',
  'conflict',
  'displacement',
  'disease',
  'infrastructure',
  'other',
];

const SEVERITY_OPTIONS = ['critical', 'high', 'medium', 'low'];

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active (Open)' },
  { value: 'reported', label: 'Reported' },
  { value: 'verified', label: 'Verified' },
  { value: 'responding', label: 'Responding' },
  { value: 'resolved', label: 'Resolved' },
];

const RANGE_PRESETS = [
  { value: '', label: 'All Time', days: null },
  { value: '7d', label: '7d', days: 7 },
  { value: '30d', label: '30d', days: 30 },
  { value: '90d', label: '90d', days: 90 },
];

const DASHBOARD_ENDPOINTS = [
  '/api/dashboard/summary',
  '/api/dashboard/by-category',
  '/api/dashboard/by-severity',
  '/api/dashboard/trends',
  '/api/dashboard/top-regions',
];

function formatDateIso(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPresetStartDate(preset) {
  const found = RANGE_PRESETS.find((item) => item.value === preset);
  if (!found || !found.days) return '';
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  start.setUTCDate(start.getUTCDate() - (found.days - 1));
  return formatDateIso(start);
}

function normalizeDateString(rawDate) {
  if (!rawDate) return '';
  const str = String(rawDate).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  if (match) return match[1];
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateIso(parsed);
  }
  return '';
}

function formatLabel(value) {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function Dashboard({ incidents, role = 'eoc' }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [severities, setSeverities] = useState([]);
  const [trends, setTrends] = useState([]);
  const [topRegions, setTopRegions] = useState([]);
  const [knownRegions, setKnownRegions] = useState([]);
  const [filteredRecent, setFilteredRecent] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const [error, setError] = useState(null);
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);
  const regionsSectionRef = useRef(null);

  const range = searchParams.get('range') || '';
  const category = searchParams.get('category') || '';
  const severity = searchParams.get('severity') || '';
  const status = searchParams.get('status') || '';
  const region = searchParams.get('region') || '';
  const startDate = searchParams.get('start_date') || '';
  const endDate = searchParams.get('end_date') || '';

  const effectiveStartDate = startDate || (range ? getPresetStartDate(range) : '');
  const hasActiveFilters = Boolean(range || category || severity || status || region || startDate || endDate);

  const apiFilterParams = useMemo(() => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (severity) params.set('severity', severity);
    if (status) params.set('status', status);
    if (region) params.set('region', region);
    if (effectiveStartDate) params.set('start_date', effectiveStartDate);
    if (endDate) params.set('end_date', endDate);
    return params;
  }, [category, severity, status, region, effectiveStartDate, endDate]);

  const apiQueryString = apiFilterParams.toString();

  const trendDaysParam = useMemo(() => {
    const found = RANGE_PRESETS.find((item) => item.value === range);
    return found && found.days ? String(found.days) : '';
  }, [range]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!Array.isArray(incidents) || incidents.length === 0) return;
    setKnownRegions((prev) => {
      const merged = new Set(prev);
      incidents.forEach((item) => {
        if (item?.location_name) merged.add(item.location_name);
      });
      return Array.from(merged).sort((a, b) => a.localeCompare(b));
    });
  }, [incidents]);

  const updateFilters = useCallback(
    (updates) => {
      const next = new URLSearchParams(searchParams);
      Object.entries(updates).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      });
      setSearchParams(next);
    },
    [searchParams, setSearchParams]
  );

  const toggleFilter = useCallback(
    (key, value) => {
      const current = searchParams.get(key) || '';
      updateFilters({ [key]: current === value ? '' : value });
    },
    [searchParams, updateFilters]
  );

  const handleRangePreset = useCallback(
    (presetValue) => {
      if (!presetValue || presetValue === 'all') {
        updateFilters({ range: '', start_date: '', end_date: '' });
        return;
      }
      updateFilters({
        range: presetValue,
        start_date: getPresetStartDate(presetValue),
        end_date: '',
      });
    },
    [updateFilters]
  );

  const handleTrendDateClick = useCallback(
    (rawDate) => {
      const normalized = normalizeDateString(rawDate);
      if (!normalized) return;
      if (startDate === normalized && endDate === normalized) {
        updateFilters({ start_date: '', end_date: '', range: '' });
      } else {
        updateFilters({ start_date: normalized, end_date: normalized, range: '' });
      }
    },
    [startDate, endDate, updateFilters]
  );

  const clearAllFilters = useCallback(() => {
    setSearchParams({});
  }, [setSearchParams]);

  const buildDrilldownUrl = useCallback(
    (basePath, overrides = {}) => {
      const params = new URLSearchParams(apiFilterParams);
      Object.entries(overrides).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') {
          params.delete(key);
        } else {
          params.set(key, String(value));
        }
      });
      const qs = params.toString();
      return qs ? `${basePath}?${qs}` : basePath;
    },
    [apiFilterParams]
  );

  const fetchDashboardData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);

    try {
      const endpointUrls = DASHBOARD_ENDPOINTS.map((endpoint) => {
        if (!hasActiveFilters) {
          return endpoint;
        }
        const params = new URLSearchParams(apiFilterParams);
        if (endpoint === '/api/dashboard/trends' && trendDaysParam) {
          params.set('days', trendDaysParam);
        }
        const qs = params.toString();
        return qs ? `${endpoint}?${qs}` : endpoint;
      });

      const requests = endpointUrls.map((url) => fetch(url));

      if (hasActiveFilters) {
        const recentParams = new URLSearchParams(apiFilterParams);
        recentParams.set('limit', '20');
        if (role === 'public') {
          recentParams.set('role', 'public');
        }
        requests.push(
          fetch(`/api/dashboard/recent-activity?${recentParams.toString()}`, {
            headers: { 'x-role': role },
          })
        );
      }

      const responses = await Promise.all(requests);

      const failedResponse = responses.find((response) => !response.ok);
      if (failedResponse) {
        let serverMessage = '';
        try {
          const errorPayload = await failedResponse.json();
          serverMessage = errorPayload?.error || errorPayload?.message || '';
        } catch {
          // Ignore non-JSON error payloads
        }
        throw new Error(
          serverMessage
            ? `Failed to load dashboard data (${failedResponse.status}): ${serverMessage}`
            : `Failed to load dashboard data (HTTP ${failedResponse.status})`
        );
      }

      const payloads = await Promise.all(responses.map((response) => response.json()));
      const [summaryData, categoriesData, severitiesData, trendsData, regionsData, recentData] = payloads;

      if (!summaryData || typeof summaryData !== 'object' || Array.isArray(summaryData)) {
        throw new Error('Dashboard summary returned an unexpected response format.');
      }

      if (!isMountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      setSummary(summaryData);
      setCategories(Array.isArray(categoriesData) ? categoriesData : []);
      setSeverities(Array.isArray(severitiesData) ? severitiesData : []);
      setTrends(
        Array.isArray(trendsData)
          ? trendsData.map((point) => ({
              ...point,
              date: normalizeDateString(point.date) || point.date,
            }))
          : []
      );
      const safeRegions = Array.isArray(regionsData) ? regionsData : [];
      setTopRegions(safeRegions);
      if (safeRegions.length > 0) {
        setKnownRegions((prev) => {
          const merged = new Set(prev);
          safeRegions.forEach((r) => {
            if (r?.location_name) merged.add(r.location_name);
          });
          return Array.from(merged).sort((a, b) => a.localeCompare(b));
        });
      }
      setFilteredRecent(hasActiveFilters && Array.isArray(recentData) ? recentData : null);
      setError(null);
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
      if (!isMountedRef.current || requestId !== requestIdRef.current) {
        return;
      }
      setError(err?.message || 'Unable to load dashboard data. Please try again.');
    } finally {
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [hasActiveFilters, apiFilterParams, trendDaysParam, role]);

  useEffect(() => {
    fetchDashboardData();
  }, [incidents, apiQueryString, trendDaysParam, role, fetchDashboardData]);

  const handleExportCsv = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      const exportParams = new URLSearchParams(apiFilterParams);
      if (role) {
        exportParams.set('role', role);
      }
      const qs = exportParams.toString();
      const url = qs ? `/api/incidents/export/hxl?${qs}` : '/api/incidents/export/hxl';
      const response = await fetch(url, {
        headers: { 'x-role': role },
      });

      if (!response.ok) {
        let serverMessage = '';
        try {
          const payload = await response.json();
          serverMessage = payload?.error || '';
        } catch {
          // Ignore non-JSON error payloads
        }
        throw new Error(serverMessage || `Export failed (HTTP ${response.status})`);
      }

      const blob = await response.blob();
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `crisis_dashboard_export_${formatDateIso(new Date())}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      console.error('Error exporting CSV:', err);
      setExportError(err?.message || 'Failed to export CSV.');
    } finally {
      if (isMountedRef.current) {
        setIsExporting(false);
      }
    }
  };

  const handleKeyActivate = (callback) => (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      callback();
    }
  };

  const regionOptions = useMemo(() => {
    const merged = new Set(knownRegions);
    topRegions.forEach((item) => {
      if (item?.location_name) merged.add(item.location_name);
    });
    if (region) merged.add(region);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [knownRegions, topRegions, region]);

  const activeChips = useMemo(() => {
    const chips = [];
    if (range) {
      const preset = RANGE_PRESETS.find((item) => item.value === range);
      chips.push({
        key: 'range',
        label: `Range: Last ${preset ? preset.label : range}`,
        onRemove: () => updateFilters({ range: '', start_date: '', end_date: '' }),
      });
    } else if (startDate && endDate && startDate === endDate) {
      chips.push({
        key: 'date',
        label: `Date: ${startDate}`,
        onRemove: () => updateFilters({ start_date: '', end_date: '' }),
      });
    } else {
      if (startDate) {
        chips.push({
          key: 'start_date',
          label: `From: ${startDate}`,
          onRemove: () => updateFilters({ start_date: '' }),
        });
      }
      if (endDate) {
        chips.push({
          key: 'end_date',
          label: `To: ${endDate}`,
          onRemove: () => updateFilters({ end_date: '' }),
        });
      }
    }
    if (category) {
      chips.push({
        key: 'category',
        label: `Category: ${formatLabel(category)}`,
        onRemove: () => updateFilters({ category: '' }),
      });
    }
    if (severity) {
      chips.push({
        key: 'severity',
        label: `Severity: ${formatLabel(severity)}`,
        onRemove: () => updateFilters({ severity: '' }),
      });
    }
    if (status) {
      const statusLabel = STATUS_OPTIONS.find((s) => s.value === status)?.label || formatLabel(status);
      chips.push({
        key: 'status',
        label: `Status: ${statusLabel}`,
        onRemove: () => updateFilters({ status: '' }),
      });
    }
    if (region) {
      chips.push({
        key: 'region',
        label: `Region: ${region}`,
        onRemove: () => updateFilters({ region: '' }),
      });
    }
    return chips;
  }, [range, startDate, endDate, category, severity, status, region, updateFilters]);

  const trendsHeading = useMemo(() => {
    if (range === '7d') return 'Incident Trends (Last 7 Days)';
    if (range === '90d') return 'Incident Trends (Last 90 Days)';
    if (startDate && endDate && startDate === endDate) return `Incident Trends (${startDate})`;
    if (startDate || endDate) return 'Incident Trends (Filtered Range)';
    return 'Incident Trends (Last 30 Days)';
  }, [range, startDate, endDate]);

  if (!summary && error) {
    return (
      <div className="dashboard">
        <div className="dashboard-error-panel" role="alert">
          <h2>Unable to load dashboard</h2>
          <p className="dashboard-error-message">{error}</p>
          <div className="dashboard-error-actions">
            <button
              type="button"
              className="retry-btn"
              onClick={fetchDashboardData}
              disabled={isLoading}
            >
              {isLoading ? 'Retrying...' : 'Retry'}
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                className="clear-filters-btn"
                onClick={clearAllFilters}
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="loading" role="status">
        Loading dashboard...
      </div>
    );
  }

  const isEmptyDashboard = Number(summary.total_incidents) === 0;
  const feedSource = hasActiveFilters && filteredRecent !== null ? filteredRecent : incidents || [];
  const criticalActive = feedSource.filter(
    (i) => i.severity === 'critical' && i.status !== 'resolved'
  );
  const recentIncidents = feedSource.slice(0, 6);

  const matchingIncidentsUrl = buildDrilldownUrl('/incidents');
  const tacticalMapUrl = buildDrilldownUrl('/map');

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1>Crisis Mapping Command Dashboard</h1>
          <p className="dashboard-subtitle">Live situational overview & operational metrics</p>
        </div>
        <div className="dashboard-quick-actions">
          <Link to={matchingIncidentsUrl} className="quick-action-btn tertiary">
            View Matching Incidents
          </Link>
          <Link to={tacticalMapUrl} className="quick-action-btn primary">
            Open Tactical Map
          </Link>
          <Link to="/report" className="quick-action-btn secondary">
            + Report Incident
          </Link>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="dashboard-filter-toolbar" aria-label="Dashboard filters">
        <div className="filter-toolbar-row">
          <div className="range-preset-group" role="group" aria-label="Date range presets">
            {RANGE_PRESETS.map((preset) => {
              const isPresetActive =
                preset.value === ''
                  ? !range && !startDate && !endDate
                  : range === preset.value;
              return (
                <button
                  key={preset.value || 'all'}
                  type="button"
                  className={`range-preset-btn ${isPresetActive ? 'active' : ''}`}
                  aria-pressed={isPresetActive}
                  onClick={() => handleRangePreset(preset.value)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="filter-selects">
            <select
              aria-label="Filter by category"
              className="dashboard-filter-select"
              value={category}
              onChange={(e) => updateFilters({ category: e.target.value })}
            >
              <option value="">All Categories</option>
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {formatLabel(opt)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by severity"
              className="dashboard-filter-select"
              value={severity}
              onChange={(e) => updateFilters({ severity: e.target.value })}
            >
              <option value="">All Severities</option>
              {SEVERITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {formatLabel(opt)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              className="dashboard-filter-select"
              value={status}
              onChange={(e) => updateFilters({ status: e.target.value })}
            >
              <option value="">All Statuses</option>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by region"
              className="dashboard-filter-select"
              value={region}
              onChange={(e) => updateFilters({ region: e.target.value })}
            >
              <option value="">All Regions</option>
              {regionOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-toolbar-actions">
            <button
              type="button"
              className="export-csv-btn"
              onClick={handleExportCsv}
              disabled={isExporting}
            >
              {isExporting ? 'Exporting...' : 'Export CSV'}
            </button>
          </div>
        </div>

        {activeChips.length > 0 && (
          <div className="active-filters-bar" aria-label="Active filters">
            <span className="active-filters-label">Active Filters:</span>
            <div className="active-filter-chips">
              {activeChips.map((chip) => (
                <span key={chip.key} className="filter-chip">
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    className="filter-chip-remove"
                    aria-label={`Remove ${chip.label}`}
                    onClick={chip.onRemove}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <button type="button" className="clear-all-btn" onClick={clearAllFilters}>
              Clear All
            </button>
          </div>
        )}

        {exportError && (
          <div className="export-error-note" role="alert">
            {exportError}
          </div>
        )}
      </div>

      {/* Non-blocking background refresh error banner */}
      {error && (
        <div className="dashboard-error-banner" role="alert">
          <div className="error-banner-content">
            <strong>Unable to refresh dashboard data.</strong>
            <span>{error} Showing the last loaded metrics.</span>
          </div>
          <button
            type="button"
            className="retry-btn"
            onClick={fetchDashboardData}
            disabled={isLoading}
          >
            {isLoading ? 'Retrying...' : 'Retry'}
          </button>
        </div>
      )}

      {/* Critical Active Alert Banner */}
      {criticalActive.length > 0 && (
        <div className="critical-alert-banner">
          <div className="alert-banner-left">
            <span className="alert-pulse-dot" />
            <div>
              <strong>
                {criticalActive.length} Active Critical{' '}
                {criticalActive.length === 1 ? 'Incident' : 'Incidents'} Requiring Attention
              </strong>
              <div className="alert-links">
                {criticalActive.slice(0, 3).map((item) => (
                  <Link key={item.id} to={`/incidents/${item.id}`} className="alert-chip">
                    {item.title} ({item.location_name}) →
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Summary Cards */}
      <div className="summary-cards">
        <div
          className={`card critical interactive-card ${severity === 'critical' ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={severity === 'critical'}
          onClick={() => toggleFilter('severity', 'critical')}
          onKeyDown={handleKeyActivate(() => toggleFilter('severity', 'critical'))}
        >
          <h3>Critical Incidents</h3>
          <p className="big-number">{summary.critical_incidents}</p>
          <span className="card-filter-hint">
            {severity === 'critical' ? 'Filtered • Click to clear' : 'Click to filter critical'}
          </span>
        </div>

        <div
          className={`card active interactive-card ${status === 'active' ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={status === 'active'}
          onClick={() => toggleFilter('status', 'active')}
          onKeyDown={handleKeyActivate(() => toggleFilter('status', 'active'))}
        >
          <h3>Active Incidents</h3>
          <p className="big-number">{summary.active_incidents}</p>
          <span className="card-filter-hint">
            {status === 'active' ? 'Filtered • Click to clear' : 'Click to filter active'}
          </span>
        </div>

        <div
          className={`card resolved interactive-card ${status === 'resolved' ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={status === 'resolved'}
          onClick={() => toggleFilter('status', 'resolved')}
          onKeyDown={handleKeyActivate(() => toggleFilter('status', 'resolved'))}
        >
          <h3>Resolved</h3>
          <p className="big-number">{summary.resolved_incidents}</p>
          <span className="card-filter-hint">
            {status === 'resolved' ? 'Filtered • Click to clear' : 'Click to filter resolved'}
          </span>
        </div>

        <div
          className={`card total interactive-card ${!hasActiveFilters ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={!hasActiveFilters}
          onClick={clearAllFilters}
          onKeyDown={handleKeyActivate(clearAllFilters)}
        >
          <h3>Total Incidents</h3>
          <p className="big-number">{summary.total_incidents}</p>
          <span className="card-filter-hint">
            {hasActiveFilters ? 'Click to reset all filters' : 'Showing all incidents'}
          </span>
        </div>

        <div
          className={`card regions interactive-card ${region ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={Boolean(region)}
          onClick={() => {
            if (region) {
              updateFilters({ region: '' });
            } else if (regionsSectionRef.current?.scrollIntoView) {
              regionsSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          }}
          onKeyDown={handleKeyActivate(() => {
            if (region) {
              updateFilters({ region: '' });
            } else if (regionsSectionRef.current?.scrollIntoView) {
              regionsSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          })}
        >
          <h3>Affected Regions</h3>
          <p className="big-number">{summary.affected_regions}</p>
          <span className="card-filter-hint">
            {region ? `Region: ${region} • Click to clear` : 'Click to inspect regions'}
          </span>
        </div>

        <div
          className={`card responders interactive-card ${status === 'responding' ? 'selected' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={status === 'responding'}
          onClick={() => toggleFilter('status', 'responding')}
          onKeyDown={handleKeyActivate(() => toggleFilter('status', 'responding'))}
        >
          <h3>Responders Deployed</h3>
          <p className="big-number">{summary.responders_deployed || 0}</p>
          <span className="card-filter-hint">
            {status === 'responding' ? 'Filtered • Click to clear' : 'Click to filter responding'}
          </span>
        </div>
      </div>

      {isEmptyDashboard ? (
        hasActiveFilters ? (
          <div className="dashboard-empty-state filtered-empty-state">
            <h2>No incidents match the active filters</h2>
            <p>
              Try removing one or more filters or broadening the date range to see matching
              operational metrics and incidents.
            </p>
            <div className="empty-state-actions">
              <button type="button" className="empty-state-btn primary" onClick={clearAllFilters}>
                Clear Filters
              </button>
              <Link to={matchingIncidentsUrl} className="empty-state-btn secondary">
                View Matching Incidents
              </Link>
            </div>
          </div>
        ) : (
          <div className="dashboard-empty-state">
            <h2>No incidents reported yet</h2>
            <p>
              Your command dashboard is connected and ready. Report your first incident to
              populate category breakdowns, severity charts, 30-day trends, and affected
              region summaries, or open the tactical map to inspect coverage.
            </p>
            <div className="empty-state-actions">
              <Link to="/report" className="empty-state-btn primary">Report First Incident</Link>
              <Link to="/map" className="empty-state-btn secondary">Open Tactical Map</Link>
            </div>
          </div>
        )
      ) : (
        <>
          {/* Charts */}
          <div className="charts-container">
            <div className="chart">
              <div className="chart-header-row">
                <h2>Incidents by Category</h2>
                <span className="chart-hint">Click slice to filter</span>
              </div>
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={categories}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    label={({ category: cat, count }) => `${cat}: ${count}`}
                    outerRadius={95}
                    fill="#8884d8"
                    dataKey="count"
                    nameKey="category"
                    cursor="pointer"
                    onClick={(entry) => {
                      const selectedCategory = entry?.category || entry?.payload?.category;
                      if (selectedCategory) {
                        toggleFilter('category', selectedCategory);
                      }
                    }}
                  >
                    {categories.map((entry, index) => {
                      const isSelected = category && entry.category === category;
                      const isDimmed = Boolean(category && entry.category !== category);
                      return (
                        <Cell
                          key={`cell-${index}`}
                          fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
                          fillOpacity={isDimmed ? 0.35 : 1}
                          stroke={isSelected ? '#1a252f' : '#ffffff'}
                          strokeWidth={isSelected ? 3 : 1}
                          cursor="pointer"
                        />
                      );
                    })}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="chart">
              <div className="chart-header-row">
                <h2>Incidents by Severity</h2>
                <span className="chart-hint">Click bar to filter</span>
              </div>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={severities}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="severity" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar
                    dataKey="count"
                    radius={[6, 6, 0, 0]}
                    cursor="pointer"
                    onClick={(entry) => {
                      const selectedSeverity = entry?.severity || entry?.payload?.severity;
                      if (selectedSeverity) {
                        toggleFilter('severity', selectedSeverity);
                      }
                    }}
                  >
                    {severities.map((entry, index) => {
                      const isSelected = severity && entry.severity === severity;
                      const isDimmed = Boolean(severity && entry.severity !== severity);
                      return (
                        <Cell
                          key={`sev-${index}`}
                          fill={SEVERITY_COLORS[entry.severity] || '#e74c3c'}
                          fillOpacity={isDimmed ? 0.35 : 1}
                          stroke={isSelected ? '#1a252f' : 'none'}
                          strokeWidth={isSelected ? 2 : 0}
                          cursor="pointer"
                        />
                      );
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Trends */}
          <div className="chart full-width">
            <div className="chart-header-row">
              <h2>{trendsHeading}</h2>
              <span className="chart-hint">Click date point to filter day</span>
            </div>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart
                data={trends}
                onClick={(chartState) => {
                  const clickedDate =
                    chartState?.activeLabel || chartState?.activePayload?.[0]?.payload?.date;
                  if (clickedDate) {
                    handleTrendDateClick(clickedDate);
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke="#e74c3c"
                  strokeWidth={3}
                  dot={{ r: 4, cursor: 'pointer' }}
                  activeDot={{
                    r: 6,
                    cursor: 'pointer',
                    onClick: (_, payload) => {
                      const clickedDate = payload?.payload?.date;
                      if (clickedDate) {
                        handleTrendDateClick(clickedDate);
                      }
                    },
                  }}
                  name="Incidents"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Live Feed & Top Regions */}
          <div className="charts-container">
            <div className="chart">
              <div className="section-header-row">
                <h2>Live Incident Feed</h2>
                <Link to={matchingIncidentsUrl} className="view-all-link">
                  {hasActiveFilters ? 'View Matching →' : 'View All →'}
                </Link>
              </div>
              <div className="feed-list">
                {recentIncidents.map((item) => (
                  <Link key={item.id} to={`/incidents/${item.id}`} className={`feed-item sev-border-${item.severity}`}>
                    <div className="feed-top">
                      <span className="feed-title">{item.title}</span>
                      <span className={`feed-badge sev-${item.severity}`}>{item.severity}</span>
                    </div>
                    <div className="feed-meta">
                      <span>{item.location_name}</span>
                      <span>{item.status} • {item.responders_count || 0} responders</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="chart" ref={regionsSectionRef}>
              <div className="chart-header-row">
                <h2>Top Affected Regions</h2>
                <span className="chart-hint">Click row to filter</span>
              </div>
              <div className="regions-list">
                {topRegions.map((item, idx) => {
                  const isSelected = region === item.location_name;
                  const regionIncidentsUrl = buildDrilldownUrl('/incidents', {
                    region: item.location_name,
                  });
                  const regionMapUrl = buildDrilldownUrl('/map', {
                    region: item.location_name,
                  });
                  return (
                    <div
                      key={`${item.location_name}-${idx}`}
                      className={`region-item interactive-region ${isSelected ? 'selected' : ''}`}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      onClick={() => toggleFilter('region', item.location_name)}
                      onKeyDown={handleKeyActivate(() => toggleFilter('region', item.location_name))}
                    >
                      <div className="region-info">
                        <span className="region-name">{item.location_name}</span>
                        <span className="region-stats">
                          Total: {item.incident_count} | Critical: {item.critical_incidents}
                        </span>
                      </div>
                      <div
                        className="region-drilldown-links"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          to={regionIncidentsUrl}
                          className="region-link"
                          title={`View incidents in ${item.location_name}`}
                        >
                          Incidents
                        </Link>
                        <Link
                          to={regionMapUrl}
                          className="region-link map-link"
                          title={`Open ${item.location_name} on tactical map`}
                        >
                          Map
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Dashboard;
