const ALLOWED_CATEGORIES = [
  'flood',
  'earthquake',
  'fire',
  'conflict',
  'displacement',
  'disease',
  'infrastructure',
  'other',
];

const ALLOWED_SEVERITIES = ['low', 'medium', 'high', 'critical'];

const ALLOWED_STATUSES = ['reported', 'verified', 'responding', 'resolved'];

const ACTIVE_STATUSES = ['reported', 'verified', 'responding'];

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/;

function parseDateFilter(rawValue, fieldName) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return { value: null, isDateOnly: false, timestampMs: null };
  }

  const trimmed = String(rawValue).trim();
  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);

  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      return { error: `Invalid ${fieldName} value: "${trimmed}". Expected a valid YYYY-MM-DD date.` };
    }
    return { value: trimmed, isDateOnly: true, timestampMs: parsed.getTime() };
  }

  if (ISO_DATETIME_REGEX.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return { error: `Invalid ${fieldName} value: "${trimmed}". Expected a valid ISO date or datetime.` };
    }
    return { value: trimmed, isDateOnly: false, timestampMs: parsed.getTime() };
  }

  return { error: `Invalid ${fieldName} value: "${trimmed}". Expected YYYY-MM-DD or ISO-8601 datetime.` };
}

/**
 * Builds validated, parameterized ($1..$n) SQL WHERE clauses for the incidents table.
 * Compatible with both PostgreSQL (with enum columns) and SQLite (via normalizeSqlAndParams).
 */
function buildIncidentFilterQuery(query = {}, options = {}) {
  const startIndex = Number.isInteger(options.startIndex) && options.startIndex >= 1 ? options.startIndex : 1;
  const clauses = [];
  const params = [];
  const normalizedFilters = {};

  const addParam = (val) => {
    params.push(val);
    return `$${startIndex + params.length - 1}`;
  };

  if (query.category !== undefined && String(query.category).trim() !== '') {
    const category = String(query.category).trim().toLowerCase();
    if (!ALLOWED_CATEGORIES.includes(category)) {
      return {
        error: `Invalid category "${query.category}". Allowed values: ${ALLOWED_CATEGORIES.join(', ')}.`,
      };
    }
    clauses.push(`category = ${addParam(category)}`);
    normalizedFilters.category = category;
  }

  if (query.severity !== undefined && String(query.severity).trim() !== '') {
    const severity = String(query.severity).trim().toLowerCase();
    if (!ALLOWED_SEVERITIES.includes(severity)) {
      return {
        error: `Invalid severity "${query.severity}". Allowed values: ${ALLOWED_SEVERITIES.join(', ')}.`,
      };
    }
    clauses.push(`severity = ${addParam(severity)}`);
    normalizedFilters.severity = severity;
  }

  if (query.status !== undefined && String(query.status).trim() !== '') {
    const status = String(query.status).trim().toLowerCase();
    if (status === 'active') {
      const placeholders = ACTIVE_STATUSES.map((s) => addParam(s));
      clauses.push(`status IN (${placeholders.join(', ')})`);
      normalizedFilters.status = 'active';
    } else if (ALLOWED_STATUSES.includes(status)) {
      clauses.push(`status = ${addParam(status)}`);
      normalizedFilters.status = status;
    } else {
      return {
        error: `Invalid status "${query.status}". Allowed values: active, ${ALLOWED_STATUSES.join(', ')}.`,
      };
    }
  }

  if (query.region !== undefined && String(query.region).trim() !== '') {
    const region = String(query.region).trim();
    clauses.push(`location_name = ${addParam(region)}`);
    normalizedFilters.region = region;
  }

  const parsedStart = parseDateFilter(query.start_date, 'start_date');
  if (parsedStart.error) {
    return { error: parsedStart.error };
  }

  const parsedEnd = parseDateFilter(query.end_date, 'end_date');
  if (parsedEnd.error) {
    return { error: parsedEnd.error };
  }

  if (
    parsedStart.timestampMs !== null &&
    parsedEnd.timestampMs !== null &&
    parsedStart.timestampMs > parsedEnd.timestampMs
  ) {
    return { error: 'Invalid date range: start_date cannot be after end_date.' };
  }

  if (parsedStart.value) {
    const placeholder = addParam(parsedStart.value);
    if (parsedStart.isDateOnly) {
      clauses.push(`DATE(created_at) >= ${placeholder}`);
    } else {
      clauses.push(`created_at >= ${placeholder}`);
    }
    normalizedFilters.start_date = parsedStart.value;
  }

  if (parsedEnd.value) {
    const placeholder = addParam(parsedEnd.value);
    if (parsedEnd.isDateOnly) {
      clauses.push(`DATE(created_at) <= ${placeholder}`);
    } else {
      clauses.push(`created_at <= ${placeholder}`);
    }
    normalizedFilters.end_date = parsedEnd.value;
  }

  const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  return {
    whereClause,
    clauses,
    params,
    normalizedFilters,
    error: null,
  };
}

/**
 * Validates optional trend window parameter (`days`) for /api/dashboard/trends.
 * Returns { limit: number | null, error: string | null }.
 */
function parseTrendWindow(query = {}, hasDateBounds = false) {
  const raw = query.days;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    // Preserve backward-compatible LIMIT 30 when unfiltered; allow full range when explicit date bounds are set
    return { limit: hasDateBounds ? null : 30, error: null };
  }

  const trimmed = String(raw).trim().toLowerCase();
  if (trimmed === 'all') {
    return { limit: null, error: null };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      limit: null,
      error: `Invalid days parameter "${raw}". Expected a positive integer (1-3650) or "all".`,
    };
  }

  const parsed = parseInt(trimmed, 10);
  if (parsed < 1 || parsed > 3650) {
    return {
      limit: null,
      error: `Invalid days parameter "${raw}". Expected a positive integer between 1 and 3650, or "all".`,
    };
  }

  return { limit: parsed, error: null };
}

module.exports = {
  ALLOWED_CATEGORIES,
  ALLOWED_SEVERITIES,
  ALLOWED_STATUSES,
  ACTIVE_STATUSES,
  parseDateFilter,
  buildIncidentFilterQuery,
  parseTrendWindow,
};
