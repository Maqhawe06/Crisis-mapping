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

const ALLOWED_REPORTER_TYPES = [
  'individual',
  'organization',
  'emergency',
  'government',
  'media',
  'other',
];

const MAX_CSV_ROWS = 2000;
const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB

const INCIDENT_FIELDS = [
  { key: 'title', label: 'Title', required: true },
  { key: 'category', label: 'Category', required: true },
  { key: 'severity', label: 'Severity', required: true },
  { key: 'latitude', label: 'Latitude', required: true },
  { key: 'longitude', label: 'Longitude', required: true },
  { key: 'location_name', label: 'Location Name', required: true },
  { key: 'reported_by', label: 'Reported By', required: true },
  { key: 'description', label: 'Description', required: false },
  { key: 'status', label: 'Status', required: false },
  { key: 'reporter_type', label: 'Reporter Type', required: false },
  { key: 'reporter_organization', label: 'Reporter Organization', required: false },
  { key: 'reporter_contact', label: 'Reporter Contact', required: false },
  { key: 'reporter_email', label: 'Reporter Email', required: false },
  { key: 'affected_people', label: 'Affected People', required: false },
  { key: 'affected_women', label: 'Affected Women', required: false },
  { key: 'affected_children', label: 'Affected Children', required: false },
  { key: 'affected_elderly', label: 'Affected Elderly', required: false },
  { key: 'affected_disabilities', label: 'Affected PWD', required: false },
  { key: 'estimated_damage', label: 'Estimated Damage', required: false },
];

const KNOWN_FIELD_SET = new Set(INCIDENT_FIELDS.map((f) => f.key));

const HEADER_ALIASES = {
  title: ['title', 'incident title', 'event', 'event name', 'headline', 'incident', 'name', 'summary'],
  description: ['description', 'details', 'notes', 'narrative', 'comments', 'incident description'],
  category: ['category', 'sector', 'sector / category', 'sector category', 'type', 'incident type', 'crisis type', 'hazard'],
  severity: ['severity', 'priority', 'urgency', 'level', 'impact'],
  status: ['status', 'state', 'incident status'],
  latitude: ['latitude', 'lat', 'y', 'geo lat', 'gps lat', 'gps latitude'],
  longitude: ['longitude', 'lon', 'lng', 'long', 'x', 'geo lon', 'geo lng', 'gps lon', 'gps longitude'],
  location_name: ['location_name', 'location', 'location name', 'place', 'address', 'area', 'district', 'city', 'town', 'admin'],
  reported_by: ['reported_by', 'reported by', 'reporter', 'reporting agency', 'author', 'submitted by', 'source name'],
  reporter_type: ['reporter_type', 'reporter type', 'source type'],
  reporter_organization: ['reporter_organization', 'organization', 'organisation', 'agency', 'org', 'partner'],
  reporter_contact: ['reporter_contact', 'contact', 'phone', 'telephone', 'mobile', 'phone number'],
  reporter_email: ['reporter_email', 'email', 'e-mail', 'email address'],
  affected_people: ['affected_people', 'affected', 'total affected', 'people affected', 'affected population', 'casualties'],
  affected_women: ['affected_women', 'women affected', 'women', 'female affected'],
  affected_children: ['affected_children', 'children affected', 'children'],
  affected_elderly: ['affected_elderly', 'elderly affected', 'elderly'],
  affected_disabilities: ['affected_disabilities', 'pwd affected', 'disabilities', 'pwd', 'persons with disabilities'],
  estimated_damage: ['estimated_damage', 'estimated damage', 'damage'],
};

const HXL_TAG_MAP = {
  '#event+name': 'title',
  '#event': 'title',
  '#description': 'description',
  '#sector': 'category',
  '#crisis+type': 'category',
  '#severity': 'severity',
  '#impact+severity': 'severity',
  '#status': 'status',
  '#geo+lat': 'latitude',
  '#geo+lon': 'longitude',
  '#geo+lng': 'longitude',
  '#loc+name': 'location_name',
  '#loc': 'location_name',
  '#org+name': 'reported_by',
  '#contact+name': 'reported_by',
  '#org+type': 'reporter_type',
  '#contact+phone': 'reporter_contact',
  '#contact+email': 'reporter_email',
  '#affected': 'affected_people',
  '#affected+f': 'affected_women',
  '#affected+children': 'affected_children',
  '#affected+elderly': 'affected_elderly',
  '#affected+pwd': 'affected_disabilities',
};

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * RFC 4180 CSV parser supporting UTF-8 BOM, CRLF/LF/CR, quoted fields,
 * escaped double quotes (""), and embedded newlines.
 * Returns array of { lineNumber, values } for non-empty rows.
 */
function parseCsvText(text) {
  const cleaned = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;
  let lineNumber = 1;
  let rowStartLine = 1;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === '\n') lineNumber += 1;
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && cleaned[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== '')) {
        rows.push({ lineNumber: rowStartLine, values: currentRow });
      }
      currentRow = [];
      currentField = '';
      lineNumber += 1;
      rowStartLine = lineNumber;
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== '')) {
    rows.push({ lineNumber: rowStartLine, values: currentRow });
  }

  return rows;
}

function isHxlTagRow(values) {
  const nonEmpty = values.map((v) => String(v || '').trim()).filter(Boolean);
  if (nonEmpty.length === 0) return false;
  const hxlCount = nonEmpty.filter((v) => /^#[a-zA-Z][a-zA-Z0-9_]*(\+[a-zA-Z0-9_]+)*$/.test(v)).length;
  return hxlCount >= Math.max(1, Math.ceil(nonEmpty.length * 0.5));
}

function parseCsvDataset(bufferOrText) {
  const text = Buffer.isBuffer(bufferOrText)
    ? bufferOrText.toString('utf8')
    : String(bufferOrText || '');
  const parsedRows = parseCsvText(text);

  if (parsedRows.length === 0) {
    return { headers: [], hxlTags: [], hxlRowDetected: false, records: [] };
  }

  const rawHeaders = parsedRows[0].values.map((h, idx) => {
    const trimmed = String(h || '').trim();
    return trimmed || `Column_${idx + 1}`;
  });

  // Ensure duplicate header names are disambiguated deterministically
  const seen = new Map();
  const headers = rawHeaders.map((h) => {
    const count = seen.get(h) || 0;
    seen.set(h, count + 1);
    return count === 0 ? h : `${h} (${count + 1})`;
  });

  let dataStartIndex = 1;
  let hxlTags = [];
  let hxlRowDetected = false;

  if (parsedRows.length > 1 && isHxlTagRow(parsedRows[1].values)) {
    hxlRowDetected = true;
    hxlTags = headers.map((_, idx) => String(parsedRows[1].values[idx] || '').trim().toLowerCase());
    dataStartIndex = 2;
  }

  const records = parsedRows.slice(dataStartIndex).map((row) => {
    const obj = {};
    headers.forEach((header, idx) => {
      obj[header] = row.values[idx] !== undefined ? String(row.values[idx]).trim() : '';
    });
    return {
      rowNumber: row.lineNumber,
      raw: obj,
    };
  });

  return { headers, hxlTags, hxlRowDetected, records };
}

function suggestColumnMapping(headers, hxlTags = []) {
  const mapping = {};
  const usedHeaders = new Set();

  // Pass 1: Match via HXL tags (either from HXL tag row or directly in header name)
  headers.forEach((header, idx) => {
    const hxlCandidate = (hxlTags[idx] || '').trim().toLowerCase();
    const headerAsHxl = header.trim().toLowerCase();
    const tag = hxlCandidate.startsWith('#') ? hxlCandidate : (headerAsHxl.startsWith('#') ? headerAsHxl : '');
    if (!tag) return;

    const field = HXL_TAG_MAP[tag] || HXL_TAG_MAP[tag.split('+')[0]];
    if (field && !mapping[field] && !usedHeaders.has(header)) {
      mapping[field] = header;
      usedHeaders.add(header);
    }
  });

  // Pass 2: Exact alias match against normalized header names
  for (const field of INCIDENT_FIELDS) {
    if (mapping[field.key]) continue;
    const aliases = HEADER_ALIASES[field.key] || [field.key];
    for (const header of headers) {
      if (usedHeaders.has(header)) continue;
      const norm = normalizeHeader(header);
      if (aliases.includes(norm) || norm === field.key) {
        mapping[field.key] = header;
        usedHeaders.add(header);
        break;
      }
    }
  }

  return mapping;
}

function normalizeColumnMapping(rawMapping, headers) {
  if (!rawMapping || typeof rawMapping !== 'object' || Array.isArray(rawMapping)) {
    return {};
  }

  const headerSet = new Set(headers);
  const normalized = {};

  Object.entries(rawMapping).forEach(([key, value]) => {
    const k = String(key || '').trim();
    const v = String(value || '').trim();
    if (!k || !v) return;

    if (KNOWN_FIELD_SET.has(k) && headerSet.has(v)) {
      // Canonical: { incidentField: csvHeader }
      normalized[k] = v;
    } else if (headerSet.has(k) && KNOWN_FIELD_SET.has(v)) {
      // Alternate: { csvHeader: incidentField }
      normalized[v] = k;
    }
  });

  return normalized;
}

function parseNonNegativeInt(rawValue, fieldName, errors) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return 0;
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 0 || !Number.isInteger(num)) {
    errors.push({ field: fieldName, message: `${fieldName} must be a non-negative integer` });
    return 0;
  }
  return num;
}

function validateMappedRow(rawRow, mapping, rowNumber) {
  const getVal = (field) => {
    const header = mapping[field];
    if (!header) return '';
    return rawRow[header] !== undefined && rawRow[header] !== null ? String(rawRow[header]).trim() : '';
  };

  const errors = [];

  const title = getVal('title');
  if (!title) {
    errors.push({ field: 'title', message: 'Title is required' });
  }

  const categoryRaw = getVal('category').toLowerCase();
  if (!categoryRaw || !ALLOWED_CATEGORIES.includes(categoryRaw)) {
    errors.push({
      field: 'category',
      message: `Category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`,
    });
  }

  const severityRaw = getVal('severity').toLowerCase();
  if (!severityRaw || !ALLOWED_SEVERITIES.includes(severityRaw)) {
    errors.push({
      field: 'severity',
      message: `Severity must be one of: ${ALLOWED_SEVERITIES.join(', ')}`,
    });
  }

  const latStr = getVal('latitude');
  const latitude = latStr === '' ? NaN : Number(latStr);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    errors.push({
      field: 'latitude',
      message: 'Latitude must be a number between -90 and 90',
    });
  }

  const lngStr = getVal('longitude');
  const longitude = lngStr === '' ? NaN : Number(lngStr);
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    errors.push({
      field: 'longitude',
      message: 'Longitude must be a number between -180 and 180',
    });
  }

  const location_name = getVal('location_name');
  if (!location_name) {
    errors.push({ field: 'location_name', message: 'Location name is required' });
  }

  const reported_by = getVal('reported_by');
  if (!reported_by) {
    errors.push({ field: 'reported_by', message: 'Reported by is required' });
  }

  const statusRaw = getVal('status').toLowerCase();
  let status = 'reported';
  if (statusRaw) {
    if (!ALLOWED_STATUSES.includes(statusRaw)) {
      errors.push({
        field: 'status',
        message: `Status must be one of: ${ALLOWED_STATUSES.join(', ')}`,
      });
    } else {
      status = statusRaw;
    }
  }

  const reporterTypeRaw = getVal('reporter_type').toLowerCase();
  let reporter_type = 'individual';
  if (reporterTypeRaw) {
    if (!ALLOWED_REPORTER_TYPES.includes(reporterTypeRaw)) {
      errors.push({
        field: 'reporter_type',
        message: `Reporter type must be one of: ${ALLOWED_REPORTER_TYPES.join(', ')}`,
      });
    } else {
      reporter_type = reporterTypeRaw;
    }
  }

  const reporter_contact = getVal('reporter_contact') || null;
  if (reporter_contact && reporter_contact.length > 20) {
    errors.push({
      field: 'reporter_contact',
      message: 'Reporter contact must be at most 20 characters',
    });
  }

  const reporter_email = getVal('reporter_email') || null;
  if (reporter_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reporter_email)) {
    errors.push({
      field: 'reporter_email',
      message: 'Reporter email must be a valid email address',
    });
  }

  const affected_people = parseNonNegativeInt(getVal('affected_people'), 'affected_people', errors);
  const affected_women = parseNonNegativeInt(getVal('affected_women'), 'affected_women', errors);
  const affected_children = parseNonNegativeInt(getVal('affected_children'), 'affected_children', errors);
  const affected_elderly = parseNonNegativeInt(getVal('affected_elderly'), 'affected_elderly', errors);
  const affected_disabilities = parseNonNegativeInt(getVal('affected_disabilities'), 'affected_disabilities', errors);

  const incident = {
    title,
    description: getVal('description') || null,
    category: categoryRaw,
    severity: severityRaw,
    status,
    latitude: Number.isFinite(latitude) ? latitude : null,
    longitude: Number.isFinite(longitude) ? longitude : null,
    location_name,
    reported_by,
    reporter_type,
    reporter_organization: getVal('reporter_organization') || null,
    reporter_contact,
    reporter_email,
    affected_people,
    affected_women,
    affected_children,
    affected_elderly,
    affected_disabilities,
    estimated_damage: getVal('estimated_damage') || null,
    source_channel: 'csv_import',
  };

  return {
    row: rowNumber,
    valid: errors.length === 0,
    incident,
    errors,
  };
}

module.exports = {
  ALLOWED_CATEGORIES,
  ALLOWED_SEVERITIES,
  ALLOWED_STATUSES,
  ALLOWED_REPORTER_TYPES,
  MAX_CSV_ROWS,
  MAX_CSV_BYTES,
  INCIDENT_FIELDS,
  parseCsvDataset,
  suggestColumnMapping,
  normalizeColumnMapping,
  validateMappedRow,
};
