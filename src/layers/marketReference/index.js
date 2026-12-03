import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  MARKET_REFERENCE_LAYER_ID,
  deviationColor,
  deviationLabel,
  deviationSize,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = MARKET_REFERENCE_LAYER_ID;
const EMPTY = msg('No reference comparison yet. Open the Intelligence bar.');
const LABEL_LIMIT = 20;

/**
 * Where the book is heavier or lighter than the population it serves.
 *
 * One point per reference city, amber when the observed share exceeds the
 * theoretical one, cyan when it falls short, sized by the gap's magnitude. The
 * numbers (and their `basis`) come from `/api/intel/reference`; a layer that
 * recomputed a share would be a second engine.
 *
 * Local-only: it describes this machine's book against published reference data.
 * @param {{overlayHost: object}} options
 */
export function createMarketReferenceLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('The reference layer requires an overlay host');
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  let rows = [];
  let study = { weight: 'population', sector: null };
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function render() {
    if (!dataSource) return;
    dataSource.entities.removeAll();
    const overlay = [];
    const located = rows.filter(
      (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
    );
    for (const row of located) {
      const color = Cesium.Color.fromCssColorString(deviationColor(row.index));
      dataSource.entities.add({
        id: `${MARKET_REFERENCE_LAYER_ID}:${row.name}`,
        position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
        point: {
          pixelSize: deviationSize(row.index),
          color,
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
    for (const row of located.slice(0, LABEL_LIMIT)) {
      overlay.push({
        id: `reference:${row.name}`,
        position: Cesium.Cartesian3.fromDegrees(row.lon, row.lat),
        variant: 'label',
        title: `${row.name} ${deviationLabel(row)}`,
        accent: deviationColor(row.index),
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
        rows = Array.isArray(payload.rows) ? payload.rows : [];
        error = null;
        statusMessage = rows.length
          ? msg('Reference comparison loaded')
          : EMPTY;
      } catch (failure) {
        rows = [];
        error = failure;
        statusMessage = msg('Reference comparison unavailable');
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
    id: MARKET_REFERENCE_LAYER_ID,
    name: 'Market vs Reference',
    icon: '◑',
    // A derived comparison over the same book, opened from the Intelligence
    // bar, not another company source in the panel.
    showInTogglePanel: false,
    source: 'Business book · population and GDP reference',
    updateInterval: 120_000,

    getSourceAvailability() {
      return {
        available: true,
        source: MARKET_REFERENCE_LAYER_ID,
        reason: null,
      };
    },

    init(nextViewer) {
      viewer = nextViewer;
      dataSource = new Cesium.CustomDataSource(MARKET_REFERENCE_LAYER_ID);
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
      rows = [];
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (dataSource && viewer) viewer.dataSources.remove(dataSource, true);
      dataSource = null;
      viewer = null;
    },

    setStudy(next = {}) {
      study = { ...study, ...next };
      return load();
    },

    getRows() {
      return rows.slice();
    },

    getStats() {
      return {
        cities: rows.length,
        weight: study.weight,
        sector: study.sector,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return rows.slice(0, maxCount).map((row) => ({ ...row }));
    },
  };
}
