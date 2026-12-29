import React, { useState, useEffect, useCallback } from 'react';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  FiTrendingUp,
  FiCloudRain,
  FiUsers,
  FiRefreshCw,
  FiDatabase,
  FiAlertCircle,
} from 'react-icons/fi';
import './DemographicsForecast.css';

function formatCompact(num) {
  if (!Number.isFinite(Number(num))) return '0';
  const n = Number(num);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function DemographicsForecast() {
  const [horizon, setHorizon] = useState(5);
  const [scenario, setScenario] = useState('baseline');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchForecast = useCallback(
    async (force = false) => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(
          `/api/demographics/forecast?horizon=${horizon}&scenario=${scenario}${force ? '&refresh=true' : ''}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setData(await res.json());
      } catch (err) {
        console.error('Error fetching demographics forecast:', err);
        setError('Failed to load live demographic & hazard forecast.');
      } finally {
        setLoading(false);
      }
    },
    [horizon, scenario]
  );

  useEffect(() => {
    fetchForecast();
  }, [fetchForecast]);

  if (loading && !data) {
    return (
      <div className="loading">Fetching live World Bank, ZIMSTAT &amp; Open-Meteo data...</div>
    );
  }

  if (error && !data) {
    return (
      <div className="demo-error-card">
        <FiAlertCircle /> {error}
        <button type="button" className="btn-primary" onClick={fetchForecast}>
          Retry
        </button>
      </div>
    );
  }

  const {
    current_year,
    target_year,
    sources,
    national_summary,
    weather_hazard,
    national_timeline,
    bulawayo_timeline,
    regions,
  } = data;

  const bulawayoTotal = regions.find((r) => r.id === 'bulawayo_metro');
  const cowdrayPark = regions.find((r) => r.id === 'cowdray_park');
  const subRegions = regions.filter((r) => !r.is_metro_total);

  return (
    <div className="demographics-page">
      <div className="demo-header">
        <div>
          <h1>
            Real Population &amp; Crisis Growth Forecast ({current_year} → {target_year})
          </h1>
          <p className="demo-subtitle">
            Live World Bank indicators + ZIMSTAT 2022 Census baselines + Open-Meteo 7-day rainfall
            risk joined with active crisis exposure
          </p>
        </div>
        <button
          type="button"
          className="demo-refresh-btn"
          onClick={() => fetchForecast(true)}
          disabled={loading}
        >
          <FiRefreshCw /> {loading ? 'Updating...' : 'Refresh Live Feeds'}
        </button>
      </div>

      {/* Live Source Verification Strip */}
      <div className="source-badges-bar">
        <span
          className={`source-chip ${sources.national_population === 'live_world_bank_api' ? 'live' : 'fallback'}`}
        >
          <FiDatabase /> World Bank API:{' '}
          {sources.national_population === 'live_world_bank_api'
            ? 'LIVE (ZWE SP.POP.TOTL)'
            : 'Offline Baseline'}
        </span>
        <span className="source-chip census">
          <FiUsers /> Sub-National: {sources.subnational_census}
        </span>
        <span
          className={`source-chip ${sources.weather_hazard === 'live_open_meteo_api' ? 'live' : 'fallback'}`}
        >
          <FiCloudRain /> Open-Meteo Weather:{' '}
          {sources.weather_hazard === 'live_open_meteo_api'
            ? 'LIVE 7-Day Forecast'
            : 'Seasonal Baseline'}
        </span>
      </div>

      {/* Interactive Scenario & Horizon Controls */}
      <div className="forecast-controls-card">
        <div className="control-block">
          <label htmlFor="scenario-select">Growth &amp; Migration Scenario</label>
          <select
            id="scenario-select"
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
          >
            <option value="baseline">
              Baseline Trajectory (Observed World Bank &amp; ZIMSTAT Rates)
            </option>
            <option value="urban_surge">
              Rapid Peri-Urban Expansion (+1.6% Urban Inflow to Hotspots)
            </option>
            <option value="climate_displacement">
              Climate Shock &amp; Rural-to-Urban Displacement (+2.8% Surge)
            </option>
          </select>
        </div>

        <div className="control-block slider-block">
          <label htmlFor="horizon-slider">
            Prediction Horizon:{' '}
            <strong>
              +{horizon} {horizon === 1 ? 'Year' : 'Years'} (Target {target_year})
            </strong>
          </label>
          <input
            id="horizon-slider"
            type="range"
            min="1"
            max="10"
            value={horizon}
            onChange={(e) => setHorizon(parseInt(e.target.value, 10))}
          />
          <div className="slider-ticks">
            <span>+1 yr</span>
            <span>+5 yrs</span>
            <span>+10 yrs</span>
          </div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="demo-kpi-grid">
        <div className="demo-kpi-card navy">
          <span>Zimbabwe Population ({target_year})</span>
          <strong>{national_summary.projected_population.toLocaleString()}</strong>
          <small>
            +{national_summary.projected_net_increase.toLocaleString()} from {current_year} (
            {national_summary.effective_annual_growth_pct}%/yr)
          </small>
        </div>

        {bulawayoTotal && (
          <div className="demo-kpi-card blue">
            <span>Bulawayo Metro ({target_year})</span>
            <strong>{bulawayoTotal.projected_population.toLocaleString()}</strong>
            <small>
              2022 Census: {bulawayoTotal.census_2022.toLocaleString()} • +
              {bulawayoTotal.added_residents.toLocaleString()} vs {current_year}
            </small>
          </div>
        )}

        {cowdrayPark && (
          <div className="demo-kpi-card orange">
            <span>Cowdray Park Ward 28 ({target_year})</span>
            <strong>{cowdrayPark.projected_population.toLocaleString()}</strong>
            <small>
              +{cowdrayPark.cumulative_growth_pct}% surge ({cowdrayPark.effective_annual_growth_pct}
              %/yr peri-urban hotspot)
            </small>
          </div>
        )}

        <div className={`demo-kpi-card risk-${weather_hazard.flood_risk_level}`}>
          <span>Bulawayo 7-Day Rainfall (Live)</span>
          <strong>{weather_hazard.total_7day_rain_mm} mm</strong>
          <small>
            Flood Hazard Index: <strong>{weather_hazard.flood_risk_level.toUpperCase()}</strong> (
            {weather_hazard.location})
          </small>
        </div>
      </div>

      {/* Charts Row */}
      <div className="demo-charts-grid">
        <div className="demo-chart-card">
          <h2>
            <FiTrendingUp /> Zimbabwe Population: Observed World Bank vs. Predicted ({target_year})
          </h2>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={national_timeline}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="year" />
              <YAxis tickFormatter={formatCompact} domain={['auto', 'auto']} />
              <Tooltip formatter={(val) => (val ? Number(val).toLocaleString() : '—')} />
              <Legend />
              <Line
                type="monotone"
                dataKey="historical"
                stroke="#1f618d"
                strokeWidth={3}
                dot={{ r: 3 }}
                name="Observed (World Bank)"
              />
              <Line
                type="monotone"
                dataKey="projected"
                stroke="#e74c3c"
                strokeWidth={3}
                strokeDasharray="6 4"
                dot={{ r: 4 }}
                name={`Predicted (${scenario.replace('_', ' ')})`}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="demo-chart-card">
          <h2>Bulawayo Metro &amp; Cowdray Park Growth Trajectory (2022 → {target_year})</h2>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={bulawayo_timeline}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="year" />
              <YAxis tickFormatter={formatCompact} />
              <Tooltip formatter={(val) => Number(val).toLocaleString()} />
              <Legend />
              <Bar
                dataKey="bulawayo_metro"
                fill="#2c3e50"
                name="Bulawayo Metro"
                radius={[4, 4, 0, 0]}
              />
              <Bar
                dataKey="cowdray_park"
                fill="#e67e22"
                name="Cowdray Park (Ward 28)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Live 7-Day Open-Meteo Weather Strip */}
      {weather_hazard.daily && weather_hazard.daily.length > 0 && (
        <div className="demo-panel">
          <h2>
            <FiCloudRain /> Live 7-Day Bulawayo Meteorological Outlook (Open-Meteo Feed)
          </h2>
          <div className="weather-days-grid">
            {weather_hazard.daily.map((d) => (
              <div key={d.date} className={`weather-day-chip ${d.rain_mm >= 15 ? 'wet' : ''}`}>
                <strong>{d.date.slice(5)}</strong>
                <span className="rain-val">{d.rain_mm} mm rain</span>
                <small>
                  {d.max_temp_c}°C • {d.max_wind_kmh} km/h wind
                </small>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ward & District Exposure + Sphere Humanitarian Demand Forecast Table */}
      <div className="demo-panel">
        <h2>
          ZIMSTAT Ward &amp; District Population Growth vs. Active Crisis Exposure ({target_year})
        </h2>
        <p className="panel-note">
          Sphere Humanitarian Standard contingency water reserve calculated at{' '}
          <strong>15 Liters/person/day</strong> for 10% emergency ward exposure.
        </p>
        <div className="demo-table-wrap">
          <table className="demo-table">
            <thead>
              <tr>
                <th>Ward / District</th>
                <th>2022 Census</th>
                <th>{current_year} Est.</th>
                <th>{target_year} Predicted</th>
                <th>Growth</th>
                <th>Projected Children / Elderly</th>
                <th>Active Crises</th>
                <th>Sphere Water Reserve (L/day)</th>
              </tr>
            </thead>
            <tbody>
              {subRegions.map((reg) => (
                <tr key={reg.id}>
                  <td>
                    <strong>{reg.name}</strong>
                  </td>
                  <td>{reg.census_2022.toLocaleString()}</td>
                  <td>{reg.current_population_est.toLocaleString()}</td>
                  <td className="projected-col">{reg.projected_population.toLocaleString()}</td>
                  <td>
                    <span className="growth-pill">+{reg.cumulative_growth_pct}%</span>
                    <small className="rate-sub"> ({reg.effective_annual_growth_pct}%/yr)</small>
                  </td>
                  <td>
                    {reg.vulnerable_children_projected.toLocaleString()} /{' '}
                    {reg.vulnerable_elderly_projected.toLocaleString()}
                  </td>
                  <td>
                    {reg.active_incidents_count > 0 ? (
                      <span
                        className={`crisis-count-badge ${reg.critical_incidents_count > 0 ? 'crit' : 'act'}`}
                      >
                        {reg.active_incidents_count} active (
                        {reg.currently_affected_people.toLocaleString()} affected)
                      </span>
                    ) : (
                      <span className="crisis-none">0 active</span>
                    )}
                  </td>
                  <td>
                    <strong>{reg.sphere_contingency_water_l_day.toLocaleString()} L</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default DemographicsForecast;
