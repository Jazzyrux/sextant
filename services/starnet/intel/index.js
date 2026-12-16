import { CITIES } from '../agents/sectors.js';
import { buildEntityGraph, similarEntities } from './graph.js';
import { compareDistribution } from './reference.js';
import { factsFromRows, openIntelStore, readSource } from './store.js';
import { buildStudy, STUDY_KINDS } from './studyModel.js';
import { radiusForShare, sectorize, territoryGaps } from './territory.js';
import { planTour } from './tour.js';

function studyRows(subject, graph, bookStore) {
  const type = subject?.type || graph?.subject?.type || 'company';
  if (type === 'company') {
    const row =
      (subject?.id ? bookStore.get(subject.id) : null) ||
      (subject?.name
        ? bookStore.search({ q: subject.name, limit: 1 })[0]
        : null);
    return row ? [row] : [];
  }
  if (type === 'sector') {
    const sector = subject?.sector || graph?.subject?.sector;
    return sector ? bookStore.search({ sector, limit: 5000 }) : [];
  }
  if (type === 'city') {
    const city = subject?.city || graph?.subject?.city;
    return city ? bookStore.search({ city, limit: 5000 }) : [];
  }
  if (type === 'custom') {
    const row = bookStore.search({ q: subject?.name || '', limit: 1 })[0];
    return row ? [row] : [];
  }
  return [];
}

/**
 * The intelligence layer: studies built per subject, the reference comparison,
 * sectorisation, routes and the owner's own datasets, behind one object.
 *
 * Everything is computed from the book plus the reference series; the only
 * network calls are the ones a declared source makes when it is analysed, on
 * demand.
 */

let singleton = null;

export function createIntel({ env = process.env, getBook } = {}) {
  const store = openIntelStore({ file: env.GEV_INTEL_DB });
  if (typeof getBook !== 'function')
    throw new TypeError(
      'createIntel needs getBook(): the company book is injected, never imported',
    );
  const book = getBook;
  const bookPath = env.GEV_BUSINESS_DB || '.gev/business.sqlite';
  const realRows = (options = {}) => {
    const rows = book().search(options);
    const real = rows.filter((row) => !row?.demo);
    return { rows: real, excludedDemoRows: rows.length - real.length };
  };
  const emptyBookBlocker = (excludedDemoRows) => ({
    count: 0,
    source: bookPath,
    reason: `0 fiche réelle observée dans ${bookPath}${excludedDemoRows ? ` (${excludedDemoRows} ligne(s) DÉMO exclue(s))` : ''} ; aucune maille ni part observée n'est calculée.`,
  });

  return {
    store,
    close() {
      store.close();
    },
    graphify(subject, { save = true } = {}) {
      const built = buildEntityGraph({
        store: book(),
        intelStore: store,
        subject,
      });
      return save
        ? store.saveGraph(built.subjectKey, built.subject, built.graph)
        : built;
    },
    /**
     * Build and persist a real study, not a graph alias. The graph stays the
     * context; the study is the quantitative or qualitative model stored beside
     * its own counter.
     */
    createStudy({ kind, subject } = {}) {
      if (!STUDY_KINDS.includes(kind))
        throw Object.assign(new Error(`Type d’étude inconnu: ${kind}`), {
          code: 'BAD_STUDY_KIND',
          status: 400,
        });
      if (!subject || typeof subject !== 'object')
        throw Object.assign(new Error('Un sujet est requis'), {
          code: 'BAD_SUBJECT',
          status: 400,
        });
      const built = buildEntityGraph({
        store: book(),
        intelStore: store,
        subject,
      });
      const graph = store.saveGraph(
        built.subjectKey,
        built.subject,
        built.graph,
      );
      const rows = studyRows(subject, built, book());
      const study = buildStudy({
        kind,
        subject: built.subject,
        graph: built.graph,
        rows,
      });
      const saved = store.saveStudy({
        kind,
        subjectKey: built.subjectKey,
        subject: built.subject,
        title: study.title,
        study,
        graphRevision: graph.revision,
      });
      return { ...saved, counters: store.studyCounters() };
    },
    studies({ kind = null, limit = 50 } = {}) {
      if (kind && !STUDY_KINDS.includes(kind))
        throw Object.assign(new Error(`Type d’étude inconnu: ${kind}`), {
          code: 'BAD_STUDY_KIND',
          status: 400,
        });
      return {
        studies: store.listStudies({ kind, limit }),
        counters: store.studyCounters(),
      };
    },
    study(id) {
      return store.getStudy(id) || null;
    },
    studyCounters() {
      return store.studyCounters();
    },
    graphs(limit = 30) {
      return store.listGraphs(limit);
    },
    graph(subjectKey) {
      return store.getGraph(subjectKey);
    },
    similar(subject, limit = 10) {
      return similarEntities({ store: book(), subject, limit });
    },
    bookSummary() {
      let totalRows = 0;
      let demoRows = 0;
      try {
        totalRows = book().count();
        demoRows = book().count('WHERE demo = 1');
      } catch {
        // A missing book is reported as 0 real rows, never as a fake row.
      }
      return {
        totalRows,
        demoRows,
        realRows: Math.max(0, totalRows - demoRows),
        source: bookPath,
      };
    },
    territory({ sector = null, country = null, cellKm = 2 } = {}) {
      const { rows, excludedDemoRows } = realRows({ sector, limit: 5000 });
      const scoped = country
        ? rows.filter((row) => row.country === country)
        : rows;
      const grid = sectorize(scoped, { cellKm });
      const gaps = territoryGaps({ rows, sector, country });
      return {
        ...grid,
        sector,
        country,
        gaps,
        core: radiusForShare(scoped, 0.8),
        basis: 'observed',
        excludedDemoRows,
        blockers: rows.length ? [] : [emptyBookBlocker(excludedDemoRows)],
        note: 'Maille calculée sur les fiches localisées ; les fiches sans coordonnées sont comptées, jamais placées au hasard. Les lignes DÉMO sont exclues et comptées à part.',
      };
    },
    reference({ sector = null, country = null, weight = 'population' } = {}) {
      const { rows, excludedDemoRows } = realRows({ sector, limit: 5000 });
      const scoped = country
        ? rows.filter((row) => row.country === country)
        : rows;
      const byCity = new Map();
      for (const row of scoped)
        if (row.city) byCity.set(row.city, (byCity.get(row.city) || 0) + 1);
      const places = CITIES.filter(
        (city) => !country || city.country === country,
      ).map((city) => ({
        name: city.name,
        country: city.country,
      }));
      const comparison = compareDistribution({
        places,
        observed: byCity,
        weight,
      });
      const coordinates = new Map(CITIES.map((city) => [city.name, city]));
      const rowsWithCoordinates = comparison.rows.map((row) => ({
        ...row,
        lat: coordinates.get(row.name)?.lat ?? null,
        lon: coordinates.get(row.name)?.lon ?? null,
      }));
      return {
        sector,
        country,
        ...comparison,
        // Coordinates travel with the comparison so a map layer can draw it
        // without keeping its own copy of the gazetteer.
        rows: rowsWithCoordinates,
        source: 'services/starnet/intel/reference.js',
        observedRows: rows.length,
        locatedObservedRows: rows.filter(
          (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
        ).length,
        excludedDemoRows,
        referenceCities: comparison.rows.length,
        locatedReferenceCities: rowsWithCoordinates.filter(
          (row) => row.lat != null && row.lon != null,
        ).length,
        blockers: rows.length ? [] : [emptyBookBlocker(excludedDemoRows)],
      };
    },
    tour({
      ids = null,
      sector = null,
      city = null,
      start = null,
      speedKmH = 40,
      maxStops = 40,
      returnToStart = false,
    } = {}) {
      let rows;
      let excludedDemoRows = 0;
      if (Array.isArray(ids) && ids.length) {
        const selected = ids.map((id) => book().get(id)).filter(Boolean);
        excludedDemoRows = selected.filter((row) => row.demo).length;
        rows = selected.filter((row) => !row.demo);
      } else {
        const real = realRows({ sector, city, limit: 400 });
        rows = real.rows;
        excludedDemoRows = real.excludedDemoRows;
      }
      const result = planTour(rows, {
        start,
        speedKmH,
        maxStops,
        returnToStart,
      });
      return {
        ...result,
        stopsRequested: rows.length,
        excludedDemoRows,
        basis: result.basis || 'estimated',
      };
    },
    sources() {
      return { sources: store.listSources(), summary: store.summary() };
    },
    declareSource(input) {
      return store.declareSource(input);
    },
    removeSource(id) {
      return store.removeSource(id);
    },
    async analyzeSource(id) {
      const source = store.getSource(id);
      if (!source)
        throw Object.assign(new Error(`Source inconnue: ${id}`), {
          code: 'NOT_FOUND',
          status: 404,
        });
      try {
        const rows = await readSource(source, { env });
        const { facts, unmatched } = factsFromRows(rows, source.mapping);
        const written = store.writeFacts(
          source.id,
          facts.map((fact) => ({ ...fact, at: Date.now() })),
        );
        store.markRun(source.id, { ok: true, rows: written });
        const keys = new Set(facts.map((fact) => fact.entityKey));
        const matched = book()
          .search({ q: '', limit: 5000 })
          .filter((row) =>
            keys.has(
              String(row.name || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, ' ')
                .trim(),
            ),
          ).length;
        return {
          source: store.getSource(source.id),
          rows: rows.length,
          metrics: written,
          entities: keys.size,
          matchedInBook: matched,
          unmatchedRows: unmatched.length,
          dimension: source.dimension,
        };
      } catch (error) {
        store.markRun(source.id, { ok: false, error: error.message });
        throw Object.assign(error, {
          status: 502,
          code: error.code || 'SOURCE_FAILED',
        });
      }
    },
    facts(entityKey) {
      return { facts: store.factsFor(entityKey), summary: store.summary() };
    },
    dimensions() {
      return store.summary().map((row) => ({
        dimension: row.dimension,
        source: row.label,
        metrics: row.metrics,
        entities: row.entities,
      }));
    },
  };
}

export function intel(options) {
  if (!singleton) singleton = createIntel(options);
  return singleton;
}

export function closeIntel() {
  singleton?.close();
  singleton = null;
}

export { DIMENSIONS, normalizeEntityKey, SOURCE_KINDS } from './store.js';
