<script setup>
/**
 * Front end for every live source and every live layer.
 *
 * One panel presents the whole live catalogue with a single vocabulary: the
 * same counters, the same glyph and accent per family, the same card for a
 * source, and the same row for a layer. Two representations share the globe
 * (exact points or a density field), two filters compose with the text search,
 * and every action is a click away from the data it acts on.
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import * as Cesium from 'cesium';
import RailPanel from '../../rail/RailPanel.vue';
import UiBadge from '../../kit/UiBadge.vue';
import UiButton from '../../kit/UiButton.vue';
import {
  LIVE_LAYER_COUNT,
  LIVE_SOURCE_COUNT,
  LIVE_SOURCES,
  searchLiveSources,
} from '../../../live/registry.mjs';
import {
  LIVE_LAYER_ENTRIES,
  LIVE_LAYER_IDS,
} from '../../../layers/liveSources/index.js';
import { fetchOsem } from '../../../live/adapters.mjs';
import {
  filterLiveSources,
  formatLiveCount,
  liveAgeText,
  liveDisplayModeLabel,
  liveFamilyCounts,
  liveFamilyFreshness,
  liveHeatMeasures,
  liveLayerCard,
  liveLayerFilterView,
  liveLayerRow,
  livePointCard,
  liveProtocolCounts,
  liveSourceCard,
} from '../../../live/presentation.mjs';
import {
  LIVE_SOURCE_SORTS,
  layerIdOfSource,
  liveSourceFilterState,
  nextSourceIndex,
  readableFeedError,
  readSourceSort,
  sortLiveSources,
  sourceKeyAction,
  sourceRowDomId,
  writeSourceSort,
} from '../../liveSourcesPanel/queryState.js';
import { findPlottedFeature, measureLabel } from '../../../live/render.mjs';
import {
  PLURIVARIATE_MAX_DIMENSIONS,
  backtestField,
  crossDensity,
  forecastField,
  plurivariateFields,
} from '../../../live/plurivariate.mjs';
import { autoForecastScenario } from '../../../live/forecastScenario.mjs';
import { t } from '../../../i18n/index.js';
import { translateFeedError } from '../../statusText.js';
import {
  onServerPresenceChange,
  probeServerPresence,
  resetServerPresence,
  serverAbsenceReason,
  serverIsAbsent,
} from '../../serverPresence.js';

const QUERY_LIMIT = LIVE_SOURCE_COUNT;
const ROW_HEIGHT = 34;
const VISIBLE_ROWS = 20;
const OVERSCAN = 6;

const tab = ref('sources');
const query = ref('');
const familyFilter = ref('');
const protocolFilter = ref('');
const drawingOnly = ref(false);
const scrollTop = ref(0);

const manager = () => globalThis.window?.__godsEyeView?.dataManager ?? null;
const viewer = () => globalThis.window?.__godsEyeView?.viewer ?? null;

/* ------------------------------------------------------ server presence */

// A host that only serves the built client answers every /api with 503
// NO_SERVER. One probe says so, and the panel then explains it once instead of
// letting fifteen layers each report the same refusal.
const serverAbsent = ref(serverIsAbsent());
const serverReason = ref(serverAbsenceReason());
const serverChecking = ref(false);
let offPresence = null;

const serverRequiredBody = computed(() => {
  const base = t(
    'This page serves the client alone: live feeds, cameras and radio need the Sextant server. The catalogue stays readable; layers report no data until it answers.',
  );
  const reason = readableFeedError(serverReason.value, { maxLength: 220 });
  return reason ? `${base} ${reason}` : base;
});

async function checkServer() {
  serverChecking.value = true;
  try {
    await probeServerPresence({ fetchImpl: globalThis.fetch });
    serverAbsent.value = serverIsAbsent();
    serverReason.value = serverAbsenceReason();
  } finally {
    serverChecking.value = false;
  }
}

async function retryServer() {
  resetServerPresence();
  serverAbsent.value = false;
  await checkServer();
  tick.value += 1;
}

/* ------------------------------------------------------------- counters */

const tick = ref(0);
let ticker = null;
let autoForecastTimer = null;

onMounted(() => {
  offPresence = onServerPresenceChange((presence) => {
    serverAbsent.value = presence.absent;
    serverReason.value = presence.reason;
  });
  void checkServer();
  ticker = setInterval(() => {
    tick.value += 1;
  }, 1500);
  window.addEventListener('pointerdown', onDocumentPointerDown, true);
  window.addEventListener('keydown', onDocumentKeyDown);
  // The viewer initializes after the panel; bind the picker once it exists.
  viewerWait = setInterval(() => {
    const active = viewer();
    if (!active?.scene?.canvas) return;
    pickHandler?.destroy?.();
    pickHandler = new Cesium.ScreenSpaceEventHandler(active.scene.canvas);
    pickHandler.setInputAction(
      (movement) => handleGlobeClick(movement.position),
      Cesium.ScreenSpaceEventType.LEFT_CLICK,
    );
    clearInterval(viewerWait);
    viewerWait = null;
  }, 800);
});

onUnmounted(() => {
  offPresence?.();
  offPresence = null;
  if (ticker) clearInterval(ticker);
  ticker = null;
  if (autoForecastTimer) clearTimeout(autoForecastTimer);
  autoForecastTimer = null;
  if (viewerWait) clearInterval(viewerWait);
  viewerWait = null;
  pickHandler?.destroy?.();
  pickHandler = null;
  window.removeEventListener('pointerdown', onDocumentPointerDown, true);
  window.removeEventListener('keydown', onDocumentKeyDown);
});

const layerRows = computed(() => {
  // Re-read the manager on every tick: counts, ages and modes are the same
  // shape for all 42 layers, whether a layer is a stand-alone feed or a world
  // group polling hundreds of members.
  tick.value;
  const dataManager = manager();
  return LIVE_LAYER_ENTRIES.map((entry) => {
    const live = dataManager?.layers?.get?.(entry.id);
    // Read the module first: the manager's cached stats snapshot is refreshed
    // on the layer's own cadence, and a representation change must show up in
    // the same frame as the click.
    const stats = live?.module?.getStats?.() || live?.stats || {};
    return {
      ...liveLayerRow(entry, stats),
      family: entry.family,
      enabled: live?.enabled === true,
      lastUpdate: Number(stats.lastUpdate) || 0,
      age: liveAgeText(stats.lastUpdate),
    };
  });
});

const drawnLayers = computed(
  () => new Set(layerRows.value.filter((row) => row.count > 0).map((row) => row.id)),
);

const heatActive = computed(() =>
  layerRows.value.some((row) => row.mode === 'heat'),
);

const heatMeasures = computed(() => liveHeatMeasures(layerRows.value));
const heatMeasure = ref('');
// Second field of a bivariate crossing; '' keeps the single-measure field.
const heatMeasureB = ref('');
const heatMeasureBOptions = computed(() =>
  heatMeasures.value.filter((entry) => entry.key !== heatMeasure.value),
);
// A restored session (reload or share link) carries the crossing on the layer
// modules, not in these refs: adopt it once so the two selects and the legend
// describe the map that is actually drawn. After that, the user's choice owns
// the refs, including choosing mono-measure again.
const pairHydrated = ref(false);
watch(
  layerRows,
  (rows) => {
    if (pairHydrated.value) return;
    const restored = rows.find((row) => row.enabled && row.measureB);
    if (!restored) return;
    heatMeasure.value = restored.measure;
    heatMeasureB.value = restored.measureB;
    pairHydrated.value = true;
  },
  { immediate: true },
);

/* --------------------------------------------------------- layer filters */

/**
 * The layer filters are a pure view over layer state: they never call
 * setEnabled, so a hidden layer keeps `enabled`, its params and its snapshot
 * (the module only hides its data source). Counters, the heat key and the
 * cards are computed from the visible rows, which makes a reset return to the
 * pre-filter numbers in the same frame — nothing is refetched.
 */
const layerModeFilter = ref('');
const layerMeasureFilter = ref('');
const layerFamilyFilter = ref('');

const filterView = computed(() =>
  liveLayerFilterView(
    layerRows.value,
    {
      mode: layerModeFilter.value,
      measure: layerMeasureFilter.value,
      family: layerFamilyFilter.value,
    },
    {
      sources: LIVE_SOURCE_COUNT,
      measure: heatMeasure.value,
      measureB: heatMeasureB.value,
    },
  ),
);

const layerFilterActive = computed(() => filterView.value.active);
const filteredLayerRows = computed(() => filterView.value.rows);
const hiddenLayerCount = computed(() => filterView.value.hiddenIds.length);

const counters = computed(() => filterView.value.counters);
const heatLegend = computed(() => filterView.value.legend);
const familyFreshness = computed(() =>
  liveFamilyFreshness(filteredLayerRows.value),
);

/* --------------------------------------------------------------- filters */

const familyOptions = computed(() => liveFamilyCounts(LIVE_SOURCES));
const protocolOptions = computed(() => liveProtocolCounts(LIVE_SOURCES));

// Reading preference, remembered on this device only. The panel opens in the
// catalogue order, which is also the search's relevance order.
const sortMode = ref(readSourceSort(globalThis.localStorage));
watch(sortMode, (value) => writeSourceSort(globalThis.localStorage, value));

const layerFreshness = computed(
  () =>
    new Map(
      layerRows.value.map((row) => [row.id, Number(row.lastUpdate) || 0]),
    ),
);

const results = computed(() =>
  sortLiveSources(
    filterLiveSources(searchLiveSources(query.value, { limit: QUERY_LIMIT }), {
      family: familyFilter.value,
      protocol: protocolFilter.value,
      drawingOnly: drawingOnly.value,
      drawnLayers: drawnLayers.value,
    }),
    sortMode.value,
    { freshness: layerFreshness.value },
  ),
);

// The bar's counter and its clear control read one summary, so the button
// appears exactly when a filter narrows the list and says how many do.
const filterState = computed(() =>
  liveSourceFilterState({
    query: query.value,
    family: familyFilter.value,
    protocol: protocolFilter.value,
    drawingOnly: drawingOnly.value,
  }),
);

const layerById = computed(
  () => new Map(layerRows.value.map((row) => [row.id, row])),
);

/**
 * A source's last collection failure, as one readable line. A client-only host
 * reports `HTTP 503` on every layer; saying so on 13 847 rows is noise, so the
 * panel keeps the rows clean and explains the whole situation once.
 */
function rowError(entry) {
  const text = layerById.value.get(layerIdOfSource(entry))?.error || '';
  if (!text || serverAbsent.value) return '';
  return readableError(text);
}

/** One error line: translated when known, a single line, never a raw URL. */
function readableError(text) {
  return readableFeedError(translateFeedError(text));
}

const layerMeasureOptions = computed(() => liveHeatMeasures(layerRows.value));

const layerFamilyOptions = computed(() => {
  const counts = new Map();
  for (const row of layerRows.value) {
    if (!row.family) continue;
    counts.set(row.family, (counts.get(row.family) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([family, count]) => ({ family, count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.family.localeCompare(right.family),
    );
});

// Cards follow layer state, never the view: hiding a layer with the filter
// marks its card instead of removing it, so the distribution it shows cannot
// change when the filter does.
const infoCards = computed(() => {
  const hidden = new Set(filterView.value.hiddenIds);
  return layerRows.value
    .filter((row) => row.enabled)
    .map((row) => ({ ...liveLayerCard(row), hidden: hidden.has(row.id) }));
});

// One focused/hovered histogram bar at a time, read back in the card's own
// scale line: the bar exposes the exact bin edges and count it was drawn from.
const binFocus = ref(null);

function binLabel(bin) {
  return `${bin.fromText} → ${bin.toText} : ${bin.count} valeurs`;
}

function setBinFocus(id, index) {
  binFocus.value = { id, index };
}

function clearBinFocus(id, index) {
  const focused = binFocus.value;
  if (focused && focused.id === id && focused.index === index)
    binFocus.value = null;
}

// The density grid is read cell by cell: hover, focus or tap pins one exact
// bin pair and its count, so a 6×6 matrix stays legible without labels on all
// 36 squares.
const densityFocus = ref(null);
const activeDensity = computed(() => {
  const density = heatLegend.value.bivariate?.density;
  if (!density || densityFocus.value === null) return null;
  return density.cells[densityFocus.value] || null;
});

function setDensityFocus(index) {
  densityFocus.value = index;
}

function clearDensityFocus(index) {
  if (densityFocus.value === index) densityFocus.value = null;
}

function isActiveBin(card, index) {
  const focused = binFocus.value;
  return Boolean(focused && focused.id === card.id && focused.index === index);
}

function activeBin(card) {
  const focused = binFocus.value;
  if (!focused || focused.id !== card.id) return null;
  return card.histogram?.bins?.[focused.index] || null;
}

const heatMeasureCount = computed(() => heatLegend.value.measures.length);

/**
 * Hide or show a layer's data source only. No manager call: `enabled`, the
 * params lane and the snapshot stay exactly as they were, so a capture taken
 * under a filter writes the same layers a capture without a filter would.
 */
function applyLayerFilter() {
  const dataManager = manager();
  if (!dataManager) return;
  const active = layerFilterActive.value;
  const matching = new Set(filteredLayerRows.value.map((row) => row.id));
  for (const row of layerRows.value) {
    const module = dataManager.layers?.get?.(row.id)?.module;
    module?.setFilterHidden?.(active && !matching.has(row.id));
  }
  tick.value += 1;
}

// A scene LOAD or a control can change which representation/measure a layer
// carries while a filter is active; re-evaluate the view then. The signature
// ignores filter-only ticks, so this cannot loop.
const layerSignature = computed(() =>
  layerRows.value
    .map(
      (row) =>
        `${row.id}:${row.enabled ? 1 : 0}:${row.mode}:${row.measure}:${row.measureB}`,
    )
    .join('|'),
);
watch(layerSignature, () => {
  if (layerFilterActive.value) applyLayerFilter();
});

function resetLayerFilter() {
  layerModeFilter.value = '';
  layerMeasureFilter.value = '';
  layerFamilyFilter.value = '';
  applyLayerFilter();
}

const start = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN),
);
const rows = computed(() => {
  const from = start.value;
  const to = Math.min(results.value.length, from + VISIBLE_ROWS + OVERSCAN * 2);
  return results.value.slice(from, to).map((entry, index) => ({
    entry,
    index: from + index,
    top: (from + index) * ROW_HEIGHT,
  }));
});

function onScroll(event) {
  scrollTop.value = event.currentTarget.scrollTop;
}

/* --------------------------------------------------------- keyboard rows */

const activeRow = ref(-1);
const listWindow = ref(null);

/**
 * The row the listbox points at. Virtualisation keeps only a window of rows
 * mounted, so the active row can be unrendered between two scroll ticks; the
 * attribute is then absent rather than pointing at nothing.
 */
const activeDescendant = computed(() => {
  const index = activeRow.value;
  if (index < 0 || index >= results.value.length) return undefined;
  const from = start.value;
  if (index < from || index >= from + VISIBLE_ROWS + OVERSCAN * 2)
    return undefined;
  return sourceRowDomId(results.value[index].id);
});

/** Scroll the row window just enough for the active row to be rendered. */
function revealRow(index) {
  const element = listWindow.value;
  if (!element) return;
  const top = index * ROW_HEIGHT;
  const bottom = top + ROW_HEIGHT;
  const visibleTop = element.scrollTop;
  const visibleBottom = visibleTop + (element.clientHeight || 0);
  if (top < visibleTop) element.scrollTop = top;
  else if (bottom > visibleBottom)
    element.scrollTop = bottom - (element.clientHeight || 0);
  scrollTop.value = element.scrollTop;
}

/**
 * Arrow keys move inside the list, Enter opens the active row's card and
 * Escape leaves the list. The handler lives on the listbox, so the search
 * field keeps its own caret and arrow keys while it is focused.
 */
function onListKeyDown(event) {
  const action = sourceKeyAction(event.key);
  if (!action) return;
  if (action === 'exit') {
    event.preventDefault?.();
    activeRow.value = -1;
    listWindow.value?.blur?.();
    return;
  }
  if (action === 'activate') {
    const entry = results.value[activeRow.value];
    if (!entry) return;
    event.preventDefault?.();
    select(entry);
    return;
  }
  const next = nextSourceIndex(
    event.key,
    activeRow.value,
    results.value.length,
  );
  if (next === null) return;
  event.preventDefault?.();
  activeRow.value = next;
  revealRow(next);
}

// A new query, filter or order is a new list: the old active row would point
// at another source, so the listbox forgets it and starts again from the top.
watch([query, familyFilter, protocolFilter, drawingOnly, sortMode], () => {
  activeRow.value = -1;
  scrollTop.value = 0;
  if (listWindow.value) listWindow.value.scrollTop = 0;
});

/* ----------------------------------------------------------- source card */

const selected = ref(null);
const state = ref('idle');
const preview = ref(null);
const failure = ref('');

const card = computed(() =>
  selected.value ? liveSourceCard(selected.value) : null,
);

/* ------------------------------------------------------- globe selection */

const pointCard = ref(null);
const pointAnchor = ref({ x: 0, y: 0 });
const cardElement = ref(null);
const closeButton = ref(null);
let lastFocused = null;
let pickHandler = null;
let viewerWait = null;

function closeGlobeCard() {
  const wasOpen = Boolean(pointCard.value);
  pointCard.value = null;
  if (wasOpen) nextTick(() => lastFocused?.focus?.());
}

/** Keep Tab inside the open card, wrapping like a native dialog. */
function trapCardFocus(event) {
  const nodes = [
    ...(cardElement.value?.querySelectorAll('button:not([disabled])') || []),
  ];
  if (!nodes.length) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function openGlobeCard(model, position, active) {
  const rect = active.scene.canvas.getBoundingClientRect();
  const viewportWidth = globalThis.innerWidth || 1600;
  const viewportHeight = globalThis.innerHeight || 1000;
  const width = Math.min(300, viewportWidth - 24);
  const height = 300;
  // A phone gets a sheet above the dock instead of a card pinned to the
  // clicked pixel, where it would run off-screen and cover the controls.
  if (viewportWidth <= 720) {
    pointAnchor.value = {
      x: 12,
      y: Math.max(12, viewportHeight - height - 130),
      width,
      mobile: true,
    };
  } else {
    const x = Math.min(
      Math.max(16, rect.left + position.x + 14),
      viewportWidth - width - 16,
    );
    const y = Math.min(
      Math.max(16, rect.top + position.y - height / 2),
      viewportHeight - height - 16,
    );
    pointAnchor.value = { x, y, width, mobile: false };
  }
  lastFocused = document.activeElement;
  pointCard.value = model;
  nextTick(() => closeButton.value?.focus?.());
}

/**
 * A click on the globe opens the same card as the panel for the picked live
 * point. `drillPick` returns the stacked entities front to back, so two points
 * under the cursor always resolve to the one drawn on top — a click never
 * picks a hidden neighbour at random. Cesium only emits LEFT_CLICK for a click,
 * never for a drag, so orbiting and hover keep their own behaviour.
 */
function handleGlobeClick(position) {
  const active = viewer();
  if (!active || !position) return;
  const picked = active.scene.drillPick(position, 12) || [];
  for (const item of picked) {
    const entityId = String(item?.id?.id ?? item?.id ?? '');
    const cut = entityId.indexOf(':');
    if (cut <= 0) continue;
    const layerId = entityId.slice(0, cut);
    const module = manager()?.layers?.get(layerId)?.module;
    if (!module || typeof module.getSnapshot !== 'function') continue;
    const feature = findPlottedFeature(
      module.getSnapshot(),
      entityId.slice(cut + 1),
    );
    if (!feature) continue;
    openGlobeCard(livePointCard(module, feature), position, active);
    return;
  }
  closeGlobeCard();
}

function flyToPoint() {
  const active = viewer();
  const coordinates = pointCard.value?.coordinates;
  if (!active || !coordinates) return;
  active.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(
      coordinates.lon,
      coordinates.lat,
      90_000,
    ),
    duration: 1.1,
  });
  closeGlobeCard();
}

function onDocumentPointerDown(event) {
  if (!pointCard.value) return;
  if (event.target?.closest?.('.ls-globe-card')) return;
  closeGlobeCard();
}

function onDocumentKeyDown(event) {
  if (event.key === 'Escape' && pointCard.value) closeGlobeCard();
}

const selectedLayer = computed(() => {
  const id = card.value?.layerId;
  if (!id) return null;
  return layerRows.value.find((row) => row.id === id) || null;
});

async function select(entry) {
  selected.value = entry;
  failure.value = '';
  preview.value = null;
  if (entry.protocol !== 'osem') {
    state.value = 'identity';
    return;
  }
  if (serverAbsent.value) {
    // Asking a host that serves the client alone can only fail; say why once.
    state.value = 'server';
    return;
  }
  state.value = 'loading';
  try {
    const snapshot = await fetchOsem(entry.url, { fetchImpl: globalThis.fetch });
    const feature = snapshot.features?.[0];
    preview.value = feature
      ? { lat: feature.lat, lon: feature.lon, props: feature.props }
      : null;
    state.value = preview.value ? 'ready' : 'empty';
  } catch (error) {
    failure.value = String(error?.message || error);
    state.value = 'error';
  }
}

async function enableLayer(id) {
  const dataManager = manager();
  const live = dataManager?.layers?.get?.(id);
  if (!live || live.enabled) return;
  try {
    await dataManager.setEnabled(id, true, { origin: 'user' });
  } catch {
    // An unreachable feed stays off; the row reports its own error.
  }
}

async function flyToSelected() {
  const id = card.value?.layerId;
  if (!id) return;
  await enableLayer(id);
  const active = viewer();
  const dataSource = active?.dataSources?.getByName?.(id)?.[0];
  if (dataSource) active.flyTo(dataSource, { duration: 1.4 });
  tick.value += 1;
}

async function toggleSelectedLayer() {
  const id = card.value?.layerId;
  const live = manager()?.layers?.get?.(id);
  if (!id || !live) return;
  try {
    await manager().setEnabled(id, !live.enabled, { origin: 'user' });
  } catch {
    // Same contract as the row switch: the manager reports failures.
  }
  tick.value += 1;
}

/* --------------------------------------------------------------- layers */

async function toggleLayer(row) {
  const dataManager = manager();
  if (!dataManager) return;
  try {
    await dataManager.setEnabled(row.id, !row.enabled, { origin: 'user' });
  } catch {
    // The row keeps its previous state when the transition fails.
  }
  tick.value += 1;
}

/**
 * One write path for representation: the row control, the global control and a
 * restored link all go through the manager's params lane, which forwards to the
 * module's own setParams/setHeatMeasure and records the intent in the layer
 * state, so a reload and a share link carry the same measure back.
 */
function setLayerDisplay(id, params, { refilter = true } = {}) {
  const applied = manager()?.setLayerParams?.(id, params, { origin: 'user' });
  tick.value += 1;
  // A representation change can cross the active filter (heat → points while
  // "Chaleur" is selected); re-apply so the row and the globe agree.
  if (refilter && layerFilterActive.value) applyLayerFilter();
  return applied !== false;
}

function toggleLayerMode(row) {
  setLayerDisplay(row.id, {
    displayMode: row.mode === 'heat' ? 'points' : 'heat',
  });
}

function toggleCardMode(card) {
  setLayerDisplay(card.id, {
    displayMode: card.mode === 'heat' ? 'points' : 'heat',
  });
}

function setLayerMeasure(row, key) {
  setLayerDisplay(row.id, {
    heatMeasure: typeof key === 'string' ? key : '',
  });
}

function setCardMeasure(card, key) {
  setLayerDisplay(card.id, {
    heatMeasure: typeof key === 'string' ? key : '',
  });
}

function setEveryMode(mode) {
  for (const id of LIVE_LAYER_IDS)
    setLayerDisplay(id, { displayMode: mode }, { refilter: false });
  if (layerFilterActive.value) applyLayerFilter();
}

/**
 * A measure only exists while a drawn heat layer publishes it. When that layer
 * is switched off, the control must fall back to the density instead of
 * keeping a value no option offers.
 */
watch(heatMeasures, (list) => {
  // Only the bulk selections become stale; each row keeps the measure the user
  // chose on it, which is what the row select still shows.
  if (
    heatMeasure.value &&
    !list.some((entry) => entry.key === heatMeasure.value)
  ) {
    heatMeasure.value = '';
  }
  if (
    heatMeasureB.value &&
    (heatMeasureB.value === heatMeasure.value ||
      !list.some((entry) => entry.key === heatMeasureB.value))
  ) {
    heatMeasureB.value = '';
  }
});

/**
 * Paint every layer with the chosen pair of numeric fields. '' on the second
 * field keeps the single-measure rendering; the layer itself also refuses a
 * pair it cannot publish, so the globe never shows an invented crossing.
 */
function applyHeatPair() {
  pairHydrated.value = true;
  if (heatMeasureB.value && heatMeasureB.value === heatMeasure.value)
    heatMeasureB.value = '';
  for (const id of LIVE_LAYER_IDS)
    setLayerDisplay(
      id,
      {
        heatMeasure: heatMeasure.value,
        heatMeasureB: heatMeasureB.value,
      },
      { refilter: false },
    );
  if (layerFilterActive.value) applyLayerFilter();
}

/* ------------------------------------------------------- all live layers */

const showAll = ref(false);
const activeLayers = ref(0);
const pending = ref(0);
// An overview with every live layer on polls 42 feeds at once. The first load
// still fills every layer, but the periodic refresh is slowed while the view
// is on; hiding restores each layer's catalogue cadence before the next enable.
const OVERVIEW_REFRESH_MS = 300_000;
const savedCadence = new Map();

function liveLayerIds() {
  const dataManager = manager();
  if (!dataManager?.layers) return [];
  return LIVE_LAYER_IDS.filter((id) => dataManager.layers.has(id));
}

function countActive() {
  const dataManager = manager();
  if (!dataManager?.layers) return 0;
  return liveLayerIds().filter((id) => dataManager.layers.get(id)?.enabled)
    .length;
}

function toggleAll() {
  const dataManager = manager();
  if (!dataManager) return;
  const next = !showAll.value;
  const ids = liveLayerIds();
  showAll.value = next;
  pending.value = ids.length;
  activeLayers.value = countActive();
  let cursor = 0;
  const hand = setInterval(() => {
    activeLayers.value = countActive();
  }, 600);
  const worker = async () => {
    while (cursor < ids.length) {
      const id = ids[cursor];
      cursor += 1;
      const module = dataManager.layers.get(id)?.module;
      try {
        if (next && module) {
          if (!savedCadence.has(id)) savedCadence.set(id, module.refreshInterval);
          module.refreshInterval = OVERVIEW_REFRESH_MS;
        }
        await dataManager.setEnabled(id, next, { origin: 'user' });
      } catch {
        // One unreachable feed must not stop the rest of the sweep.
      } finally {
        if (!next && module && savedCadence.has(id)) {
          module.refreshInterval = savedCadence.get(id);
          savedCadence.delete(id);
        }
        pending.value = Math.max(0, pending.value - 1);
      }
    }
  };
  Promise.all(Array.from({ length: 4 }, worker)).finally(() => {
    clearInterval(hand);
    pending.value = 0;
    activeLayers.value = countActive();
    tick.value += 1;
  });
}

function resetFilters() {
  query.value = '';
  familyFilter.value = '';
  protocolFilter.value = '';
  drawingOnly.value = false;
  scrollTop.value = 0;
}

const familyOf = (entry) => entry.family || '';
const layerOf = (entry) => entry.group || entry.id;

/* ---------------------------------------------------------- plurivariate */

/** Enabled layers' loaded features, history included. */
function pluriFeatures() {
  const dataManager = manager();
  if (!dataManager?.layers) return [];
  const output = [];
  for (const [id, layer] of dataManager.layers) {
    const module = layer?.module;
    const stats = module?.getStats?.();
    if (stats && stats.enabled === false) continue;
    const snapshot = module?.getSnapshot?.();
    if (!Array.isArray(snapshot?.features)) continue;
    for (const feature of snapshot.features) output.push({ ...feature, layer: id });
  }
  return output;
}

const pluriFields = computed(() => {
  tick.value;
  return plurivariateFields(pluriFeatures());
});
const pluriSelected = ref([]);
const pluriTarget = ref('');
const pluriResult = ref(null);
const pluriScenario = ref(null);
const pluriError = ref('');
const pluriAutoError = ref('');
const pluriBusy = ref(false);
// Automatic is the default. A manual control pauses it so the operator's
// crossing or backtest is not replaced by the next poll; the badge restores it.
const pluriAuto = ref(true);

watch(
  pluriFields,
  (fields) => {
    const valid = pluriSelected.value.filter((key) => fields.includes(key));
    if (!valid.length && fields.length) valid.push(...fields.slice(0, 3));
    const unchanged =
      valid.length === pluriSelected.value.length &&
      valid.every((key, index) => key === pluriSelected.value[index]);
    if (!unchanged) pluriSelected.value = valid;
    if (!fields.includes(pluriTarget.value)) pluriTarget.value = valid[0] || '';
  },
  { immediate: true },
);

function pluriLabel(key) {
  return measureLabel(key);
}

const PLURI_SHORT = Object.freeze({
  temperature: 'Temp.',
  humidity: 'Humid.',
  pressure: 'Press.',
  wind: 'Vent',
  cloud_cover: 'Nuages',
  precipitation: 'Précip.',
});

function pluriShortLabel(key) {
  return PLURI_SHORT[key] || pluriLabel(key);
}

function togglePluriField(key) {
  pluriAuto.value = false;
  const selectedFields = pluriSelected.value;
  if (selectedFields.includes(key)) {
    pluriSelected.value = selectedFields.filter((entry) => entry !== key);
    if (pluriTarget.value === key) pluriTarget.value = pluriSelected.value[0] || '';
    return;
  }
  if (selectedFields.length >= PLURIVARIATE_MAX_DIMENSIONS) return;
  pluriSelected.value = [...selectedFields, key];
  if (!pluriTarget.value) pluriTarget.value = key;
}

function setPluriTarget(key) {
  pluriAuto.value = false;
  pluriTarget.value = key;
  if (!pluriSelected.value.includes(key)) {
    pluriSelected.value = [...pluriSelected.value, key].slice(
      0,
      PLURIVARIATE_MAX_DIMENSIONS,
    );
  }
}

function runPlurivariate(mode) {
  pluriAuto.value = false;
  pluriScenario.value = null;
  pluriAutoError.value = '';
  pluriError.value = '';
  if (pluriSelected.value.length < 3) {
    pluriError.value = 'Sélectionnez au moins 3 champs.';
    return;
  }
  if (!pluriSelected.value.includes(pluriTarget.value)) {
    pluriError.value = 'Le champ cible doit être sélectionné.';
    return;
  }
  const features = pluriFeatures();
  if (!features.length) {
    pluriError.value = 'Aucune série chargée : activez une couche live.';
    return;
  }
  pluriBusy.value = true;
  try {
    const fields = pluriSelected.value;
    const target = pluriTarget.value;
    if (mode === 'cross') pluriResult.value = crossDensity(features, fields);
    if (mode === 'forecast')
      pluriResult.value = forecastField(features, { fields, target, horizon: 6 });
    if (mode === 'backtest')
      pluriResult.value = backtestField(features, { fields, target });
  } catch (error) {
    pluriResult.value = null;
    pluriError.value = error?.message || String(error);
  } finally {
    pluriBusy.value = false;
  }
}

const plurivarateSummary = computed(() => {
  const fields = pluriFields.value;
  if (!fields.length) return 'aucun historique chargé';
  return `${pluriSelected.value.length}/${fields.length} champs · ${fields.length} disponibles`;
});

/**
 * A stable revision of the enabled layers' snapshots. `tick` re-reads the
 * manager, but the string only changes when a poll actually changes the data,
 * so the automatic run is not repeated every 1.5 s on an unchanged snapshot.
 */
const pluriRevision = computed(() => {
  tick.value;
  const dataManager = manager();
  if (!dataManager?.layers) return '';
  const parts = [];
  for (const [id, layer] of dataManager.layers) {
    const module = layer?.module;
    const stats = module?.getStats?.();
    if (stats && stats.enabled === false) continue;
    const features = module?.getSnapshot?.()?.features;
    if (!Array.isArray(features) || !features.length) continue;
    const history = features[0]?.props?.history;
    parts.push(
      `${id}:${features.length}:${stats?.lastUpdate || 0}:${
        history?.currentTime || ''
      }:${history?.currentIndex ?? ''}:${history?.time?.length ?? ''}`,
    );
  }
  return parts.join('|');
});

const pluriFieldKey = computed(() => pluriFields.value.join('|'));

function scheduleAutoForecast(delay = 300) {
  if (autoForecastTimer) clearTimeout(autoForecastTimer);
  autoForecastTimer = setTimeout(() => {
    autoForecastTimer = null;
    runAutoForecast();
  }, delay);
}

/** Run the existing engine on the fields the data itself makes usable. */
function runAutoForecast() {
  if (!pluriAuto.value) return;
  const features = pluriFeatures();
  if (!features.length) {
    pluriAutoError.value = 'Aucune série chargée : activez une couche live.';
    return;
  }
  pluriBusy.value = true;
  try {
    const scenario = autoForecastScenario(features, { horizonHours: 6 });
    pluriScenario.value = scenario;
    pluriResult.value = { ...scenario.forecast, caption: scenario.caption };
    pluriSelected.value = [...scenario.fields];
    pluriTarget.value = scenario.target;
    pluriError.value = '';
    pluriAutoError.value = '';
  } catch (error) {
    // Keep a previously useful result on screen, but say why the automatic
    // refresh could not replace it. The manual buttons remain available.
    pluriAutoError.value = error?.message || String(error);
  } finally {
    pluriBusy.value = false;
  }
}

function setPluriAuto(enabled) {
  pluriAuto.value = Boolean(enabled);
  if (pluriAuto.value) scheduleAutoForecast(0);
}

watch(
  [pluriFieldKey, pluriRevision],
  () => {
    if (pluriAuto.value) scheduleAutoForecast();
  },
  { immediate: true },
);

const pluriMetric = computed(() => {
  const result = pluriResult.value;
  if (!result) return null;
  if (result.kind === 'cross')
    return {
      kind: 'cross',
      main: result.total,
      caption: `${result.dimensions} champs · ${result.cells.length} classes comptées`,
      cells: result.cells,
      projections: result.projections,
    };
  return {
    kind: result.kind,
    main: result.points.length,
    caption: result.caption,
    mae: result.mae,
    rmse: result.rmse,
    points: result.points,
    target: result.target,
    auto: Boolean(pluriScenario.value?.auto),
    confidence: pluriScenario.value?.confidence ?? null,
    validAt: pluriScenario.value?.validAt ?? null,
  };
});
</script>

<template>
  <RailPanel
    id="live-sources-panel"
    start-collapsed
    class="active"
    title="SOURCES LIVE"
    :hint="`${LIVE_SOURCE_COUNT} sources · ${LIVE_LAYER_COUNT} couches live`"
    scroll
  >
    <div class="live-sources">
      <div class="ls-counters" data-testid="live-sources-counters">
        <div class="ls-counter">
          <span>Sources</span>
          <strong>{{ formatLiveCount(counters.sources) }}</strong>
        </div>
        <div class="ls-counter">
          <span>Couches</span>
          <strong>{{ formatLiveCount(counters.layers) }}</strong>
        </div>
        <div class="ls-counter" :class="{ live: counters.active > 0 }">
          <span>Actives</span>
          <strong>{{ formatLiveCount(counters.active) }}</strong>
        </div>
        <div class="ls-counter" :class="{ live: counters.points > 0 }">
          <span>Points</span>
          <strong>{{ formatLiveCount(counters.points) }}</strong>
        </div>
        <div
          class="ls-counter wide"
          :class="{ live: heatMeasureCount > 0 }"
          data-testid="live-heat-measure-count"
        >
          <span>{{ heatLegend.bivariate ? 'Points croisés' : 'Mesures en chaleur' }}</span>
          <strong>
            {{ heatLegend.bivariate ? formatLiveCount(heatLegend.bivariate.total) : heatMeasureCount }}
          </strong>
        </div>
      </div>

      <div
        v-if="serverAbsent"
        class="ls-server-notice"
        role="status"
        data-testid="live-sources-server-required"
      >
        <div class="ls-server-notice-head">
          <span class="ls-server-notice-glyph" aria-hidden="true">⚡</span>
          <div class="ls-server-notice-copy">
            <strong>{{ t('Server required') }}</strong>
            <p>{{ serverRequiredBody }}</p>
          </div>
        </div>
        <UiButton
          class="ls-server-retry"
          data-testid="live-sources-server-retry"
          :disabled="serverChecking"
          @click="retryServer"
        >
          {{ serverChecking ? t('Checking…') : t('Check again') }}
        </UiButton>
      </div>

      <div class="ls-freshness" data-testid="live-family-freshness">
        <div class="ls-freshness-head">
          <span>Fraîcheur par famille</span>
          <span v-if="!familyFreshness.length">aucune donnée</span>
        </div>
        <ul v-if="familyFreshness.length">
          <li
            v-for="entry in familyFreshness"
            :key="entry.family"
            :style="{ '--ls-accent': entry.accent }"
            :title="`${entry.family} · ${entry.layers} couche(s) · ${formatLiveCount(entry.points)} points`"
          >
            <span class="ls-freshness-dot" aria-hidden="true"></span>
            <span class="ls-freshness-glyph" aria-hidden="true">{{
              entry.glyph
            }}</span>
            <span class="ls-freshness-name">{{ entry.label }}</span>
            <span class="ls-freshness-age">{{ entry.age }}</span>
          </li>
        </ul>
      </div>

      <div class="ls-actions">
        <UiButton
          class="ls-all"
          data-testid="live-sources-show-all"
          @click="toggleAll"
        >
          {{
            showAll ? 'Tout masquer sur le globe' : 'Tout afficher sur le globe'
          }}
          <span v-if="activeLayers">{{ activeLayers }} actives</span>
          <span v-if="pending">{{ pending }} en attente</span>
        </UiButton>
        <UiButton
          class="ls-mode"
          data-testid="live-sources-heat"
          :pressed="heatActive"
          pressed-class="on"
          @click="setEveryMode(heatActive ? 'points' : 'heat')"
        >
          {{ heatActive ? 'Chaleur' : 'Points' }}
        </UiButton>
      </div>

      <div
        v-if="heatActive"
        class="ls-measure-row"
        data-testid="live-heat-measure"
      >
        <div class="ls-measure-field">
          <label for="ls-heat-measure">Mesure de la chaleur</label>
          <select
            id="ls-heat-measure"
            v-model="heatMeasure"
            @change="applyHeatPair"
          >
          <option value="">{{
            heatLegend.measured ? 'Par couche' : 'Densité de points'
          }}</option>
            <option v-for="entry in heatMeasures" :key="entry.key" :value="entry.key">
              {{ entry.label }}<template v-if="entry.unit"> ({{ entry.unit }})</template>
              · {{ formatLiveCount(entry.count) }}
            </option>
          </select>
        </div>
        <div class="ls-measure-field">
          <label for="ls-heat-measure-b">Croiser avec</label>
          <select
            id="ls-heat-measure-b"
            v-model="heatMeasureB"
            :disabled="!heatMeasure"
            data-testid="live-heat-measure-b"
            @change="applyHeatPair"
          >
          <option value="">Aucune · mono-mesure</option>
            <option
              v-for="entry in heatMeasureBOptions"
              :key="entry.key"
              :value="entry.key"
            >
              {{ entry.label }}<template v-if="entry.unit"> ({{ entry.unit }})</template>
              · {{ formatLiveCount(entry.count) }}
            </option>
          </select>
        </div>
      </div>

      <details
        class="ls-pluri"
        open
        data-testid="live-plurivariate"
      >
        <summary>
          <span>Plurivarié</span>
          <span class="ls-pluri-count">
            {{ plurivarateSummary }}
          </span>
          <UiButton
            class="ls-chip"
            data-testid="live-pluri-auto"
            :pressed="pluriAuto"
            pressed-class="on"
            :native-title="false"
            :label="pluriAuto ? 'Prévision automatique active — cliquez pour passer en manuel' : 'Mode manuel — cliquez pour reprendre la prévision automatique'"
            @click.prevent.stop="setPluriAuto(!pluriAuto)"
          >
            {{ pluriAuto ? 'AUTO' : 'MANUEL' }}
          </UiButton>
        </summary>
        <p v-if="!pluriFields.length" class="ls-pluri-empty">
          Activez une couche live publiant un historique (Open-Meteo Cities)
          pour croiser plus de deux champs.
        </p>
        <template v-else>
          <div class="ls-pluri-fields">
            <button
              v-for="key in pluriFields"
              :key="key"
              type="button"
              class="ls-pluri-field"
              :class="{ on: pluriSelected.includes(key) }"
              :aria-pressed="String(pluriSelected.includes(key))"
              :title="pluriLabel(key)"
              @click="togglePluriField(key)"
            >
              {{ pluriLabel(key) }}
            </button>
          </div>
          <div class="ls-pluri-controls">
            <label class="ls-pluri-target">
              Champ cible
              <select
                :value="pluriTarget"
                data-testid="live-pluri-target"
                @change="setPluriTarget($event.target.value)"
              >
                <option
                  v-for="key in pluriFields"
                  :key="key"
                  :value="key"
                >
                  {{ pluriLabel(key) }}
                </option>
              </select>
            </label>
            <div class="ls-pluri-actions">
              <button
                type="button"
                data-testid="live-pluri-cross"
                :disabled="pluriSelected.length < 3 || pluriBusy"
                @click="runPlurivariate('cross')"
              >
                Croiser {{ pluriSelected.length }} champs
              </button>
              <button
                type="button"
                data-testid="live-pluri-forecast"
                :disabled="pluriSelected.length < 3 || pluriBusy"
                @click="runPlurivariate('forecast')"
              >
                Prévoir +6 h
              </button>
              <button
                type="button"
                data-testid="live-pluri-backtest"
                :disabled="pluriSelected.length < 3 || pluriBusy"
                @click="runPlurivariate('backtest')"
              >
                Backtest
              </button>
            </div>
          </div>
          <p v-if="pluriError" class="ls-pluri-error">{{ pluriError }}</p>
          <p
            v-if="pluriAutoError"
            class="ls-pluri-error"
            data-testid="live-pluri-auto-error"
          >
            Auto : {{ pluriAutoError }}
          </p>
          <div
            v-if="pluriMetric"
            class="ls-pluri-result"
            data-testid="live-pluri-result"
          >
            <div class="ls-pluri-headline">
              <strong>
                {{ pluriMetric.kind === 'cross' ? pluriMetric.main : pluriMetric.main }}
                {{ pluriMetric.kind === 'cross' ? 'points croisés' : 'points' }}
              </strong>
              <span>{{ pluriMetric.caption }}</span>
              <span
                v-if="pluriMetric.auto && pluriMetric.confidence !== null"
                class="ls-pluri-count"
                data-testid="live-pluri-confidence"
              >
                Confiance {{ Math.round(pluriMetric.confidence * 100) }} %
              </span>
            </div>
            <div v-if="pluriMetric.kind === 'cross'" class="ls-pluri-cells">
              <span
                v-for="cell in pluriMetric.cells"
                :key="cell.index"
                :title="cell.label"
                :class="{ empty: !cell.count }"
              >
                {{ cell.shortLabel }}<b>{{ cell.count }}</b>
              </span>
            </div>
            <div v-if="pluriMetric.kind === 'cross'" class="ls-pluri-projections">
              <div v-for="projection in pluriMetric.projections" :key="`${projection.a}-${projection.b}`">
                <span>
                  {{ pluriShortLabel(projection.a) }} ×
                  {{ pluriShortLabel(projection.b) }}
                </span>
                <div>
                  <b v-for="cell in projection.cells" :key="cell.index" :title="cell.label">{{ cell.count }}</b>
                </div>
              </div>
            </div>
            <p v-if="pluriMetric.kind === 'cross'" class="ls-pluri-legend">
              F = faible · É = élevé pour chaque champ, seuil à la médiane des
              points ; les paires se lisent faible/faible → élevé/élevé.
            </p>
            <div v-else class="ls-pluri-forecast">
              <div class="ls-pluri-metrics">
                <span>MAE <b>{{ pluriMetric.mae?.toFixed(2) }}</b></span>
                <span>RMSE <b>{{ pluriMetric.rmse?.toFixed(2) }}</b></span>
              </div>
              <div class="ls-pluri-points">
                <div class="ls-pluri-point head">
                  <span>Ville</span><span>Prédit</span><span>Observé</span><span>|erreur|</span>
                </div>
                <div
                  v-for="point in pluriMetric.points.slice(0, 4)"
                  :key="point.id"
                  class="ls-pluri-point"
                >
                  <span>{{ point.name }}</span>
                  <span>{{ point.predicted.toFixed(1) }}</span>
                  <span>{{ point.actual.toFixed(1) }}</span>
                  <span>{{ point.error.toFixed(1) }}</span>
                </div>
                <span class="ls-pluri-more">
                  {{ Math.min(4, pluriMetric.points.length) }} sur
                  {{ pluriMetric.points.length }} · cible
                  {{ pluriLabel(pluriMetric.target) }}
                </span>
              </div>
            </div>
          </div>
        </template>
      </details>

      <div class="ls-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="String(tab === 'sources')"
          :class="{ on: tab === 'sources' }"
          data-testid="live-sources-tab-sources"
          @click="tab = 'sources'"
        >
          Sources
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="String(tab === 'layers')"
          :class="{ on: tab === 'layers' }"
          data-testid="live-sources-tab-layers"
          @click="tab = 'layers'"
        >
          Couches
          <UiBadge class="ls-tab-badge" tone="accent">{{
            LIVE_LAYER_COUNT
          }}</UiBadge>
        </button>
      </div>

      <template v-if="tab === 'sources'">
        <div class="ls-query-bar" data-testid="live-sources-query-bar">
        <label class="live-sources-search">
          <input
            v-model="query"
            type="search"
            placeholder="Nom, identifiant, famille ou URL…"
            aria-label="Rechercher une source live"
            data-testid="live-sources-search"
          />
        </label>

        <div class="ls-filters">
          <select v-model="familyFilter" aria-label="Filtrer par famille">
            <option value="">Toutes les familles</option>
            <option
              v-for="family in familyOptions"
              :key="family.family"
              :value="family.family"
            >
              {{ family.family }} ({{ family.count }})
            </option>
          </select>
          <select v-model="protocolFilter" aria-label="Filtrer par protocole">
            <option value="">Tous les protocoles</option>
            <option
              v-for="protocol in protocolOptions"
              :key="protocol.protocol"
              :value="protocol.protocol"
            >
              {{ protocol.label }} ({{ protocol.count }})
            </option>
          </select>
          <UiButton
            class="ls-chip"
            data-testid="live-sources-drawing-filter"
            :pressed="drawingOnly"
            pressed-class="on"
            label="Dessinées"
            :native-title="false"
            @click="drawingOnly = !drawingOnly"
          >
            Dessinées
          </UiButton>
        </div>

        <div class="ls-query-meta">
          <p
            class="live-sources-count"
            data-testid="live-sources-count"
            role="status"
            aria-live="polite"
          >
            {{ formatLiveCount(results.length) }} / {{ formatLiveCount(LIVE_SOURCE_COUNT) }}
          </p>
          <label class="ls-sort">
            <span>Trier</span>
            <select
              v-model="sortMode"
              aria-label="Trier les sources"
              data-testid="live-sources-sort"
            >
              <option
                v-for="option in LIVE_SOURCE_SORTS"
                :key="option.id"
                :value="option.id"
              >
                {{ option.label }}
              </option>
            </select>
          </label>
          <button
            v-if="filterState.active"
            type="button"
            class="ls-filter-clear"
            data-testid="live-sources-clear-filters"
            @click="resetFilters"
          >
            Effacer les filtres ({{ filterState.count }})
          </button>
        </div>
        </div>

        <div v-if="!results.length" class="ls-empty" data-testid="live-sources-empty">
          <span class="ls-empty-glyph" aria-hidden="true">🔍</span>
          <strong>Aucune source ne correspond</strong>
          <p>
            <template v-if="query">« {{ query }} »</template>
            <template v-else>Aucun résultat</template>
            avec ces filtres. Essayez un autre nom, une famille ou un
            protocole.
          </p>
          <button type="button" class="ls-empty-reset" @click="resetFilters">
            Réinitialiser la recherche et les filtres
          </button>
        </div>
        <div
          v-else
          ref="listWindow"
          class="live-sources-window"
          data-testid="live-sources-list"
          role="listbox"
          tabindex="0"
          aria-label="Sources live"
          :aria-activedescendant="activeDescendant"
          @scroll="onScroll"
          @keydown="onListKeyDown"
        >
          <div
            class="live-sources-space"
            role="presentation"
            :style="{ height: `${results.length * ROW_HEIGHT}px` }"
          >
            <div
              v-for="row in rows"
              :id="sourceRowDomId(row.entry.id)"
              :key="row.entry.id"
              role="option"
              class="live-sources-row"
              :class="{ selected: selected?.id === row.entry.id, active: row.index === activeRow, failed: Boolean(rowError(row.entry)) }"
              :style="{ top: `${row.top}px` }"
              :data-source-id="row.entry.id"
              :aria-selected="String(selected?.id === row.entry.id)"
              :aria-posinset="row.index + 1"
              :aria-setsize="results.length"
              :title="rowError(row.entry)"
              @click="select(row.entry)"
            >
              <span
                class="ls-dot"
                :style="{ background: liveSourceCard(row.entry).accent }"
                aria-hidden="true"
              ></span>
              <span class="live-sources-name">{{ row.entry.name }}</span>
              <span
                v-if="rowError(row.entry)"
                class="ls-row-error"
                aria-hidden="true"
                >⚠</span
              >
              <span class="live-sources-id">{{ row.entry.id }}</span>
            </div>
          </div>
        </div>

        <article
          v-if="card"
          class="ls-card"
          data-testid="live-sources-preview"
        >
          <header class="ls-card-head">
            <span
              class="ls-card-glyph"
              :style="{ '--ls-accent': card.accent }"
              aria-hidden="true"
              >{{ card.glyph }}</span
            >
            <div class="ls-card-title">
              <h4>{{ card.title }}</h4>
              <p>{{ card.subtitle }}</p>
            </div>
          </header>

          <div class="ls-card-facts">
            <div v-for="fact in card.facts" :key="fact.label" class="ls-fact">
              <span>{{ fact.label }}</span>
              <strong>{{ fact.value }}</strong>
            </div>
          </div>

          <div v-if="state === 'ready'" class="ls-measures">
            <div
              v-for="(value, name) in preview.props"
              :key="name"
              class="ls-measure"
            >
              <span>{{ name }}</span>
              <strong :title="String(value)">{{ value }}</strong>
            </div>
          </div>
          <p v-else-if="state === 'loading'" class="ls-card-note">
            Lecture de la source…
          </p>
          <p v-else-if="state === 'empty'" class="ls-card-note">
            Cette source ne publie aucune mesure.
          </p>
          <p v-else-if="state === 'server'" class="ls-card-note error">
            {{ t('This source needs the Sextant server.') }}
          </p>
          <p v-else-if="state === 'error'" class="ls-card-note error">
            {{ readableError(failure) }}
          </p>
          <p
            v-if="selectedLayer?.error"
            class="ls-card-note error"
            role="status"
            data-testid="live-source-error"
          >
            {{
              t('Last error: {error}', {
                error: readableError(selectedLayer.error),
              })
            }}
          </p>

          <footer class="ls-card-actions">
            <button type="button" class="primary" @click="flyToSelected">
              Voir sur le globe
            </button>
            <button
              type="button"
              :disabled="!selectedLayer"
              @click="toggleSelectedLayer"
            >
              {{ selectedLayer?.enabled ? 'Masquer' : 'Afficher' }} la couche
            </button>
          </footer>
          <p v-if="selectedLayer" class="ls-card-foot">
            {{ selectedLayer.glyph }} {{ selectedLayer.name }} ·
            {{ selectedLayer.countText }} tracés ·
            {{ selectedLayer.age }}
          </p>
        </article>
      </template>

      <template v-else>
        <p class="ls-layers-intro">
          Une ligne identique pour chaque couche : la même couleur, le même
          glyphe, le même compteur. Le mode bascule la couche entre points
          exacts et champ de densité.
        </p>

        <div class="ls-layer-filters" data-testid="live-layer-filters">
          <select
            v-model="layerModeFilter"
            aria-label="Filtrer les couches par représentation"
            data-testid="live-layer-filter-mode"
            @change="applyLayerFilter"
          >
            <option value="">Points et chaleur</option>
            <option value="points">Points seulement</option>
            <option value="heat">Chaleur seulement</option>
          </select>
          <select
            v-model="layerMeasureFilter"
            aria-label="Filtrer les couches par mesure de chaleur"
            data-testid="live-layer-filter-measure"
            @change="applyLayerFilter"
          >
            <option value="">Toutes les mesures</option>
            <option v-for="measure in layerMeasureOptions" :key="measure.key" :value="measure.key">
              {{ measure.label }}
            </option>
          </select>
          <select
            v-model="layerFamilyFilter"
            aria-label="Filtrer les couches par domaine"
            data-testid="live-layer-filter-family"
            @change="applyLayerFilter"
          >
            <option value="">Tous les domaines</option>
            <option v-for="family in layerFamilyOptions" :key="family.family" :value="family.family">
              {{ family.family }} ({{ family.count }})
            </option>
          </select>
        </div>
        <div v-if="layerFilterActive" class="ls-filter-state" data-testid="live-layer-filter-status">
          <span>
            Filtre actif ·
            {{ hiddenLayerCount }}
            {{ hiddenLayerCount > 1 ? 'couches masquées' : 'couche masquée' }}
          </span>
          <button type="button" data-testid="live-layer-filter-reset" @click="resetLayerFilter">
            Réinitialiser
          </button>
        </div>

        <section
          v-if="infoCards.length"
          class="ls-info-cards"
          data-testid="live-layer-cards"
          aria-label="Fiches des couches affichées"
        >
          <article
            v-for="card in infoCards"
            :key="card.id"
            class="ls-info-card"
            :class="{ hidden: card.hidden }"
            data-testid="live-layer-card"
            :data-layer-id="card.id"
            :data-card-hidden="String(card.hidden)"
            :style="{ '--ls-accent': card.accent }"
          >
            <header class="ls-info-head">
              <span class="ls-info-glyph" aria-hidden="true">{{ card.glyph }}</span>
              <div class="ls-info-title">
                <h4>
                  {{ card.name }}
                  <span v-if="card.hidden" class="ls-info-hidden">masquée</span>
                </h4>
                <p>{{ card.family }}</p>
              </div>
              <span class="ls-info-volume">
                <strong>{{ card.volumeText }}</strong>
                <span>{{ card.volumeLabel }}</span>
              </span>
            </header>
            <dl class="ls-info-facts">
              <div>
                <dt>Représentation</dt>
                <dd>
                  <button
                    type="button"
                    class="ls-info-mode"
                    :class="{ heat: card.mode === 'heat' }"
                    :aria-label="`${card.name} : ${card.modeLabel}`"
                    @click="toggleCardMode(card)"
                  >
                    {{ card.modeLabel }}
                  </button>
                </dd>
              </div>
              <div>
                <dt>Mesure</dt>
                <dd>
                  <select
                    v-if="card.mode === 'heat' && card.measures.length"
                    class="ls-info-measure"
                    :value="card.measureKey"
                    :aria-label="`${card.name} : mesure de la chaleur`"
                    @change="setCardMeasure(card, $event.target.value)"
                  >
                    <option value="">Densité</option>
                    <option v-for="measure in card.measures" :key="measure.key" :value="measure.key">
                      {{ measure.label }}
                    </option>
                  </select>
                  <span v-else class="ls-info-value">
                    {{ card.measureLabel }}
                    <small v-if="card.unit && card.histogram" class="ls-info-unit">
                      {{ card.unit }}
                    </small>
                  </span>
                </dd>
              </div>
              <div class="wide">
                <dt>Plage</dt>
                <dd class="ls-info-range">{{ card.rangeText }}</dd>
              </div>
            </dl>
            <div
              v-if="card.histogram"
              class="ls-info-histogram"
              role="img"
              data-testid="live-layer-histogram"
              :aria-label="`Distribution de ${card.histogram.label} : ${card.histogram.countText} valeurs de ${card.histogram.minText} à ${card.histogram.maxText}`"
            >
              <p class="ls-hist-caption">Distribution · {{ card.histogram.label }}</p>
              <div class="ls-hist-bars">
                <span
                  v-for="(bin, index) in card.histogram.bins"
                  :key="index"
                  class="ls-hist-bar"
                  :class="{ empty: !bin.count, active: isActiveBin(card, index) }"
                  tabindex="0"
                  role="img"
                  :aria-label="binLabel(bin)"
                  :title="binLabel(bin)"
                  :style="{ height: `${bin.height}%` }"
                  @mouseenter="setBinFocus(card.id, index)"
                  @mouseleave="clearBinFocus(card.id, index)"
                  @focus="setBinFocus(card.id, index)"
                  @blur="clearBinFocus(card.id, index)"
                ></span>
              </div>
              <div class="ls-hist-scale" data-testid="live-histogram-readout">
                <template v-if="activeBin(card)">
                  <span>{{ activeBin(card).fromText }} → {{ activeBin(card).toText }}</span>
                  <span>{{ activeBin(card).count }} valeurs</span>
                  <span>{{ activeBin(card).share }} %</span>
                </template>
                <template v-else>
                  <span>{{ card.histogram.minText }}</span>
                  <span>{{ card.histogram.countText }} valeurs</span>
                  <span>{{ card.histogram.maxText }}</span>
                </template>
              </div>
            </div>
            <div
              v-else-if="card.noMeasure"
              class="ls-info-histogram empty"
              data-testid="live-layer-no-measure"
            >
              <p class="ls-hist-empty">Pas de mesure numérique dans cette couche</p>
            </div>
          </article>
        </section>

        <ul class="ls-layers" data-testid="live-sources-layers">
          <li
            v-for="row in filteredLayerRows"
            :key="row.id"
            class="ls-layer"
            :class="{ on: row.enabled }"
            :data-layer-id="row.id"
            :style="{ '--ls-accent': row.accent }"
          >
            <span class="ls-layer-glyph" aria-hidden="true">{{ row.glyph }}</span>
            <div class="ls-layer-body">
              <div class="ls-layer-top">
                <span class="ls-layer-name">{{ row.name }}</span>
                <span class="ls-layer-count">{{ row.countText }}</span>
              </div>
              <span class="ls-layer-meta">
                {{ row.family }} · {{ row.cadence || 'cadence inconnue' }} ·
                {{ row.enabled ? row.age : 'inactive' }}
              </span>
            </div>
            <div class="ls-layer-controls">
              <select
                v-if="row.mode === 'heat' && row.measures.length"
                class="ls-layer-measure"
                :value="row.measure"
                :aria-label="`${row.name} : mesure de la chaleur`"
                @change="setLayerMeasure(row, $event.target.value)"
              >
                <option value="">Densité</option>
                <option
                  v-for="measure in row.measures"
                  :key="measure.key"
                  :value="measure.key"
                >
                  {{ measure.label }}
                </option>
              </select>
              <button
                type="button"
                class="ls-mode-chip"
                :class="{ heat: row.mode === 'heat' }"
                :title="`Représentation : ${liveDisplayModeLabel(row.mode)}`"
                :aria-label="`${row.name} : ${liveDisplayModeLabel(row.mode)}`"
                @click="toggleLayerMode(row)"
              >
                {{ liveDisplayModeLabel(row.mode) }}
              </button>
              <button
                type="button"
                class="ls-switch"
                :class="{ on: row.enabled }"
                :aria-pressed="String(row.enabled)"
                :aria-label="`${row.name} : ${row.enabled ? 'activée' : 'désactivée'}`"
                @click="toggleLayer(row)"
              >
                <span></span>
              </button>
            </div>
          </li>
        </ul>
        <p class="ls-layers-foot">
          {{ counters.active }} / {{ counters.layers }} couches actives ·
          {{ formatLiveCount(counters.points) }} points sur le globe ·
          {{ counters.families }} familles
        </p>
      </template>
    </div>

    <Teleport to="body">
      <aside
        v-if="heatLegend.visible && !(pointCard && pointAnchor.mobile)"
        class="ls-heat-legend"
        :class="{ bivariate: heatLegend.bivariate }"
        data-testid="live-heat-legend"
        :style="{ '--ls-heat': heatLegend.accent }"
        :aria-hidden="heatLegend.bivariate ? 'false' : 'true'"
      >
        <template v-if="heatLegend.bivariate">
          <header>
            <span>Croisement</span>
            <strong>{{ formatLiveCount(heatLegend.bivariate.total) }}</strong>
          </header>
          <p class="ls-bivariate-axis">
            <span>Lignes · {{ heatLegend.bivariate.labelA }}</span>
            <span>Colonnes · {{ heatLegend.bivariate.labelB }}</span>
          </p>
          <div
            class="ls-bivariate-grid"
            data-testid="live-heat-bivariate-legend"
          >
            <span
              v-for="cell in heatLegend.bivariate.cells"
              :key="cell.index"
              class="ls-bivariate-cell"
              :style="{ '--cell': cell.color, '--ink': cell.ink }"
              :data-testid="`live-bivariate-cell-${cell.aClass}-${cell.bClass}`"
              :title="`${cell.label} : ${formatLiveCount(cell.count)} points`"
              :aria-label="`${cell.label} : ${formatLiveCount(cell.count)} points`"
            >
              <strong>{{ formatLiveCount(cell.count) }}</strong>
              <small>{{ cell.shortLabel }}</small>
            </span>
          </div>
          <p class="ls-heat-caption">
            {{ heatLegend.bivariate.caption }} ·
            {{ heatLegend.bivariate.labelA }} ×
            {{ heatLegend.bivariate.labelB }}
          </p>
          <div
            v-if="heatLegend.bivariate.density"
            class="ls-density"
            data-testid="live-bivariate-density"
          >
            <div class="ls-density-head">
              <span>
                Densité {{ heatLegend.bivariate.density.size }} ×
                {{ heatLegend.bivariate.density.size }}
              </span>
              <strong>{{ formatLiveCount(heatLegend.bivariate.density.total) }}</strong>
            </div>
            <p class="ls-density-axis">
              <span>
                Lignes · {{ heatLegend.bivariate.density.labelA }} {{
                  heatLegend.bivariate.density.minAText
                }} → {{ heatLegend.bivariate.density.maxAText }}
              </span>
              <span>
                Colonnes · {{ heatLegend.bivariate.density.labelB }} {{
                  heatLegend.bivariate.density.minBText
                }} → {{ heatLegend.bivariate.density.maxBText }}
              </span>
            </p>
            <div
              class="ls-density-grid"
              role="group"
              :aria-label="`Densité ${heatLegend.bivariate.density.size} par ${heatLegend.bivariate.density.size} du croisement : ${heatLegend.bivariate.density.total} points`"
            >
              <button
                v-for="cell in heatLegend.bivariate.density.cells"
                :key="cell.index"
                type="button"
                class="ls-density-cell"
                :style="{ '--share': `${cell.share}%`, '--ink': cell.ink }"
                :data-testid="`live-density-cell-${cell.row}-${cell.column}`"
                :title="cell.label"
                :aria-label="cell.label"
                @mouseenter="setDensityFocus(cell.index)"
                @mouseleave="clearDensityFocus(cell.index)"
                @focus="setDensityFocus(cell.index)"
                @blur="clearDensityFocus(cell.index)"
                @click="setDensityFocus(cell.index)"
              >
                <span v-if="cell.count">{{ cell.count }}</span>
              </button>
            </div>
            <p class="ls-density-readout" data-testid="live-density-readout">
              <template v-if="activeDensity">
                {{ activeDensity.aText }} · {{ activeDensity.bText }} ·
                <strong>{{ activeDensity.count }} points</strong>
              </template>
              <template v-else>
                Survolez une case pour les bornes exactes
              </template>
            </p>
          </div>
        </template>
        <template v-else>
          <header>
            <span>{{
              heatLegend.measure
                ? heatLegend.measure.label
                : heatLegend.measured
                  ? 'Chaleur par mesure'
                  : 'Densité de points'
            }}</span>
            <strong>{{
              formatLiveCount(
                heatLegend.measure ? heatLegend.measure.count : heatLegend.points,
              )
            }}</strong>
          </header>
          <div class="ls-heat-scale"></div>
          <div class="ls-heat-labels">
            <span>{{
              heatLegend.measure ? heatLegend.measure.minText : 'Faible'
            }}</span>
            <span>{{
              heatLegend.measure ? heatLegend.measure.maxText : 'Forte'
            }}</span>
          </div>
          <p v-if="heatLegend.crossingUnavailable" class="ls-heat-caption">
            Croisement indisponible · aucune couche visible ne publie les deux
            mesures
          </p>
          <p v-if="heatLegend.measure" class="ls-heat-caption">
            {{ heatLegend.measure.caption }}
          </p>
          <p v-else-if="heatLegend.measured" class="ls-heat-caption">
            {{ formatLiveCount(heatLegend.points) }} points en chaleur sur
            {{ formatLiveCount(counters.points) }} dessinés ·
            {{ heatLegend.measures.length }}
            {{ heatLegend.measures.length > 1 ? 'mesures' : 'mesure' }}
          </p>
        </template>
        <ul v-if="heatLegend.families.length" class="ls-heat-families">
          <li
            v-for="family in heatLegend.families.slice(0, 4)"
            :key="`${family.family}-${family.measureKey || 'x'}`"
            :title="`${family.family}${family.measureLabel ? ` · ${family.measureLabel}` : ''} · ${formatLiveCount(family.points)} points`"
          >
            <span
              class="ls-heat-dot"
              :style="{ background: family.accent }"
              aria-hidden="true"
            ></span>
            <span class="ls-heat-glyph" aria-hidden="true">{{
              family.glyph
            }}</span>
            <span class="ls-heat-name">{{
              family.measureLabel && !heatLegend.measure
                ? family.measureLabel
                : family.family
            }}</span>
            <span class="ls-heat-count">{{ formatLiveCount(family.points) }}</span>
          </li>
          <li
            v-if="heatLegend.families.length > 3"
            class="ls-heat-more"
            :title="heatLegend.families
              .slice(3)
              .map((family) => `${family.family} (${family.points})`)
              .join(' · ')"
          >
            +{{ heatLegend.families.length - 3 }} familles
          </li>
        </ul>
        <p v-else>Aucun point tracé pour l'instant</p>
      </aside>
    </Teleport>

    <Teleport to="body">
      <section
        v-if="pointCard"
        ref="cardElement"
        class="ls-globe-card"
        data-testid="live-globe-card"
        @keydown.tab="trapCardFocus"
        role="dialog"
        :aria-label="`${pointCard.title} — fiche de source live`"
        :style="{
          left: `${pointAnchor.x}px`,
          top: `${pointAnchor.y}px`,
          width: `${pointAnchor.width || 300}px`,
        }"
      >
        <button
          ref="closeButton"
          type="button"
          class="ls-globe-close"
          aria-label="Fermer la fiche"
          @click="closeGlobeCard"
        >
          ×
        </button>
        <header class="ls-card-head">
          <span
            class="ls-card-glyph"
            :style="{ '--ls-accent': pointCard.accent }"
            aria-hidden="true"
            >{{ pointCard.glyph }}</span
          >
          <div class="ls-card-title">
            <h4>{{ pointCard.title }}</h4>
            <p>{{ pointCard.subtitle }}</p>
          </div>
        </header>
        <div class="ls-card-facts">
          <div v-for="fact in pointCard.facts" :key="fact.label" class="ls-fact">
            <span>{{ fact.label }}</span>
            <strong>{{ fact.value }}</strong>
          </div>
        </div>
        <div v-if="pointCard.measures.length" class="ls-measures">
          <div
            v-for="measure in pointCard.measures"
            :key="measure.label"
            class="ls-measure"
          >
            <span>{{ measure.label }}</span>
            <strong :title="measure.value">{{ measure.value }}</strong>
          </div>
        </div>
        <p v-else class="ls-card-note">
          Aucune mesure publiée pour ce point.
        </p>
        <footer class="ls-card-actions">
          <button
            type="button"
            class="primary"
            :disabled="!pointCard.coordinates"
            @click="flyToPoint"
          >
            Centrer
          </button>
          <button type="button" @click="closeGlobeCard">Fermer</button>
        </footer>
      </section>
    </Teleport>
  </RailPanel>
</template>

<style scoped>
/*
 * Composition, in order of preference:
 *   1. kit components (UiButton, UiBadge, UiEmpty, UiIcon) render the marks;
 *   2. semantic tokens from styles/tokens.css paint everything chrome-like;
 *   3. only what is truly this panel's lives here: the virtualised window,
 *      the family freshness strip, the plurivariate block and the legend.
 * Two panel-owned data tones (--ls-tone-live, --ls-tone-warm) are declared in
 * styles/live-sources.css, not per use. Inline --ls-accent comes from the
 * registry and stays data, never chrome.
 */
.live-sources {
  --ls-line: var(--hairline);
  --ls-surface: var(--surface-fill);
  --ls-surface-strong: color-mix(in oklab, var(--surface-fill) 70%, var(--hairline));
  --ls-muted: var(--text-muted);
  display: flex;
  min-width: 0;
  max-width: 100%;
  flex-direction: column;
  gap: 0.55rem;
  padding: 0.5rem;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-card);
  background: var(--surface-glass);
  box-shadow: var(--elevation-card);
  backdrop-filter: blur(20px) saturate(130%);
  font-variant-numeric: tabular-nums;
}

/* ------------------------------------------------------------- counters */

.ls-counters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.35rem;
}
.ls-counter {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background: var(--ls-surface);
}
.ls-counter span {
  overflow: hidden;
  font-size: 0.58rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ls-muted);
}
.ls-counter strong {
  font-size: 1.02rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}
.ls-counter.live strong {
  color: var(--ls-tone-live);
}
.ls-counter.wide {
  grid-column: 1 / -1;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
}

/* -------------------------------------------------------------- actions */

.ls-actions {
  display: flex;
  gap: 0.35rem;
}
.ls-all,
.ls-mode {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.35rem;
  padding: 0.42rem 0.55rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.68rem;
  cursor: pointer;
  transition: background 0.15s ease;
}
.ls-all:hover,
.ls-mode:hover,
.ls-chip:hover {
  background: var(--ls-surface-strong);
}
.ls-all span {
  font-size: 0.56rem;
  opacity: 0.65;
  white-space: nowrap;
}
.ls-all {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ls-mode {
  flex: 0 0 68px;
  justify-content: center;
  white-space: nowrap;
}
.ls-mode.on {
  border-color: var(--ls-tone-live);
  color: var(--ls-tone-live);
  background: color-mix(in oklab, var(--ls-tone-live) 12%, transparent);
}

/* ---------------------------------------------------------------- tabs */

.ls-measure-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.4rem;
  margin-top: 0.4rem;
  padding: 0.35rem 0.4rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline-strong) 90%, transparent);
}
.ls-measure-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.15rem;
}
.ls-measure-row label {
  font-size: 0.56rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ls-muted);
}
.ls-measure-row select {
  width: 100%;
  min-width: 0;
  padding: 0.2rem 0.3rem;
  border: 0;
  border-radius: var(--radius-control);
  background: var(--hairline);
  color: inherit;
  font-size: 0.66rem;
}

/* ------------------------------------------------------ plurivariate */

.ls-pluri {
  margin-top: 0.4rem;
  padding: 0.35rem 0.4rem 0.45rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background: color-mix(in oklab, var(--hairline-strong) 90%, transparent);
}
.ls-pluri summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  cursor: pointer;
  font-size: 0.62rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  list-style: none;
}
.ls-pluri summary::-webkit-details-marker { display: none; }
.ls-pluri summary::before {
  content: '▸';
  margin-right: 0.35rem;
  color: var(--ls-muted);
}
.ls-pluri[open] summary::before { content: '▾'; }
.ls-pluri-count {
  margin-left: auto;
  font-size: 0.54rem;
  letter-spacing: 0;
  text-transform: none;
  color: var(--ls-muted);
}
.ls-pluri-empty {
  margin: 0.4rem 0 0;
  font-size: 0.6rem;
  line-height: 1.4;
  color: var(--ls-muted);
}
.ls-pluri-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin-top: 0.4rem;
}
.ls-pluri-field {
  max-width: 100%;
  padding: 0.2rem 0.4rem;
  overflow: hidden;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--ls-muted);
  font-size: 0.58rem;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
}
.ls-pluri-field.on {
  border-color: var(--ls-tone-live);
  color: var(--ls-tone-live);
  background: color-mix(in oklab, var(--ls-tone-live) 12%, transparent);
}
.ls-pluri-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-top: 0.4rem;
}
.ls-pluri-target {
  display: flex;
  min-width: 0;
  flex: 1 1 100%;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.58rem;
  color: var(--ls-muted);
}
.ls-pluri-target select {
  min-width: 0;
  flex: 1;
  padding: 0.2rem 0.3rem;
  border: 0;
  border-radius: var(--radius-control);
  background: var(--hairline);
  color: inherit;
  font-size: 0.62rem;
}
.ls-pluri-actions {
  display: flex;
  flex: 1 1 100%;
  gap: 0.3rem;
}
.ls-pluri-actions button {
  min-width: 0;
  flex: 1;
  padding: 0.3rem 0.25rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.58rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.ls-pluri-actions button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ls-pluri-error {
  margin: 0.35rem 0 0;
  font-size: 0.6rem;
  color: var(--state-danger);
}
.ls-pluri-result {
  margin-top: 0.4rem;
  padding-top: 0.35rem;
  border-top: 1px solid var(--ls-line);
}
.ls-pluri-headline {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.4rem;
  font-size: 0.6rem;
}
.ls-pluri-headline strong { font-size: 0.72rem; color: var(--ls-tone-live); }
.ls-pluri-headline span { color: var(--ls-muted); text-align: right; }
.ls-pluri-cells {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 0.18rem;
  margin-top: 0.35rem;
}
.ls-pluri-cells span {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 0.05rem;
  padding: 0.2rem 0.1rem;
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--ls-tone-live) 12%, transparent);
  font-size: 0.55rem;
  color: var(--ls-muted);
}
.ls-pluri-cells span.empty { background: color-mix(in oklab, var(--hairline) 50%, transparent); opacity: 0.5; }
.ls-pluri-cells b { font-size: 0.64rem; color: inherit; }
.ls-pluri-projections {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.3rem;
  margin-top: 0.35rem;
}
.ls-pluri-projections > div {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.15rem;
  font-size: 0.52rem;
  color: var(--ls-muted);
}
.ls-pluri-projections > div > span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.ls-pluri-projections > div > div {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.12rem;
}
.ls-pluri-legend {
  margin: 0.3rem 0 0;
  font-size: 0.52rem;
  line-height: 1.4;
  color: var(--ls-muted);
}
.ls-pluri-projections b {
  padding: 0.16rem 0;
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline) 75%, transparent);
  color: inherit;
  font-size: 0.56rem;
  text-align: center;
}
.ls-pluri-forecast { margin-top: 0.35rem; }
.ls-pluri-metrics {
  display: flex;
  gap: 0.4rem;
  font-size: 0.58rem;
  color: var(--ls-muted);
}
.ls-pluri-metrics b { color: inherit; font-variant-numeric: tabular-nums; }
.ls-pluri-points {
  margin-top: 0.25rem;
  font-size: 0.55rem;
  font-variant-numeric: tabular-nums;
}
.ls-pluri-point {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) repeat(3, minmax(0, 0.7fr));
  gap: 0.25rem;
  padding: 0.14rem 0;
  border-bottom: 1px solid color-mix(in oklab, var(--hairline) 62%, transparent);
}
.ls-pluri-point span {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.ls-pluri-point.head { color: var(--ls-muted); }
.ls-pluri-more {
  display: block;
  margin-top: 0.25rem;
  font-size: 0.53rem;
  color: var(--ls-muted);
}

@media (max-width: 520px) {
  .ls-pluri-cells { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .ls-pluri-projections { grid-template-columns: repeat(1, minmax(0, 1fr)); }
}

.ls-tabs {
  display: flex;
  gap: 0.2rem;
  padding: 0.18rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background: rgba(0, 0, 0, 0.18);
}
.ls-tabs button {
  flex: 1;
  padding: 0.36rem 0.5rem;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--ls-muted);
  font-size: 0.7rem;
  cursor: pointer;
}
.ls-tabs button.on {
  background: var(--ls-surface-strong);
  color: inherit;
  box-shadow: 0 1px 0 color-mix(in oklab, var(--hairline) 75%, transparent) inset;
}
.ls-tab-badge {
  margin-left: 0.3rem;
  font-size: 0.6rem;
  opacity: 0.6;
}

/* -------------------------------------------------------------- filters */

.live-sources-search input {
  width: 100%;
  padding: 0.42rem 0.55rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.72rem;
}
.ls-filters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.3rem;
}
.ls-filters select {
  min-width: 0;
  padding: 0.32rem 0.4rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.66rem;
}
.ls-chip {
  grid-column: 1 / -1;
  padding: 0.3rem 0.4rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-pill);
  background: transparent;
  color: inherit;
  font-size: 0.66rem;
  cursor: pointer;
}
.ls-chip.on {
  border-color: var(--ls-tone-live);
  color: var(--ls-tone-live);
  background: color-mix(in oklab, var(--ls-tone-live) 12%, transparent);
}
.live-sources-count {
  margin: 0;
  font-size: 0.64rem;
  letter-spacing: 0.04em;
  color: var(--ls-muted);
}

/* ----------------------------------------------------------------- list */

.live-sources-window {
  position: relative;
  height: 268px;
  overflow-y: auto;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background: color-mix(in oklab, var(--hairline-strong) 90%, transparent);
}
.live-sources-space {
  position: relative;
}
.live-sources-row {
  position: absolute;
  left: 0;
  right: 0;
  height: 34px;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0 0.45rem;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.live-sources-row:hover {
  background: color-mix(in oklab, var(--hairline) 62%, transparent);
}
.live-sources-row.selected {
  background: var(--hairline-strong);
  box-shadow: inset 2px 0 0 currentColor;
}
.ls-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  box-shadow: 0 0 8px currentColor;
}
.live-sources-name {
  flex: 1 1 auto;
  overflow: hidden;
  font-size: 0.72rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.live-sources-id {
  flex: 0 0 auto;
  max-width: 44%;
  overflow: hidden;
  font-size: 0.6rem;
  color: var(--ls-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ----------------------------------------------------------------- card */

.ls-card {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  padding: 0.7rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-card);
  background:
    linear-gradient(180deg, var(--hairline-strong), color-mix(in oklab, var(--hairline) 38%, transparent)),
    color-mix(in oklab, var(--surface-solid) 55%, transparent);
  box-shadow:
    0 12px 30px rgba(0, 0, 0, 0.35),
    0 1px 0 var(--hairline) inset;
  backdrop-filter: blur(16px) saturate(140%);
}
.ls-card-head {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}
.ls-card-glyph {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--ls-accent) 22%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ls-accent) 45%, transparent);
  font-size: 1.05rem;
}
.ls-card-title h4 {
  margin: 0;
  font-size: 0.86rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.2;
}
.ls-card-title p {
  margin: 0.12rem 0 0;
  font-size: 0.64rem;
  color: var(--ls-muted);
}
.ls-card-facts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.3rem;
}
.ls-fact {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.08rem;
  padding: 0.36rem 0.45rem;
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline) 62%, transparent);
}
.ls-fact span {
  font-size: 0.56rem;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--ls-muted);
}
.ls-fact strong {
  overflow: hidden;
  font-size: 0.68rem;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-measures {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 0.28rem;
}
.ls-measure {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.1rem;
  padding: 0.34rem 0.42rem;
  border-radius: var(--radius-control);
  background: var(--hairline);
}
.ls-measure span {
  font-size: 0.56rem;
  color: var(--ls-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.ls-measure strong {
  overflow: hidden;
  font-size: 0.78rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-card-note {
  margin: 0;
  font-size: 0.68rem;
  color: var(--ls-muted);
}
.ls-card-note.error {
  color: var(--state-danger);
}
.ls-card-actions {
  display: flex;
  gap: 0.3rem;
}
.ls-card-actions button {
  flex: 1;
  padding: 0.4rem 0.45rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.66rem;
  cursor: pointer;
}
.ls-card-actions button.primary {
  border-color: transparent;
  background: var(--text-on-accent);
  color: var(--surface-solid);
  font-weight: 600;
}
.ls-card-actions button:disabled {
  opacity: 0.45;
  cursor: default;
}
.ls-card-foot {
  margin: 0;
  font-size: 0.62rem;
  color: var(--ls-muted);
}

/* --------------------------------------------------------------- layers */

.ls-layers-intro,
.ls-layers-foot {
  margin: 0;
  font-size: 0.62rem;
  line-height: 1.4;
  color: var(--ls-muted);
}
.ls-layers {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.28rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ls-layer {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.45rem;
  padding: 0.4rem 0.45rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background: var(--ls-surface);
  opacity: 0.72;
  transition:
    opacity 0.15s ease,
    background 0.15s ease;
}
.ls-layer.on {
  opacity: 1;
  background: color-mix(in srgb, var(--ls-accent) 10%, var(--ls-surface));
  border-color: color-mix(in srgb, var(--ls-accent) 34%, var(--ls-line));
}
.ls-layer-glyph {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius-control);
  background: var(--hairline);
  font-size: 0.82rem;
}
.ls-layer-body {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  flex-direction: column;
  gap: 0.06rem;
}
.ls-layer-top {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 0.35rem;
}
.ls-layer-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  font-size: 0.7rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-layer-count {
  flex: 0 0 auto;
  font-size: 0.66rem;
  font-weight: 600;
  color: var(--ls-accent);
}
.ls-layer-meta {
  overflow: hidden;
  font-size: 0.57rem;
  color: var(--ls-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-layer-controls {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 0.25rem;
}
.ls-layer-measure {
  flex: 0 1 96px;
  min-width: 0;
  max-width: 96px;
  padding: 0.1rem 0.22rem;
  border: 1px solid var(--ls-line, rgba(255, 255, 255, 0.18));
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline) 75%, transparent);
  color: inherit;
  font: inherit;
  font-size: 0.58rem;
  text-overflow: ellipsis;
}
.ls-mode-chip {
  padding: 0.2rem 0.34rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--ls-muted);
  font-size: 0.56rem;
  cursor: pointer;
}
.ls-mode-chip.heat {
  border-color: var(--ls-tone-warm);
  color: var(--ls-tone-warm);
  background: color-mix(in oklab, var(--ls-tone-warm) 12%, transparent);
}
.ls-switch {
  position: relative;
  width: 30px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-pill);
  background: var(--hairline);
  cursor: pointer;
  transition: background 0.15s ease;
}
.ls-switch span {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--text-on-accent);
  transition: transform 0.16s ease;
}
.ls-switch.on {
  background: var(--ls-tone-live);
  border-color: var(--ls-tone-live);
}
.ls-switch.on span {
  background: var(--surface-solid);
  transform: translateX(12px);
}

/* --------------------------------------------------------- layer filters */

.ls-layer-filters {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.3rem;
}
.ls-layer-filters select {
  min-width: 0;
  padding: 0.32rem 0.4rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.64rem;
  text-overflow: ellipsis;
}
.ls-layer-filters select:last-child {
  grid-column: 1 / -1;
}
.ls-filter-state {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.3rem 0.4rem 0.3rem 0.55rem;
  border: 1px solid color-mix(in oklab, var(--ls-tone-live) $1, transparent);
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--ls-tone-live) $1, transparent);
  font-size: 0.58rem;
  color: var(--ls-tone-live);
}
.ls-filter-state span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-filter-state button {
  flex: 0 0 auto;
  padding: 0.18rem 0.45rem;
  border: 1px solid color-mix(in oklab, var(--ls-tone-live) $1, transparent);
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--ls-tone-live) 12%, transparent);
  color: inherit;
  font-size: 0.58rem;
  cursor: pointer;
}

/* ---------------------------------------------------------- info cards */

/* The rail gives the panel a fixed 700 px lane. Without a height cap the card
   stack grew past the viewport and the later cards could never be reached, so
   the panel becomes a flex column and its own inner scroller. */
@media (min-width: 768px) {
  #live-sources-panel {
    display: flex;
    min-height: 0;
    max-height: 100%;
    flex-direction: column;
  }
  #live-sources-panel :deep(.live-sources-panel-inner) {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* Cards scroll under the title instead of showing through it. */
  #live-sources-panel :deep(.ui-panel__head) {
    position: sticky;
    top: 0;
    z-index: 2;
    background: color-mix(in oklab, var(--surface-solid) 94%, transparent) !important;
    backdrop-filter: blur(12px);
  }
}

.ls-info-cards {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.35rem;
}
.ls-info-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.55rem 0.6rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-card);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.085), rgba(255, 255, 255, 0.025)),
    rgba(12, 17, 24, 0.5);
  box-shadow: 0 1px 0 color-mix(in oklab, var(--hairline) 75%, transparent) inset;
  font-variant-numeric: tabular-nums;
}
.ls-info-head {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.5rem;
}
.ls-info-glyph {
  display: grid;
  flex: 0 0 auto;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--ls-accent) 20%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--ls-accent) 40%, transparent);
  font-size: 0.95rem;
}
.ls-info-title {
  min-width: 0;
  flex: 1 1 auto;
}
.ls-info-title h4 {
  margin: 0;
  overflow: hidden;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-info-title p {
  margin: 0.1rem 0 0;
  overflow: hidden;
  font-size: 0.58rem;
  color: var(--ls-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-info-volume {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.05rem;
}
.ls-info-volume strong {
  font-size: 1.2rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.05;
  color: var(--ls-accent);
}
.ls-info-volume span {
  font-size: 0.54rem;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--ls-muted);
}
.ls-info-facts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.3rem;
  margin: 0;
}
.ls-info-facts > div {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.18rem;
  padding: 0.34rem 0.42rem;
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline) 56%, transparent);
}
.ls-info-facts > div.wide {
  grid-column: 1 / -1;
}
.ls-info-facts dt {
  font-size: 0.53rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ls-muted);
}
.ls-info-facts dd {
  display: flex;
  min-width: 0;
  margin: 0;
  align-items: center;
  font-size: 0.68rem;
  font-weight: 500;
}
.ls-info-mode {
  padding: 0.12rem 0.45rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--hairline) 75%, transparent);
  color: inherit;
  font: inherit;
  font-size: 0.6rem;
  cursor: pointer;
}
.ls-info-mode.heat {
  border-color: var(--ls-tone-warm);
  color: var(--ls-tone-warm);
  background: color-mix(in oklab, var(--ls-tone-warm) 12%, transparent);
}
.ls-info-measure {
  width: 100%;
  min-width: 0;
  padding: 0.14rem 0.25rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline) 75%, transparent);
  color: inherit;
  font: inherit;
  font-size: 0.6rem;
}
.ls-info-range,
.ls-info-unit {
  margin-left: 0.16rem;
  font-size: 0.56rem;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--ls-muted);
}
.ls-info-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-info-card.hidden {
  border-style: dashed;
  opacity: 0.64;
}
.ls-info-hidden {
  margin-left: 0.35rem;
  padding: 0.04rem 0.32rem;
  border-radius: var(--radius-pill);
  background: var(--hairline-strong);
  font-size: 0.5rem;
  font-weight: 500;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--ls-muted);
  vertical-align: middle;
}
.ls-info-histogram {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.22rem;
  padding: 0.34rem 0.42rem 0.3rem;
  border-radius: var(--radius-control);
  background: color-mix(in oklab, var(--hairline) 56%, transparent);
}
.ls-hist-caption {
  margin: 0 0 0.05rem;
  overflow: hidden;
  font-size: 0.54rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ls-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-info-histogram.empty {
  justify-content: center;
  min-height: 46px;
  border: 1px dashed var(--ls-line);
  background: transparent;
}
.ls-hist-empty {
  margin: 0;
  font-size: 0.6rem;
  line-height: 1.35;
  color: var(--ls-muted);
}
.ls-hist-bars {
  display: flex;
  height: 34px;
  align-items: flex-end;
  gap: 2px;
}
.ls-hist-bar {
  flex: 1 1 0;
  min-width: 2px;
  border-radius: 3px 3px 1px 1px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--ls-accent) 88%, white),
    color-mix(in srgb, var(--ls-accent) 48%, transparent)
  );
}
.ls-hist-bar.empty {
  background: var(--hairline-strong);
}
.ls-hist-bar.active {
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--ls-accent) 60%, white),
    color-mix(in srgb, var(--ls-accent) 90%, transparent)
  );
}
.ls-hist-bar:focus-visible {
  outline: 2px solid var(--text-on-accent);
  outline-offset: 1px;
  border-radius: 4px;
}
.ls-hist-scale {
  display: flex;
  min-width: 0;
  justify-content: space-between;
  gap: 0.4rem;
  font-size: 0.54rem;
  color: var(--ls-muted);
  font-variant-numeric: tabular-nums;
}
.ls-hist-scale span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-hist-scale span:nth-child(2) {
  flex: 0 0 auto;
  font-weight: 600;
  color: color-mix(in srgb, var(--ls-accent) 80%, white);
}

/* ------------------------------------------------------------ empty state */

.ls-empty {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  align-items: flex-start;
  padding: 0.9rem 0.8rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background:
    linear-gradient(180deg, var(--hairline), rgba(255, 255, 255, 0.02)),
    color-mix(in oklab, var(--surface-solid) 55%, transparent);
}
.ls-empty-glyph {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius-control);
  background: var(--hairline);
  font-size: 1rem;
}
.ls-empty strong {
  font-size: 0.78rem;
  font-weight: 600;
}
.ls-empty p {
  margin: 0;
  font-size: 0.66rem;
  line-height: 1.45;
  color: var(--ls-muted);
}
.ls-empty-reset {
  align-self: stretch;
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--hairline);
  color: inherit;
  font-size: 0.66rem;
  cursor: pointer;
}
.ls-empty-reset:hover {
  background: var(--hairline-strong);
}

/* --------------------------------------------------------- focus states */

.live-sources :focus-visible,
.ls-globe-card :focus-visible {
  outline: 2px solid var(--text-on-accent);
  outline-offset: 2px;
  border-radius: var(--radius-control);
}

/* ------------------------------------------------------------- freshness */

.ls-freshness {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-row);
  background: var(--ls-surface);
}
.ls-freshness-head {
  display: flex;
  justify-content: space-between;
  gap: 0.4rem;
  font-size: 0.56rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ls-muted);
}
.ls-freshness ul {
  display: flex;
  gap: 0.25rem;
  margin: 0;
  padding: 0 0 0.05rem;
  overflow-x: auto;
  list-style: none;
  scrollbar-width: thin;
}
.ls-freshness li {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 0.22rem;
  padding: 0.2rem 0.4rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--hairline) 50%, transparent);
  font-size: 0.6rem;
  white-space: nowrap;
}
.ls-freshness-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ls-accent);
  box-shadow: 0 0 6px var(--ls-accent);
}
.ls-freshness-glyph {
  font-size: 0.62rem;
}
.ls-freshness-name {
  color: color-mix(in oklab, var(--text-body) 78%, transparent);
}
.ls-freshness-age {
  color: var(--ls-muted);
}

/* ---------------------------------------------------------- heat legend */

.ls-heat-legend {
  --ls-heat: var(--ls-tone-warm);
  position: fixed;
  right: 24px;
  bottom: 132px;
  z-index: 5200;
  display: flex;
  width: 208px;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.55rem 0.65rem;
  border: 1px solid var(--hairline-strong);
  border-radius: var(--radius-row);
  background: linear-gradient(
    180deg,
    rgba(10, 15, 22, 0.92),
    color-mix(in oklab, var(--surface-solid) 82%, transparent)
  );
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(18px) saturate(130%);
  pointer-events: none;
}
.ls-heat-legend header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.58rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: color-mix(in oklab, var(--text-body) 60%, transparent);
}
.ls-heat-legend header strong {
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0;
  color: var(--text-on-accent);
  font-variant-numeric: tabular-nums;
}
.ls-heat-scale {
  height: 10px;
  border-radius: var(--radius-pill);
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--ls-heat) 8%, transparent),
    color-mix(in srgb, var(--ls-heat) 45%, transparent),
    var(--ls-heat)
  );
  box-shadow: 0 0 0 1px var(--hairline-strong) inset;
}
.ls-heat-labels {
  display: flex;
  justify-content: space-between;
  font-size: 0.56rem;
  color: color-mix(in oklab, var(--text-body) 55%, transparent);
}
.ls-heat-caption {
  margin: 0.18rem 0 0;
  font-size: 0.55rem;
  line-height: 1.3;
  color: color-mix(in oklab, var(--text-body) 55%, transparent);
}

/* A crossing replaces the gradient with a 3×3 grid of class pairs: each cell
   names both classes and carries its real point count. */
.ls-heat-legend.bivariate {
  width: min(312px, calc(100vw - 24px));
}
.ls-bivariate-axis {
  display: flex;
  justify-content: space-between;
  gap: 0.4rem;
  font-size: 0.53rem;
  line-height: 1.3;
  color: color-mix(in oklab, var(--text-body) 60%, transparent);
}
.ls-bivariate-axis span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-bivariate-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
}
.ls-bivariate-cell {
  display: flex;
  min-height: 42px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border-radius: var(--radius-control);
  background: var(--cell);
  color: var(--ink, var(--surface-solid));
  box-shadow: 0 0 0 1px var(--hairline) inset;
}
.ls-bivariate-cell strong {
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.ls-bivariate-cell small {
  max-width: 100%;
  overflow: hidden;
  font-size: 0.46rem;
  line-height: 1.1;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.82;
}

/* Density below the 3×3: the same crossing, six equal-width bins per axis.
   The legend ignores pointer events, so the interactive block re-enables them. */
.ls-density {
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
  margin-top: 0.1rem;
  padding-top: 0.38rem;
  border-top: 1px solid var(--hairline-strong);
  pointer-events: auto;
}
.ls-density-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.4rem;
  font-size: 0.53rem;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.62);
}
.ls-density-head strong {
  font-size: 0.64rem;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
  color: var(--text-on-accent);
}
.ls-density-axis {
  display: flex;
  flex-direction: column;
  gap: 0.08rem;
  font-size: 0.49rem;
  line-height: 1.25;
  color: color-mix(in oklab, var(--text-body) 50%, transparent);
}
.ls-density-axis span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-density-grid {
  display: grid;
  width: 174px;
  margin: 0.1rem auto 0;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 2px;
}
.ls-density-cell {
  display: grid;
  aspect-ratio: 1;
  place-items: center;
  padding: 0;
  border: 1px solid var(--hairline);
  border-radius: 3px;
  background: color-mix(
    in srgb,
    var(--ls-heat) var(--share, 0%),
    color-mix(in oklab, var(--hairline) 50%, transparent)
  );
  color: var(--ink, var(--text-on-accent));
  font: inherit;
  font-size: 0.49rem;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  cursor: crosshair;
}
.ls-density-cell:hover,
.ls-density-cell:focus-visible {
  position: relative;
  z-index: 1;
  border-color: color-mix(in oklab, var(--text-body) 85%, transparent);
  outline: 1px solid rgba(255, 255, 255, 0.7);
  outline-offset: 1px;
}
.ls-density-readout {
  min-height: 1.9em;
  font-size: 0.51rem;
  line-height: 1.25;
  color: color-mix(in oklab, var(--text-body) 72%, transparent);
}
.ls-density-readout strong {
  font-weight: 600;
  color: var(--text-on-accent);
}

/* A phone sheet covers the bottom two thirds of the globe: the key moves under
   the title bar instead of sitting on the panel controls it describes. */
body.mobile-shell[data-mobile-sheet] .ls-heat-legend {
  top: 74px;
  bottom: auto;
}
.ls-heat-families {
  display: flex;
  max-height: 3.6rem;
  flex-direction: column;
  gap: 0.12rem;
  margin: 0;
  padding: 0;
  overflow: hidden;
  list-style: none;
}
.ls-heat-families li {
  display: flex;
  min-width: 0;
  max-width: 100%;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.58rem;
  color: color-mix(in oklab, var(--text-body) 72%, transparent);
}
.ls-heat-glyph {
  flex: 0 0 auto;
  font-size: 0.62rem;
}
.ls-heat-count {
  flex: 0 0 auto;
  margin-left: auto;
  color: color-mix(in oklab, var(--text-body) 50%, transparent);
  font-variant-numeric: tabular-nums;
}
.ls-heat-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  box-shadow: 0 0 6px currentColor;
}
.ls-heat-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ls-heat-more {
  font-variant-numeric: tabular-nums;
  opacity: 0.75;
  padding-top: 0.05rem;
}
.ls-heat-legend p {
  margin: 0;
  font-size: 0.6rem;
  color: rgba(255, 255, 255, 0.66);
}

/* --------------------------------------------------------- globe card */

.ls-globe-card {
  --ls-line: var(--hairline-strong);
  max-height: min(72vh, 460px);
  overflow-y: auto;
  --ls-surface: color-mix(in oklab, var(--hairline) 75%, transparent);
  --ls-muted: rgba(255, 255, 255, 0.58);
  position: fixed;
  z-index: 5600;
  display: flex;
  width: 300px;
  flex-direction: column;
  gap: 0.55rem;
  padding: 0.7rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-card);
  background:
    linear-gradient(180deg, var(--hairline-strong), color-mix(in oklab, var(--hairline) 38%, transparent)),
    rgba(10, 14, 20, 0.82);
  box-shadow:
    0 22px 54px rgba(0, 0, 0, 0.5),
    0 1px 0 var(--hairline) inset;
  backdrop-filter: blur(18px) saturate(140%);
  font-variant-numeric: tabular-nums;
}
.ls-globe-card .ls-card-facts {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.3rem;
}
.ls-globe-close {
  position: absolute;
  top: 0.4rem;
  right: 0.45rem;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--ls-line);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.3);
  color: inherit;
  font-size: 0.8rem;
  line-height: 1;
  cursor: pointer;
}
.ls-globe-card .ls-card-title {
  padding-right: 1.4rem;
}

@media (max-width: 720px) {
  /* Fingers, not cursors: the filter selects, the reset pill and the card
     controls were sized for a desktop rail. Rows keep their density. */
  .ls-layer-filters select {
    min-height: 40px;
    font-size: 0.72rem;
  }
  .ls-filter-state {
    min-height: 36px;
  }
  .ls-filter-state button {
    min-height: 30px;
    padding: 0.2rem 0.65rem;
  }
  .ls-info-mode {
    min-height: 32px;
    padding: 0.28rem 0.65rem;
    font-size: 0.66rem;
  }
  .ls-info-measure {
    min-height: 34px;
    font-size: 0.68rem;
  }
  .ls-layer-measure {
    min-height: 30px;
  }
  .ls-mode-chip {
    min-height: 30px;
  }
  .ls-heat-legend {
    right: 12px;
    bottom: 150px;
    width: min(200px, calc(100vw - 24px));
    max-height: 148px;
    overflow: hidden;
  }
  /* The crossing grid must stay whole: three rows and a caption do not fit the
     mono-measure height cap, and clipping a cell would hide real counts. */
  .ls-heat-legend.bivariate {
    bottom: 164px;
    max-height: none;
    overflow: visible;
  }
  .ls-heat-legend.bivariate .ls-bivariate-cell {
    min-height: 34px;
  }
  .ls-heat-legend .ls-heat-families {
    max-height: 3.6rem;
  }
  .ls-globe-card {
    max-height: 58vh;
    overflow-y: auto;
    padding-bottom: 0.9rem;
  }
}
/* -------------------------------------------------- query bar and sorting */

.ls-query-bar {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.4rem 0.1rem 0.5rem;
  background: linear-gradient(
    180deg,
    rgba(10, 15, 22, 0.97),
    rgba(10, 15, 22, 0.9)
  );
  backdrop-filter: blur(14px);
}
.ls-query-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}
.ls-sort {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  margin-left: auto;
  font-size: 0.62rem;
  color: var(--ls-muted);
}
.ls-sort select {
  padding: 0.25rem 0.35rem;
  border: 1px solid var(--ls-line);
  border-radius: var(--radius-control);
  background: var(--ls-surface);
  color: inherit;
  font-size: 0.66rem;
}
.ls-filter-clear {
  padding: 0.3rem 0.55rem;
  border: 1px solid var(--ls-tone-live);
  border-radius: var(--radius-pill);
  background: color-mix(in oklab, var(--ls-tone-live) 12%, transparent);
  color: var(--ls-tone-live);
  font-size: 0.64rem;
  cursor: pointer;
}
.ls-filter-clear:hover {
  background: color-mix(in oklab, var(--ls-tone-live) $1, transparent);
}
.ls-filter-clear:focus-visible {
  outline: 2px solid var(--ls-tone-live);
  outline-offset: 2px;
}

/* ----------------------------------------------------- active row, errors */

.live-sources-window:focus-visible {
  outline: 2px solid var(--ls-tone-live);
  outline-offset: 2px;
}
.live-sources-row.active {
  background: var(--hairline-strong);
  box-shadow: inset 2px 0 0 var(--ls-tone-live);
}
.live-sources-row.failed .live-sources-name {
  color: var(--ls-tone-warm);
}
.ls-row-error {
  flex: 0 0 auto;
  color: var(--ls-tone-warm);
  font-size: 0.7rem;
}
.live-sources-row:focus-visible {
  outline: 1px solid var(--ls-tone-live);
  outline-offset: -2px;
}

/* The panel is mostly reading: no transition may delay a row or a chip. */
@media (prefers-reduced-motion: reduce) {
  .live-sources,
  .live-sources-row,
  .ls-chip,
  .ls-tabs button,
  .ls-filter-clear,
  .ls-sort select,
  .ls-freshness li,
  .ls-freshness-dot {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}
</style>
