import React, { useState, useEffect } from 'react';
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

function Dashboard({ incidents }) {
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [severities, setSeverities] = useState([]);
  const [trends, setTrends] = useState([]);
  const [topRegions, setTopRegions] = useState([]);

  useEffect(() => {
    fetchDashboardData();
  }, [incidents]);

  const fetchDashboardData = async () => {
    try {
      const [summaryRes, categoriesRes, severitiesRes, trendsRes, regionsRes] = await Promise.all([
        fetch('/api/dashboard/summary'),
        fetch('/api/dashboard/by-category'),
        fetch('/api/dashboard/by-severity'),
        fetch('/api/dashboard/trends'),
        fetch('/api/dashboard/top-regions'),
      ]);

      setSummary(await summaryRes.json());
      setCategories(await categoriesRes.json());
      setSeverities(await severitiesRes.json());
      setTrends(await trendsRes.json());
      setTopRegions(await regionsRes.json());
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    }
  };

  if (!summary) return <div className="loading">Loading dashboard...</div>;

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
                  <Cell key={`sev-${index}`} fill={SEVERITY_COLORS[entry.severity] || '#e74c3c'} />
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
    </div>
  );
}

export default Dashboard;
