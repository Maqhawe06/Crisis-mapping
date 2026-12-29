import { useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  DEFAULT_INCIDENT_FILTERS,
  parseFiltersFromSearchParams,
  buildFilterSearchParams,
  hasActiveIncidentFilters,
} from '../utils/incidentFilters';

export function useIncidentFilters({ enabled = true } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => {
    if (!enabled) {
      return DEFAULT_INCIDENT_FILTERS;
    }
    return parseFiltersFromSearchParams(searchParams);
  }, [enabled, searchParams]);

  const setFilter = useCallback(
    (key, value) => {
      if (!enabled) return;
      const normalizedValue = value === 'all' ? '' : value;
      setSearchParams(
        (prev) => {
          const current = parseFiltersFromSearchParams(prev);
          return buildFilterSearchParams({ ...current, [key]: normalizedValue }, prev);
        },
        { replace: true }
      );
    },
    [enabled, setSearchParams]
  );

  const setFilters = useCallback(
    (updates) => {
      if (!enabled) return;
      setSearchParams(
        (prev) => {
          const current = parseFiltersFromSearchParams(prev);
          return buildFilterSearchParams({ ...current, ...updates }, prev);
        },
        { replace: true }
      );
    },
    [enabled, setSearchParams]
  );

  const clearFilters = useCallback(() => {
    if (!enabled) return;
    setSearchParams(
      (prev) => buildFilterSearchParams(DEFAULT_INCIDENT_FILTERS, prev),
      { replace: true }
    );
  }, [enabled, setSearchParams]);

  const hasActiveFilters = useMemo(
    () => (enabled ? hasActiveIncidentFilters(filters) : false),
    [enabled, filters]
  );

  return {
    filters,
    setFilter,
    setFilters,
    clearFilters,
    hasActiveFilters,
  };
}
