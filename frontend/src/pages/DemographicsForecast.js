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
import { FiTrendingUp, FiCloudRain, FiUsers, FiRefreshCw, FiDatabase, FiAlertCircle } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';
import './DemographicsForecast.css';

function formatCompact(num) {
  if (!Number.isFinite(Number(num))) return '0';
  const n = Number(num);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function DemographicsForecast() {
  const { t, formatText } = useLanguage();
  const [horizon, setHorizon] = useState(5);
  const [scenario, setScenario] = useState('baseline');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchForecast = useCallback(async (force = false) => {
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
      setError(t.demographics.loadError);
    } finally {
      setLoading(false);
    }
  }, [horizon, scenario, t.demographics.loadError]);

  useEffect(() => {
    fetchForecast();
  }, [fetchForecast]);

  if (loading && !data) {
    return <div className="loading">{t.demographics.loading}</div>;
  }

  if (error && !data) {
    return (
      <div className="demo-error-card">
        <FiAlertCircle /> {error}
        <button type="button" className="btn-primary" onClick={() => fetchForecast()}>{t.common.retry}</button>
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
          <h1>{formatText(t.demographics.title, { currentYear: current_year, targetYear: target_year })}</h1>
          <p className="demo-subtitle">{t.demographics.subtitle}</p>
        </div>
        <button type="button" className="demo-refresh-btn" onClick={() => fetchForecast(true)} disabled={loading}>
          <FiRefreshCw /> {loading ? t.demographics.updatingBtn : t.demographics.refreshBtn}
        </button>
      </div>

      {/* Live Source Verification Strip */}
      <div className="source-badges-bar">
        <span className={`source-chip ${sources.national_population === 'live_world_bank_api' ? 'live' : 'fallback'}`}>
          <FiDatabase /> {t.demographics.wbLabel} {sources.national_population === 'live_world_bank_api' ? t.demographics.wbLive : t.demographics.wbFallback}
        </span>
        <span className="source-chip census">
          <FiUsers /> {t.demographics.subnationalLabel} {sources.subnational_census}
        </span>
        <span className={`source-chip ${sources.weather_hazard === 'live_open_meteo_api' ? 'live' : 'fallback'}`}>
          <FiCloudRain /> {t.demographics.weatherLabel} {sources.weather_hazard === 'live_open_meteo_api' ? t.demographics.weatherLive : t.demographics.weatherFallback}
        </span>
      </div>

      {/* Interactive Scenario & Horizon Controls */}
      <div className="forecast-controls-card">
        <div className="control-block">
          <label htmlFor="scenario-select">{t.demographics.scenarioLabel}</label>
          <select
            id="scenario-select"
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
          >
            <option value="baseline">{t.demographics.scenarioBaseline}</option>
            <option value="urban_surge">{t.demographics.scenarioUrban}</option>
            <option value="climate_displacement">{t.demographics.scenarioClimate}</option>
          </select>
        </div>

        <div className="control-block slider-block">
          <label htmlFor="horizon-slider">
            {t.demographics.horizonLabel} <strong>+{horizon} {horizon === 1 ? t.demographics.yearSingular : t.demographics.yearPlural} ({formatText(t.demographics.targetLabel, { year: target_year })})</strong>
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
            <span>{t.demographics.tick1}</span>
            <span>{t.demographics.tick5}</span>
            <span>{t.demographics.tick10}</span>
          </div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="demo-kpi-grid">
        <div className="demo-kpi-card navy">
          <span>{formatText(t.demographics.kpiZimbabwe, { year: target_year })}</span>
          <strong>{national_summary.projected_population.toLocaleString()}</strong>
          <small>
            {formatText(t.demographics.kpiNetIncrease, {
              count: national_summary.projected_net_increase.toLocaleString(),
              year: current_year,
              rate: national_summary.effective_annual_growth_pct,
            })}
          </small>
        </div>

        {bulawayoTotal && (
          <div className="demo-kpi-card blue">
            <span>{formatText(t.demographics.kpiBulawayo, { year: target_year })}</span>
            <strong>{bulawayoTotal.projected_population.toLocaleString()}</strong>
            <small>
              {formatText(t.demographics.kpiCensus, {
                census: bulawayoTotal.census_2022.toLocaleString(),
                added: bulawayoTotal.added_residents.toLocaleString(),
                year: current_year,
              })}
            </small>
          </div>
        )}

        {cowdrayPark && (
          <div className="demo-kpi-card orange">
            <span>{formatText(t.demographics.kpiCowdray, { year: target_year })}</span>
            <strong>{cowdrayPark.projected_population.toLocaleString()}</strong>
            <small>
              {formatText(t.demographics.kpiSurge, {
                pct: cowdrayPark.cumulative_growth_pct,
                rate: cowdrayPark.effective_annual_growth_pct,
              })}
            </small>
          </div>
        )}

        <div className={`demo-kpi-card risk-${weather_hazard.flood_risk_level}`}>
          <span>{t.demographics.kpiRain}</span>
          <strong>{weather_hazard.total_7day_rain_mm} mm</strong>
          <small>
            {t.demographics.kpiFloodRisk} <strong>{weather_hazard.flood_risk_level.toUpperCase()}</strong> ({weather_hazard.location})
          </small>
        </div>
      </div>

      {/* Charts Row */}
      <div className="demo-charts-grid">
        <div className="demo-chart-card">
          <h2><FiTrendingUp /> {formatText(t.demographics.chartPopTitle, { year: target_year })}</h2>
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
                name={t.demographics.seriesObserved}
              />
              <Line
                type="monotone"
                dataKey="projected"
                stroke="#e74c3c"
                strokeWidth={3}
                strokeDasharray="6 4"
                dot={{ r: 4 }}
                name={formatText(t.demographics.seriesPredicted, { scenario: scenario.replace('_', ' ') })}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="demo-chart-card">
          <h2>{formatText(t.demographics.chartBulawayoTitle, { year: target_year })}</h2>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={bulawayo_timeline}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="year" />
              <YAxis tickFormatter={formatCompact} />
              <Tooltip formatter={(val) => Number(val).toLocaleString()} />
              <Legend />
              <Bar dataKey="bulawayo_metro" fill="#2c3e50" name="Bulawayo Metro" radius={[4, 4, 0, 0]} />
              <Bar dataKey="cowdray_park" fill="#e67e22" name="Cowdray Park (Ward 28)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Live 7-Day Open-Meteo Weather Strip */}
      {weather_hazard.daily && weather_hazard.daily.length > 0 && (
        <div className="demo-panel">
          <h2><FiCloudRain /> {t.demographics.weatherOutlookTitle}</h2>
          <div className="weather-days-grid">
            {weather_hazard.daily.map((d) => (
              <div key={d.date} className={`weather-day-chip ${d.rain_mm >= 15 ? 'wet' : ''}`}>
                <strong>{d.date.slice(5)}</strong>
                <span className="rain-val">{d.rain_mm} {t.demographics.rainUnit}</span>
                <small>{d.max_temp_c}°C • {d.max_wind_kmh} {t.demographics.windUnit}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ward & District Exposure + Sphere Humanitarian Demand Forecast Table */}
      <div className="demo-panel">
        <h2>{formatText(t.demographics.tableTitle, { year: target_year })}</h2>
        <p className="panel-note">{t.demographics.tableNote}</p>
        <div className="demo-table-wrap">
          <table className="demo-table">
            <thead>
              <tr>
                <th>{t.demographics.colWard}</th>
                <th>{t.demographics.colCensus}</th>
                <th>{formatText(t.demographics.colCurrentEst, { year: current_year })}</th>
                <th>{formatText(t.demographics.colPredicted, { year: target_year })}</th>
                <th>{t.demographics.colGrowth}</th>
                <th>{t.demographics.colVulnerable}</th>
                <th>{t.demographics.colActiveCrises}</th>
                <th>{t.demographics.colWaterReserve}</th>
              </tr>
            </thead>
            <tbody>
              {subRegions.map((reg) => (
                <tr key={reg.id}>
                  <td><strong>{reg.name}</strong></td>
                  <td>{reg.census_2022.toLocaleString()}</td>
                  <td>{reg.current_population_est.toLocaleString()}</td>
                  <td className="projected-col">{reg.projected_population.toLocaleString()}</td>
                  <td>
                    <span className="growth-pill">+{reg.cumulative_growth_pct}%</span>
                    <small className="rate-sub"> ({reg.effective_annual_growth_pct}%/yr)</small>
                  </td>
                  <td>
                    {reg.vulnerable_children_projected.toLocaleString()} / {reg.vulnerable_elderly_projected.toLocaleString()}
                  </td>
                  <td>
                    {reg.active_incidents_count > 0 ? (
                      <span className={`crisis-count-badge ${reg.critical_incidents_count > 0 ? 'crit' : 'act'}`}>
                        {formatText(t.demographics.activeCrisesBadge, {
                          count: reg.active_incidents_count,
                          affected: reg.currently_affected_people.toLocaleString(),
                        })}
                      </span>
                    ) : (
                      <span className="crisis-none">{t.demographics.noActiveCrises}</span>
                    )}
                  </td>
                  <td><strong>{reg.sphere_contingency_water_l_day.toLocaleString()} L</strong></td>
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
