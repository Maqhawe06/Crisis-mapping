import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useLanguage } from '../context/LanguageContext';
import './Map.css';

// Fix for leaflet marker icons
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: require('leaflet/dist/images/marker-icon-2x.png'),
  iconUrl: require('leaflet/dist/images/marker-icon.png'),
  shadowUrl: require('leaflet/dist/images/marker-shadow.png'),
});

// Import heatmap plugin
require('leaflet.heat');

const BASEMAPS = {
  street: {
    label: 'Street',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  dark: {
    label: 'Dark Ops',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri World Imagery',
  },
};

const SEVERITY_COLORS = {
  critical: '#e74c3c',
  high: '#f39c12',
  medium: '#f1c40f',
  low: '#27ae60',
};

const SEVERITY_RADIUS_M = {
  critical: 1800,
  high: 1200,
  medium: 750,
  low: 400,
};

function LocationMarker({ onLocationSelect, t }) {
  const [position, setPosition] = useState(null);

  useMapEvents({
    click(e) {
      setPosition(e.latlng);
      if (onLocationSelect) {
        onLocationSelect(e.latlng);
      }
    },
  });

  return position === null ? null : (
    <Marker position={position}>
      <Popup>
        <div className="coordinate-popup">
          <strong>{t.map.selectedLocation}</strong><br />
          {t.map.latitude}: {position.lat.toFixed(6)}<br />
          {t.map.longitude}: {position.lng.toFixed(6)}
        </div>
      </Popup>
    </Marker>
  );
}

function HeatmapController({ showHeatmap, incidents }) {
  const map = useMap();

  useEffect(() => {
    if (!showHeatmap || !incidents.length) return;

    const intensities = { critical: 1.0, high: 0.8, medium: 0.55, low: 0.35 };
    const heatData = incidents.map((i) => [
      i.latitude,
      i.longitude,
      intensities[i.severity] || 0.5,
    ]);

    const heat = L.heatLayer(heatData, {
      radius: 30,
      blur: 20,
      maxZoom: 13,
      max: 1.0,
      gradient: {
        0.2: '#3498db',
        0.45: '#2ecc71',
        0.65: '#f1c40f',
        0.85: '#e67e22',
        1.0: '#e74c3c',
      },
    });

    heat.addTo(map);
    return () => {
      map.removeLayer(heat);
    };
  }, [map, showHeatmap, incidents]);

  return null;
}

function FitBoundsHelper({ trigger, incidents }) {
  const map = useMap();

  useEffect(() => {
    if (trigger === 0 || incidents.length === 0) return;
    const bounds = L.latLngBounds(incidents.map((i) => [i.latitude, i.longitude]));
    map.fitBounds(bounds, { padding: [50, 50], maxZoom: 13 });
  }, [trigger, incidents, map]);

  return null;
}

function Map({ incidents: initialIncidents, onLocationSelect, showLocationSelector = false }) {
  const { t, formatText } = useLanguage();
  const [currentCoords, setCurrentCoords] = useState(null);
  const [incidents, setIncidents] = useState(initialIncidents || []);
  const [lastUpdate, setLastUpdate] = useState(new Date());
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showImpactZones, setShowImpactZones] = useState(true);
  const [basemap, setBasemap] = useState('dark');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [timeFilter, setTimeFilter] = useState('');
  const [fitTrigger, setFitTrigger] = useState(0);

  useEffect(() => {
    if (initialIncidents && initialIncidents.length > 0) {
      setIncidents(initialIncidents);
    }
  }, [initialIncidents]);

  useEffect(() => {
    const fetchIncidents = async () => {
      try {
        const response = await fetch('/api/incidents?limit=1000');
        const data = await response.json();
        if (Array.isArray(data)) {
          setIncidents(data);
          setLastUpdate(new Date());
        }
      } catch (error) {
        console.error('Error fetching incidents:', error);
      }
    };

    if (!initialIncidents || initialIncidents.length === 0) {
      fetchIncidents();
    }

    const interval = setInterval(fetchIncidents, 30000);
    return () => clearInterval(interval);
  }, [initialIncidents]);

  const filteredIncidents = useMemo(() => {
    return incidents.filter((incident) => {
      if (severityFilter !== 'all' && incident.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && incident.category !== categoryFilter) return false;
      if (timeFilter) {
        const filterDate = new Date(timeFilter);
        if (new Date(incident.created_at) < filterDate) return false;
      }
      return true;
    });
  }, [incidents, severityFilter, categoryFilter, timeFilter]);

  const severityCounts = useMemo(() => {
    const counts = { all: incidents.length, critical: 0, high: 0, medium: 0, low: 0 };
    incidents.forEach((i) => {
      if (counts[i.severity] !== undefined) counts[i.severity] += 1;
    });
    return counts;
  }, [incidents]);

  const getMarkerColor = (severity) => SEVERITY_COLORS[severity] || '#3498db';

  const handleLocationSelect = (latlng) => {
    setCurrentCoords(latlng);
    if (onLocationSelect) {
      onLocationSelect(latlng);
    }
  };

  const getCenter = () => {
    if (filteredIncidents.length > 0) {
      const centerLat = filteredIncidents.reduce((sum, i) => sum + Number(i.latitude), 0) / filteredIncidents.length;
      const centerLng = filteredIncidents.reduce((sum, i) => sum + Number(i.longitude), 0) / filteredIncidents.length;
      return [centerLat, centerLng];
    }
    return [-20.1434, 28.5873];
  };

  const activeBasemap = BASEMAPS[basemap] || BASEMAPS.street;
  const basemapLabels = {
    street: t.map.basemapStreet,
    dark: t.map.basemapDark,
    satellite: t.map.basemapSatellite,
  };

  return (
    <div className="map-wrapper">
      <div className="map-header">
        <div className="map-title-block">
          <h1>{t.map.title}</h1>
          <div className="map-status">
            <span className="incident-count">
              {formatText(t.map.incidentCount, { shown: filteredIncidents.length, total: incidents.length })}
            </span>
            <span className="last-update">
              {formatText(t.map.updatedAt, { time: lastUpdate.toLocaleTimeString() })}
            </span>
          </div>
        </div>

        <div className="map-controls">
          <div className="basemap-switcher" role="group" aria-label={t.map.mapStyleLabel}>
            {Object.entries(BASEMAPS).map(([key, cfg]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBasemap(key)}
                className={`control-btn ${basemap === key ? 'active' : ''}`}
              >
                {basemapLabels[key] || cfg.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowImpactZones(!showImpactZones)}
            className={`control-btn ${showImpactZones ? 'active' : ''}`}
            title={t.map.zonesTitle}
          >
            {t.map.zonesBtn}
          </button>
          <button
            type="button"
            onClick={() => setShowHeatmap(!showHeatmap)}
            className={`control-btn ${showHeatmap ? 'active-heat' : ''}`}
            title={t.map.heatmapTitle}
          >
            {t.map.heatmapBtn}
          </button>
          <button
            type="button"
            onClick={() => setFitTrigger((prev) => prev + 1)}
            className="control-btn"
            title={t.map.fitAllTitle}
          >
            {t.map.fitAllBtn}
          </button>
        </div>
      </div>

      {!showLocationSelector && (
        <div className="map-filter-bar">
          <div className="severity-pills">
            {['all', 'critical', 'high', 'medium', 'low'].map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`sev-pill sev-${sev} ${severityFilter === sev ? 'selected' : ''}`}
              >
                <span className="sev-dot" />
                {sev === 'all' ? t.common.all : (t.common.severities[sev] || sev)} ({severityCounts[sev]})
              </button>
            ))}
          </div>

          <div className="map-filter-right">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="map-select"
              aria-label={t.map.filterCategoryLabel}
            >
              <option value="all">{t.common.allCategories}</option>
              <option value="flood">{t.common.categories.flood}</option>
              <option value="fire">{t.common.categories.fire}</option>
              <option value="infrastructure">{t.common.categories.infrastructure}</option>
              <option value="disease">{t.common.categories.disease}</option>
              <option value="displacement">{t.common.categories.displacement}</option>
              <option value="earthquake">{t.common.categories.earthquake}</option>
              <option value="conflict">{t.common.categories.conflict}</option>
              <option value="other">{t.common.categories.other}</option>
            </select>

            <div className="time-filter">
              <label htmlFor="time-slider">{t.map.fromLabel}</label>
              <input
                id="time-slider"
                type="date"
                value={timeFilter}
                onChange={(e) => setTimeFilter(e.target.value)}
                className="time-input"
              />
              {timeFilter && (
                <button
                  type="button"
                  onClick={() => setTimeFilter('')}
                  className="clear-filter"
                  title={t.map.clearTimeFilter}
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showLocationSelector && (
        <div className="coordinate-display">
          {currentCoords ? (
            <div className="current-coords">
              <strong>{t.map.selectedCoordinates}</strong> {t.map.latitude}: {currentCoords.lat.toFixed(6)}, {t.map.longitude}: {currentCoords.lng.toFixed(6)}
            </div>
          ) : (
            <div className="coord-instruction">
              {t.map.coordInstruction}
            </div>
          )}
        </div>
      )}

      <div className={`map-stage basemap-${basemap}`}>
        <MapContainer
          center={getCenter()}
          zoom={11}
          className="map-container"
        >
          <TileLayer
            key={basemap}
            url={activeBasemap.url}
            attribution={activeBasemap.attribution}
          />

          <HeatmapController showHeatmap={showHeatmap} incidents={filteredIncidents} />
          <FitBoundsHelper trigger={fitTrigger} incidents={filteredIncidents} />

          {showLocationSelector && (
            <LocationMarker onLocationSelect={handleLocationSelect} t={t} />
          )}

          {showImpactZones && filteredIncidents.map((incident) => {
            const color = getMarkerColor(incident.severity);
            const isCriticalActive = incident.severity === 'critical' && incident.status !== 'resolved';
            return (
              <Circle
                key={`zone-${incident.id}`}
                center={[incident.latitude, incident.longitude]}
                radius={SEVERITY_RADIUS_M[incident.severity] || 600}
                pathOptions={{
                  color,
                  fillColor: color,
                  fillOpacity: isCriticalActive ? 0.22 : 0.12,
                  weight: isCriticalActive ? 2 : 1,
                  dashArray: incident.status === 'resolved' ? '4 6' : undefined,
                  className: isCriticalActive ? 'pulse-zone' : '',
                }}
              />
            );
          })}

          {filteredIncidents.map((incident) => {
            const color = getMarkerColor(incident.severity);
            const isCriticalActive = incident.severity === 'critical' && incident.status !== 'resolved';
            const customIcon = new L.DivIcon({
              className: 'custom-crisis-pin',
              html: `
                <div class="pin-wrapper ${isCriticalActive ? 'pin-pulse' : ''}" style="--pin-color: ${color}">
                  <span class="pin-core"></span>
                </div>
              `,
              iconSize: [24, 24],
              iconAnchor: [12, 12],
              popupAnchor: [0, -14],
            });

            return (
              <Marker
                key={incident.id}
                position={[incident.latitude, incident.longitude]}
                icon={customIcon}
              >
                <Popup>
                  <div className="popup-content">
                    <div className="popup-badges">
                      <span className="popup-badge" style={{ background: color }}>{t.common.severities[incident.severity] || incident.severity}</span>
                      <span className={`popup-badge status-${incident.status}`}>{t.common.statuses[incident.status] || incident.status}</span>
                      <span className="popup-badge cat">{t.common.categories[incident.category] || incident.category}</span>
                    </div>
                    <h3>{incident.title}</h3>
                    <p><strong>{t.common.location}:</strong> {incident.location_name}</p>
                    <p><strong>{t.common.reportedBy}:</strong> {incident.reported_by}{incident.reporter_organization ? ` (${incident.reporter_organization})` : ''}</p>
                    <div className="popup-metrics">
                      <span><strong>{t.common.affected}:</strong> {incident.affected_people || 0}</span>
                      <span><strong>{t.common.responders}:</strong> {incident.responders_count || 0}</span>
                    </div>
                    {incident.photo_url && (
                      <div className="incident-photo">
                        <img src={incident.photo_url} alt={incident.title} style={{ maxWidth: '220px', maxHeight: '140px', borderRadius: '4px' }} />
                      </div>
                    )}
                    <Link to={`/incidents/${incident.id}`} className="popup-dossier-link">
                      {t.map.popupDossierLink}
                    </Link>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>

        {!showLocationSelector && (
          <div className="map-legend">
            <div className="legend-title">{t.map.legendTitle}</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#e74c3c' }} /> {t.map.legendCritical}</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#f39c12' }} /> {t.common.severities.high}</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#f1c40f' }} /> {t.common.severities.medium}</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#27ae60' }} /> {t.common.severities.low}</div>
          </div>
        )}
      </div>
    </div>
  );
}

export default Map;
