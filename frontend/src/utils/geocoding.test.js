import { reverseGeocode, formatAddress } from './geocoding';

describe('reverseGeocode', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('returns parsed address details when Nominatim responds with display_name', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: 'Bulawayo, Bulawayo Province, Zimbabwe',
        address: {
          city: 'Bulawayo',
          state: 'Bulawayo Province',
          country: 'Zimbabwe',
          postcode: '00263',
        },
      }),
    });

    const result = await reverseGeocode(-20.1434, 28.5873);

    expect(global.fetch).toHaveBeenCalledWith(
      'https://nominatim.openstreetmap.org/reverse?format=json&lat=-20.1434&lon=28.5873&zoom=18&addressdetails=1'
    );
    expect(result).toEqual({
      display_name: 'Bulawayo, Bulawayo Province, Zimbabwe',
      address: {
        city: 'Bulawayo',
        state: 'Bulawayo Province',
        country: 'Zimbabwe',
        postcode: '00263',
      },
      full_address: 'Bulawayo, Bulawayo Province, Zimbabwe',
      city: 'Bulawayo',
      state: 'Bulawayo Province',
      country: 'Zimbabwe',
      postcode: '00263',
    });
    expect(formatAddress(result)).toBe('Bulawayo, Bulawayo Province, Zimbabwe');
  });

  test('returns null when Nominatim responds OK without display_name', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ error: 'Unable to geocode' }),
    });

    const result = await reverseGeocode(0, 0);
    expect(result).toBeNull();
  });

  test('throws on non-OK HTTP responses', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
    });

    await expect(reverseGeocode(-20.1434, 28.5873)).rejects.toThrow(
      'Geocoding request failed with status 503'
    );
  });

  test('throws on network errors', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(reverseGeocode(-20.1434, 28.5873)).rejects.toThrow('Failed to fetch');
  });
});
