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
  const { translate } = useLanguage();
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
      setError(translate('demographics.loadError'));
    } finally {
      setLoading(false);
    }
  }, [horizon, scenario, translate]);

  useEffect(() => {
    fetchForecast();
  }, [fetchForecast]);

  if (loading && !data) {
    return <div className="loading">{translate('demographics.loading')}</div>;
  }

  if (error && !data) {
    return (
      <div className="demo-error-card">
        <FiAlertCircle /> {error}
        <button type="button" className="btn-primary" onClick={() => fetchForecast()}>{translate('common.retry')}</button>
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
  const scenarioShortLabel =
    scenario === 'urban_surge'
      ? translate('demographics.scenarioShortUrbanSurge')
      : scenario === 'climate_displacement'
        ? translate('demographics.scenarioShortClimateDisplacement')
        : translate('demographics.scenarioShortBaseline');

  return (
    <div className="demographics-page">
      <div className="demo-header">
        <div>
          <h1>{translate('demographics.title', { currentYear: current_year, targetYear: target_year })}</h1>
          <p className="demo-subtitle">
            {translate('demographics.subtitle')}
          </p>
        </div>
        <button type="button" className="demo-refresh-btn" onClick={() => fetchForecast(true)} disabled={loading}>
          <FiRefreshCw /> {loading ? translate('demographics.updatingBtn') : translate('demographics.refreshFeedsBtn')}
        </button>
      </div>

      {/* Live Source Verification Strip */}
      <div className="source-badges-bar">
        <span className={`source-chip ${sources.national_population === 'live_world_bank_api' ? 'live' : 'fallback'}`}>
          <FiDatabase /> {sources.national_population === 'live_world_bank_api' ? translate('demographics.worldBankLive') : translate('demographics.worldBankOffline')}
        </span>
        <span className="source-chip census">
          <FiUsers /> {translate('demographics.subNationalLabel', { source: sources.subnational_census })}
        </span>
        <span className={`source-chip ${sources.weather_hazard === 'live_open_meteo_api' ? 'live' : 'fallback'}`}>
          <FiCloudRain /> {sources.weather_hazard === 'live_open_meteo_api' ? translate('demographics.weatherLive') : translate('demographics.weatherBaseline')}
        </span>
      </div>

      {/* Interactive Scenario & Horizon Controls */}
      <div className="forecast-controls-card">
        <div className="control-block">
          <label htmlFor="scenario-select">{translate('demographics.scenarioLabel')}</label>
          <select
            id="scenario-select"
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
          >
            <option value="baseline">{translate('demographics.scenarioBaseline')}</option>
            <option value="urban_surge">{translate('demographics.scenarioUrbanSurge')}</option>
            <option value="climate_displacement">{translate('demographics.scenarioClimateDisplacement')}</option>
          </select>
        </div>

        <div className="control-block slider-block">
          <label htmlFor="horizon-slider">
            {translate('demographics.horizonLabelPrefix')}{' '}
            <strong>
              {horizon === 1
                ? translate('demographics.horizonSingle', { horizon, targetYear: target_year })
                : translate('demographics.horizonPlural', { horizon, targetYear: target_year })}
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
            <span>{translate('demographics.tick1Yr')}</span>
            <span>{translate('demographics.tick5Yrs')}</span>
            <span>{translate('demographics.tick10Yrs')}</span>
          </div>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="demo-kpi-grid">
        <div className="demo-kpi-card navy">
          <span>{translate('demographics.kpiZimbabwePop', { year: target_year })}</span>
          <strong>{national_summary.projected_population.toLocaleString()}</strong>
          <small>
            {translate('demographics.kpiNetIncrease', {
              increase: national_summary.projected_net_increase.toLocaleString(),
              year: current_year,
              rate: national_summary.effective_annual_growth_pct,
            })}
          </small>
        </div>

        {bulawayoTotal && (
          <div className="demo-kpi-card blue">
            <span>{translate('demographics.kpiBulawayoMetro', { year: target_year })}</span>
            <strong>{bulawayoTotal.projected_population.toLocaleString()}</strong>
            <small>
              {translate('demographics.kpiBulawayoSub', {
                census: bulawayoTotal.census_2022.toLocaleString(),
                added: bulawayoTotal.added_residents.toLocaleString(),
                year: current_year,
              })}
            </small>
          </div>
        )}

        {cowdrayPark && (
          <div className="demo-kpi-card orange">
            <span>{translate('demographics.kpiCowdrayPark', { year: target_year })}</span>
            <strong>{cowdrayPark.projected_population.toLocaleString()}</strong>
            <small>
              {translate('demographics.kpiCowdraySub', {
                pct: cowdrayPark.cumulative_growth_pct,
                rate: cowdrayPark.effective_annual_growth_pct,
              })}
            </small>
          </div>
        )}

        <div className={`demo-kpi-card risk-${weather_hazard.flood_risk_level}`}>
          <span>{translate('demographics.kpiRainfall')}</span>
          <strong>{weather_hazard.total_7day_rain_mm} mm</strong>
          <small>
            {translate('demographics.kpiFloodHazard', {
              level: weather_hazard.flood_risk_level.toUpperCase(),
              location: weather_hazard.location,
            })}
          </small>
        </div>
      </div>

      {/* Charts Row */}
      <div className="demo-charts-grid">
        <div className="demo-chart-card">
          <h2><FiTrendingUp /> {translate('demographics.chartNationalTitle', { year: target_year })}</h2>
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
                name={translate('demographics.legendObserved')}
              />
              <Line
                type="monotone"
                dataKey="projected"
                stroke="#e74c3c"
                strokeWidth={3}
                strokeDasharray="6 4"
                dot={{ r: 4 }}
                name={translate('demographics.legendPredicted', { scenario: scenarioShortLabel })}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="demo-chart-card">
          <h2>{translate('demographics.chartBulawayoTitle', { year: target_year })}</h2>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={bulawayo_timeline}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="year" />
              <YAxis tickFormatter={formatCompact} />
              <Tooltip formatter={(val) => Number(val).toLocaleString()} />
              <Legend />
              <Bar dataKey="bulawayo_metro" fill="#2c3e50" name={translate('demographics.legendBulawayo')} radius={[4, 4, 0, 0]} />
              <Bar dataKey="cowdray_park" fill="#e67e22" name={translate('demographics.legendCowdray')} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Live 7-Day Open-Meteo Weather Strip */}
      {weather_hazard.daily && weather_hazard.daily.length > 0 && (
        <div className="demo-panel">
          <h2><FiCloudRain /> {translate('demographics.weatherOutlookTitle')}</h2>
          <div className="weather-days-grid">
            {weather_hazard.daily.map((d) => (
              <div key={d.date} className={`weather-day-chip ${d.rain_mm >= 15 ? 'wet' : ''}`}>
                <strong>{d.date.slice(5)}</strong>
                <span className="rain-val">{translate('demographics.rainUnit', { mm: d.rain_mm })}</span>
                <small>{translate('demographics.weatherDaySub', { temp: d.max_temp_c, wind: d.max_wind_kmh })}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ward & District Exposure + Sphere Humanitarian Demand Forecast Table */}
      <div className="demo-panel">
        <h2>{translate('demographics.tableTitle', { year: target_year })}</h2>
        <p className="panel-note">
          {translate('demographics.tableNotePrefix')}
          <strong>{translate('demographics.tableNoteStrong')}</strong>
          {translate('demographics.tableNoteSuffix')}
        </p>
        <div className="demo-table-wrap">
          <table className="demo-table">
            <thead>
              <tr>
                <th>{translate('demographics.colWardDistrict')}</th>
                <th>{translate('demographics.colCensus2022')}</th>
                <th>{translate('demographics.colCurrentEst', { year: current_year })}</th>
                <th>{translate('demographics.colTargetPredicted', { year: target_year })}</th>
                <th>{translate('demographics.colGrowth')}</th>
                <th>{translate('demographics.colVulnerable')}</th>
                <th>{translate('demographics.colActiveCrises')}</th>
                <th>{translate('demographics.colWaterReserve')}</th>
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
                    <small className="rate-sub">{translate('demographics.ratePerYear', { rate: reg.effective_annual_growth_pct })}</small>
                  </td>
                  <td>
                    {reg.vulnerable_children_projected.toLocaleString()} / {reg.vulnerable_elderly_projected.toLocaleString()}
                  </td>
                  <td>
                    {reg.active_incidents_count > 0 ? (
                      <span className={`crisis-count-badge ${reg.critical_incidents_count > 0 ? 'crit' : 'act'}`}>
                        {translate('demographics.activeCrisesBadge', {
                          count: reg.active_incidents_count,
                          affected: reg.currently_affected_people.toLocaleString(),
                        })}
                      </span>
                    ) : (
                      <span className="crisis-none">{translate('demographics.zeroActiveCrises')}</span>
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
