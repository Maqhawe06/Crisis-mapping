import {
  getEocToken,
  setEocToken,
  clearEocSession,
  getAuthHeaders,
  loginEoc,
  verifyEocSession,
} from './auth';

describe('frontend EOC auth utilities', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  test('defaults to public headers when unauthenticated even if role is eoc', () => {
    expect(getEocToken()).toBeNull();
    expect(getAuthHeaders()).toEqual({ 'x-role': 'public' });
    expect(getAuthHeaders('eoc')).toEqual({ 'x-role': 'public' });
  });

  test('sends Authorization bearer header only when role is eoc and token exists', () => {
    setEocToken('signed.token');
    expect(getAuthHeaders('eoc')).toEqual({
      Authorization: 'Bearer signed.token',
      'x-role': 'eoc',
    });
    expect(getAuthHeaders('public')).toEqual({ 'x-role': 'public' });
  });

  test('loginEoc exchanges passcode for token and stores session', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: true, role: 'eoc', token: 'abc.sig' }),
    });

    const result = await loginEoc('secret-code');
    expect(result.token).toBe('abc.sig');
    expect(getEocToken()).toBe('abc.sig');
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/eoc', expect.objectContaining({
      method: 'POST',
    }));
  });

  test('loginEoc throws server error on invalid passcode', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Invalid EOC access code' }),
    });

    await expect(loginEoc('bad-code')).rejects.toThrow('Invalid EOC access code');
    expect(getEocToken()).toBeNull();
  });

  test('verifyEocSession returns public when no token is stored', async () => {
    const session = await verifyEocSession();
    expect(session).toEqual({ authenticated: false, role: 'public' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('verifyEocSession clears invalid token and falls back to public', async () => {
    setEocToken('expired.token');
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ authenticated: false, role: 'public' }),
    });

    const session = await verifyEocSession();
    expect(session).toEqual({ authenticated: false, role: 'public' });
    expect(getEocToken()).toBeNull();
  });

  test('clearEocSession removes token and sets role to public', () => {
    setEocToken('signed.token');
    clearEocSession();
    expect(getEocToken()).toBeNull();
    expect(localStorage.getItem('crisis_role')).toBe('public');
  });
});
