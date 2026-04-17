import React, { useState, useEffect } from 'react';
import { LineChart, Line, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import './Dashboard.css';

function Dashboard({ incidents }) {
  const [summary, setSummary] = useState(null);
  const [categories, setCategories] = useState([]);
  const [severities, setSeverities] = useState([]);
  const [trends, setTrends] = useState([]);
  const [topRegions, setTopRegions] = useState([]);

  const COLORS = ['#e74c3c', '#f39c12', '#3498db', '#27ae60', '#9b59b6', '#e67e22', '#1abc9c', '#34495e'];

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

  return (
    <div className="dashboard">
      <h1>Crisis Mapping Dashboard</h1>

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
                outerRadius={80}
                fill="#8884d8"
                dataKey="count"
              >
                {categories.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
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
              <YAxis />
              <Tooltip />
              <Bar dataKey="count" fill="#e74c3c" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Trends */}
      <div className="chart full-width">
        <h2>Incident Trends (Last 30 Days)</h2>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={trends}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="date" />
            <YAxis />
            <Tooltip />
            <Legend />
            <Line
              type="monotone"
              dataKey="count"
              stroke="#e74c3c"
              dot={false}
              name="Incidents"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Top Regions */}
      <div className="chart full-width">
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
  );
}

export default Dashboard;
