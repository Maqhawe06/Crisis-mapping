// Geocoding utilities for reverse geocoding (coordinates to place names)

export const reverseGeocode = async (latitude, longitude) => {
  try {
    // Using Nominatim API (OpenStreetMap) for reverse geocoding
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`
    );

    if (!response.ok) {
      throw new Error('Geocoding request failed');
    }

    const data = await response.json();

    if (data && data.display_name) {
      return {
        display_name: data.display_name,
        address: data.address || {},
        full_address: data.display_name,
        // Extract useful address components
        city: data.address?.city || data.address?.town || data.address?.village || '',
        state: data.address?.state || data.address?.province || '',
        country: data.address?.country || '',
        postcode: data.address?.postcode || '',
      };
    }

    return null;
  } catch (error) {
    console.error('Reverse geocoding error:', error);
    return null;
  }
};

export const formatAddress = (geocodeResult) => {
  if (!geocodeResult) return '';

  const { city, state, country } = geocodeResult;
  const parts = [city, state, country].filter(Boolean);

  return parts.length > 0 ? parts.join(', ') : geocodeResult.display_name || '';
};

// Forward geocoding (place name to coordinates) - for future use
export const forwardGeocode = async (query) => {
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`
    );

    if (!response.ok) {
      throw new Error('Forward geocoding request failed');
    }

    const data = await response.json();

    if (data && data.length > 0) {
      const result = data[0];
      return {
        latitude: parseFloat(result.lat),
        longitude: parseFloat(result.lon),
        display_name: result.display_name,
        importance: result.importance,
      };
    }

    return null;
  } catch (error) {
    console.error('Forward geocoding error:', error);
    return null;
  }
};
