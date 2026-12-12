import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PHRASE_SANS_SERVEUR,
  PHRASE_SERVEUR_MUET,
  phraseErreur,
  serveurAbsent,
} from '../../lib/releve.ts';
import { t } from '../../../i18n/index.js';
import { MAP_SCENARIOS } from '../../../ui/mapScenarios.js';

/**
 * The intelligence console: per-subject context (graph + feature vector),
 * sectorisation, route planning, the reference comparison and the owner's own
 * datasets. Every number shown here comes back from /api/intel with the basis
 * it was computed on; nothing is filled in client-side.
 *
 * The camera is read from the debugging handle the application publishes, so
 * this file imports no Cesium and the package boundary stays where it is.
 *
 * Ported from `src/ui/views/panels/IntelPanel.vue`: same classes, same ids,
 * same fetch calls, same tabs and same default tab. Three scoped rules of that
 * file now live in `src/ui/styles/business-chat.css` with the rest of the
 * console's classes.
 */

const RADIANS = Math.PI / 180;
const TABS = ['study', 'territory', 'tour', 'agents', 'intelligences', 'sources'];
const DIMENSIONS = ['hr', 'logistics', 'finance', 'product', 'commercial', 'mobility', 'custom'];
const MAPPING_EXAMPLE =
  '{"name":"company","city":"city","metrics":{"headcount":"employees"}}';


/** What Vue prints for a `{{ value }}`: objects as JSON, null and undefined empty. */
function txt(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

const percent = (value: number | null | undefined) =>
  `${Math.round((value || 0) * 100)} %`;

const price = (cents: number | null | undefined) =>
  cents == null || cents <= 0
    ? t('Laboratory')
    : `${Math.round(cents / 100)} € / ${t('month')}`;

const mineUrl = () =>
  `http://${typeof location === 'undefined' ? '127.0.0.1' : location.hostname || '127.0.0.1'}:4180`;

export function ConsoleIntel() {
  const [active, setActive] = useState('study');
  const [activeScenario, setActiveScenario] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set once by the presence probe: a published site has no API, so the console
  // shows one sentence and sends nothing.
  const [sansServeur, setSansServeur] = useState(false);
  const [busy, setBusy] = useState(false);
  const [legend, setLegend] = useState<any[]>([]);
  const [recent, setRecent] = useState<any[]>([]);

  const [studyForm, setStudyForm] = useState({
    type: 'company',
    name: '',
    sector: 'food',
    city: 'Lyon',
  });
  const [study, setStudy] = useState<any>(null);
  const [dedicatedStudy, setDedicatedStudy] = useState<any>(null);
  const [dedicatedCounters, setDedicatedCounters] = useState({
    quantitative: 0,
    qualitative: 0,
    total: 0,
  });

  const [territoryForm, setTerritoryForm] = useState<any>({
    sector: '',
    cellKm: 2,
    weight: 'population',
  });
  const [territory, setTerritory] = useState<any>(null);
  const [reference, setReference] = useState<any>(null);

  const [tourForm, setTourForm] = useState<any>({
    sector: '',
    city: '',
    speedKmH: 40,
    returnToStart: false,
  });
  const [tour, setTour] = useState<any>(null);

  const [sources, setSources] = useState<any[]>([]);
  const [dimensions, setDimensions] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any>(null);
  const [scout, setScout] = useState<any>(null);
  const [inventory, setInventory] = useState<any>(null);
  const [world, setWorld] = useState<any>(null);
  const [classifyForm, setClassifyForm] = useState({ name: '' });
  const [classified, setClassified] = useState<any>(null);
  const [distribution, setDistribution] = useState<any>(null);
  const [sourceForm, setSourceForm] = useState({
    kind: 'sqlite',
    label: '',
    dimension: 'hr',
    location: '',
    mapping: MAPPING_EXAMPLE,
  });

  const scenarios = useMemo(() => MAP_SCENARIOS.list(), []);
  const tabLabels: Record<string, string> = {
    study: t('Study'),
    territory: t('Territory'),
    tour: t('Route'),
    agents: t('Agents'),
    intelligences: t('Intelligences'),
    sources: t('Sources'),
  };

  async function call(path: string, options: any = {}) {
    if (sansServeur) {
      setError(PHRASE_SANS_SERVEUR);
      return null;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(path, {
        cache: 'no-store',
        ...options,
        headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(payload.error || PHRASE_SERVEUR_MUET);
      return payload;
    } catch (failure: any) {
      setError(phraseErreur(failure));
      return null;
    } finally {
      setBusy(false);
    }
  }

  function subject() {
    const form = studyForm;
    if (form.type === 'company' || form.type === 'custom')
      return { type: form.type, name: form.name.trim() };
    if (form.type === 'sector') return { type: 'sector', sector: form.sector };
    return { type: 'city', city: form.city.trim() };
  }

  async function buildStudy() {
    const payload = await call('/api/intel/graph', {
      method: 'POST',
      body: JSON.stringify({ subject: subject() }),
    });
    if (payload) {
      setStudy(payload);
      await loadRecent();
    }
  }

  async function openStudy(key: string) {
    const payload = await call(`/api/intel/graph/${encodeURIComponent(key)}`);
    if (payload) setStudy(payload);
  }

  async function buildDedicated(kind: string) {
    const payload = await call('/api/intel/studies', {
      method: 'POST',
      body: JSON.stringify({ kind, subject: subject() }),
    });
    if (payload?.study) {
      setDedicatedStudy(payload.study);
      setDedicatedCounters(payload.counters || dedicatedCounters);
    }
  }

  function dedicatedMetrics(entry: any) {
    if (!entry) return {};
    if (entry.kind === 'quantitative')
      return {
        companies: entry.scope?.companies ?? 0,
        employees: entry.summary?.employees?.total ?? null,
        revenue: entry.summary?.revenue?.total ?? null,
        described: entry.coverage?.description?.count ?? null,
      };
    return {
      profiles: entry.profiles?.length ?? 0,
      terms: entry.terms?.length ?? 0,
      described: entry.coverage?.description?.count ?? null,
      products: entry.coverage?.products?.count ?? null,
    };
  }

  async function similar() {
    const payload = await call('/api/intel/similar', {
      method: 'POST',
      body: JSON.stringify({ subject: subject(), limit: 8 }),
    });
    if (payload && study) setStudy({ ...study, neighbours: payload.similar });
  }

  async function loadTerritory() {
    const grid = new URLSearchParams({ cellKm: String(territoryForm.cellKm || 2) });
    const compared = new URLSearchParams({ weight: territoryForm.weight });
    if (territoryForm.sector) {
      grid.set('sector', territoryForm.sector);
      compared.set('sector', territoryForm.sector);
    }
    const [cells, comparison] = await Promise.all([
      call(`/api/intel/territory?${grid}`),
      call(`/api/intel/reference?${compared}`),
    ]);
    if (cells) setTerritory(cells);
    if (comparison) setReference(comparison);
  }

  function cameraStart() {
    const position = (globalThis as any).window?.__godsEyeView?.viewer?.camera
      ?.positionCartographic;
    if (!position) return null;
    return {
      lat: position.latitude / RADIANS,
      lon: position.longitude / RADIANS,
      name: 'vue carte',
    };
  }

  async function planTour() {
    const payload = await call('/api/intel/tour', {
      method: 'POST',
      body: JSON.stringify({
        sector: tourForm.sector || null,
        city: tourForm.city || null,
        speedKmH: Number(tourForm.speedKmH) || 40,
        returnToStart: tourForm.returnToStart,
        maxStops: 25,
        start: cameraStart(),
      }),
    });
    if (payload) setTour(payload);
  }

  async function loadSources() {
    const payload = await call('/api/intel/sources');
    if (payload) {
      setSources(payload.sources || []);
      setDimensions(payload.summary || []);
    }
  }

  async function loadIntelligences() {
    const payload = await call('/api/businesses/intelligences');
    if (payload) setCatalog(payload);
  }

  async function loadDistribution() {
    const payload = await call('/api/businesses/stats');
    if (payload) setDistribution(payload.stats);
  }

  function sectorName(id: string) {
    return legend.find((sector: any) => sector.id === id)?.label || id;
  }

  function barWidth(count: number) {
    const top = distribution?.bySector?.[0]?.count || 1;
    return `${Math.max(4, Math.round((count / top) * 100))}%`;
  }

  function metricLine(item: any) {
    if (!item.metrics) return '';
    return `F1 ${percent(item.metrics.f1)} · ${t('precision')} ${percent(item.metrics.precision)} · ${t('recall')} ${percent(item.metrics.recall)}`;
  }

  async function classifyName() {
    const name = classifyForm.name.trim();
    if (!name) return;
    const payload = await call('/api/businesses/classify-specialists', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    if (payload) setClassified(payload);
  }

  async function loadScout() {
    const payload = await call('/api/businesses/sources/discovery');
    if (payload) setScout(payload);
  }

  async function refreshScout() {
    const payload = await call('/api/businesses/sources/discovery', {
      method: 'POST',
    });
    if (payload) setScout(payload);
  }

  async function loadInventory() {
    const payload = await call('/api/businesses/sources/inventory');
    if (payload) setInventory(payload);
  }

  async function runCensus() {
    const payload = await call('/api/businesses/sources/census/run', {
      method: 'POST',
      body: JSON.stringify({ limit: 6 }),
    });
    if (payload) await loadInventory();
  }

  async function loadWorld() {
    const payload = await call('/api/macro/world/status');
    if (payload) setWorld(payload);
  }

  async function runWorld() {
    const payload = await call('/api/macro/world/run', { method: 'POST' });
    if (payload) setWorld(payload);
  }

  /**
   * Turn on a market layer and give it the study that matches the story. The
   * layer modules own their geometry; this panel only asks the manager.
   */
  async function activateMacro() {
    await activateScenario('macro-points');
  }

  /**
   * Apply one named reading of the map. The catalog releases the other
   * readings, enables its own layers and passes the study values the forms
   * already hold; clicking the active reading turns it off again.
   */
  async function activateScenario(id: string) {
    const manager = (globalThis as any).window?.__godsEyeView?.dataManager;
    if (!manager?.setEnabled) return;
    if (activeScenario === id) {
      await MAP_SCENARIOS.deactivate(id, manager);
      setActiveScenario(null);
      return;
    }
    setError(null);
    const report: any = await MAP_SCENARIOS.apply(id, manager, {
      cellKm: Number(territoryForm.cellKm) || 2,
      sector: territoryForm.sector || null,
      weight: territoryForm.weight,
      city: tourForm.city || null,
      speedKmH: Number(tourForm.speedKmH) || 40,
    });
    if (report.ok) {
      setActiveScenario(id);
      return;
    }
    await MAP_SCENARIOS.deactivate(id, manager);
    setActiveScenario(null);
    const unavailable = [
      ...report.missing,
      ...report.failed.map((entry: any) => entry.id),
      ...report.releaseFailed.map((entry: any) => entry.id),
    ];
    setError(`${t('Unavailable')}: ${[...new Set(unavailable)].join(', ')}`);
  }

  async function analyze(id: string) {
    await call(`/api/intel/sources/${encodeURIComponent(id)}/analyze`, {
      method: 'POST',
    });
    await loadSources();
  }

  async function removeSource(id: string) {
    await call(`/api/intel/sources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    await loadSources();
  }

  async function declareSource() {
    const form = sourceForm;
    let mapping;
    try {
      mapping = JSON.parse(form.mapping);
    } catch {
      setError(t('The mapping must be valid JSON.'));
      return;
    }
    const config =
      form.kind === 'sqlite'
        ? { path: form.location, query: 'SELECT * FROM companies' }
        : { url: form.location };
    const payload = await call('/api/intel/sources', {
      method: 'POST',
      body: JSON.stringify({
        kind: form.kind,
        label: form.label,
        dimension: form.dimension,
        config,
        mapping,
      }),
    });
    if (payload) {
      setSourceForm({ ...form, label: '', location: '' });
      await loadSources();
    }
  }

  async function loadRecent() {
    const payload = await call('/api/intel/graphs?limit=8');
    if (payload) setRecent(payload.graphs || []);
  }

  async function loadLegend() {
    const response = await fetch('/api/businesses/registries', { cache: 'no-store' });
    if (response.ok) {
      const payload = await response.json();
      setLegend(payload.legend || []);
    }
  }

  // A StarNet restart at mount could leave the inventory error on screen long
  // after the endpoint recovered. Reopening Sources asks again instead of
  // presenting a stale "unavailable" state.
  const previousTab = useRef(active);
  useEffect(() => {
    if (previousTab.current !== active && active === 'sources') void loadInventory();
    previousTab.current = active;
  }, [active]);

  useEffect(() => {
    // A published site answers /api with its own page: the console says so once
    // and asks nothing, instead of printing a parser error eight times.
    // Abortable chain: a published site reads nothing, and an unmount leaves
    // no pending promise behind.
    const abort = new AbortController();
    let alive = true;
    void (async () => {
      if (await serveurAbsent(abort.signal)) {
        if (alive) setSansServeur(true);
        return;
      }
      if (!alive) return;
      void loadLegend();
      void loadRecent();
      void loadSources();
      void loadIntelligences();
      void loadDistribution();
      void loadScout();
      void loadInventory();
      void loadWorld();
    })();
    return () => {
      alive = false;
      abort.abort();
    };
  }, []);

  const studyMetrics = study?.graph?.metrics ?? {};
  const studyPeers = study?.graph?.neighbours || study?.graph?.similar || [];
  const studyFeatures = study?.graph?.ml?.features ?? {};
  const studyMissing = study?.graph?.missing || [];

  return (
    <div className="pi-root ui-scroll bib-contrat">
      <div className="pi-tabs" role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab}
            className={`pi-tab${active === tab ? ' is-active' : ''}`}
            type="button"
            role="tab"
            aria-selected={String(active === tab)}
            onClick={() => setActive(tab)}
          >
            {tabLabels[tab]}
          </button>
        ))}
      </div>

      {sansServeur ? (
        <p className="pi-note">{t(PHRASE_SANS_SERVEUR)}</p>
      ) : error ? (
        <p className="pi-error">{error}</p>
      ) : null}

      {active === 'study' ? (
        <>
          <div className="pi-form">
            <select
              value={studyForm.type}
              className="pi-select"
              aria-label={t('Subject type')}
              onChange={(event) =>
                setStudyForm({ ...studyForm, type: event.target.value })
              }
            >
              <option value="company">{t('Company')}</option>
              <option value="sector">{t('Sector')}</option>
              <option value="city">{t('City')}</option>
              <option value="custom">{t('Entity under study')}</option>
            </select>
            {studyForm.type === 'company' || studyForm.type === 'custom' ? (
              <input
                value={studyForm.name}
                className="pi-field"
                placeholder={t('Name')}
                aria-label={t('Name')}
                onChange={(event) =>
                  setStudyForm({ ...studyForm, name: event.target.value })
                }
              />
            ) : null}
            {studyForm.type === 'sector' || studyForm.type === 'custom' ? (
              <select
                value={studyForm.sector}
                className="pi-select"
                aria-label={t('Sector')}
                onChange={(event) =>
                  setStudyForm({ ...studyForm, sector: event.target.value })
                }
              >
                {legend.map((sector: any) => (
                  <option key={sector.id} value={sector.id}>
                    {sector.label}
                  </option>
                ))}
              </select>
            ) : null}
            {studyForm.type === 'city' || studyForm.type === 'custom' ? (
              <input
                value={studyForm.city}
                className="pi-field"
                placeholder={t('City')}
                aria-label={t('City')}
                onChange={(event) =>
                  setStudyForm({ ...studyForm, city: event.target.value })
                }
              />
            ) : null}
            <button className="pi-button" type="button" disabled={busy} onClick={buildStudy}>
              {t('Build the context')}
            </button>
          </div>

          {study ? (
            <section className="pi-block">
              <p className="pi-title">
                {txt(study.subject.key || study.subject.name || study.subject.city || study.subject.sector)}
                <span className="pi-rev">r{txt(study.revision)}</span>
              </p>
              <ul className="pi-metrics">
                {Object.entries(studyMetrics).map(([key, value]) => (
                  <li key={key}>
                    <span>{key}</span>
                    <strong>{txt(value ?? '—')}</strong>
                  </li>
                ))}
              </ul>

              <p className="pi-sub">{t('Nearest entities')}</p>
              <ul className="pi-list">
                {studyPeers.map((peer: any) => (
                  <li key={peer.id}>
                    <strong>{peer.name}</strong>
                    <span className="pi-muted">{peer.city || ''}</span>
                    <span className="pi-score">{Math.round((peer.score || 0) * 100)}</span>
                  </li>
                ))}
                {!studyPeers.length ? (
                  <li className="pi-muted">{t('No comparable entity yet.')}</li>
                ) : null}
              </ul>

              <p className="pi-sub">{t('ML context')}</p>
              <ul className="pi-chips">
                {Object.entries(studyFeatures).map(([key, value]) => (
                  <li key={key} className="pi-chip">
                    {key}: {txt(value)}
                  </li>
                ))}
              </ul>

              <p className="pi-sub">{t('Missing dimensions')}</p>
              <ul className="pi-chips">
                {studyMissing.map((dimension: any) => (
                  <li key={dimension} className="pi-chip pi-chip--missing">
                    {txt(dimension)}
                  </li>
                ))}
                {!studyMissing.length ? (
                  <li className="pi-muted">{t('Every declared dimension has data.')}</li>
                ) : null}
              </ul>

              <div className="pi-actions">
                <button className="pi-mini" type="button" disabled={busy} onClick={similar}>
                  {t('Find neighbours')}
                </button>
              </div>
            </section>
          ) : null}

          <p className="pi-sub">
            {t('Study')} · {t('Quantitative')} / {t('Qualitative')}
          </p>
          <div className="pi-actions">
            <button
              className="pi-mini"
              type="button"
              disabled={busy}
              onClick={() => void buildDedicated('quantitative')}
            >
              {t('Quantitative')}
            </button>
            <button
              className="pi-mini"
              type="button"
              disabled={busy}
              onClick={() => void buildDedicated('qualitative')}
            >
              {t('Qualitative')}
            </button>
          </div>

          {dedicatedStudy ? (
            <section className="pi-block">
              <p className="pi-title">
                {dedicatedStudy.title}
                <span className="pi-rev">r{txt(dedicatedStudy.revision)}</span>
              </p>
              <ul className="pi-metrics">
                {Object.entries(dedicatedMetrics(dedicatedStudy)).map(([key, value]) => (
                  <li key={key}>
                    <span>{key}</span>
                    <strong>{txt(value ?? '—')}</strong>
                  </li>
                ))}
              </ul>
              <p className="pi-sub">
                {t('Study')} · {t('Quantitative')} {txt(dedicatedCounters.quantitative)} ·{' '}
                {t('Qualitative')} {txt(dedicatedCounters.qualitative)}
              </p>
            </section>
          ) : null}

          <p className="pi-sub">{t('Recent studies')}</p>
          <ul className="pi-list">
            {recent.map((entry: any) => (
              <li key={entry.subjectKey}>
                <button
                  className="pi-link"
                  type="button"
                  onClick={() => void openStudy(entry.subjectKey)}
                >
                  {entry.subjectKey}
                </button>
                <span className="pi-muted">r{txt(entry.revision)}</span>
              </li>
            ))}
            {!recent.length ? <li className="pi-muted">{t('No study yet.')}</li> : null}
          </ul>
        </>
      ) : active === 'territory' ? (
        <>
          <div className="pi-form">
            <select
              value={territoryForm.sector}
              className="pi-select"
              aria-label={t('Sector')}
              onChange={(event) =>
                setTerritoryForm({ ...territoryForm, sector: event.target.value })
              }
            >
              <option value="">{t('All sectors')}</option>
              {legend.map((sector: any) => (
                <option key={sector.id} value={sector.id}>
                  {sector.label}
                </option>
              ))}
            </select>
            <select
              value={territoryForm.weight}
              className="pi-select"
              aria-label={t('Reference weight')}
              onChange={(event) =>
                setTerritoryForm({ ...territoryForm, weight: event.target.value })
              }
            >
              <option value="population">{t('Population')}</option>
              <option value="gdp">{t('GDP per capita')}</option>
            </select>
            <input
              value={String(territoryForm.cellKm ?? '')}
              className="pi-field"
              type="number"
              min="0.5"
              max="100"
              step="0.5"
              aria-label={t('Cell size in km')}
              onChange={(event) =>
                setTerritoryForm({ ...territoryForm, cellKm: event.target.value })
              }
            />
            <button className="pi-button" type="button" disabled={busy} onClick={loadTerritory}>
              {t('Sectorise')}
            </button>
          </div>

          {territory ? (
            <section className="pi-block">
              <p className="pi-title">
                {t('Concentration')} : {txt(territory.concentration)}
                <span className="pi-rev" translate="no">
                  HHI {txt(territory.hhi)}
                </span>
              </p>
              <p className="pi-muted">
                {territory.cells.length} {t('cells')} · {txt(territory.located)}/
                {txt(territory.total)} {t('located')}
              </p>
              <ul className="pi-list">
                {(territory.topCells || []).slice(0, 8).map((cell: any) => (
                  <li key={cell.key}>
                    <strong>{txt(cell.count)}</strong>
                    <span className="pi-muted">
                      {txt(cell.lat)}, {txt(cell.lon)}
                    </span>
                    <span className="pi-score">{percent(cell.share)}</span>
                  </li>
                ))}
              </ul>
              <p className="pi-sub">{t('Reference cities with no record')}</p>
              <ul className="pi-chips">
                {(territory.gaps.emptyCities || []).slice(0, 12).map((city: any) => (
                  <li key={city} className="pi-chip pi-chip--missing">
                    {txt(city)}
                  </li>
                ))}
                {!(territory.gaps.emptyCities || []).length ? (
                  <li className="pi-muted">{t('Every reference city has a record.')}</li>
                ) : null}
              </ul>
            </section>
          ) : null}

          {reference ? (
            <section className="pi-block">
              <p className="pi-title">{t('Observed vs theoretical')}</p>
              <p className="pi-muted">{reference.label}</p>
              <ul className="pi-list">
                {(reference.rows || []).slice(0, 10).map((row: any) => (
                  <li key={row.name}>
                    <strong>{row.name}</strong>
                    <span className="pi-muted">
                      {txt(row.observed)} · {Math.round((row.observedShare || 0) * 100)} % /{' '}
                      {Math.round((row.theoreticalShare || 0) * 100)} %
                    </span>
                    <span className="pi-score" translate="no">
                      {row.points > 0 ? '+' : ''}
                      {txt(row.points)} pts
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : active === 'tour' ? (
        <>
          <div className="pi-form">
            <select
              value={tourForm.sector}
              className="pi-select"
              aria-label={t('Sector')}
              onChange={(event) =>
                setTourForm({ ...tourForm, sector: event.target.value })
              }
            >
              <option value="">{t('All sectors')}</option>
              {legend.map((sector: any) => (
                <option key={sector.id} value={sector.id}>
                  {sector.label}
                </option>
              ))}
            </select>
            <input
              value={tourForm.city}
              className="pi-field"
              placeholder={t('City (optional)')}
              aria-label={t('City (optional)')}
              onChange={(event) => setTourForm({ ...tourForm, city: event.target.value })}
            />
            <input
              value={String(tourForm.speedKmH ?? '')}
              className="pi-field"
              type="number"
              min="5"
              max="130"
              aria-label={t('Average speed in km/h')}
              onChange={(event) =>
                setTourForm({ ...tourForm, speedKmH: event.target.value })
              }
            />
            <label className="pi-check">
              <input
                type="checkbox"
                checked={tourForm.returnToStart}
                onChange={(event) =>
                  setTourForm({ ...tourForm, returnToStart: event.target.checked })
                }
              />
              {t('Return to start')}
            </label>
            <button className="pi-button" type="button" disabled={busy} onClick={planTour}>
              {t('Plan the route')}
            </button>
          </div>

          {tour ? (
            <section className="pi-block">
              <p className="pi-title" translate="no">
                {txt(tour.km)} km · {txt(tour.minutes)} min
                <span className="pi-rev">
                  {tour.stops.length} {t('stops')}
                </span>
              </p>
              <ol className="pi-stops">
                {tour.stops.map((stop: any) => (
                  <li key={stop.order}>
                    {stop.name} <span className="pi-muted">{stop.city || ''}</span>
                  </li>
                ))}
              </ol>
              <p className="pi-muted">{tour.note}</p>
            </section>
          ) : null}
        </>
      ) : active === 'agents' ? (
        <p className="pi-muted">
          {t('Les agents et leur console vivent désormais dans')}{' '}
          <a href={mineUrl()} target="_blank" rel="noopener" translate="no">
            STARNET
          </a>
          . {t('Le globe ne garde que les couches qu’ils produisent.')}
        </p>
      ) : active === 'intelligences' ? (
        <>
          <p className="pi-muted">
            {t(
              'Ten detectors trained on the Norwegian register. Only those above the quality threshold are sold; the rest stay in the lab.',
            )}
          </p>

          {distribution ? (
            <section className="pi-block">
              <p className="pi-sub">{t('Macro · book distribution')}</p>
              <p className="pi-muted">
                {txt(distribution.total)} {t('companies')} ·{' '}
                {percent(distribution.coverage?.coordinates)} {t('mapped')} ·{' '}
                {percent(distribution.coverage?.contact)} {t('with contact')}
              </p>
              <div className="pi-bars">
                {(distribution.bySector || []).slice(0, 6).map((row: any) => (
                  <div key={row.key} className="pi-bar-row">
                    <span>{sectorName(row.key)}</span>
                    <span className="pi-bar-count">{txt(row.count)}</span>
                    <i className="pi-bar" style={{ width: barWidth(row.count) }} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {catalog ? (
            <div className="pi-intel-grid">
              {(catalog.items || []).map((item: any) => (
                <article key={item.id} className="pi-intel-card">
                  <header>
                    <strong>{item.label}</strong>
                    <span className="pi-price">{price(item.priceCents)}</span>
                  </header>
                  <p className="pi-muted">{item.pitch}</p>
                  {item.metrics ? <p className="pi-intel-metric">{metricLine(item)}</p> : null}
                </article>
              ))}
            </div>
          ) : null}

          {catalog ? (
            <section className="pi-block">
              <p className="pi-sub">{t('Bundles')}</p>
              <ul className="pi-list">
                {(catalog.bundles || []).map((bundle: any) => (
                  <li key={bundle.id}>
                    <strong>{bundle.label}</strong>
                    <span className="pi-muted">{bundle.items.join(' · ')}</span>
                    <span className="pi-price">{price(bundle.priceCents)}</span>
                  </li>
                ))}
              </ul>
              <p className="pi-scout-note">{catalog.note}</p>
            </section>
          ) : null}

          <section className="pi-block">
            <p className="pi-sub">{t('Test a name')}</p>
            <div className="pi-form">
              <input
                value={classifyForm.name}
                className="pi-field"
                placeholder={t('Company name')}
                aria-label={t('Company name')}
                onChange={(event) => setClassifyForm({ name: event.target.value })}
                onKeyUp={(event) => {
                  if (event.key === 'Enter') void classifyName();
                }}
              />
              <button className="pi-button" type="button" disabled={busy} onClick={classifyName}>
                {t('Classify')}
              </button>
            </div>
            {classified ? (
              <ul className="pi-list">
                {(classified.specialists || []).slice(0, 5).map((entry: any) => (
                  <li key={entry.id}>
                    <strong>{entry.label}</strong>
                    <span className="pi-score">{percent(entry.probability)}</span>
                    <span
                      className={`pi-chip${entry.status === 'lab' ? ' pi-chip--missing' : ''}`}
                    >
                      {entry.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="pi-block">
            <p className="pi-sub">{t('Map scenarios')}</p>
            <div className="pi-scenarios">
              {scenarios.map((scenario: any) => (
                <button
                  key={scenario.id}
                  className={`pi-button${activeScenario === scenario.id ? ' is-active' : ''}`}
                  type="button"
                  aria-pressed={String(activeScenario === scenario.id)}
                  title={scenario.representation}
                  onClick={() => void activateScenario(scenario.id)}
                >
                  {t(scenario.label)}
                </button>
              ))}
            </div>
          </section>

          <section className="pi-block">
            <p className="pi-sub">{t('Source watch')}</p>
            <p className="pi-muted">
              {txt(scout?.status?.candidates ?? 0)} {t('candidates')} ·{' '}
              {txt(scout?.status?.newCandidates ?? 0)} {t('new')} ·{' '}
              {txt(scout?.status?.errors ?? 0)} {t('errors')}
            </p>
            <button className="pi-mini" type="button" disabled={busy} onClick={refreshScout}>
              {t('Run the watch again')}
            </button>
          </section>

          <section className="pi-block">
            <p className="pi-sub">{t('Global macro agent')}</p>
            <p className="pi-muted">
              {txt(world?.countries ?? 0)} {t('countries')} ·{' '}
              {txt(world?.withNationalData ?? 0)} {t('with national data')} ·{' '}
              {txt(world?.countriesWithPortal ?? 0)} {t('with an open portal')}
            </p>
            <p className="pi-muted">
              {txt(world?.sources ?? 0)} {t('macro sources found')} ·{' '}
              {txt(world?.runs ?? 0)} {t('cycles')} ·{' '}
              {world?.running ? t('running') : t('stopped')}
            </p>
            {world?.state?.sources?.length ? (
              <ul className="pi-list">
                {world.state.sources.slice(0, 5).map((source: any) => (
                  <li key={source.url || source.title}>
                    <strong>{source.title}</strong>
                    <span className="pi-muted">
                      {txt(source.countryIso)} · {txt(source.granularity)} ·{' '}
                      {source.nature || 'reported'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="pi-actions">
              <button className="pi-mini" type="button" disabled={busy} onClick={runWorld}>
                {t('Run a global cycle')}
              </button>
              <button className="pi-mini" type="button" disabled={busy} onClick={loadWorld}>
                {t('Refresh')}
              </button>
            </div>
          </section>

          {inventory ? (
            <section className="pi-block">
              <p className="pi-sub">{t('Sources')}</p>
              <p className="pi-muted">
                {txt(inventory.counts.total)} · {txt(inventory.counts.actionable)} {t('Ready')}
              </p>
              <div className="pi-actions">
                <button className="pi-mini" type="button" disabled={busy} onClick={runCensus}>
                  {t('Run the watch again')}
                </button>
                <button className="pi-mini" type="button" onClick={activateMacro}>
                  {t('Macro Data')}
                </button>
              </div>
              {(inventory.families || []).map((family: any) => (
                <details key={family.id} className="pi-block">
                  <summary>
                    <strong>{family.label}</strong>
                    <span className="pi-muted">{txt(family.count)}</span>
                  </summary>
                  <ul className="pi-list">
                    {(inventory.entries || [])
                      .filter((row: any) => row.family === family.id)
                      .slice(0, family.id === 'macro' ? 24 : 12)
                      .map((entry: any) => (
                        <li key={entry.id}>
                          <strong>{entry.label}</strong>
                          <span className="pi-chip">{entry.status}</span>
                          <span className="pi-muted">{entry.provider}</span>
                          <code>{entry.sourceFile}</code>
                        </li>
                      ))}
                  </ul>
                </details>
              ))}
            </section>
          ) : null}
        </>
      ) : (
        <>
          <div className="pi-form">
            <select
              value={sourceForm.kind}
              className="pi-select"
              aria-label={t('Source type')}
              onChange={(event) =>
                setSourceForm({ ...sourceForm, kind: event.target.value })
              }
            >
              <option value="sqlite" translate="no">
                SQLite
              </option>
              <option value="http" translate="no">
                HTTP JSON
              </option>
            </select>
            <select
              value={sourceForm.dimension}
              className="pi-select"
              aria-label={t('Dimension')}
              onChange={(event) =>
                setSourceForm({ ...sourceForm, dimension: event.target.value })
              }
            >
              {DIMENSIONS.map((dimension) => (
                <option key={dimension} value={dimension}>
                  {dimension}
                </option>
              ))}
            </select>
            <input
              value={sourceForm.label}
              className="pi-field"
              placeholder={t('Source label')}
              aria-label={t('Source label')}
              onChange={(event) =>
                setSourceForm({ ...sourceForm, label: event.target.value })
              }
            />
            <input
              value={sourceForm.location}
              className="pi-field"
              placeholder={
                sourceForm.kind === 'sqlite'
                  ? t('Path to the SQLite file')
                  : t('https URL returning JSON')
              }
              aria-label={t('Location')}
              onChange={(event) =>
                setSourceForm({ ...sourceForm, location: event.target.value })
              }
            />
            <textarea
              value={sourceForm.mapping}
              className="pi-field"
              rows={3}
              aria-label={t('Column mapping')}
              onChange={(event) =>
                setSourceForm({ ...sourceForm, mapping: event.target.value })
              }
            ></textarea>
            <button
              className="pi-button"
              type="button"
              disabled={busy}
              onClick={declareSource}
            >
              {t('Declare the source')}
            </button>
          </div>

          <ul className="pi-list">
            {sources.map((source: any) => (
              <li key={source.id}>
                <strong>{source.label}</strong>
                <span className="pi-chip">{source.dimension}</span>
                <span className="pi-muted">
                  {txt(source.rows)} {t('metrics')}
                </span>
                <span
                  className={`pi-dot${
                    source.lastRunOk
                      ? ' is-up'
                      : source.lastRunOk === false
                        ? ' is-down'
                        : ''
                  }`}
                ></span>
                <button
                  className="pi-mini"
                  type="button"
                  disabled={busy}
                  onClick={() => void analyze(source.id)}
                >
                  {t('Analyse')}
                </button>
                <button
                  className="pi-link"
                  type="button"
                  onClick={() => void removeSource(source.id)}
                >
                  ✕
                </button>
                {source.lastError ? <p className="pi-error">{source.lastError}</p> : null}
              </li>
            ))}
            {!sources.length ? (
              <li className="pi-muted">{t('No source declared yet.')}</li>
            ) : null}
          </ul>

          <p className="pi-sub">{t('Attached dimensions')}</p>
          <ul className="pi-list">
            {dimensions.map((row: any) => (
              <li key={row.source_id}>
                <strong>{row.dimension}</strong>
                <span className="pi-muted">
                  {txt(row.entities)} {t('entities')} · {txt(row.metrics)} {t('metrics')}
                </span>
              </li>
            ))}
            {!dimensions.length ? (
              <li className="pi-muted">{t('Attach a source to fill these dimensions.')}</li>
            ) : null}
          </ul>
        </>
      )}
    </div>
  );
}
