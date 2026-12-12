/**
 * Les listes de sanctions, une couche.
 *
 * Deux entrées, deux juridictions, le même sujet : la liste britannique
 * (FCDO, Open Government Licence v3) et la liste consolidée de l'Union
 * européenne (décision 2011/833/EU). Les deux passent par la route existante
 * `/api/world/read?id=…` : le même lecteur, les mêmes bornes HTTP et le même
 * cache que le reste du catalogue — CSV pour l'UK, XML pour l'UE.
 *
 * Aucune des deux listes ne publie de coordonnées : aucun point n'est dessiné,
 * et aucune position n'est inventée. Ce que la couche porte est une fiche : le
 * nom, le type, le régime, la date de désignation, la date de mise à jour
 * publiée par la source, l'identifiant et le lien vers la recherche officielle.
 *
 * Une liste de sanctions sans date ne vaut rien : chaque fiche porte la date de
 * sa source, et `getStats()` donne la date de chaque liste, séparément.
 */
import { msg } from '../../i18n/marker.js';
import { readWorldEntry } from '../../worldFeeds/readSource.js';

export const SANCTIONS_LAYER_ID = 'sanctions';
export const SANCTIONS_UK_ENTRY_ID = 'sanctions-uk';
export const SANCTIONS_EU_ENTRY_ID = 'sanctions-eu';

const EMPTY = msg('No record read yet');
const LOADED = msg('List loaded');
const PARTIAL = msg('Some catalogue entries are unavailable');
const UNAVAILABLE = msg('Source unavailable');
const UNAVAILABLE_HTTP = msg('{statement} (HTTP {http}) · {time}');
const READ_INTERVAL_MS = 6 * 60 * 60 * 1000;
const SEARCH_URL = 'https://search-uk-sanctions-list.service.gov.uk/?q=';

const SOURCES = Object.freeze([
  Object.freeze({ id: SANCTIONS_UK_ENTRY_ID, searchUrl: SEARCH_URL }),
  Object.freeze({ id: SANCTIONS_EU_ENTRY_ID, searchUrl: '' }),
]);

/** "Source indisponible", plus the code and the time it happened. */
function stamped(statement, { http = null, at }) {
  return UNAVAILABLE_HTTP.replace('{statement}', statement)
    .replace('{http}', http === null ? '—' : String(http))
    .replace('{time}', new Date(at).toISOString());
}

/** The three kinds the lists publish, spelled the way ATLAS reads them. */
export function sanctionsType(record) {
  const raw = String(
    record?.designation || record?.subjectType || '',
  ).toLowerCase();
  if (raw === 'individual' || raw === 'person') return 'person';
  if (raw === 'ship' || raw === 'vessel') return 'ship';
  if (raw === 'entity' || raw === 'enterprise') return 'entity';
  return 'unknown';
}

/**
 * The UK list writes dd/mm/yyyy, the EU export writes yyyy-mm-dd. One format on
 * screen, no date invented: a DD/MM/YYYY date becomes ISO, anything else stays
 * as the source wrote it.
 */
export function isoDate(value) {
  const text = String(value || '').trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : text;
}

/** One record as the screen and the panel read it: no field is invented. */
export function sanctionsRecord(record, source) {
  const id = String(record?.id || '');
  const type = sanctionsType(record);
  // The lists split a person into parts: the given name then the family name.
  // An entity or a ship carries its whole name in one column.
  const family = String(record?.name || '');
  const given = String(record?.givenName || '');
  const nonLatin = String(record?.nonLatin || '');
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
    designatedAt: isoDate(record?.designatedAt),
    updatedAt: isoDate(record?.updatedAt),
    entityType: String(record?.entityType || ''),
    shipType: String(record?.shipType || ''),
    imo: String(record?.imo || ''),
    source,
    link:
      source === SANCTIONS_UK_ENTRY_ID && id
        ? `${SEARCH_URL}${encodeURIComponent(id)}`
        : '',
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
  let bySource = new Map();
  let statusMessage = EMPTY;
  let lastRead = null;
  let inflight = null;

  async function readSource(definition) {
    const at = Date.now();
    try {
      const payload = await readWorldEntry(definition.id, { fetchImpl });
      if (payload?.ok === false) {
        return {
          id: definition.id,
          count: null,
          records: [],
          updatedAt: null,
          attribution: String(payload?.attribution || ''),
          license: String(payload?.license || ''),
          sourceUrl: String(payload?.sourceUrl || ''),
          http: payload?.status ?? null,
          lastRead: at,
          error: {
            message: payload?.reason || 'source injoignable',
            http: payload?.status ?? null,
            at,
          },
        };
      }
      const rows = Array.isArray(payload.records) ? payload.records : [];
      return {
        id: definition.id,
        count: Number.isFinite(Number(payload.count))
          ? Number(payload.count)
          : rows.length,
        records: rows,
        // Each list prints its own update date: the CSV a report date, the XML
        // its generation date.
        updatedAt: String(payload.meta?.['Report Date'] || '') || null,
        attribution: String(payload.attribution || ''),
        license: String(payload.license || ''),
        sourceUrl: String(payload.sourceUrl || ''),
        via: payload?.via || null,
        // A published snapshot is a file read, not an HTTP answer from the source.
        http: payload?.via === 'snapshot' ? null : (payload?.status ?? null),
        lastRead: at,
        error: null,
      };
    } catch (loadError) {
      return {
        id: definition.id,
        count: null,
        records: [],
        updatedAt: null,
        attribution: '',
        license: '',
        sourceUrl: '',
        http: null,
        lastRead: at,
        error: {
          message: loadError?.message || 'source injoignable',
          http: null,
          at,
        },
      };
    }
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      const settled = await Promise.all(
        SOURCES.map((source) => readSource(source)),
      );
      records = [];
      bySource = new Map();
      for (const result of settled) {
        bySource.set(result.id, result);
        for (const row of result.records)
          records.push(sanctionsRecord(row, result.id));
      }
      lastRead = Date.now();
      const failed = settled.filter((result) => result.error);
      const read = settled.filter((result) => !result.error);
      if (!read.length) {
        // A fallen source never reads as an empty list: count stays null and
        // the failure carries the code and the time it happened.
        statusMessage = stamped(UNAVAILABLE, {
          http: failed[0]?.error?.http ?? null,
          at: failed[0]?.error?.at ?? lastRead,
        });
      } else if (failed.length) {
        statusMessage = PARTIAL;
      } else {
        statusMessage = records.length ? LOADED : EMPTY;
      }
      inflight = null;
      return true;
    })();
    return inflight;
  }

  return {
    id: SANCTIONS_LAYER_ID,
    name: msg('Sanctions'),
    icon: 'sell',
    // Both licences make the source mention a condition of reuse.
    source: msg(
      'Source : UK Sanctions List (FCDO), Open Government Licence v3 — Source : liste consolidée UE, décision 2011/833/EU',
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
      bySource = new Map();
      viewer = null;
    },

    /** Neither list publishes coordinates: there is nothing to place. */
    getRenderStats() {
      return {
        label: msg('Sanctions'),
        points: 0,
        drawn: 0,
        visible: false,
      };
    },

    getStats() {
      const sources = [...bySource.values()].map((result) => ({
        id: result.id,
        count: result.count,
        updatedAt: result.updatedAt,
        attribution: result.attribution,
        license: result.license,
        sourceUrl: result.sourceUrl,
        http: result.http,
        lastRead: result.lastRead,
        error: result.error ? result.error.message : null,
        failedAt: result.error ? result.error.at : null,
        failedHttp: result.error ? result.error.http : null,
      }));
      const read = sources.filter((source) => source.error === null);
      return {
        // Never 0 for a source that did not answer: null means "not read".
        count: read.length
          ? read.reduce((sum, source) => sum + (source.count ?? 0), 0)
          : null,
        records: records.length,
        located: 0,
        updatedAt: read.length ? read[0].updatedAt : null,
        sources,
        http: sources.length ? sources[0].http : null,
        lastRead,
        error: sources.length ? sources[0].error : null,
        failedAt: sources.length ? sources[0].failedAt : null,
        failedHttp: sources.length ? sources[0].failedHttp : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 2000) {
      if (!enabled) return [];
      return records.slice(0, maxCount).map((record) => ({ ...record }));
    },
  };
}
