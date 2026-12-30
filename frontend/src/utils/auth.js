const EOC_TOKEN_STORAGE_KEY = 'crisis_eoc_token';
const ROLE_STORAGE_KEY = 'crisis_role';

export function getEocToken() {
  try {
    return sessionStorage.getItem(EOC_TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setEocToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(EOC_TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(EOC_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearEocSession() {
  try {
    sessionStorage.removeItem(EOC_TOKEN_STORAGE_KEY);
    localStorage.setItem(ROLE_STORAGE_KEY, 'public');
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function getAuthHeaders(role = 'public') {
  const token = getEocToken();
  if (role === 'eoc' && token) {
    return {
      Authorization: `Bearer ${token}`,
      'x-role': 'eoc',
    };
  }
  return {
    'x-role': 'public',
  };
}

export async function loginEoc(passcode) {
  const response = await fetch('/api/auth/eoc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode }),
  });

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    // Non-JSON response
  }

  if (!response.ok || !payload.token) {
    throw new Error(payload.error || `EOC authentication failed (HTTP ${response.status})`);
  }

  setEocToken(payload.token);
  try {
    localStorage.setItem(ROLE_STORAGE_KEY, 'eoc');
  } catch {
    // Ignore storage errors
  }

  return payload;
}

export async function verifyEocSession() {
  const token = getEocToken();
  if (!token) {
    return { authenticated: false, role: 'public' };
  }

  try {
    const response = await fetch('/api/auth/session', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      clearEocSession();
      return { authenticated: false, role: 'public' };
    }
    const data = await response.json();
    if (data && data.authenticated && data.role === 'eoc') {
      return { authenticated: true, role: 'eoc' };
    }
    clearEocSession();
    return { authenticated: false, role: 'public' };
  } catch {
    return { authenticated: false, role: 'public' };
  }
}
