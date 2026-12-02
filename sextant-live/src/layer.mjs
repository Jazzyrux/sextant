/**
 * Fabrique de couche conforme au contrat de `src/layers/*` de Sextant :
 * `{ id, name, icon, source, updateInterval, init, enable, disable }` plus
 * `refresh`/`getSnapshot` pour les couches à instantané.
 *
 * Aucune source n'est peinte ici : la fabrique ne fait que collecter et
 * normaliser. Le rendu (Cesium, overlay, tableau) reste la décision du projet
 * hôte, via le crochet `onSnapshot`.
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

/** Build the layer descriptor Sextant's layer panel expects. */
export function createLiveLayer(entry, { fetchImpl, onSnapshot, onError, now = () => Date.now() } = {}) {
  if (!entry?.id) throw new TypeError('Une couche exige une entrée de registre');
  let snapshot = null;
  let lastUpdate = null;
  let lastError = null;
  let enabled = false;
  let viewer = null;
  let inFlight = null;
  let timer = null;

  async function refresh({ signal } = {}) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const result = await collectSnapshot(entry, { fetchImpl, signal });
        snapshot = { ...result, id: entry.id, at: new Date(now()).toISOString() };
        lastUpdate = snapshot.at;
        lastError = null;
        onSnapshot?.(snapshot);
        return snapshot;
      } catch (error) {
        lastError = String(error?.message || error);
        onError?.(error);
        throw error;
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
    protocol: entry.protocol,
    requiresKey: entry.needsKey,
    updateInterval: entry.updateIntervalMs,
    get enabled() {
      return enabled;
    },
    get viewer() {
      return viewer;
    },
    init(target) {
      if (viewer) throw new Error(`La couche ${entry.id} est déjà initialisée`);
      viewer = target;
    },
    enable() {
      enabled = true;
    },
    disable() {
      enabled = false;
    },
    refresh,
    /** Refresh on the source cadence, only while the layer is enabled. */
    startAutoRefresh({ intervalMs = entry.updateIntervalMs, signal } = {}) {
      if (timer) return () => {};
      timer = setInterval(() => {
        if (enabled) refresh({ signal }).catch(() => {});
      }, intervalMs);
      timer.unref?.();
      return () => {
        clearInterval(timer);
        timer = null;
      };
    },
    getSnapshot() {
      return snapshot;
    },
    get status() {
      return { id: entry.id, enabled, lastUpdate, lastError, count: snapshot?.features?.length ?? 0 };
    },
  };
}
