import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  DEFAULT_CELL_KM,
  MARKET_CELLS_COLOR,
  MARKET_CELLS_LAYER_ID,
  cellAlpha,
  cellBounds,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = MARKET_CELLS_LAYER_ID;
const LABEL_LIMIT = 24;
const EMPTY = msg('No sectorisation yet. Build one from the Intelligence bar.');

/**
 * Sectorisation, as a layer. Each occupied map cell is drawn at the size the
 * server counted it, coloured by density; the densest cells carry their count.
 *
 * The layer computes nothing about the market: `/api/intel/territory` decides
 * the cells, the concentration and the gaps. A layer that recomputed them would
 * be a second engine, and the two would drift — which is exactly the mistake
 * this file exists to avoid.
 *
 * Local-only: the cells describe this machine's book, like the companies layer.
 * @param {{overlayHost: object}} options
 */
export function createMarketCellsLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('The sectorisation layer requires an overlay host');
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  let cells = [];
  let cellKm = DEFAULT_CELL_KM;
  let sector = null;
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function render() {
    if (!dataSource) return;
    dataSource.entities.removeAll();
    const overlay = [];
    const visible = cells.slice(0, 800);
    for (const cell of visible) {
      const bounds = cellBounds(cell.lat, cell.lon, cellKm);
      if (!bounds) continue;
      const color = Cesium.Color.fromCssColorString(MARKET_CELLS_COLOR);
      dataSource.entities.add({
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
    for (const cell of cells.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: cell.key,
        position: Cesium.Cartesian3.fromDegrees(cell.lon, cell.lat),
        variant: 'label',
        title: String(cell.count),
        accent: MARKET_CELLS_COLOR,
        priority: LABEL_LIMIT - overlay.length,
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
    if (enabled)
      overlayHost.setEntries(OVERLAY_SOURCE_ID, overlay, {
        cohortLimit: LABEL_LIMIT,
        collisionCapacity: LABEL_LIMIT,
        moving: false,
      });
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const params = new URLSearchParams({ cellKm: String(cellKm) });
        if (sector) params.set('sector', sector);
        const response = await fetchImpl(`/api/intel/territory?${params}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        cells = Array.isArray(payload.cells) ? payload.cells : [];
        error = null;
        statusMessage = cells.length ? msg('Sectorisation loaded') : EMPTY;
      } catch (failure) {
        cells = [];
        error = failure;
        statusMessage = msg('Sectorisation unavailable');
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
    id: MARKET_CELLS_LAYER_ID,
    name: 'Market Cells',
    icon: '▦',
    // This is a view derived from the Business Intelligence book, opened from
    // the Intelligence bar; a second panel row would read as another company
    // source.
    showInTogglePanel: false,
    source: 'Business book · local analysis',
    updateInterval: 60_000,

    getSourceAvailability() {
      return { available: true, source: MARKET_CELLS_LAYER_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
      dataSource = new Cesium.CustomDataSource(MARKET_CELLS_LAYER_ID);
      dataSource.show = false;
      viewer.dataSources.add(dataSource);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
    },

    enable() {
      enabled = true;
      if (dataSource) dataSource.show = true;
      overlayHost.setVisible(OVERLAY_SOURCE_ID, true);
      render();
      void load();
      return true;
    },

    disable() {
      enabled = false;
      if (dataSource) dataSource.show = false;
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      cells = [];
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (dataSource && viewer) viewer.dataSources.remove(dataSource, true);
      dataSource = null;
      viewer = null;
    },

    /** Re-run the study with another cell size or sector, then redraw. */
    setStudy({
      cellKm: nextCellKm = cellKm,
      sector: nextSector = sector,
    } = {}) {
      cellKm = Number(nextCellKm) > 0 ? Number(nextCellKm) : DEFAULT_CELL_KM;
      sector = nextSector || null;
      return load();
    },

    getCells() {
      return cells.slice();
    },

    getStats() {
      return {
        count: cells.length,
        cellKm,
        sector,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return cells.slice(0, maxCount).map((cell) => ({ ...cell }));
    },
  };
}
