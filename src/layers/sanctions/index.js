/**
 * Les listes de sanctions, une couche.
 *
 * La première entrée est la liste britannique (FCDO, Open Government Licence
 * v3), servie par la route existante `/api/world/read?id=sanctions-uk` : le
 * même lecteur CSV, les mêmes bornes HTTP et le même cache que le reste du
 * catalogue. La liste consolidée de l'Union européenne prendra sa place à côté
 * quand son XML sera lu.
 *
 * La liste ne publie pas de coordonnées : aucun point n'est dessiné, et aucune
 * position n'est inventée. Ce que la couche porte est une fiche : le nom, le
 * type, le régime, la date de désignation, la date de mise à jour, l'identifiant
 * de la source et le lien vers la recherche officielle.
 *
 * Une liste de sanctions sans date ne vaut rien : la date de mise à jour
 * publiée par la source accompagne chaque fiche, et `getStats()` la donne.
 */
import { msg } from '../../i18n/marker.js';

export const SANCTIONS_LAYER_ID = 'sanctions';
export const SANCTIONS_UK_ENTRY_ID = 'sanctions-uk';
const EMPTY = msg('No record read yet');
const LOADED = msg('List loaded');
const UNAVAILABLE = msg('Source unavailable');
const UNAVAILABLE_HTTP = msg('{statement} (HTTP {http}) · {time}');

/** "Source indisponible", plus the code and the time it happened. */
function stamped(statement, { http = null, at }) {
  return UNAVAILABLE_HTTP.replace('{statement}', statement)
    .replace('{http}', http === null ? '—' : String(http))
    .replace('{time}', new Date(at).toISOString());
}
const READ_INTERVAL_MS = 6 * 60 * 60 * 1000;
const SEARCH_URL = 'https://search-uk-sanctions-list.service.gov.uk/?q=';

/** The three kinds the list publishes, spelled the way ATLAS reads them. */
export function sanctionsType(record) {
  const designation = String(record?.designation || '').toLowerCase();
  if (designation === 'individual') return 'person';
  if (designation === 'ship') return 'ship';
  if (designation === 'entity') return 'entity';
  return 'unknown';
}

/** One record as the screen and the panel read it: no field is invented. */
export function sanctionsRecord(record) {
  const id = String(record?.id || '');
  const type = sanctionsType(record);
  // The list splits a person into parts: the given name then the family name.
  // An entity or a ship carries its whole name in one column.
  const family = String(record?.name || '');
  const given = String(record?.givenName || '');
  const nonLatin = String(record?.nonLatin || '');
  // A record named only in a non-latin script keeps the name the list gives it.
  const name =
    (type === 'person' ? [given, family].filter(Boolean).join(' ') : family) ||
    nonLatin;
  return {
    id,
    name,
    nonLatin,
    type,
    designation: String(record?.designation || ''),
    regime: String(record?.regime || ''),
    designatedAt: String(record?.designatedAt || ''),
    updatedAt: String(record?.updatedAt || ''),
    entityType: String(record?.entityType || ''),
    shipType: String(record?.shipType || ''),
    imo: String(record?.imo || ''),
    source: SANCTIONS_UK_ENTRY_ID,
    link: id ? `${SEARCH_URL}${encodeURIComponent(id)}` : '',
  };
}

/**
 * @param {{fetchImpl?: Function}} [options]
 */
export function createSanctionsLayer({
  fetchImpl = (...args) => fetch(...args),
} = {}) {
  let viewer = null;
  let enabled = false;
  let records = [];
  let count = null;
  let reported = 0;
  let updatedAt = null;
  let attribution = '';
  let license = '';
  let sourceUrl = '';
  let http = null;
  let lastRead = null;
  let failure = null;
  let statusMessage = EMPTY;
  let inflight = null;

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      const at = Date.now();
      try {
        const response = await fetchImpl(
          `/api/world/read?id=${encodeURIComponent(SANCTIONS_UK_ENTRY_ID)}`,
          { headers: { Accept: 'application/json' }, cache: 'no-store' },
        );
        const payload = await response.json().catch(() => ({}));
        http = response.status;
        if (!response.ok || payload?.ok === false) {
          // A fallen source never reads as an empty list: count stays null and
          // the failure carries the code and the time it happened.
          records = [];
          count = null;
          failure = {
            message: payload?.reason || `HTTP ${response.status}`,
            http: response.status,
            at,
          };
          statusMessage = stamped(UNAVAILABLE, {
            http: response.status,
            at,
          });
        } else {
          const rows = Array.isArray(payload.records) ? payload.records : [];
          records = rows.map(sanctionsRecord);
          count = Number.isFinite(Number(payload.count))
            ? Number(payload.count)
            : records.length;
          reported = Array.isArray(payload.records)
            ? payload.records.length
            : 0;
          // The list prints its own report date above the header.
          updatedAt = String(payload.meta?.['Report Date'] || '') || null;
          attribution = String(payload.attribution || '');
          license = String(payload.license || '');
          sourceUrl = String(payload.sourceUrl || '');
          failure = null;
          statusMessage = records.length ? LOADED : EMPTY;
        }
      } catch (loadError) {
        records = [];
        count = null;
        http = null;
        failure = {
          message: loadError?.message || 'source injoignable',
          http: null,
          at,
        };
        statusMessage = stamped(UNAVAILABLE, { at });
      } finally {
        lastRead = at;
        inflight = null;
      }
      return true;
    })();
    return inflight;
  }

  return {
    id: SANCTIONS_LAYER_ID,
    name: msg('Sanctions'),
    icon: 'sell',
    // OGL v3 makes this attribution a condition of the licence.
    source: msg(
      'Source : UK Sanctions List (FCDO), Open Government Licence v3',
    ),
    updateInterval: READ_INTERVAL_MS,

    getSourceAvailability() {
      return { available: true, source: SANCTIONS_UK_ENTRY_ID, reason: null };
    },

    init(nextViewer) {
      viewer = nextViewer;
    },

    enable() {
      enabled = true;
      void load();
      return true;
    },

    disable() {
      enabled = false;
      return true;
    },

    async update() {
      if (!enabled) return true;
      return load();
    },

    destroy() {
      enabled = false;
      records = [];
      viewer = null;
    },

    /** The list publishes no coordinates: there is nothing to place. */
    getRenderStats() {
      return {
        label: msg('Sanctions'),
        points: 0,
        drawn: 0,
        visible: false,
      };
    },

    getStats() {
      return {
        // Never 0 for a source that did not answer: null means "not read".
        count,
        records: reported,
        located: 0,
        updatedAt,
        attribution,
        license,
        sourceUrl,
        http,
        lastRead,
        error: failure ? failure.message : null,
        failedAt: failure ? failure.at : null,
        failedHttp: failure ? failure.http : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return records.slice(0, maxCount).map((record) => ({ ...record }));
    },
  };
}
