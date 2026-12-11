import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';

/**
 * Les trois vues de marché, en un seul fichier.
 *
 * `market-cells`, `market-routes` et `market-reference` montrent le même livre
 * d'entreprises : la sectorisation, une tournée planifiée, et l'écart au poids
 * de référence. Les serveurs (`/api/intel/territory`, `/tour`, `/reference`)
 * font le calcul ; ce fichier ne recalcule rien, il dessine.
 *
 * Une seule vie pour les trois vues : une source, une collection, un cycle
 * enable/disable/update/destroy, un seul relevé d'erreur. Les identifiants
 * publics (`market-cells`, `market-routes`, `market-reference`) ne changent
 * pas : ce sont les mêmes entrées de catalogue, servies par un seul fichier.
 */

// --- Sectorisation : la grille partagée avec le serveur -------------------

export const MARKET_CELLS_LAYER_ID = 'market-cells';
export const DEFAULT_CELL_KM = 2;

/** Degree size of a cell of `cellKm` at a latitude, as the server computes it. */
export function cellSizeDegrees(cellKm, lat) {
  const size = Number(cellKm) > 0 ? Number(cellKm) : DEFAULT_CELL_KM;
  return {
    latDeg: size / 111.32,
    lonDeg: size / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))),
  };
}

/** Bounds of the grid cell whose centre the server returned. */
export function cellBounds(lat, lon, cellKm = DEFAULT_CELL_KM) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const { latDeg, lonDeg } = cellSizeDegrees(cellKm, lat);
  return {
    west: lon - lonDeg / 2,
    south: lat - latDeg / 2,
    east: lon + lonDeg / 2,
    north: lat + latDeg / 2,
  };
}

/** Opacity from a cell's share of the book: dense cells read stronger. */
export function cellAlpha(share) {
  const value = Number.isFinite(share) ? share : 0;
  return Math.max(0.12, Math.min(0.72, 0.12 + value * 6));
}

export const MARKET_CELLS_COLOR = '#7fe3ff';

// --- Tournée : le tracé d'un plan calculé par le serveur ------------------

export const MARKET_ROUTES_LAYER_ID = 'market-routes';
export const MARKET_ROUTES_COLOR = '#7df0a4';

/** A long tour is drawn thinner so overlapping legs stay readable. */
export function routeWidth(km) {
  const distance = Number.isFinite(km) ? km : 0;
  return Math.max(2, Math.min(7, 7 - Math.log10(distance + 1) * 1.4));
}

/** Whether a tour is worth drawing: two located stops and a distance. */
export function drawableRoute(tour) {
  return Boolean(
    tour &&
    Array.isArray(tour.stops) &&
    tour.stops.length > 1 &&
    tour.stops.every(
      (stop) => Number.isFinite(stop.lat) && Number.isFinite(stop.lon),
    ) &&
    Number.isFinite(tour.km),
  );
}

// --- Réel contre référence : comment un indice se lit ---------------------

export const MARKET_REFERENCE_LAYER_ID = 'market-reference';

export const MARKET_REFERENCE_COLORS = Object.freeze({
  over: '#ffb14e',
  under: '#7fe3ff',
  aligned: '#9ca6b0',
});

/** Amber where the book is heavier than the reference, cyan where lighter. */
export function deviationColor(index) {
  // `Number(null)` is 0, which would read as "under-represented": a missing
  // index must stay neutral instead.
  if (index === null || index === undefined)
    return MARKET_REFERENCE_COLORS.aligned;
  const value = Number(index);
  if (!Number.isFinite(value)) return MARKET_REFERENCE_COLORS.aligned;
  if (value >= 1.2) return MARKET_REFERENCE_COLORS.over;
  if (value <= 0.8) return MARKET_REFERENCE_COLORS.under;
  return MARKET_REFERENCE_COLORS.aligned;
}

/** A bigger point means a bigger surprise, in either direction. */
export function deviationSize(index) {
  if (index === null || index === undefined) return 7;
  const value = Number(index);
  if (!Number.isFinite(value) || value <= 0) return 7;
  const magnitude = Math.abs(Math.log(value));
  return Math.max(7, Math.min(19, Math.round(7 + magnitude * 8)));
}

export function deviationLabel(row) {
  const points = Number(row?.points);
  const index = Number(row?.index);
  if (!Number.isFinite(points) || !Number.isFinite(index)) return '';
  const sign = points > 0 ? '+' : '';
  return `${sign}${points.toFixed(1)} pts · ×${index.toFixed(2)}`;
}

// --- La vie commune des trois vues ---------------------------------------

/**
 * One market view: one data source, one overlay source, one read at a time.
 *
 * The view never computes the book: `fetchData` reads a same-origin route and
 * `draw` repeats what it returned. A view that recomputed a share would be a
 * second engine, and the two would drift.
 */
function createMarketView({
  overlayHost,
  fetchImpl,
  id,
  name,
  icon,
  source,
  updateInterval,
  emptyMessage,
  loadedMessage,
  unavailableMessage,
  fetchData,
  draw,
  isLoaded,
  emptyState,
  statsOf,
  recordsOf,
}) {
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  let data = emptyState();
  let statusMessage = emptyMessage;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function render() {
    if (!dataSource) return;
    dataSource.entities.removeAll();
    const composed = draw({ collection: dataSource, data }) || {};
    const entries = Array.isArray(composed.entries) ? composed.entries : [];
    if (enabled) overlayHost.setEntries(id, entries, composed.options);
  }

  function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        data = await fetchData();
        error = null;
        statusMessage = isLoaded(data) ? loadedMessage : emptyMessage;
      } catch (failure) {
        data = emptyState();
        error = failure;
        statusMessage = unavailableMessage;
      } finally {
        lastUpdate = Date.now();
        inflight = null;
      }
      render();
      return true;
    })();
    return inflight;
  }

  return {
    id,
    name,
    icon,
    // Each view is derived from the same book and opened from the
    // Intelligence bar; a second panel row would read as another source.
    showInTogglePanel: false,
    source,
    updateInterval,

    getSourceAvailability() {
      return { available: true, source: id, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      dataSource = new Cesium.CustomDataSource(id);
      dataSource.show = false;
      viewer.dataSources.add(dataSource);
      overlayHost.setVisible(id, false);
    },

    enable() {
      enabled = true;
      if (dataSource) dataSource.show = true;
      overlayHost.setVisible(id, true);
      render();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (dataSource) dataSource.show = false;
      overlayHost.clearSource(id);
      overlayHost.setVisible(id, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      data = emptyState();
      overlayHost.clearSource(id);
      overlayHost.setVisible(id, false);
      if (dataSource && viewer) viewer.dataSources.remove(dataSource, true);
      dataSource = null;
      viewer = null;
    },

    getStats() {
      return {
        ...statsOf(data),
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return recordsOf(data, maxCount);
    },

    /** Read again and redraw; the study setters use it. */
    load,

    /** The payload the last read returned, for the study setters' callers. */
    data: () => data,
  };
}

// --- Sectorisation --------------------------------------------------------

/**
 * Sectorisation, as a layer. Each occupied map cell is drawn at the size the
 * server counted it, coloured by density; the densest cells carry their count.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createMarketCellsLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('The sectorisation layer requires an overlay host');
  let cellKm = DEFAULT_CELL_KM;
  let sector = null;

  const view = createMarketView({
    overlayHost,
    fetchImpl,
    id: MARKET_CELLS_LAYER_ID,
    name: 'Market Cells',
    icon: '▦',
    source: 'Business book · local analysis',
    updateInterval: 60_000,
    emptyMessage: msg('No sectorisation yet. Build one from the Intelligence bar.'),
    loadedMessage: msg('Sectorisation loaded'),
    unavailableMessage: msg('Sectorisation unavailable'),
    async fetchData() {
      const params = new URLSearchParams({ cellKm: String(cellKm) });
      if (sector) params.set('sector', sector);
      const response = await fetchImpl(`/api/intel/territory?${params}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      return { cells: Array.isArray(payload.cells) ? payload.cells : [] };
    },
    draw({ collection, data }) {
      const color = Cesium.Color.fromCssColorString(MARKET_CELLS_COLOR);
      for (const cell of data.cells.slice(0, 800)) {
        const bounds = cellBounds(cell.lat, cell.lon, cellKm);
        if (!bounds) continue;
        collection.entities.add({
          id: `market-cell:${cell.key}`,
          rectangle: {
            coordinates: Cesium.Rectangle.fromDegrees(
              bounds.west,
              bounds.south,
              bounds.east,
              bounds.north,
            ),
            height: 0,
            material: color.withAlpha(cellAlpha(cell.share)),
            outline: true,
            outlineColor: color.withAlpha(0.55),
          },
          properties: {
            count: cell.count,
            revenue: cell.revenue,
            dominantSector: cell.dominantSector,
            share: cell.share,
          },
        });
      }
      const entries = [];
      for (const cell of data.cells.slice(0, 24)) {
        entries.push({
          id: cell.key,
          position: Cesium.Cartesian3.fromDegrees(cell.lon, cell.lat),
          variant: 'label',
          title: String(cell.count),
          accent: MARKET_CELLS_COLOR,
          priority: 24 - entries.length,
          collisionGroup: 'ambient-label',
          paintLane: 'ambient-label',
          interactive: false,
          edgeFade: 'keyhole',
          horizonCull: true,
          terrainOcclusion: false,
          gapPx: 12,
          verticalOnly: true,
          placement: 'above',
        });
      }
      return {
        entries,
        options: { cohortLimit: 24, collisionCapacity: 24, moving: false },
      };
    },
    isLoaded: (data) => data.cells.length > 0,
    emptyState: () => ({ cells: [] }),
    statsOf: (data) => ({ count: data.cells.length, cellKm, sector }),
    recordsOf: (data, maxCount) =>
      data.cells.slice(0, maxCount).map((cell) => ({ ...cell })),
  });

  return {
    ...view,
    /** Re-run the study with another cell size or sector, then redraw. */
    setStudy({ cellKm: nextCellKm = cellKm, sector: nextSector = sector } = {}) {
      cellKm = Number(nextCellKm) > 0 ? Number(nextCellKm) : DEFAULT_CELL_KM;
      sector = nextSector || null;
      return view.load();
    },
    getCells() {
      return view.data().cells.slice();
    },
  };
}

// --- Tournée --------------------------------------------------------------

/**
 * Plans de tournée, as a layer. The ordered stops and the distance are computed
 * by `/api/intel/tour`; the layer draws the line, the numbered stops and the
 * distance, and nothing else.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createMarketRoutesLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost) throw new TypeError('The route layer requires an overlay host');
  let study = { city: null, sector: null, speedKmH: 40, maxStops: 25 };

  const view = createMarketView({
    overlayHost,
    fetchImpl,
    id: MARKET_ROUTES_LAYER_ID,
    name: 'Market Routes',
    icon: '⇢',
    source: 'Business book · local route planning',
    updateInterval: 120_000,
    emptyMessage: msg('No route yet. Plan one from the Intelligence bar.'),
    loadedMessage: msg('Route planned from the Intelligence bar'),
    unavailableMessage: msg('Route planning unavailable'),
    async fetchData() {
      const params = new URLSearchParams({
        speedKmH: String(study.speedKmH || 40),
        maxStops: String(study.maxStops || 25),
      });
      if (study.city) params.set('city', study.city);
      if (study.sector) params.set('sector', study.sector);
      const response = await fetchImpl(`/api/intel/tour?${params}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    },
    draw({ collection, data }) {
      const entries = [];
      if (!drawableRoute(data)) return { entries };
      const color = Cesium.Color.fromCssColorString(MARKET_ROUTES_COLOR);
      collection.entities.add({
        id: `${MARKET_ROUTES_LAYER_ID}:line`,
        polyline: {
          positions: data.stops.map((stop) =>
            Cesium.Cartesian3.fromDegrees(stop.lon, stop.lat),
          ),
          width: routeWidth(data.km),
          material: color.withAlpha(0.85),
          clampToGround: true,
        },
      });
      for (const stop of data.stops) {
        collection.entities.add({
          id: `${MARKET_ROUTES_LAYER_ID}:stop:${stop.order}`,
          position: Cesium.Cartesian3.fromDegrees(stop.lon, stop.lat),
          point: {
            pixelSize: stop.order === 1 ? 11 : 8,
            color: stop.order === 1 ? color : color.withAlpha(0.75),
            outlineColor: Cesium.Color.BLACK.withAlpha(0.85),
            outlineWidth: 1.5,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: 2500,
          },
          properties: { order: stop.order, name: stop.name, city: stop.city },
        });
        entries.push({
          id: `route-stop:${stop.order}`,
          position: Cesium.Cartesian3.fromDegrees(stop.lon, stop.lat),
          variant: 'label',
          title: `${stop.order}. ${String(stop.name || '').slice(0, 38)}`,
          accent: MARKET_ROUTES_COLOR,
          priority: 100 - stop.order,
          collisionGroup: 'ambient-label',
          paintLane: 'ambient-label',
          interactive: false,
          edgeFade: 'keyhole',
          horizonCull: true,
          terrainOcclusion: false,
          gapPx: 12,
          verticalOnly: true,
          placement: 'above',
        });
      }
      return {
        entries,
        options: { cohortLimit: 40, collisionCapacity: 40, moving: false },
      };
    },
    isLoaded: (data) => drawableRoute(data),
    emptyState: () => null,
    statsOf: (data) => ({
      stops: data?.stops?.length || 0,
      km: data?.km ?? null,
      minutes: data?.minutes ?? null,
      city: study.city,
      sector: study.sector,
    }),
    recordsOf: (data, maxCount) =>
      data?.stops ? data.stops.slice(0, maxCount).map((stop) => ({ ...stop })) : [],
  });

  return {
    ...view,
    setStudy(next = {}) {
      study = { ...study, ...next };
      return view.load();
    },
    getTour() {
      const tour = view.data();
      return tour ? { ...tour, stops: tour.stops.slice() } : null;
    },
  };
}

// --- Réel contre référence ------------------------------------------------

/**
 * Where the book is heavier or lighter than the population it serves.
 *
 * One point per reference city, amber when the observed share exceeds the
 * theoretical one, cyan when it falls short, sized by the gap's magnitude. The
 * numbers (and their `basis`) come from `/api/intel/reference`.
 *
 * @param {{overlayHost: object, fetchImpl?: Function}} options
 */
export function createMarketReferenceLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('The reference layer requires an overlay host');
  let study = { weight: 'population', sector: null };

  const view = createMarketView({
    overlayHost,
    fetchImpl,
    id: MARKET_REFERENCE_LAYER_ID,
    name: 'Market vs Reference',
    icon: '◑',
    source: 'Business book · population and GDP reference',
    updateInterval: 120_000,
    emptyMessage: msg('No reference comparison yet. Open the Intelligence bar.'),
    loadedMessage: msg('Reference comparison loaded'),
    unavailableMessage: msg('Reference comparison unavailable'),
    async fetchData() {
      const params = new URLSearchParams({
        weight: study.weight || 'population',
      });
      if (study.sector) params.set('sector', study.sector);
      const response = await fetchImpl(`/api/intel/reference?${params}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      return { rows: Array.isArray(payload.rows) ? payload.rows : [] };
    },
    draw({ collection, data }) {
      const located = data.rows.filter(
        (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
      );
      for (const row of located) {
        collection.entities.add({
          id: `${MARKET_REFERENCE_LAYER_ID}:${row.name}`,
          position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
          point: {
            pixelSize: deviationSize(row.index),
            color: Cesium.Color.fromCssColorString(deviationColor(row.index)),
            outlineColor: Cesium.Color.BLACK.withAlpha(0.85),
            outlineWidth: 1.5,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: 2500,
          },
          properties: {
            city: row.name,
            observed: row.observed,
            observedShare: row.observedShare,
            theoreticalShare: row.theoreticalShare,
            points: row.points,
            index: row.index,
            basis: row.basis,
          },
        });
      }
      const entries = [];
      for (const row of located.slice(0, 20)) {
        entries.push({
          id: `reference:${row.name}`,
          position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
          variant: 'label',
          title: `${row.name} ${deviationLabel(row)}`,
          accent: deviationColor(row.index),
          priority: 20 - entries.length,
          collisionGroup: 'ambient-label',
          paintLane: 'ambient-label',
          interactive: false,
          edgeFade: 'keyhole',
          horizonCull: true,
          terrainOcclusion: false,
          gapPx: 12,
          verticalOnly: true,
          placement: 'above',
        });
      }
      return {
        entries,
        options: { cohortLimit: 20, collisionCapacity: 20, moving: false },
      };
    },
    isLoaded: (data) => data.rows.length > 0,
    emptyState: () => ({ rows: [] }),
    statsOf: (data) => ({
      cities: data.rows.length,
      weight: study.weight,
      sector: study.sector,
    }),
    recordsOf: (data, maxCount) =>
      data.rows.slice(0, maxCount).map((row) => ({ ...row })),
  });

  return {
    ...view,
    setStudy(next = {}) {
      study = { ...study, ...next };
      return view.load();
    },
    getRows() {
      return view.data().rows.slice();
    },
  };
}
