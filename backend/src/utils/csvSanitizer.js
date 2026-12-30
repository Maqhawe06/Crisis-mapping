const FORMULA_PREFIX_CHARS = new Set(['=', '+', '-', '@', '\t', '\r']);

/**
 * Returns true if a string starts with (or begins after leading ASCII
 * whitespace / control characters with) a spreadsheet formula trigger:
 * '=', '+', '-', '@', '\t' (0x09), or '\r' (0x0D).
 */
function isCsvFormulaTrigger(str) {
  if (!str) {
    return false;
  }
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (FORMULA_PREFIX_CHARS.has(ch)) {
      return true;
    }
    if (str.charCodeAt(i) > 0x20) {
      return false;
    }
  }
  return false;
}

/**
 * Escapes a single CSV cell value for safe consumption by spreadsheet software.
 * - null / undefined -> ""
 * - Genuine finite numbers (including negative coordinates) are kept unprefixed.
 * - Formula-triggering strings are prefixed with a single quote (') before
 *   doubling embedded double quotes and wrapping in double quotes.
 */
function escapeCsvCell(value) {
  if (value === null || value === undefined) {
    return '""';
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `"${String(value)}"`;
  }
  const str = String(value);
  const safe = isCsvFormulaTrigger(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

module.exports = {
  isCsvFormulaTrigger,
  escapeCsvCell,
};
