/**
 * Filtering and status helpers for the CCTV camera picker.
 *
 * The picker only receives `{value, label}` options from the controls. The
 * camera records themselves (source label, source status) stay on the layer,
 * so `readCctvCameras()` reads them through the application's existing debug
 * handle when the page exposes one; every helper degrades to the options alone
 * when it does not. Pure functions, no DOM, no Cesium.
 */

/**
 * Fold case and diacritics so "montreal" finds "Montréal".
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeCameraText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Camera id → source label, from the layer's camera records.
 * @param {Array<object>} [cameras]
 * @returns {Map<string, string>}
 */
export function cameraSourceMap(cameras) {
  const sources = new Map();
  for (const camera of Array.isArray(cameras) ? cameras : []) {
    const id = camera?.id;
    if (!id) continue;
    const source = camera.sourceLabel || camera.provider || '';
    if (source) sources.set(String(id), String(source));
  }
  return sources;
}

/**
 * The distinct, sorted source labels the listed cameras belong to.
 * @param {Array<{value: string}>} options
 * @param {Map<string, string>} [sources] Camera id → source label.
 * @returns {string[]}
 */
export function cctvCameraSources(options, sources) {
  const labels = new Set();
  for (const option of Array.isArray(options) ? options : []) {
    const label = sources?.get?.(String(option?.value));
    if (label) labels.add(label);
  }
  return [...labels].sort((left, right) => left.localeCompare(right));
}

/**
 * The options matching every search term and the selected source.
 *
 * The active camera is kept even when the filters hide it (prepended, in its
 * original wording) so the native select never falls back to a blank value.
 * @param {Array<{value: string, label: string}>} options
 * @param {object} [filters]
 * @param {string} [filters.query] Free text, matched on the option label.
 * @param {string} [filters.source] Exact source label, '' for all sources.
 * @param {Map<string, string>} [filters.sources] Camera id → source label.
 * @param {string} [filters.keepValue] Camera id to keep whatever the filters.
 * @returns {Array<{value: string, label: string}>}
 */
export function filterCctvOptions(
  options,
  { query = '', source = '', sources = null, keepValue = '' } = {},
) {
  const list = Array.isArray(options) ? options : [];
  const terms = normalizeCameraText(query).split(/\s+/).filter(Boolean);
  const wantedSource = String(source ?? '');
  const kept = [];
  for (const option of list) {
    if (!option || option.value == null) continue;
    const label = normalizeCameraText(option.label);
    if (terms.some((term) => !label.includes(term))) continue;
    if (wantedSource && sources?.get?.(String(option.value)) !== wantedSource)
      continue;
    kept.push(option);
  }
  if (
    keepValue &&
    !kept.some((option) => String(option.value) === String(keepValue))
  ) {
    const active = list.find(
      (option) => String(option?.value) === String(keepValue),
    );
    if (active) kept.unshift(active);
  }
  return kept;
}

/**
 * Count the layer's cameras by source health. `ok` counts cameras whose source
 * reported success; `failed` counts the explicit failure states. Cameras with
 * no declared status are counted in `total` only.
 * @param {Array<object>} [cameras]
 * @returns {{total: number, ok: number, failed: number}}
 */
export function cctvCameraStatusSummary(cameras) {
  const records = Array.isArray(cameras) ? cameras : [];
  let ok = 0;
  let failed = 0;
  for (const camera of records) {
    const status = String(camera?.sourceStatus || '').toLowerCase();
    if (status === 'ok') ok += 1;
    else if (
      status === 'error' ||
      status === 'unavailable' ||
      status === 'degraded'
    )
      failed += 1;
  }
  return { total: records.length, ok, failed };
}

/**
 * The camera records behind the picker, read from the CCTV layer through the
 * application's debug handle. Returns [] when the page does not expose one
 * (tests, embeds) or the layer has not published a camera index yet.
 * @param {object|null} [handle] `window.__godsEyeView`, when present.
 * @returns {Array<object>}
 */
export function readCctvCameras(handle) {
  const layer = handle?.dataManager?.layers?.get?.('cctv');
  const state = layer?.module?.getUIState?.();
  return Array.isArray(state?.cameraIndex) ? state.cameraIndex : [];
}
