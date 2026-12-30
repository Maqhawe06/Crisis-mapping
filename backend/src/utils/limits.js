const MAX_PAGINATION_LIMIT = 200;
const MAX_EXPORT_ROWS = 5000;

/**
 * Validates and parses `limit` and `offset` query parameters as strict integers.
 * Returns `{ limit, offset }` on success, or `{ error }` if invalid.
 */
function parsePagination(query, { defaultLimit = 50, maxLimit = MAX_PAGINATION_LIMIT } = {}) {
  const rawLimit = query && query.limit;
  const rawOffset = query && query.offset;

  let limit = defaultLimit;
  if (rawLimit !== undefined && rawLimit !== '') {
    if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit)) {
      return { error: `Invalid limit parameter. Must be an integer between 1 and ${maxLimit}.` };
    }
    const parsedLimit = Number.parseInt(rawLimit, 10);
    if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > maxLimit) {
      return { error: `Invalid limit parameter. Must be an integer between 1 and ${maxLimit}.` };
    }
    limit = parsedLimit;
  }

  let offset = 0;
  if (rawOffset !== undefined && rawOffset !== '') {
    if (typeof rawOffset !== 'string' || !/^\d+$/.test(rawOffset)) {
      return { error: 'Invalid offset parameter. Must be a non-negative integer.' };
    }
    const parsedOffset = Number.parseInt(rawOffset, 10);
    if (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0) {
      return { error: 'Invalid offset parameter. Must be a non-negative integer.' };
    }
    offset = parsedOffset;
  }

  return { limit, offset };
}

module.exports = {
  MAX_PAGINATION_LIMIT,
  MAX_EXPORT_ROWS,
  parsePagination,
};
