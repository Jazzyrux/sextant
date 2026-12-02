/**
 * A live source as a layer module the application manager can own.
 *
 * `src/data/lifecycle.js` drives every layer through
 * `init(viewer, { signal })`, `enable`, `disable`, `update(viewer, { signal })`,
 * `getStats()` and `destroy()`. The manager also owns the refresh interval, so
 * this module never arms a timer of its own: a second poll loop would double the
 * request rate against sources that rate-limit.
 */
import { collectSnapshot } from './adapters.mjs';

const ICONS = Object.freeze({
  'Géographie de référence': '🗺️',
  'Bâtiments et parcelles': '🏢',
  'Entreprises et établissements': '🏭',
  'Capacités et disponibilités': '🔌',
  'Mobilité terrestre': '🚆',
  'Maritime et ports': '⚓',
  'Aviation et logistique': '✈️',
  'Météo et aléas': '🌩️',
  'Observation terrestre': '🛰️',
  'Énergie et réseaux': '⚡',
  'Immobilier et projets': '🏗️',
  'Emploi et compétences': '👷',
  'Commerce et production': '📦',
  'Économie et échanges': '💱',
  'Événements et contraintes': '🚨',
  'Missions et résultats': '🎯',
});

/**
 * Panel order per family: the layer panel groups rows under the family heading
 * the catalog publishes, so 1 135 live layers arrive sorted instead of in one
 * "Other layers" heap. The numbers sit after the hand-ordered groups (which end
 * at 70) and before the unpositioned bucket (90).
 */
const FAMILY_PANEL_ORDER = Object.freeze({
  'Mobilité terrestre': 10,
  'Maritime et ports': 11,
  'Aviation et logistique': 12,
  'Météo et aléas': 13,
  'Événements et contraintes': 14,
  'Observation terrestre': 15,
  'Énergie et réseaux': 16,
  'Capacités et disponibilités': 17,
});

export function createLiveLayer(
  entry,
  { fetchImpl, onSnapshot, onError, now = () => Date.now() } = {},
) {
  if (!entry?.id) throw new TypeError('A live layer requires a registry entry');
  let viewer = null;
  let enabled = false;
  let snapshot = null;
  let lastUpdate = null;
  let lastError = null;
  let inFlight = null;

  async function collect({ signal } = {}) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const result = await collectSnapshot(entry, { fetchImpl, signal });
        snapshot = {
          ...result,
          id: entry.id,
          at: new Date(now()).toISOString(),
        };
        // Epoch ms: the panel's age label subtracts this from Date.now(), and
        // the shared snapshot helpers expect a number, not an ISO string.
        lastUpdate = now();
        lastError = null;
        onSnapshot?.(snapshot);
        return true;
      } catch (error) {
        // The layer reports the failure through getStats instead of rejecting:
        // one unreachable feed must not take down the manager's refresh lane.
        lastError = String(error?.message || error);
        onError?.(error);
        return true;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  return {
    id: entry.id,
    name: entry.name,
    icon: ICONS[entry.family] || '🛰️',
    source: entry.name,
    family: entry.family,
    // The panel renders one heading per family; the manager copies both fields
    // into its row so the sort stays stable between repaints.
    panelGroup: entry.family,
    panelGroupOrder: FAMILY_PANEL_ORDER[entry.family] ?? 90,
    protocol: entry.protocol,
    requiresKey: entry.needsKey,
    updateInterval: entry.updateIntervalMs,
    refreshInterval: entry.updateIntervalMs,

    get enabled() {
      return enabled;
    },

    get viewer() {
      return viewer;
    },

    init(target) {
      if (viewer)
        throw new Error(`Live layer ${entry.id} is already initialized`);
      viewer = target;
    },

    enable() {
      enabled = true;
      return true;
    },

    disable() {
      enabled = false;
      return true;
    },

    /** Manager-driven refresh; a disabled layer performs no request. */
    async update(_viewer, { signal } = {}) {
      if (!enabled) return true;
      return collect({ signal });
    },

    /** Direct snapshot for scripts and tests, independent of visibility. */
    async refresh({ signal } = {}) {
      return collect({ signal });
    },

    getSnapshot() {
      return snapshot;
    },

    getStats() {
      return {
        count: snapshot?.features?.length ?? 0,
        lastUpdate,
        lastError,
        source: entry.id,
        protocol: entry.protocol,
        requiresKey: entry.needsKey,
      };
    },

    async destroy() {
      enabled = false;
      snapshot = null;
      viewer = null;
      return true;
    },
  };
}
