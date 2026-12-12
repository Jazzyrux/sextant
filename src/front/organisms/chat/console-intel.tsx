import * as React from 'react';
import { t } from '../../../i18n/index.js';
import {
  DIMENSIONS,
  TAB_LABELS,
  TABS,
  createIntelPanel,
  mineUrl,
  percent,
  price,
  txt,
} from '../../../ui/views/panels/intelPanelLogic.js';
import './console-intel.css';

/**
 * The intelligence console: per-subject context (graph + feature vector),
 * sectorisation, route planning, the reference comparison and the owner's own
 * datasets. Every number shown here comes back from /api/intel with the basis
 * it was computed on; nothing is filled in client-side.
 *
 * State and calls live in `src/ui/views/panels/intelPanelLogic.js`; this file
 * keeps the markup, the classes and the ids, the ones
 * `src/ui/views/panels/IntelPanel.vue` drew. The three rules that file carried
 * in its scoped block are now in `console-intel.css`.
 */

type Any = Record<string, any>;

export function ConsoleIntel() {
  const [logic] = React.useState(() => createIntelPanel() as Any);
  const [, bump] = React.useReducer((n: number) => n + 1, 0);

  const run = (action: () => unknown) => {
    void Promise.resolve(action()).then(bump);
  };

  // One probe, one answer. A published site sets `sansServeur` once and the
  // panel says its sentence; an unmount aborts the chain.
  React.useEffect(() => {
    const abort = new AbortController();
    void Promise.resolve(logic.preload(abort.signal)).then(bump);
    return () => abort.abort();
  }, [logic]);

  const active = logic.active.value as string;
  const previousTab = React.useRef(active);
  React.useEffect(() => {
    const changed = previousTab.current !== active;
    previousTab.current = active;
    // Reopening Sources asks the inventory again instead of showing a stale
    // "unavailable" state left by a StarNet restart.
    if (changed) void Promise.resolve(logic.tabOpened(active)).then(bump);
  }, [active, logic]);

  const setField = (slot: Any, patch: Any) => {
    slot.value = { ...slot.value, ...patch };
    bump();
  };
  const openTab = (tab: string) => {
    logic.active.value = tab;
    bump();
  };

  const sansServeur = Boolean(logic.sansServeur.value);
  const error = logic.error.value as string | null;
  const busy = Boolean(logic.busy.value);
  const legend = (logic.legend.value || []) as Any[];
  const recent = (logic.recent.value || []) as Any[];
  const studyForm = logic.studyForm.value as Any;
  const study = logic.study.value as Any;
  const dedicatedStudy = logic.dedicatedStudy.value as Any;
  const dedicatedCounters = logic.dedicatedCounters.value as Any;
  const territoryForm = logic.territoryForm.value as Any;
  const territory = logic.territory.value as Any;
  const reference = logic.reference.value as Any;
  const tourForm = logic.tourForm.value as Any;
  const tour = logic.tour.value as Any;
  const sources = (logic.sources.value || []) as Any[];
  const dimensions = (logic.dimensions.value || []) as Any[];
  const catalog = logic.catalog.value as Any;
  const scout = logic.scout.value as Any;
  const inventory = logic.inventory.value as Any;
  const world = logic.world.value as Any;
  const classifyForm = logic.classifyForm.value as Any;
  const classified = logic.classified.value as Any;
  const distribution = logic.distribution.value as Any;
  const sourceForm = logic.sourceForm.value as Any;
  const scenarios = logic.scenarios as Any[];
  const activeScenario = logic.activeScenario.value as string | null;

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
            onClick={() => openTab(tab)}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      {sansServeur ? (
        <p className="pi-note">{t(logic.phraseSansServeur)}</p>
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
              onChange={(event) => setField(logic.studyForm, { type: event.target.value })}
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
                onChange={(event) => setField(logic.studyForm, { name: event.target.value })}
              />
            ) : null}
            {studyForm.type === 'sector' || studyForm.type === 'custom' ? (
              <select
                value={studyForm.sector}
                className="pi-select"
                aria-label={t('Sector')}
                onChange={(event) => setField(logic.studyForm, { sector: event.target.value })}
              >
                {legend.map((sector: Any) => (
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
                onChange={(event) => setField(logic.studyForm, { city: event.target.value })}
              />
            ) : null}
            <button
              className="pi-button"
              type="button"
              disabled={busy}
              onClick={() => run(() => logic.buildStudy())}
            >
              {t('Build the context')}
            </button>
          </div>

          {study ? (
            <section className="pi-block">
              <p className="pi-title">
                {txt(
                  study.subject.key ||
                    study.subject.name ||
                    study.subject.city ||
                    study.subject.sector,
                )}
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
                {studyPeers.map((peer: Any) => (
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
                {studyMissing.map((dimension: Any) => (
                  <li key={dimension} className="pi-chip pi-chip--missing">
                    {txt(dimension)}
                  </li>
                ))}
                {!studyMissing.length ? (
                  <li className="pi-muted">{t('Every declared dimension has data.')}</li>
                ) : null}
              </ul>

              <div className="pi-actions">
                <button
                  className="pi-mini"
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => logic.similar())}
                >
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
              onClick={() => run(() => logic.buildDedicated('quantitative'))}
            >
              {t('Quantitative')}
            </button>{' '}
            <button
              className="pi-mini"
              type="button"
              disabled={busy}
              onClick={() => run(() => logic.buildDedicated('qualitative'))}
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
                {Object.entries(logic.dedicatedMetrics(dedicatedStudy)).map(([key, value]) => (
                  <li key={key}>
                    <span>{key}</span>
                    <strong>{txt(value ?? '—')}</strong>
                  </li>
                ))}
              </ul>
              <p className="pi-sub">
                {`${t('Study')} · ${t('Quantitative')} ${txt(dedicatedCounters.quantitative)} · ${t('Qualitative')} ${txt(dedicatedCounters.qualitative)}`}
              </p>
            </section>
          ) : null}

          <p className="pi-sub">{t('Recent studies')}</p>
          <ul className="pi-list">
            {recent.map((entry: Any) => (
              <li key={entry.subjectKey}>
                <button
                  className="pi-link"
                  type="button"
                  onClick={() => run(() => logic.openStudy(entry.subjectKey))}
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
              onChange={(event) => setField(logic.territoryForm, { sector: event.target.value })}
            >
              <option value="">{t('All sectors')}</option>
              {legend.map((sector: Any) => (
                <option key={sector.id} value={sector.id}>
                  {sector.label}
                </option>
              ))}
            </select>
            <select
              value={territoryForm.weight}
              className="pi-select"
              aria-label={t('Reference weight')}
              onChange={(event) => setField(logic.territoryForm, { weight: event.target.value })}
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
              onChange={(event) => setField(logic.territoryForm, { cellKm: event.target.value })}
            />
            <button
              className="pi-button"
              type="button"
              disabled={busy}
              onClick={() => run(() => logic.loadTerritory())}
            >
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
                {`${territory.cells.length} ${t('cells')} · ${txt(territory.located)}/${txt(territory.total)} ${t('located')}`}
              </p>
              <ul className="pi-list">
                {(territory.topCells || []).slice(0, 8).map((cell: Any) => (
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
                {(territory.gaps.emptyCities || []).slice(0, 12).map((city: Any) => (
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
                {(reference.rows || []).slice(0, 10).map((row: Any) => (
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
              onChange={(event) => setField(logic.tourForm, { sector: event.target.value })}
            >
              <option value="">{t('All sectors')}</option>
              {legend.map((sector: Any) => (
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
              onChange={(event) => setField(logic.tourForm, { city: event.target.value })}
            />
            <input
              value={String(tourForm.speedKmH ?? '')}
              className="pi-field"
              type="number"
              min="5"
              max="130"
              aria-label={t('Average speed in km/h')}
              onChange={(event) => setField(logic.tourForm, { speedKmH: event.target.value })}
            />
            <label className="pi-check">
              <input
                type="checkbox"
                checked={tourForm.returnToStart}
                onChange={(event) =>
                  setField(logic.tourForm, { returnToStart: event.target.checked })
                }
              />
              {t('Return to start')}
            </label>
            <button
              className="pi-button"
              type="button"
              disabled={busy}
              onClick={() => run(() => logic.planTour())}
            >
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
                {tour.stops.map((stop: Any) => (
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
                {`${txt(distribution.total)} ${t('companies')} · ${percent(distribution.coverage?.coordinates)} ${t('mapped')} · ${percent(distribution.coverage?.contact)} ${t('with contact')}`}
              </p>
              <div className="pi-bars">
                {(distribution.bySector || []).slice(0, 6).map((row: Any) => (
                  <div key={row.key} className="pi-bar-row">
                    <span>{logic.sectorName(row.key)}</span>
                    <span className="pi-bar-count">{txt(row.count)}</span>
                    <i className="pi-bar" style={{ width: logic.barWidth(row.count) }} />
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {catalog ? (
            <div className="pi-intel-grid">
              {(catalog.items || []).map((item: Any) => (
                <article key={item.id} className="pi-intel-card">
                  <header>
                    <strong>{item.label}</strong>
                    <span className="pi-price">{price(item.priceCents)}</span>
                  </header>
                  <p className="pi-muted">{item.pitch}</p>
                  {item.metrics ? (
                    <p className="pi-intel-metric">{logic.metricLine(item)}</p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}

          {catalog ? (
            <section className="pi-block">
              <p className="pi-sub">{t('Bundles')}</p>
              <ul className="pi-list">
                {(catalog.bundles || []).map((bundle: Any) => (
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
                onChange={(event) => setField(logic.classifyForm, { name: event.target.value })}
                onKeyUp={(event) => {
                  if (event.key === 'Enter') run(() => logic.classifyName());
                }}
              />
              <button
                className="pi-button"
                type="button"
                disabled={busy}
                onClick={() => run(() => logic.classifyName())}
              >
                {t('Classify')}
              </button>
            </div>
            {classified ? (
              <ul className="pi-list">
                {(classified.specialists || []).slice(0, 5).map((entry: Any) => (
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
              {scenarios.map((scenario: Any) => (
                <button
                  key={scenario.id}
                  className={`pi-button${activeScenario === scenario.id ? ' is-active' : ''}`}
                  type="button"
                  aria-pressed={String(activeScenario === scenario.id)}
                  title={scenario.representation}
                  onClick={() => run(() => logic.activateScenario(scenario.id))}
                >
                  {t(scenario.label)}
                </button>
              ))}
            </div>
          </section>

          <section className="pi-block">
            <p className="pi-sub">{t('Source watch')}</p>
            <p className="pi-muted">
              {`${txt(scout?.status?.candidates ?? 0)} ${t('candidates')} · ${txt(scout?.status?.newCandidates ?? 0)} ${t('new')} · ${txt(scout?.status?.errors ?? 0)} ${t('errors')}`}
            </p>
            <button
              className="pi-mini"
              type="button"
              disabled={busy}
              onClick={() => run(() => logic.refreshScout())}
            >
              {t('Run the watch again')}
            </button>
          </section>

          <section className="pi-block">
            <p className="pi-sub">{t('Global macro agent')}</p>
            <p className="pi-muted">
              {`${txt(world?.countries ?? 0)} ${t('countries')} · ${txt(world?.withNationalData ?? 0)} ${t('with national data')} · ${txt(world?.countriesWithPortal ?? 0)} ${t('with an open portal')}`}
            </p>
            <p className="pi-muted">
              {`${txt(world?.sources ?? 0)} ${t('macro sources found')} · ${txt(world?.runs ?? 0)} ${t('cycles')} · ${world?.running ? t('running') : t('stopped')}`}
            </p>
            {world?.state?.sources?.length ? (
              <ul className="pi-list">
                {world.state.sources.slice(0, 5).map((source: Any) => (
                  <li key={source.url || source.title}>
                    <strong>{source.title}</strong>
                    <span className="pi-muted">
                      {`${txt(source.countryIso)} · ${txt(source.granularity)} · ${source.nature || 'reported'}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="pi-actions">
              <button
                className="pi-mini"
                type="button"
                disabled={busy}
                onClick={() => run(() => logic.runWorld())}
              >
                {t('Run a global cycle')}
              </button>{' '}
              <button
                className="pi-mini"
                type="button"
                disabled={busy}
                onClick={() => run(() => logic.loadWorld())}
              >
                {t('Refresh')}
              </button>
            </div>
          </section>

          {inventory ? (
            <section className="pi-block">
              <p className="pi-sub">{t('Sources')}</p>
              <p className="pi-muted">
                {`${txt(inventory.counts.total)} · ${txt(inventory.counts.actionable)} ${t('Ready')}`}
              </p>
              <div className="pi-actions">
                <button
                  className="pi-mini"
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => logic.runCensus())}
                >
                  {t('Run the watch again')}
                </button>{' '}
                <button
                  className="pi-mini"
                  type="button"
                  onClick={() => run(() => logic.activateMacro())}
                >
                  {t('Macro Data')}
                </button>
              </div>
              {(inventory.families || []).map((family: Any) => (
                <details key={family.id} className="pi-block">
                  <summary>
                    <strong>{family.label}</strong>{' '}
                    <span className="pi-muted">{txt(family.count)}</span>
                  </summary>
                  <ul className="pi-list">
                    {(inventory.entries || [])
                      .filter((row: Any) => row.family === family.id)
                      .slice(0, family.id === 'macro' ? 24 : 12)
                      .map((entry: Any) => (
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
              onChange={(event) => setField(logic.sourceForm, { kind: event.target.value })}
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
              onChange={(event) => setField(logic.sourceForm, { dimension: event.target.value })}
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
              onChange={(event) => setField(logic.sourceForm, { label: event.target.value })}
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
              onChange={(event) => setField(logic.sourceForm, { location: event.target.value })}
            />
            <textarea
              value={sourceForm.mapping}
              className="pi-field"
              rows={3}
              aria-label={t('Column mapping')}
              onChange={(event) => setField(logic.sourceForm, { mapping: event.target.value })}
            ></textarea>
            <button
              className="pi-button"
              type="button"
              disabled={busy}
              onClick={() => run(() => logic.declareSource())}
            >
              {t('Declare the source')}
            </button>
          </div>

          <ul className="pi-list">
            {sources.map((source: Any) => (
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
                  onClick={() => run(() => logic.analyze(source.id))}
                >
                  {t('Analyse')}
                </button>
                <button
                  className="pi-link"
                  type="button"
                  onClick={() => run(() => logic.removeSource(source.id))}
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
            {dimensions.map((row: Any) => (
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
