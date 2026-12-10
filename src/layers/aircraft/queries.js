/**
 * Text helpers both aircraft layers read their metadata through.
 * The civil and military query modules differ; these two do not.
 */
export function createSharedQueries() {
  /**
   * Normalize a value to a trimmed string. A whitespace-only field ("   ") is
   * truthy, so every label chain must trim FIRST and then fall through.
   * @param {*} value - Any value (typically a metadata string or null).
   * @returns {string} Trimmed string, or '' if falsy.
   */
  function _toCleanText(value) {
    return String(value || '').trim();
  }

  function _normalizeTrackedIcao(candidate) {
    const normalized = String(candidate ?? '')
      .trim()
      .toLowerCase();
    return normalized || null;
  }

  return { _toCleanText, _normalizeTrackedIcao };
}
