const crypto = require('crypto');

const SENSITIVE_CATEGORIES = ['conflict', 'displacement', 'disease'];
const DEFAULT_TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getConfiguredAccessCode() {
  const code = process.env.EOC_ACCESS_CODE;
  return typeof code === 'string' && code.trim().length > 0 ? code.trim() : null;
}

function getSigningSecret() {
  const configured = process.env.EOC_AUTH_SECRET || process.env.EOC_ACCESS_CODE;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

function timingSafeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyEocAccessCode(passcode) {
  const expected = getConfiguredAccessCode();
  if (!expected || typeof passcode !== 'string') {
    return false;
  }
  return timingSafeCompare(passcode.trim(), expected);
}

function signPayload(payloadB64) {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
}

function createEocToken(ttlMs = DEFAULT_TOKEN_TTL_MS) {
  const now = Date.now();
  const payload = {
    role: 'eoc',
    iat: now,
    exp: now + ttlMs,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(payloadB64);
  return {
    token: `${payloadB64}.${signature}`,
    expires_at: new Date(payload.exp).toISOString(),
  };
}

function verifyEocToken(token) {
  if (typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) {
    return null;
  }
  const expectedSig = signPayload(payloadB64);
  if (!timingSafeCompare(providedSig, expectedSig)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload || payload.role !== 'eoc') {
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(req) {
  const authHeader = req && req.headers ? req.headers.authorization : null;
  if (typeof authHeader !== 'string') {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function isAuthenticatedEoc(req) {
  const token = extractBearerToken(req);
  if (!token) {
    return false;
  }
  return verifyEocToken(token) !== null;
}

/**
 * Fail-closed "Do No Harm" view check.
 * Unauthenticated requests always evaluate as public view (true), ignoring
 * client-supplied x-role headers and role query parameters for elevation.
 * Authenticated EOC sessions default to unredacted EOC view (false), while
 * still allowing explicit downgrade to public preview via x-role/role=public.
 */
function isPublicView(req) {
  if (!isAuthenticatedEoc(req)) {
    return true;
  }
  const requestedRole = String(
    (req && req.headers && req.headers['x-role']) ||
      (req && req.query && req.query.role) ||
      'eoc'
  ).toLowerCase();
  return requestedRole === 'public';
}

function isSensitiveCategory(category) {
  return SENSITIVE_CATEGORIES.includes(category);
}

function sanitizeCoordinate(value, shouldRound) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return shouldRound ? Number((Math.round(num * 200) / 200).toFixed(4)) : num;
}

function formatCoordinate(value) {
  const num = sanitizeCoordinate(value, false);
  return num === null ? 'N/A' : num.toFixed(4);
}

function redactForPublic(incident) {
  const sensitive = isSensitiveCategory(incident.category);
  const isOfficialReporter =
    incident.reporter_type === 'emergency' || incident.reporter_type === 'government';

  return {
    ...incident,
    reported_by: isOfficialReporter
      ? incident.reporter_organization || 'Official Agency'
      : 'Redacted (Do No Harm)',
    reporter_contact: null,
    reporter_email: null,
    latitude: sanitizeCoordinate(incident.latitude, sensitive),
    longitude: sanitizeCoordinate(incident.longitude, sensitive),
    privacy_redacted: true,
  };
}

function redactHeatmapRows(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const sensitive = isSensitiveCategory(row.category);
    const latitude = sanitizeCoordinate(row.latitude, sensitive);
    const longitude = sanitizeCoordinate(row.longitude, sensitive);
    if (latitude === null || longitude === null) {
      continue;
    }
    const key = `${latitude}|${longitude}|${row.severity}|${row.category}`;
    const count = Number(row.count) || 0;
    if (grouped.has(key)) {
      grouped.get(key).count += count;
    } else {
      grouped.set(key, {
        latitude,
        longitude,
        severity: row.severity,
        category: row.category,
        count,
      });
    }
  }
  return Array.from(grouped.values());
}

module.exports = {
  SENSITIVE_CATEGORIES,
  getConfiguredAccessCode,
  verifyEocAccessCode,
  createEocToken,
  verifyEocToken,
  extractBearerToken,
  isAuthenticatedEoc,
  isPublicView,
  isSensitiveCategory,
  sanitizeCoordinate,
  formatCoordinate,
  redactForPublic,
  redactHeatmapRows,
};
