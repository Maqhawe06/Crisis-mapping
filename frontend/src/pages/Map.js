import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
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

// Component to handle map clicks and show coordinates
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

function Map({ incidents: initialIncidents, onLocationSelect, showLocationSelector = false }) {
  const [currentCoords, setCurrentCoords] = useState(null);
  const [incidents, setIncidents] = useState(initialIncidents || []);
  const [lastUpdate, setLastUpdate] = useState(new Date());
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [heatmapLayer, setHeatmapLayer] = useState(null);
  const [mapInstance, setMapInstance] = useState(null);
  const [timeFilter, setTimeFilter] = useState('');
  const [filteredIncidents, setFilteredIncidents] = useState(initialIncidents || []);
  const [showClusters, setShowClusters] = useState(false);

  // Auto-refresh incidents every 30 seconds
  useEffect(() => {
    const fetchIncidents = async () => {
      try {
        const response = await fetch('/api/incidents?limit=1000');
        const data = await response.json();
        setIncidents(data);
        setLastUpdate(new Date());
      } catch (error) {
        console.error('Error fetching incidents:', error);
      }
    };

    // Initial fetch
    if (!initialIncidents || initialIncidents.length === 0) {
      fetchIncidents();
    }

    // Set up auto-refresh
    const interval = setInterval(fetchIncidents, 30000); // 30 seconds

    return () => clearInterval(interval);
  }, [initialIncidents]);

  // Filter incidents by time
  useEffect(() => {
    if (!timeFilter) {
      setFilteredIncidents(incidents);
    } else {
      const filterDate = new Date(timeFilter);
      const filtered = incidents.filter(incident => {
        const incidentDate = new Date(incident.created_at);
        return incidentDate >= filterDate;
      });
      setFilteredIncidents(filtered);
    }
  }, [incidents, timeFilter]);

  const getMarkerColor = (severity) => {
    const colors = {
      critical: 'red',
      high: 'orange',
      medium: 'yellow',
      low: 'green',
    };
    return colors[severity] || 'blue';
  };

  const handleLocationSelect = (latlng) => {
    setCurrentCoords(latlng);
    if (onLocationSelect) {
      onLocationSelect(latlng);
    }
  };

  // Toggle heatmap
  const toggleHeatmap = () => {
    if (!mapInstance) return;

    if (showHeatmap) {
      // Remove heatmap
      if (heatmapLayer) {
        mapInstance.removeLayer(heatmapLayer);
        setHeatmapLayer(null);
      }
    } else {
      // Add heatmap
      const heatData = filteredIncidents.map(incident => [
        incident.latitude,
        incident.longitude,
        getHeatIntensity(incident.severity)
      ]);

      const heat = L.heatLayer(heatData, {
        radius: 25,
        blur: 15,
        maxZoom: 10,
        max: 1.0,
        gradient: {
          0.2: 'blue',
          0.4: 'lime',
          0.6: 'yellow',
          0.8: 'orange',
          1.0: 'red'
        }
      });

      heat.addTo(mapInstance);
      setHeatmapLayer(heat);
    }

    setShowHeatmap(!showHeatmap);
  };

  // Get heat intensity based on severity
  const getHeatIntensity = (severity) => {
    const intensities = {
      critical: 1.0,
      high: 0.8,
      medium: 0.6,
      low: 0.4,
    };
    return intensities[severity] || 0.5;
  };

  // Toggle clustering
  const toggleClusters = () => {
    setShowClusters(!showClusters);
  };

  // Calculate center based on incidents or default to a central location
  const getCenter = () => {
    if (filteredIncidents.length > 0) {
      const centerLat = filteredIncidents.reduce((sum, i) => sum + i.latitude, 0) / filteredIncidents.length;
      const centerLng = filteredIncidents.reduce((sum, i) => sum + i.longitude, 0) / filteredIncidents.length;
      return [centerLat, centerLng];
    }
    // Default center for Bulawayo, Zimbabwe
    return [-20.1434, 28.5873];
  };

  return (
    <div className="map-wrapper">
      <div className="map-header">
        <h1>Crisis Map</h1>
        <div className="map-controls">
          <button
            onClick={toggleClusters}
            className={`control-btn ${showClusters ? 'active' : ''}`}
            title="Toggle marker clustering"
          >
            📍 Clusters
          </button>
          <button
            onClick={toggleHeatmap}
            className={`control-btn ${showHeatmap ? 'active' : ''}`}
            title="Toggle heatmap overlay"
          >
            🔥 Heatmap
          </button>
          <div className="time-filter">
            <label htmlFor="time-slider">From:</label>
            <input
              id="time-slider"
              type="date"
              value={timeFilter}
              onChange={(e) => setTimeFilter(e.target.value)}
              className="time-input"
            />
            {timeFilter && (
              <button
                onClick={() => setTimeFilter('')}
                className="clear-filter"
                title="Clear time filter"
              >
                ✕
              </button>
            )}
          </div>
        </div>
        <div className="map-status">
          <span className="incident-count">{filteredIncidents.length} incidents {timeFilter && `(filtered)`}</span>
          <span className="last-update">Last updated: {lastUpdate.toLocaleTimeString()}</span>
        </div>
        {showLocationSelector && (
          <div className="coordinate-display">
            {currentCoords ? (
              <div className="current-coords">
                <strong>Selected Coordinates:</strong><br />
                Lat: {currentCoords.lat.toFixed(6)}, Lng: {currentCoords.lng.toFixed(6)}
              </div>
            ) : (
              <div className="coord-instruction">
                Click on the map to select coordinates for incident reporting
              </div>
            )}
          </div>
        )}
      </div>

      <MapContainer
        center={getCenter()}
        zoom={11}
        className="map-container"
        whenReady={(map) => setMapInstance(map.target)}
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />

        {showLocationSelector && (
          <LocationMarker onLocationSelect={handleLocationSelect} />
        )}

        {filteredIncidents.map((incident) => {
          // Create custom icon based on severity
          const customIcon = new L.Icon({
            iconUrl: `data:image/svg+xml;base64,${btoa(`
              <svg width="25" height="41" viewBox="0 0 25 41" xmlns="http://www.w3.org/2000/svg">
                <path d="M12.5 0C5.596 0 0 5.596 0 12.5c0 12.5 12.5 28.5 12.5 28.5s12.5-16 12.5-28.5C25 5.596 19.404 0 12.5 0z" fill="${getMarkerColor(incident.severity)}"/>
                <circle cx="12.5" cy="12.5" r="5" fill="white"/>
              </svg>
            `)}`,
            iconSize: [25, 41],
            iconAnchor: [12, 41],
            popupAnchor: [1, -34],
          });

          return (
            <Marker
              key={incident.id}
              position={[incident.latitude, incident.longitude]}
              icon={customIcon}
            >
              <Popup>
                <div className="popup-content">
                  <h3>{incident.title}</h3>
                  <p><strong>Location:</strong> {incident.location_name}</p>
                  <p><strong>Coordinates:</strong></p>
                  <div className="coordinates">
                    Lat: {incident.latitude.toFixed(6)}<br />
                    Lng: {incident.longitude.toFixed(6)}
                  </div>
                  <p><strong>Category:</strong> {incident.category}</p>
                  <p><strong>Severity:</strong> <span style={{color: getMarkerColor(incident.severity)}}>{incident.severity}</span></p>
                  <p><strong>Status:</strong> {incident.status}</p>
                  <p><strong>Reported By:</strong> {incident.reported_by}</p>
                  {incident.reporter_type && incident.reporter_type !== 'individual' && (
                    <p><strong>Reporter Type:</strong> {incident.reporter_type}</p>
                  )}
                  {incident.reporter_organization && (
                    <p><strong>Organization:</strong> {incident.reporter_organization}</p>
                  )}
                  {incident.reporter_contact && (
                    <p><strong>Contact:</strong> {incident.reporter_contact}</p>
                  )}
                  {incident.reporter_email && (
                    <p><strong>Email:</strong> {incident.reporter_email}</p>
                  )}
                  {incident.affected_people > 0 && (
                    <p><strong>Affected People:</strong> {incident.affected_people}</p>
                  )}
                  {incident.photo_url && (
                    <div className="incident-photo">
                      <img src={`http://localhost:5000${incident.photo_url}`} alt="Incident" style={{maxWidth: '200px', maxHeight: '150px'}} />
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}

export default Map;
