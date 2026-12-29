import React, { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMapEvents, useMap } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import L from 'leaflet';
import { useIncidentFilters } from '../hooks/useIncidentFilters';
import { filterIncidents } from '../utils/incidentFilters';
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

const SEVERITY_RANK = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function getHighestClusterSeverity(markers) {
  let highestSeverity = 'low';
  let highestRank = 0;

  markers.forEach((marker) => {
    const severity =
      marker?.options?.icon?.options?.severity ||
      marker?.options?.severity ||
      'low';
    const rank = SEVERITY_RANK[severity] || 0;
    if (rank > highestRank) {
      highestRank = rank;
      highestSeverity = severity;
    }
  });

  return highestSeverity;
}

export function createClusterCustomIcon(cluster) {
  const count = cluster.getChildCount();
  const highestSeverity = getHighestClusterSeverity(cluster.getAllChildMarkers());
  const size = count >= 50 ? 50 : count >= 10 ? 44 : 38;
  const sizeClass = count >= 50 ? 'cluster-lg' : count >= 10 ? 'cluster-md' : 'cluster-sm';

  return L.divIcon({
    html: `<div class="crisis-cluster-badge cluster-sev-${highestSeverity} ${sizeClass}"><span>${count}</span></div>`,
    className: 'crisis-cluster-icon',
    iconSize: L.point(size, size, true),
  });
}

function LocationMarker({ onLocationSelect }) {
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
          <strong>Selected Location:</strong><br />
          Latitude: {position.lat.toFixed(6)}<br />
          Longitude: {position.lng.toFixed(6)}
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
  const [currentCoords, setCurrentCoords] = useState(null);
  const [incidents, setIncidents] = useState(initialIncidents || []);
  const [lastUpdate, setLastUpdate] = useState(new Date());
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showImpactZones, setShowImpactZones] = useState(true);
  const [showClusters, setShowClusters] = useState(true);
  const [basemap, setBasemap] = useState('dark');
  const [fitTrigger, setFitTrigger] = useState(0);

  const {
    filters,
    setFilter,
    clearFilters,
    hasActiveFilters,
  } = useIncidentFilters({ enabled: !showLocationSelector });

  const activeSeverity = filters.severity || 'all';
  const clusteringEnabled = showClusters && !showLocationSelector;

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

  const filteredIncidents = useMemo(
    () => filterIncidents(incidents, filters),
    [incidents, filters]
  );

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

  return (
    <div className="map-wrapper">
      <div className="map-header">
        <div className="map-title-block">
          <h1>Tactical Crisis Map</h1>
          <div className="map-status">
            <span className="incident-count">
              {filteredIncidents.length} of {incidents.length} incidents
            </span>
            <span className="last-update">Updated {lastUpdate.toLocaleTimeString()}</span>
          </div>
        </div>

        <div className="map-controls">
          <div className="basemap-switcher" role="group" aria-label="Map style">
            {Object.entries(BASEMAPS).map(([key, cfg]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBasemap(key)}
                className={`control-btn ${basemap === key ? 'active' : ''}`}
              >
                {cfg.label}
              </button>
            ))}
          </div>

          {!showLocationSelector && (
            <button
              type="button"
              onClick={() => setShowClusters((prev) => !prev)}
              className={`control-btn ${showClusters ? 'active' : ''}`}
              aria-pressed={showClusters}
              title="Toggle marker clustering"
            >
              Clusters
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowImpactZones(!showImpactZones)}
            className={`control-btn ${showImpactZones ? 'active' : ''}`}
            title="Toggle severity impact zones"
          >
            Zones
          </button>
          <button
            type="button"
            onClick={() => setShowHeatmap(!showHeatmap)}
            className={`control-btn ${showHeatmap ? 'active-heat' : ''}`}
            title="Toggle heatmap overlay"
          >
            Heatmap
          </button>
          <button
            type="button"
            onClick={() => setFitTrigger((t) => t + 1)}
            className="control-btn"
            title="Fit map to visible incidents"
          >
            Fit All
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
                onClick={() => setFilter('severity', sev === 'all' ? '' : sev)}
                className={`sev-pill sev-${sev} ${activeSeverity === sev ? 'selected' : ''}`}
              >
                <span className="sev-dot" />
                {sev === 'all' ? 'All' : sev.charAt(0).toUpperCase() + sev.slice(1)} ({severityCounts[sev]})
              </button>
            ))}
          </div>

          <div className="map-filter-right">
            <input
              type="text"
              value={filters.q}
              onChange={(e) => setFilter('q', e.target.value)}
              placeholder="Search title or location..."
              className="map-search-input"
              aria-label="Search incidents by title or location"
            />

            <select
              value={filters.category || 'all'}
              onChange={(e) => setFilter('category', e.target.value)}
              className="map-select"
              aria-label="Filter by category"
            >
              <option value="all">All Categories</option>
              <option value="flood">Flood</option>
              <option value="fire">Fire</option>
              <option value="infrastructure">Infrastructure</option>
              <option value="disease">Disease</option>
              <option value="displacement">Displacement</option>
              <option value="earthquake">Earthquake</option>
              <option value="conflict">Conflict</option>
              <option value="other">Other</option>
            </select>

            <select
              value={filters.status || 'all'}
              onChange={(e) => setFilter('status', e.target.value)}
              className="map-select"
              aria-label="Filter by status"
            >
              <option value="all">All Status</option>
              <option value="reported">Reported</option>
              <option value="verified">Verified</option>
              <option value="responding">Responding</option>
              <option value="resolved">Resolved</option>
            </select>

            <div className="time-filter">
              <label htmlFor="map-from-date">From:</label>
              <input
                id="map-from-date"
                type="date"
                value={filters.from}
                onChange={(e) => setFilter('from', e.target.value)}
                className="time-input"
                aria-label="Filter from start date"
              />
              {filters.from && (
                <button
                  type="button"
                  onClick={() => setFilter('from', '')}
                  className="clear-filter"
                  title="Clear start date filter"
                  aria-label="Clear start date filter"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="time-filter">
              <label htmlFor="map-to-date">To:</label>
              <input
                id="map-to-date"
                type="date"
                value={filters.to}
                onChange={(e) => setFilter('to', e.target.value)}
                className="time-input"
                aria-label="Filter to end date"
              />
              {filters.to && (
                <button
                  type="button"
                  onClick={() => setFilter('to', '')}
                  className="clear-filter"
                  title="Clear end date filter"
                  aria-label="Clear end date filter"
                >
                  ✕
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={clearFilters}
              className="clear-all-btn"
              disabled={!hasActiveFilters}
              title="Clear all active filters"
            >
              Clear All
            </button>
          </div>
        </div>
      )}

      {showLocationSelector && (
        <div className="coordinate-display">
          {currentCoords ? (
            <div className="current-coords">
              <strong>Selected Coordinates:</strong> Lat: {currentCoords.lat.toFixed(6)}, Lng: {currentCoords.lng.toFixed(6)}
            </div>
          ) : (
            <div className="coord-instruction">
              Click on the map to select coordinates for incident reporting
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
            <LocationMarker onLocationSelect={handleLocationSelect} />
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

          {(() => {
            const incidentMarkers = filteredIncidents.map((incident) => {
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
                severity: incident.severity,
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
                        <span className="popup-badge" style={{ background: color }}>{incident.severity}</span>
                        <span className={`popup-badge status-${incident.status}`}>{incident.status}</span>
                        <span className="popup-badge cat">{incident.category}</span>
                      </div>
                      <h3>{incident.title}</h3>
                      <p><strong>Location:</strong> {incident.location_name}</p>
                      <p><strong>Reported By:</strong> {incident.reported_by}{incident.reporter_organization ? ` (${incident.reporter_organization})` : ''}</p>
                      <div className="popup-metrics">
                        <span><strong>Affected:</strong> {incident.affected_people || 0}</span>
                        <span><strong>Responders:</strong> {incident.responders_count || 0}</span>
                      </div>
                      {incident.photo_url && (
                        <div className="incident-photo">
                          <img src={incident.photo_url} alt="Incident" style={{ maxWidth: '220px', maxHeight: '140px', borderRadius: '4px' }} />
                        </div>
                      )}
                      <Link to={`/incidents/${incident.id}`} className="popup-dossier-link">
                        View Full Dossier & Dispatch →
                      </Link>
                    </div>
                  </Popup>
                </Marker>
              );
            });

            if (clusteringEnabled) {
              return (
                <MarkerClusterGroup
                  chunkedLoading
                  zoomToBoundsOnClick
                  spiderfyOnMaxZoom
                  showCoverageOnHover
                  iconCreateFunction={createClusterCustomIcon}
                >
                  {incidentMarkers}
                </MarkerClusterGroup>
              );
            }

            return incidentMarkers;
          })()}
        </MapContainer>

        {!showLocationSelector && (
          <div className="map-legend">
            <div className="legend-title">Severity</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#e74c3c' }} /> Critical (Pulsing)</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#f39c12' }} /> High</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#f1c40f' }} /> Medium</div>
            <div className="legend-row"><span className="legend-dot" style={{ background: '#27ae60' }} /> Low</div>
          </div>
        )}
      </div>
    </div>
  );
}

export default Map;
