import React from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMapEvents } from 'react-leaflet';
import L from 'leaflet';

// Fix for leaflet default marker icons when bundled by webpack
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: require('leaflet/dist/images/marker-icon-2x.png'),
  iconUrl: require('leaflet/dist/images/marker-icon.png'),
  shadowUrl: require('leaflet/dist/images/marker-shadow.png'),
});

export const DEFAULT_PICKER_CENTER = [-20.1434, 28.5873];

const getValidCoordinates = (latitude, longitude) => {
  if (
    latitude === '' ||
    latitude === null ||
    latitude === undefined ||
    longitude === '' ||
    longitude === null ||
    longitude === undefined
  ) {
    return null;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  if (
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return [lat, lng];
};

function LocationMarker({ position, onLocationSelect }) {
  useMapEvents({
    click(e) {
      if (onLocationSelect) {
        onLocationSelect(e.latlng);
      }
    },
  });

  if (!position) {
    return null;
  }

  return (
    <Marker position={position}>
      <Popup>
        <div className="coordinate-popup">
          <strong>Selected Location:</strong>
          <br />
          Latitude: {position[0].toFixed(6)}
          <br />
          Longitude: {position[1].toFixed(6)}
        </div>
      </Popup>
    </Marker>
  );
}

function LocationPickerMap({ latitude, longitude, onLocationSelect }) {
  const selectedPosition = getValidCoordinates(latitude, longitude);
  const center = selectedPosition || DEFAULT_PICKER_CENTER;

  return (
    <MapContainer center={center} zoom={12} className="location-picker-map">
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution="&copy; OpenStreetMap contributors"
      />
      <LocationMarker position={selectedPosition} onLocationSelect={onLocationSelect} />
    </MapContainer>
  );
}

export default LocationPickerMap;
