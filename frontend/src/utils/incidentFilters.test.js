import {
  DEFAULT_INCIDENT_FILTERS,
  parseFiltersFromSearchParams,
  buildFilterSearchParams,
  getFilterSearchString,
  hasActiveIncidentFilters,
  filterIncidents,
} from './incidentFilters';

const SAMPLE_INCIDENTS = [
  {
    id: 1,
    title: 'Flash Flooding Along Khami River',
    location_name: 'Khami, Bulawayo',
    category: 'flood',
    severity: 'critical',
    status: 'responding',
    created_at: '2026-12-20T10:30:00',
  },
  {
    id: 2,
    title: 'Water Main Burst',
    location_name: 'Cowdray Park, Bulawayo',
    category: 'infrastructure',
    severity: 'high',
    status: 'reported',
    created_at: '2026-12-25T15:45:00',
  },
  {
    id: 3,
    title: 'Grassland Wildfire',
    location_name: 'Matobo Hills',
    category: 'fire',
    severity: 'medium',
    status: 'verified',
    created_at: '2026-12-28T22:15:00',
  },
  {
    id: 4,
    title: 'Flooded Footbridge',
    location_name: 'Khami District',
    category: 'flood',
    severity: 'low',
    status: 'resolved',
    created_at: '2026-12-29T08:00:00',
  },
];

describe('incidentFilters utilities', () => {
  test('parseFiltersFromSearchParams parses valid filter params and ignores invalid/default values', () => {
    const parsed = parseFiltersFromSearchParams(
      '?severity=critical&category=flood&status=responding&q=Khami&from=2026-12-20&to=2026-12-28'
    );
    expect(parsed).toEqual({
      severity: 'critical',
      category: 'flood',
      status: 'responding',
      q: 'Khami',
      from: '2026-12-20',
      to: '2026-12-28',
    });

    const sanitized = parseFiltersFromSearchParams(
      '?severity=all&category=unknown&status=bogus&from=not-a-date&to=2026-12-29'
    );
    expect(sanitized).toEqual({
      severity: '',
      category: '',
      status: '',
      q: '',
      from: '',
      to: '2026-12-29',
    });
  });

  test('buildFilterSearchParams omits empty and default values while preserving non-filter params', () => {
    const existing = new URLSearchParams('tab=overview&severity=low&category=fire');
    const next = buildFilterSearchParams(
      {
        severity: 'all',
        category: 'flood',
        status: '',
        q: 'Khami',
        from: '2026-12-20',
        to: '',
      },
      existing
    );

    expect(next.get('tab')).toBe('overview');
    expect(next.get('category')).toBe('flood');
    expect(next.get('q')).toBe('Khami');
    expect(next.get('from')).toBe('2026-12-20');
    expect(next.has('severity')).toBe(false);
    expect(next.has('status')).toBe(false);
    expect(next.has('to')).toBe(false);
  });

  test('getFilterSearchString returns only active filter query parameters', () => {
    expect(getFilterSearchString('')).toBe('');
    expect(getFilterSearchString('?foo=bar')).toBe('');
    expect(getFilterSearchString('?foo=bar&severity=high&status=reported')).toBe(
      '?severity=high&status=reported'
    );
  });

  test('hasActiveIncidentFilters reflects whether any filter is set', () => {
    expect(hasActiveIncidentFilters(DEFAULT_INCIDENT_FILTERS)).toBe(false);
    expect(hasActiveIncidentFilters({ ...DEFAULT_INCIDENT_FILTERS, q: '   ' })).toBe(false);
    expect(hasActiveIncidentFilters({ ...DEFAULT_INCIDENT_FILTERS, status: 'verified' })).toBe(true);
    expect(hasActiveIncidentFilters({ ...DEFAULT_INCIDENT_FILTERS, to: '2026-12-28' })).toBe(true);
  });

  test('filterIncidents applies all six additive filters accurately including inclusive date bounds', () => {
    expect(filterIncidents(SAMPLE_INCIDENTS, DEFAULT_INCIDENT_FILTERS)).toHaveLength(4);

    // Search text matches both title and location_name case-insensitively
    expect(
      filterIncidents(SAMPLE_INCIDENTS, { ...DEFAULT_INCIDENT_FILTERS, q: 'cowdray' }).map((i) => i.id)
    ).toEqual([2]);
    expect(
      filterIncidents(SAMPLE_INCIDENTS, { ...DEFAULT_INCIDENT_FILTERS, q: 'khami' }).map((i) => i.id)
    ).toEqual([1, 4]);

    // Inclusive start and end date bounds (includes 22:15 on end date)
    expect(
      filterIncidents(SAMPLE_INCIDENTS, {
        ...DEFAULT_INCIDENT_FILTERS,
        from: '2026-12-25',
        to: '2026-12-28',
      }).map((i) => i.id)
    ).toEqual([2, 3]);

    // Combined multi-facet additive filter
    expect(
      filterIncidents(SAMPLE_INCIDENTS, {
        severity: 'critical',
        category: 'flood',
        status: 'responding',
        q: 'Khami',
        from: '2026-12-20',
        to: '2026-12-20',
      }).map((i) => i.id)
    ).toEqual([1]);
  });
});
