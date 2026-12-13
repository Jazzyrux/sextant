/**
 * La couche du catalogue worldmonitor repris.
 *
 * One layer, one selection: the panel chooses a catalogue entry, the layer
 * reads `/api/world/read?id=<entry>` and draws the points the source returned.
 * A layer that needs a key, or whose source ships a bundled dataset, draws
 * nothing and says why through `getSourceAvailability`.
 *
 * The count in `getStats()` is the number of points the source returned at the
 * last read. It is never a placeholder.
 */
import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import { worldEntry } from '../../worldFeeds/registry.mjs';
import { readWorldEntry } from '../../worldFeeds/readSource.js';

const EMPTY = msg('No point for this layer right now.');
const LOADED = msg('Catalogue layer loaded');
const UNAVAILABLE = msg('Catalogue layer unavailable');
const READ_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Les points qu'une liste rend dessinables : tous ceux qui portent une position.
 *
 * Aucun plafond. Une couche de 43 247 canaux se dessine à 43 247 points ; un
 * relevé qui en porte moins est un défaut de lecture, déclaré par son `limite`,
 * jamais une coupe silencieuse au rendu.
 */
export function drawableOf(points = []) {
  return (Array.isArray(points) ? points : []).filter(
    (point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lon),
  );
}

function safeColor(value) {
  try {
    return Cesium.Color.fromCssColorString(value);
  } catch {
    return Cesium.Color.WHITE;
  }
}

/**
 * @param {{fetchImpl?: Function, entryId?: string}} [options]
 */
export function createWorldFeedsLayer({
  fetchImpl = (...args) => fetch(...args),
  entryId = 'natural',
} = {}) {
  let viewer = null;
  let collection = null;
  let enabled = false;
  let entry = entryId;
  let points = [];
  let count = 0;
  let unit = '';
  let lastRead = null;
  let error = null;
  let statusMessage = EMPTY;
  let inflight = null;
  let color = null;
  // Le rendu courant : les quatre formes que la fiche peut autoriser.
  let renderMode = 'points';
  let cellKm = 1;

  function selected() {
    return worldEntry(entry);
  }

  function availability() {
    const chosen = selected();
    if (!chosen)
      return { available: false, source: entry, reason: 'entree inconnue' };
    if (chosen.access !== 'live')
      return {
        available: false,
        source: chosen.id,
        reason: chosen.reason || 'entree non lisible ici',
      };
    return { available: true, source: chosen.id, reason: null };
  }

  /** La valeur numérique d'un point, quand la source en publie une. */
  function valueOf(point) {
    for (const key of ['value', 'capacity', 'count', 'spots', 'nb_places', 'total']) {
      const value = Number(point?.[key]);
      if (Number.isFinite(value) && value > 0) return value;
    }
    return null;
  }

  /** Les points valides, une fois pour toutes : rien n'est dessiné sans position. */
  function drawable() {
    return drawableOf(points);
  }

  function addPoint(lon, lat, pixelSize, alpha, id) {
    collection.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat),
      pixelSize,
      color: color.withAlpha(alpha),
      outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
      outlineWidth: 1,
      disableDepthTestDistance: 2500,
      id,
    });
  }

  /** La maille : une case par groupe de points, au centre de la case. */
  function gridOf(list) {
    const stepLat = cellKm / 111.32;
    const meanLat =
      list.reduce((sum, point) => sum + point.lat, 0) / Math.max(1, list.length);
    const stepLon = stepLat / Math.max(0.01, Math.cos((meanLat * Math.PI) / 180));
    const cells = new Map();
    for (const point of list) {
      const row = Math.floor(point.lat / stepLat);
      const column = Math.floor(point.lon / stepLon);
      const key = `${row}:${column}`;
      const cell = cells.get(key) || {
        count: 0,
        lat: (row + 0.5) * stepLat,
        lon: (column + 0.5) * stepLon,
      };
      cell.count += 1;
      cells.set(key, cell);
    }
    return cells;
  }

  function renderPoints(list) {
    for (const point of list) addPoint(point.lon, point.lat, 7, 0.9, point);
  }

  function renderSized(list) {
    const values = list.map(valueOf).filter((value) => value !== null);
    const max = values.length ? Math.max(...values) : 0;
    for (const point of list) {
      const value = valueOf(point);
      const share = value !== null && max > 0 ? value / max : 0.5;
      addPoint(point.lon, point.lat, 5 + 11 * share, 0.9, point);
    }
  }

  function renderGrid(list) {
    const cells = gridOf(list);
    const most = Math.max(1, ...[...cells.values()].map((cell) => cell.count));
    for (const cell of cells.values()) {
      const share = cell.count / most;
      addPoint(cell.lon, cell.lat, 6 + 14 * share, 0.55 + 0.4 * share, {
        cell: true,
        count: cell.count,
      });
    }
    return cells.size;
  }

  function renderHeat(list) {
    const cells = gridOf(list);
    const most = Math.max(1, ...[...cells.values()].map((cell) => cell.count));
    const stepLat = cellKm / 111.32;
    const meanLat =
      list.reduce((sum, point) => sum + point.lat, 0) / Math.max(1, list.length);
    const stepLon = stepLat / Math.max(0.01, Math.cos((meanLat * Math.PI) / 180));
    for (const point of list) {
      const key = `${Math.floor(point.lat / stepLat)}:${Math.floor(point.lon / stepLon)}`;
      const count = cells.get(key)?.count || 1;
      const share = count / most;
      addPoint(point.lon, point.lat, 10 + 22 * share, 0.18 + 0.55 * share, point);
    }
  }

  /**
   * Le dessin courant, recalculé depuis les points déjà lus : changer de rendu
   * retire l'ancien avant de poser le nouveau, jamais les deux ensemble.
   */
  function render() {
    if (!collection) return;
    collection.removeAll();
    const chosen = selected();
    color = safeColor(chosen?.access === 'live' ? '#7fd8ff' : '#8a94a6');
    const list = drawable();
    if (!list.length) return;
    if (renderMode === 'taille') renderSized(list);
    else if (renderMode === 'maille') renderGrid(list);
    else if (renderMode === 'chaleur') renderHeat(list);
    else renderPoints(list);
  }

  async function load() {
    const chosen = selected();
    if (!chosen || chosen.access !== 'live') {
      points = [];
      count = 0;
      lastRead = Date.now();
      error = null;
      statusMessage = UNAVAILABLE;
      render();
      return false;
    }
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const payload = await readWorldEntry(chosen.id, { fetchImpl });
        if (payload?.ok === false) {
          points = [];
          count = 0;
          error = new Error(payload?.reason || 'source injoignable');
          statusMessage = UNAVAILABLE;
        } else {
          points = Array.isArray(payload.points) ? payload.points : [];
          count = Number(payload.count) || points.length;
          unit = String(payload.unit || '');
          error = null;
          statusMessage = count ? LOADED : EMPTY;
        }
      } catch (loadError) {
        points = [];
        count = 0;
        error = loadError;
        statusMessage = UNAVAILABLE;
      } finally {
        lastRead = Date.now();
        inflight = null;
      }
      render();
      return true;
    })();
    return inflight;
  }

  return {
    id: 'world-feeds',
    name: msg('World Monitor catalogue'),
    icon: 'language',
    source: msg('worldmonitor catalogue (facts only)'),
    updateInterval: READ_INTERVAL_MS,

    getSourceAvailability() {
      return availability();
    },

    init(nextViewer) {
      viewer = nextViewer;
      collection = new Cesium.PointPrimitiveCollection();
      collection.show = false;
      viewer.scene.primitives.add(collection);
    },

    enable() {
      enabled = true;
      if (collection) collection.show = true;
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (collection) collection.show = false;
      if (collection) collection.removeAll();
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    setParams(params = {}) {
      const next = String(params?.entry || '').trim();
      const nextMode = String(params?.render || '').trim();
      const nextCell = Number(params?.cellKm);
      let changed = false;
      let entryChanged = false;
      if (next && next !== entry) {
        entry = next;
        points = [];
        count = 0;
        lastRead = null;
        error = null;
        changed = true;
        entryChanged = true;
      }
      if (nextMode && nextMode !== renderMode) {
        renderMode = nextMode;
        changed = true;
      }
      if (Number.isFinite(nextCell) && nextCell > 0 && nextCell !== cellKm) {
        cellKm = nextCell;
        changed = true;
      }
      if (!changed) return;
      render();
      if (enabled && entryChanged) void load();
    },

    getParams() {
      return { entry, render: renderMode, cellKm };
    },

    destroy() {
      enabled = false;
      points = [];
      if (collection && viewer) {
        try {
          viewer.scene.primitives.remove(collection);
        } catch {
          // The scene may already be torn down with the page.
        }
      }
      collection = null;
      viewer = null;
    },

    getRenderStats() {
      return {
        label: selected()?.label || entry,
        points: points.length,
        drawn: collection ? collection.length : 0,
        visible: Boolean(enabled && collection?.show),
        mode: renderMode,
        cellKm,
      };
    },

    getStats() {
      const chosen = selected();
      return {
        count,
        points: points.length,
        unit,
        entry,
        label: chosen?.label || entry,
        provider: chosen?.provider || '',
        sourceUrl: chosen?.sourceUrl || '',
        attribution: chosen?.attribution || '',
        license: chosen?.license || '',
        lastRead,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 200) {
      if (!enabled) return [];
      return points.slice(0, maxCount).map((point) => ({ ...point }));
    },
  };
}
