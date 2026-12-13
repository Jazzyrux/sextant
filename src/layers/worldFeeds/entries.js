/**
 * Une couche du catalogue worldmonitor : un ensemble fixe d'entrées amont.
 *
 * Le lot 3 range les 35 couches amont sans destination dans 15 couches neuves.
 * Chacune lit ses entrées par la route existante `/api/world/read?id=<entrée>`,
 * donc par le même lecteur, le même relevé HTTP et le même cache que la couche
 * `world-feeds` : aucune seconde façon de lire un flux n'existe ici.
 *
 * Une entrée figée (jeu embarqué dans l'amont) ou sous clé n'est jamais lue et
 * ne produit aucun faux zéro : la couche dit « source indisponible » avec la
 * raison du catalogue, entrée par entrée, et `getStats()` compte séparément ce
 * qui a été lu et ce qui ne peut pas l'être.
 */
import * as Cesium from 'cesium';
import { msg, t } from '../../i18n/index.js';
import { isReadable, worldEntry } from '../../worldFeeds/registry.mjs';
import {
  API_READ_PATH,
  readWorldEntry,
} from '../../worldFeeds/readSource.js';

const EMPTY = msg('No point for this layer right now.');
const LOADED = msg('Catalogue entries loaded');
const PARTIAL = msg('Some catalogue entries are unavailable');
const UNAVAILABLE = msg('Unavailable source');
const UNKNOWN_REASON = msg('Unknown catalogue entry');
// A published date is the source's word; a read time is ours, and it says so.
const FRESHNESS_PUBLISHED = msg('{source} — updated {date}');
const FRESHNESS_READ = msg('{source} — read on {time}');
const FRESHNESS_NO_DATE = msg(
  '{source} — read on {time} — this source publishes no update date',
);
const READ_INTERVAL_MS = 5 * 60 * 1000;
// Une page borne une réponse HTTP, pas la lecture : la boucle va jusqu'à la
// dernière page. `DRAW_BATCH` borne le travail d'une image, pas le dessin : la
// file est vidée jusqu'au dernier point stocké.
const PAGE_SIZE = 5000;
const DRAW_BATCH = 4000;

function safeColor(value) {
  try {
    return Cesium.Color.fromCssColorString(value);
  } catch {
    return Cesium.Color.WHITE;
  }
}

/** Why one entry is not read here: the catalogue's own reason, never a guess. */
function reasonOf(entry) {
  if (!entry) return UNKNOWN_REASON;
  if (entry.reason) return entry.reason;
  if (entry.access === 'key') return msg('key required');
  return msg('no public address declared');
}

/**
 * @param {{
 *   id: string,
 *   name: string,
 *   icon: string,
 *   source: string,
 *   color?: string,
 *   entries: string[],
 *   fetchImpl?: Function,
 *   updateInterval?: number,
 * }} options
 */
export function createCatalogueEntriesLayer({
  id = '',
  name = '',
  icon = 'language',
  source = '',
  color = '#7fd8ff',
  entries = [],
  fetchImpl = (...args) => fetch(...args),
  updateInterval = READ_INTERVAL_MS,
} = {}) {
  if (!id) throw new TypeError('A catalogue layer needs an id');
  if (!Array.isArray(entries) || entries.length === 0)
    throw new TypeError(`Catalogue layer ${id} needs at least one entry`);

  let viewer = null;
  let collection = null;
  let enabled = false;
  let points = [];
  let count = 0;
  let pages = 0;
  let lastRead = null;
  let records = [];
  let publishedAt = null;
  let readAt = null;
  let error = null;
  let inflight = null;

  /** Each entry as the catalogue states it: read, or why it cannot be read. */
  function catalogueReports() {
    return entries.map((entryId) => {
      const entry = worldEntry(entryId);
      return {
        id: entryId,
        label: entry?.label || entryId,
        access: entry?.access || 'unknown',
        read: false,
        count: 0,
        reason: isReadable(entry) ? null : reasonOf(entry),
      };
    });
  }

  let reports = catalogueReports();
  // Before any read, a layer whose whole set is unreadable says so instead of
  // showing "no point" for a source that was never going to answer.
  let statusMessage = reports.some((report) => report.access === 'live')
    ? EMPTY
    : UNAVAILABLE;

  function readableIds() {
    return entries.filter((entryId) => isReadable(worldEntry(entryId)));
  }

  function availability() {
    const readable = readableIds();
    if (readable.length === 0) {
      const reasons = entries.map((entryId) => {
        const entry = worldEntry(entryId);
        const label = entry?.label || entryId;
        return `${label}: ${reasonOf(entry)}`;
      });
      return { available: false, source: id, reason: reasons.join(' · ') };
    }
    return { available: true, source: id, reason: null };
  }

  // Le dessin avance par paquets d'une image : le navigateur ne gèle pas, et
  // rien n'est laissé de côté. `drawn` est le compte réel des primitives
  // ajoutées à la collection, jamais une intention.
  let queue = [];
  let pumping = null;

  function nextFrame() {
    return new Promise((resolve) => {
      if (typeof globalThis.requestAnimationFrame === 'function')
        globalThis.requestAnimationFrame(() => resolve());
      else setTimeout(resolve, 0);
    });
  }

  /** Les points qu'une primitive peut porter : ceux qui ont une position. */
  function drawablePoints() {
    return points.filter(
      (point) => Number.isFinite(point.lat) && Number.isFinite(point.lon),
    );
  }

  function addPoints(batch, shade) {
    for (const point of batch) {
      collection.add({
        position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat),
        pixelSize: 7,
        color: shade.withAlpha(0.9),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.8),
        outlineWidth: 1,
        disableDepthTestDistance: 2500,
        id: point,
      });
    }
  }

  /**
   * Le dessin d'une file, par paquets d'une image.
   *
   * Une seule tâche dessine à la fois. Sa promesse est posée AVANT que le
   * corps ne démarre : une tâche qui vide une file vide se termine aussitôt,
   * mais son `finally` voit déjà `pumping` et le libère. Sinon `pumping`
   * resterait une promesse résolue pour toujours et la file attendrait un
   * dessin qui n'aurait plus jamais lieu.
   */
  function pump() {
    if (pumping) return pumping;
    let release;
    const task = new Promise((resolve) => {
      release = resolve;
    });
    pumping = task;
    const shade = safeColor(color);
    (async () => {
      try {
        while (queue.length) {
          const batch = queue.splice(0, DRAW_BATCH);
          addPoints(batch, shade);
          if (queue.length) await nextFrame();
        }
      } finally {
        if (pumping === task) pumping = null;
        release();
      }
    })();
    return task;
  }

  /** Redessine tout le stock : un nouveau dessin remplace l'ancien. */
  function render() {
    if (!collection) return Promise.resolve();
    queue = [];
    collection.removeAll();
    queue = drawablePoints();
    return pump();
  }

  /** Ajoute au dessin les points d'une page qui vient d'arriver. */
  function drawMore(list) {
    if (!collection) return Promise.resolve();
    for (const point of list)
      if (Number.isFinite(point.lat) && Number.isFinite(point.lon)) queue.push(point);
    return pump();
  }

  /** Attend la fin du dessin en cours : `drawn` vaut alors `stored`. */
  async function flushDraw() {
    while (queue.length) await pump();
    if (pumping) await pumping;
  }

  /** Une page suivante, par la route elle-même. */
  async function readPage(entryId, offset) {
    const url = `${API_READ_PATH}?id=${encodeURIComponent(
      entryId,
    )}&offset=${offset}&limit=${PAGE_SIZE}`;
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response?.ok)
      throw new Error(`page ${offset} : HTTP ${response?.status}`);
    const payload = await response.json().catch(() => null);
    if (!payload || typeof payload !== 'object')
      throw new Error(`page ${offset} illisible`);
    return payload;
  }

  /**
   * Lit une entrée page par page, jusqu'à la dernière. `onPage` reçoit chaque
   * page dès qu'elle arrive : l'appelant la stocke et la dessine sans attendre
   * la fin de la lecture.
   */
  async function readEntry(entryId, onPage = null) {
    const entry = worldEntry(entryId);
    const report = {
      id: entryId,
      label: entry?.label || entryId,
      access: entry?.access || 'unknown',
      read: false,
      count: 0,
      pages: 0,
      reason: null,
    };
    if (!isReadable(entry)) {
      report.reason = reasonOf(entry);
      return { report, rows: [], recordRows: [] };
    }
    const rows = [];
    const recordRows = [];
    try {
      // Page zéro par le lecteur commun : la route quand elle répond, le
      // relevé statique quand le site est servi sans serveur.
      let payload = await readWorldEntry(entryId, { fetchImpl });
      if (payload?.ok === false) {
        report.reason = payload?.reason || UNAVAILABLE;
        // A snapshot that fails is a file read, not an answer from the source.
        report.http =
          payload.via === 'snapshot' ? null : (payload.status ?? null);
        report.failedAt = Date.now();
        return { report, rows: [], recordRows: [] };
      }
      report.via = payload.via || null;
      report.attribution = payload.attribution || null;
      report.publishedAt = payload.meta?.['Report Date'] || null;
      report.readAt = Number(payload.readAt) || null;
      // `count` est le compte de la source, `stored` ce qui est gardé : une
      // page ne change ni l'un ni l'autre.
      if (Number.isFinite(Number(payload.count)))
        report.count = Number(payload.count);
      const first = Array.isArray(payload.points) ? payload.points : [];
      rows.push(...first);
      if (Array.isArray(payload.records)) recordRows.push(...payload.records);
      report.pages = 1;
      if (onPage && first.length) onPage(first, report);
      let offset = Number(payload.offset) || 0;
      let next = payload.hasMore === true ? Number(payload.nextOffset) : NaN;
      while (Number.isFinite(next) && next > offset) {
        // Une source qui publie plus que son compte s'arrête à son compte.
        if (report.count && rows.length >= report.count) break;
        payload = await readPage(entryId, next);
        if (payload?.ok === false)
          throw new Error(payload?.reason || 'page suivante refusee');
        const page = Array.isArray(payload.points) ? payload.points : [];
        rows.push(...page);
        report.pages += 1;
        if (onPage && page.length) onPage(page, report);
        offset = next;
        next = payload.hasMore === true ? Number(payload.nextOffset) : NaN;
      }
      if (!report.count) report.count = rows.length;
      report.read = true;
      return { report, rows, recordRows };
    } catch (readError) {
      // Une lecture interrompue garde et dessine les pages déjà lues ; le
      // compte publié reste la référence, donc l'écart se voit.
      report.reason = readError.message;
      report.http = null;
      report.failedAt = Date.now();
      report.read = rows.length > 0;
      if (!report.count) report.count = rows.length;
      return { report, rows, recordRows, error: readError };
    }
  }

  async function load() {
    if (inflight) return inflight;
    inflight = (async () => {
      const nextReports = [];
      const nextRecords = [];
      let failure = null;
      // Nouvelle lecture : le dessin repart de zéro, puis chaque page arrivée
      // est stockée et dessinée sans attendre la dernière.
      points = [];
      pages = 0;
      records = [];
      render();
      for (const entryId of entries) {
        const {
          report,
          recordRows,
          error: readError,
        } = await readEntry(entryId, (page, pageReport) => {
          const tagged = page.map((point) => ({
            ...point,
            entry: entryId,
            entryLabel: pageReport.label,
          }));
          for (const point of tagged) points.push(point);
          void drawMore(tagged);
        });
        if (readError && !failure) failure = readError;
        nextReports.push(report);
        pages += report.pages || 0;
        // A list of records carries no position: it is kept as a record, never
        // placed at 0,0 and never counted as a drawn point.
        for (const record of recordRows)
          nextRecords.push({
            ...record,
            entry: entryId,
            entryLabel: report.label,
          });
      }
      reports = nextReports;
      records = nextRecords;
      // The figure is what the entries published, not the capped draw set: a
      // source that returns 300 000 rows must not read as 2 000 points.
      count = nextReports.reduce(
        (sum, report) => sum + (report.read ? report.count : 0),
        0,
      );
      lastRead = Date.now();
      // One list may date itself, another may not: the layer shows the
      // published date when there is one, and never fakes it otherwise.
      const dated = nextReports.find((report) => report.publishedAt);
      publishedAt = dated ? dated.publishedAt : null;
      readAt = nextReports.reduce(
        (latest, report) => Math.max(latest, report.readAt || 0),
        lastRead,
      );
      error = failure;
      const attempted = nextReports.filter(
        (report) => report.access === 'live',
      );
      const failed = attempted.filter((report) => !report.read);
      if (count > 0) statusMessage = failed.length ? PARTIAL : LOADED;
      else if (attempted.length === 0 || failed.length === attempted.length)
        statusMessage = UNAVAILABLE;
      else statusMessage = EMPTY;
      // Le relevé n'est rendu qu'une fois tout son stock dessiné.
      await flushDraw();
      return true;
    })();
    try {
      return await inflight;
    } finally {
      inflight = null;
    }
  }

  /** The line shown where the points are: credit, then the freshness word. */
  function sourceLine() {
    const credit = [
      ...new Set(
        reports
          .filter((report) => report.read && report.attribution)
          .map((report) => report.attribution),
      ),
    ].join(' · ');
    // The licence credit comes from the entry that answered, not from a guess.
    const base = credit || source;
    if (!lastRead) return base;
    const time = new Date(readAt || lastRead).toISOString();
    // Translated when the line is built, not when the module loads: the
    // header follows the language the reader chose, even after a switch.
    if (publishedAt)
      return t(FRESHNESS_PUBLISHED, { source: base, date: publishedAt });
    return t(FRESHNESS_NO_DATE, { source: base, time });
  }

  return {
    id,
    name,
    icon,
    get source() {
      return sourceLine();
    },
    updateInterval,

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

    getParams() {
      return {};
    },

    destroy() {
      enabled = false;
      generation += 1;
      queue = [];
      pumping = null;
      points = [];
      records = [];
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
        label: name,
        points: points.length,
        stored: points.length,
        drawn: collection ? collection.length : 0,
        pending: queue.length,
        visible: Boolean(enabled && collection?.show),
      };
    },

    getStats() {
      const readable = reports.filter((report) => report.access === 'live');
      return {
        count,
        located: points.length,
        records: records.length,
        // Compte lu par la source, points gardés, primitives dessinées : les
        // trois se lisent côte à côte et valent le même nombre après lecture.
        sourceCount: count,
        stored: points.length,
        drawn: collection ? collection.length : 0,
        pages,
        points: points.length,
        publishedAt,
        readAt,
        freshness: sourceLine(),
        layer: id,
        entries: reports.map((report) => ({ ...report })),
        entryCount: reports.length,
        readableEntries: readable.length,
        readEntries: readable.filter((report) => report.read).length,
        unavailableEntries: reports.filter((report) => !report.read).length,
        lastRead,
        error: error ? error.message : null,
        statusMessage,
      };
    },

    getAnalystRecords(maxCount = 200) {
      if (!enabled) return [];
      return [...records, ...points]
        .slice(0, maxCount)
        .map((row) => ({ ...row }));
    },
  };
}
