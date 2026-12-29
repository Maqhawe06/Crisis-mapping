export const FILTER_PARAM_KEYS = ['severity', 'category', 'status', 'q', 'from', 'to'];

export const SEVERITY_OPTIONS = ['critical', 'high', 'medium', 'low'];

export const CATEGORY_OPTIONS = [
  'flood',
  'earthquake',
  'fire',
  'conflict',
  'displacement',
  'disease',
  'infrastructure',
  'other',
];

export const STATUS_OPTIONS = ['reported', 'verified', 'responding', 'resolved'];

export const DEFAULT_INCIDENT_FILTERS = Object.freeze({
  severity: '',
  category: '',
  status: '',
  q: '',
  from: '',
  to: '',
});

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function normalizeOption(value, allowedValues) {
  if (!value || value === 'all') return '';
  const normalized = String(value).trim().toLowerCase();
  return allowedValues.includes(normalized) ? normalized : '';
}

function normalizeDateParam(value) {
  if (!value) return '';
  const trimmed = String(value).trim();
  return DATE_PATTERN.test(trimmed) ? trimmed : '';
}

export function parseLocalDateBoundary(dateStr, boundary = 'start') {
  const match = DATE_PATTERN.exec(String(dateStr || '').trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);

  const date =
    boundary === 'end'
      ? new Date(year, month, day, 23, 59, 59, 999)
      : new Date(year, month, day, 0, 0, 0, 0);

  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
}

export function parseFiltersFromSearchParams(searchParams) {
  const params =
    searchParams instanceof URLSearchParams
      ? searchParams
      : new URLSearchParams(searchParams || '');

  return {
    severity: normalizeOption(params.get('severity'), SEVERITY_OPTIONS),
    category: normalizeOption(params.get('category'), CATEGORY_OPTIONS),
    status: normalizeOption(params.get('status'), STATUS_OPTIONS),
    q: params.get('q') || '',
    from: normalizeDateParam(params.get('from')),
    to: normalizeDateParam(params.get('to')),
  };
}

export function buildFilterSearchParams(filters, existingParams) {
  const next = new URLSearchParams(existingParams || '');

  const normalized = {
    severity: normalizeOption(filters?.severity, SEVERITY_OPTIONS),
    category: normalizeOption(filters?.category, CATEGORY_OPTIONS),
    status: normalizeOption(filters?.status, STATUS_OPTIONS),
    q: typeof filters?.q === 'string' ? filters.q : '',
    from: normalizeDateParam(filters?.from),
    to: normalizeDateParam(filters?.to),
  };

  FILTER_PARAM_KEYS.forEach((key) => {
    const val = normalized[key];
    if (val) {
      next.set(key, val);
    } else {
      next.delete(key);
    }
  });

  return next;
}

export function getFilterSearchString(search) {
  const parsed = parseFiltersFromSearchParams(search);
  const cleanParams = buildFilterSearchParams(parsed);
  const qs = cleanParams.toString();
  return qs ? `?${qs}` : '';
}

export function hasActiveIncidentFilters(filters) {
  if (!filters) return false;
  return Boolean(
    filters.severity ||
      filters.category ||
      filters.status ||
      (filters.q && filters.q.trim()) ||
      filters.from ||
      filters.to
  );
}

export function filterIncidents(incidents, filters) {
  if (!Array.isArray(incidents)) return [];
  if (!filters) return incidents;

  const searchLower = (filters.q || '').trim().toLowerCase();
  const fromDate = filters.from ? parseLocalDateBoundary(filters.from, 'start') : null;
  const toDate = filters.to ? parseLocalDateBoundary(filters.to, 'end') : null;

  return incidents.filter((incident) => {
    if (filters.severity && incident.severity !== filters.severity) {
      return false;
    }
    if (filters.category && incident.category !== filters.category) {
      return false;
    }
    if (filters.status && incident.status !== filters.status) {
      return false;
    }
    if (searchLower) {
      const title = (incident.title || '').toLowerCase();
      const location = (incident.location_name || '').toLowerCase();
      if (!title.includes(searchLower) && !location.includes(searchLower)) {
        return false;
      }
    }
    if (fromDate || toDate) {
      const createdAt = incident.created_at ? new Date(incident.created_at) : null;
      if (!createdAt || Number.isNaN(createdAt.getTime())) {
        return false;
      }
      if (fromDate && createdAt < fromDate) {
        return false;
      }
      if (toDate && createdAt > toDate) {
        return false;
      }
    }
    return true;
  });
}
