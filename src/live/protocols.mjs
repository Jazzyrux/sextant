/**
 * Protocoles de collecte et classification d'une entrée de catalogue.
 *
 * Un catalogue de sources n'est utile que si l'on sait *comment* parler à
 * chaque entrée. Les 113 entrées historiques ne portaient qu'une méthode HTTP ;
 * on en déduit un protocole sans réécrire leur URL, et les nouvelles entrées le
 * déclarent explicitement.
 */

export const PROTOCOLS = Object.freeze([
  'http-json',
  'geojson',
  'http-text',
  'sse',
  'ws',
  'mqtt',
  'gtfs-rt',
  'gbfs',
  'ogc',
  'osem',
]);

const OGC = /(wms|wmts|wfs|GetCapabilities)/i;
const GEOJSON = /(geojson|format=geojson)/i;
const TEXTUAL = /(\.csv|\.txt|\.dat|\.xml|\.atom)(\?|$)|cgi-bin/i;

/** Infer the collection protocol of an entry that only declares `method`. */
export function inferProtocol(entry) {
  if (entry.protocol && PROTOCOLS.includes(entry.protocol))
    return entry.protocol;
  const url = String(entry.url || '');
  if (OGC.test(url)) return 'ogc';
  if (GEOJSON.test(url)) return 'geojson';
  if (TEXTUAL.test(url)) return 'http-text';
  return 'http-json';
}

/**
 * A source is "real time" when a new value is published on a human timescale:
 * explicit `temps réel`, or a cadence expressed in seconds or minutes.
 */
export function isRealtime(entry) {
  const cadence = String(entry.cadence || '').toLowerCase();
  if (cadence.includes('temps réel')) return true;
  return /^\s*\d+\s*(s|sec|seconde|min|minute)/.test(cadence);
}

/** Milliseconds between two refreshes, from the declared cadence. */
export function refreshIntervalMs(entry, { defaultMs = 900_000 } = {}) {
  const cadence = String(entry.cadence || '').toLowerCase();
  if (!cadence) return defaultMs;
  if (cadence.includes('temps réel')) return 15_000;
  const seconds = cadence.match(/(\d+)\s*(?:s\b|sec|seconde)/);
  if (seconds) return Math.max(5_000, Number(seconds[1]) * 1_000);
  const minutes = cadence.match(/(\d+)\s*(?:min|minute)/);
  if (minutes) return Math.max(15_000, Number(minutes[1]) * 60_000);
  const hours = cadence.match(/(\d+)\s*(?:h\b|heure)/);
  if (hours) return Number(hours[1]) * 3_600_000;
  if (cadence.includes('quotidien')) return 86_400_000;
  if (cadence.includes('hebdo')) return 7 * 86_400_000;
  if (cadence.includes('mensuel')) return 30 * 86_400_000;
  if (cadence.includes('trimestriel')) return 90 * 86_400_000;
  if (cadence.includes('annuel')) return 365 * 86_400_000;
  return defaultMs;
}

/** A source needs a secret when its access is not free. */
export function requiresKey(entry) {
  const auth = String(entry.auth || '').toLowerCase();
  if (!auth) return false;
  if (auth.startsWith('libre')) return false;
  return true;
}
