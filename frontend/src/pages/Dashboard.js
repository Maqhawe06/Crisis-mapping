import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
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

const CATEGORY_COLORS = [
  '#e74c3c',
  '#f39c12',
  '#3498db',
  '#27ae60',
  '#9b59b6',
  '#e67e22',
  '#1abc9c',
  '#34495e',
];
const SEVERITY_COLORS = {
  critical: '#c0392b',
  high: '#e67e22',
  medium: '#f1c40f',
  low: '#27ae60',
};

const DASHBOARD_ENDPOINTS = [
  '/api/dashboard/summary',
  '/api/dashboard/by-category',
  '/api/dashboard/by-severity',
  '/api/dashboard/trends',
  '/api/dashboard/top-regions',
];

function Dashboard({ incidents }) {
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [severities, setSeverities] = useState([]);
  const [trends, setTrends] = useState([]);
  const [topRegions, setTopRegions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const isMountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchDashboardData = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);

    try {
      const responses = await Promise.all(DASHBOARD_ENDPOINTS.map((endpoint) => fetch(endpoint)));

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

      const [summaryData, categoriesData, severitiesData, trendsData, regionsData] =
        await Promise.all(responses.map((response) => response.json()));

      if (!summaryData || typeof summaryData !== 'object' || Array.isArray(summaryData)) {
        throw new Error('Dashboard summary returned an unexpected response format.');
      }

      if (!isMountedRef.current || requestId !== requestIdRef.current) {
        return;
      }

      setSummary(summaryData);
      setCategories(Array.isArray(categoriesData) ? categoriesData : []);
      setSeverities(Array.isArray(severitiesData) ? severitiesData : []);
      setTrends(Array.isArray(trendsData) ? trendsData : []);
      setTopRegions(Array.isArray(regionsData) ? regionsData : []);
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
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [incidents, fetchDashboardData]);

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
  const criticalActive = (incidents || []).filter(
    (i) => i.severity === 'critical' && i.status !== 'resolved'
  );
  const recentIncidents = (incidents || []).slice(0, 6);

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1>Crisis Mapping Command Dashboard</h1>
          <p className="dashboard-subtitle">Live situational overview & operational metrics</p>
        </div>
        <div className="dashboard-quick-actions">
          <Link to="/map" className="quick-action-btn primary">
            Open Tactical Map
          </Link>
          <Link to="/report" className="quick-action-btn secondary">
            + Report Incident
          </Link>
        </div>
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
        <div className="card critical">
          <h3>Critical Incidents</h3>
          <p className="big-number">{summary.critical_incidents}</p>
        </div>
        <div className="card active">
          <h3>Active Incidents</h3>
          <p className="big-number">{summary.active_incidents}</p>
        </div>
        <div className="card resolved">
          <h3>Resolved</h3>
          <p className="big-number">{summary.resolved_incidents}</p>
        </div>
        <div className="card total">
          <h3>Total Incidents</h3>
          <p className="big-number">{summary.total_incidents}</p>
        </div>
        <div className="card regions">
          <h3>Affected Regions</h3>
          <p className="big-number">{summary.affected_regions}</p>
        </div>
        <div className="card responders">
          <h3>Responders Deployed</h3>
          <p className="big-number">{summary.responders_deployed || 0}</p>
        </div>
      </div>

      {isEmptyDashboard ? (
        <div className="dashboard-empty-state">
          <h2>No incidents reported yet</h2>
          <p>
            Your command dashboard is connected and ready. Report your first incident to populate
            category breakdowns, severity charts, 30-day trends, and affected region summaries, or
            open the tactical map to inspect coverage.
          </p>
          <div className="empty-state-actions">
            <Link to="/report" className="empty-state-btn primary">
              Report First Incident
            </Link>
            <Link to="/map" className="empty-state-btn secondary">
              Open Tactical Map
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Charts */}
          <div className="charts-container">
            <div className="chart">
              <h2>Incidents by Category</h2>
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={categories}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    label={({ category, count }) => `${category}: ${count}`}
                    outerRadius={95}
                    fill="#8884d8"
                    dataKey="count"
                    nameKey="category"
                  >
                    {categories.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="chart">
              <h2>Incidents by Severity</h2>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={severities}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="severity" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {severities.map((entry, index) => (
                      <Cell
                        key={`sev-${index}`}
                        fill={SEVERITY_COLORS[entry.severity] || '#e74c3c'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Trends */}
          <div className="chart full-width">
            <h2>Incident Trends (Last 30 Days)</h2>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={trends}>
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
                  dot={{ r: 4 }}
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
                <Link to="/incidents" className="view-all-link">
                  View All →
                </Link>
              </div>
              <div className="feed-list">
                {recentIncidents.map((item) => (
                  <Link
                    key={item.id}
                    to={`/incidents/${item.id}`}
                    className={`feed-item sev-border-${item.severity}`}
                  >
                    <div className="feed-top">
                      <span className="feed-title">{item.title}</span>
                      <span className={`feed-badge sev-${item.severity}`}>{item.severity}</span>
                    </div>
                    <div className="feed-meta">
                      <span>{item.location_name}</span>
                      <span>
                        {item.status} • {item.responders_count || 0} responders
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="chart">
              <h2>Top Affected Regions</h2>
              <div className="regions-list">
                {topRegions.map((region, idx) => (
                  <div key={idx} className="region-item">
                    <span className="region-name">{region.location_name}</span>
                    <span className="region-stats">
                      Total: {region.incident_count} | Critical: {region.critical_incidents}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Dashboard;
