import * as Cesium from 'cesium';
import { msg } from '../../i18n/marker.js';
import {
  REGISTER_COVERAGE_LAYER_ID,
  accessColor,
  accessSize,
} from './policy.js';
export * from './policy.js';

const OVERLAY_SOURCE_ID = REGISTER_COVERAGE_LAYER_ID;
const EMPTY = msg('No register coverage yet.');

/**
 * The world's company registers, drawn from the directory the agents use.
 *
 * Each dot is a jurisdiction, coloured and sized by how its register can be read
 * — full dataset, free API, search only, paid, fragmented — with the number of
 * records this book already holds there. It is the layer equivalent of the
 * scout's map: it answers "where can agent 1 actually collect?" without opening
 * the chat.
 *
 * @param {{overlayHost: object}} options
 */
export function createRegisterCoverageLayer({
  overlayHost,
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  if (!overlayHost)
    throw new TypeError('The register coverage layer requires an overlay host');
  let viewer = null;
  let dataSource = null;
  let enabled = false;
  let countries = [];
  let byAccess = {};
  let statusMessage = EMPTY;
  let lastUpdate = null;
  let error = null;
  let inflight = null;

  function render() {
    if (!dataSource) return;
    dataSource.entities.removeAll();
    const overlay = [];
    for (const country of countries) {
      if (!Number.isFinite(country.lat) || !Number.isFinite(country.lon))
        continue;
      const color = Cesium.Color.fromCssColorString(
        accessColor(country.access),
      );
      dataSource.entities.add({
        id: `${REGISTER_COVERAGE_LAYER_ID}:${country.country}`,
        position: Cesium.Cartesian3.fromDegrees(country.lon, country.lat),
        point: {
          pixelSize: accessSize(country.access, country.book),
          color: country.blocked ? color.withAlpha(0.35) : color,
          outlineColor: color,
          outlineWidth: country.blocked ? 2 : 1,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: 2500,
        },
        properties: {
          country: country.country,
          register: country.register,
          operator: country.operator,
          access: country.access,
          book: country.book,
          blocker: country.blocker,
          url: country.url,
        },
      });
      overlay.push({
        id: `register:${country.country}`,
        position: Cesium.Cartesian3.fromDegrees(country.lon, country.lat),
        variant: 'label',
        title: `${country.country} · ${country.register}${country.book ? ` (${country.book})` : ''}`,
        accent: accessColor(country.access),
        priority: 40 + Math.min(30, Math.log10(country.book + 1) * 20),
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
        cohortLimit: 60,
        collisionCapacity: 60,
        moving: false,
      });
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const response = await fetchImpl('/api/businesses/registers', {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        countries = payload?.coverage?.countries || [];
        byAccess = payload?.coverage?.byAccess || {};
        error = null;
        statusMessage = countries.length
          ? msg('Register coverage loaded')
          : EMPTY;
      } catch (failure) {
        countries = [];
        error = failure;
        statusMessage = msg('Register coverage unavailable');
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
    id: REGISTER_COVERAGE_LAYER_ID,
    name: 'World Registers',
    icon: '◉',
    // A directory of public registers, not this machine's company book. It
    // gets its own heading so it cannot be read as a second company entry.
    panelGroup: 'Couverture documentaire',
    panelGroupOrder: 70,
    source: 'Annuaire des registres publics · pas une base d’entreprises',
    updateInterval: 300_000,

    getSourceAvailability() {
      return {
        available: true,
        source: REGISTER_COVERAGE_LAYER_ID,
        reason: null,
      };
    },

    init(nextViewer) {
      viewer = nextViewer;
      dataSource = new Cesium.CustomDataSource(REGISTER_COVERAGE_LAYER_ID);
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
      countries = [];
      overlayHost.clearSource(OVERLAY_SOURCE_ID);
      overlayHost.setVisible(OVERLAY_SOURCE_ID, false);
      if (dataSource && viewer) viewer.dataSources.remove(dataSource, true);
      dataSource = null;
      viewer = null;
    },

    getCountries() {
      return countries.slice();
    },

    getStats() {
      return {
        countries: countries.length,
        byAccess,
        lastUpdate,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return countries.slice(0, maxCount).map((country) => ({ ...country }));
    },
  };
}
