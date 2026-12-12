import { ref } from 'vue';
import { t } from '../../../i18n/index.js';
import { MAP_SCENARIOS } from '../../mapScenarios.js';
import {
  PHRASE_SANS_SERVEUR,
  PHRASE_SERVEUR_MUET,
  phraseErreur,
  serveurAbsent,
} from '../../../front/lib/releve.ts';

// The intelligence console: per-subject context (graph + feature vector),
// sectorisation, route planning, the reference comparison and the owner's own
// datasets. Every number shown here comes back from /api/intel with the basis
// it was computed on; nothing is filled in client-side.
//
// This module holds the console's state and its calls. The component keeps the
// markup and the classes, so a React component renders the same screen from the
// same logic.
//
// The camera is read from the debugging handle the application publishes, so
// this file imports no Cesium and the package boundary stays where it is.

const RADIANS = Math.PI / 180;

export const TABS = ['study', 'territory', 'tour', 'agents', 'intelligences', 'sources'];
export const DIMENSIONS = [
  'hr',
  'logistics',
  'finance',
  'product',
  'commercial',
  'mobility',
  'custom',
];
export const MAPPING_EXAMPLE =
  '{"name":"company","city":"city","metrics":{"headcount":"employees"}}';

export const TAB_LABELS = {
  study: t('Study'),
  territory: t('Territory'),
  tour: t('Route'),
  agents: t('Agents'),
  intelligences: t('Intelligences'),
  sources: t('Sources'),
};

/**
 * What the markup prints for a value: an object as the indented JSON Vue drew
 * for `{{ value }}`, null and undefined empty.
 */
export function txt(value) {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

export const percent = (value) => `${Math.round((value || 0) * 100)} %`;

export const price = (cents) =>
  cents == null || cents <= 0
    ? t('Laboratory')
    : `${Math.round(cents / 100)} € / ${t('month')}`;

export const mineUrl = () =>
  `http://${typeof location === 'undefined' ? '127.0.0.1' : location.hostname || '127.0.0.1'}:4180`;

export function createIntelPanel() {
  const active = ref('study');
  const activeScenario = ref(null);
  const error = ref(null);
  // Set once by the presence probe: a published site has no API, so the console
  // shows one sentence and sends nothing.
  const sansServeur = ref(false);
  const busy = ref(false);
  const legend = ref([]);
  const recent = ref([]);

  const studyForm = ref({ type: 'company', name: '', sector: 'food', city: 'Lyon' });
  const study = ref(null);
  const dedicatedStudy = ref(null);
  const dedicatedCounters = ref({ quantitative: 0, qualitative: 0, total: 0 });

  const territoryForm = ref({ sector: '', cellKm: 2, weight: 'population' });
  const territory = ref(null);
  const reference = ref(null);

  const tourForm = ref({ sector: '', city: '', speedKmH: 40, returnToStart: false });
  const tour = ref(null);

  const sources = ref([]);
  const dimensions = ref([]);
  const catalog = ref(null);
  const scout = ref(null);
  const inventory = ref(null);
  const world = ref(null);
  const classifyForm = ref({ name: '' });
  const classified = ref(null);
  const distribution = ref(null);
  const sourceForm = ref({
    kind: 'sqlite',
    label: '',
    dimension: 'hr',
    location: '',
    mapping: MAPPING_EXAMPLE,
  });

  const scenarios = MAP_SCENARIOS.list();

  async function call(path, options = {}) {
    if (sansServeur.value) {
      error.value = PHRASE_SANS_SERVEUR;
      return null;
    }
    busy.value = true;
    error.value = null;
    try {
      const response = await fetch(path, {
        cache: 'no-store',
        ...options,
        headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || PHRASE_SERVEUR_MUET);
      return payload;
    } catch (failure) {
      error.value = phraseErreur(failure);
      return null;
    } finally {
      busy.value = false;
    }
  }

  function subject() {
    const form = studyForm.value;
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
      study.value = payload;
      await loadRecent();
    }
  }

  async function openStudy(key) {
    const payload = await call(`/api/intel/graph/${encodeURIComponent(key)}`);
    if (payload) study.value = payload;
  }

  async function buildDedicated(kind) {
    const payload = await call('/api/intel/studies', {
      method: 'POST',
      body: JSON.stringify({ kind, subject: subject() }),
    });
    if (payload?.study) {
      dedicatedStudy.value = payload.study;
      dedicatedCounters.value = payload.counters || dedicatedCounters.value;
    }
  }

  function dedicatedMetrics(entry) {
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
    if (payload && study.value)
      study.value = { ...study.value, neighbours: payload.similar };
  }

  async function loadTerritory() {
    const grid = new URLSearchParams({ cellKm: String(territoryForm.value.cellKm || 2) });
    const compared = new URLSearchParams({ weight: territoryForm.value.weight });
    if (territoryForm.value.sector) {
      grid.set('sector', territoryForm.value.sector);
      compared.set('sector', territoryForm.value.sector);
    }
    const [cells, comparison] = await Promise.all([
      call(`/api/intel/territory?${grid}`),
      call(`/api/intel/reference?${compared}`),
    ]);
    if (cells) territory.value = cells;
    if (comparison) reference.value = comparison;
  }

  function cameraStart() {
    const position = globalThis.window?.__godsEyeView?.viewer?.camera?.positionCartographic;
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
        sector: tourForm.value.sector || null,
        city: tourForm.value.city || null,
        speedKmH: Number(tourForm.value.speedKmH) || 40,
        returnToStart: tourForm.value.returnToStart,
        maxStops: 25,
        start: cameraStart(),
      }),
    });
    if (payload) tour.value = payload;
  }

  async function loadSources() {
    const payload = await call('/api/intel/sources');
    if (payload) {
      sources.value = payload.sources || [];
      dimensions.value = payload.summary || [];
    }
  }

  async function loadIntelligences() {
    const payload = await call('/api/businesses/intelligences');
    if (payload) catalog.value = payload;
  }

  async function loadDistribution() {
    const payload = await call('/api/businesses/stats');
    if (payload) distribution.value = payload.stats;
  }

  function sectorName(id) {
    return legend.value.find((sector) => sector.id === id)?.label || id;
  }

  function barWidth(count) {
    const top = distribution.value?.bySector?.[0]?.count || 1;
    return `${Math.max(4, Math.round((count / top) * 100))}%`;
  }

  function metricLine(item) {
    if (!item.metrics) return '';
    return `F1 ${percent(item.metrics.f1)} · ${t('precision')} ${percent(item.metrics.precision)} · ${t('recall')} ${percent(item.metrics.recall)}`;
  }

  async function classifyName() {
    const name = classifyForm.value.name.trim();
    if (!name) return;
    const payload = await call('/api/businesses/classify-specialists', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    if (payload) classified.value = payload;
  }

  async function loadScout() {
    const payload = await call('/api/businesses/sources/discovery');
    if (payload) scout.value = payload;
  }

  async function refreshScout() {
    const payload = await call('/api/businesses/sources/discovery', {
      method: 'POST',
    });
    if (payload) scout.value = payload;
  }

  async function loadInventory() {
    const payload = await call('/api/businesses/sources/inventory');
    if (payload) inventory.value = payload;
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
    if (payload) world.value = payload;
  }

  async function runWorld() {
    const payload = await call('/api/macro/world/run', { method: 'POST' });
    if (payload) world.value = payload;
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
  async function activateScenario(id) {
    const manager = globalThis.window?.__godsEyeView?.dataManager;
    if (!manager?.setEnabled) return;
    if (activeScenario.value === id) {
      await MAP_SCENARIOS.deactivate(id, manager);
      activeScenario.value = null;
      return;
    }
    error.value = null;
    const report = await MAP_SCENARIOS.apply(id, manager, {
      cellKm: Number(territoryForm.value.cellKm) || 2,
      sector: territoryForm.value.sector || null,
      weight: territoryForm.value.weight,
      city: tourForm.value.city || null,
      speedKmH: Number(tourForm.value.speedKmH) || 40,
    });
    if (report.ok) {
      activeScenario.value = id;
      return;
    }
    await MAP_SCENARIOS.deactivate(id, manager);
    activeScenario.value = null;
    const unavailable = [
      ...report.missing,
      ...report.failed.map((entry) => entry.id),
      ...report.releaseFailed.map((entry) => entry.id),
    ];
    error.value = `${t('Unavailable')}: ${[...new Set(unavailable)].join(', ')}`;
  }

  async function analyze(id) {
    await call(`/api/intel/sources/${encodeURIComponent(id)}/analyze`, {
      method: 'POST',
    });
    await loadSources();
  }

  async function removeSource(id) {
    await call(`/api/intel/sources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    await loadSources();
  }

  async function declareSource() {
    const form = sourceForm.value;
    let mapping;
    try {
      mapping = JSON.parse(form.mapping);
    } catch {
      error.value = t('The mapping must be valid JSON.');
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
      sourceForm.value = { ...form, label: '', location: '' };
      await loadSources();
    }
  }

  async function loadRecent() {
    const payload = await call('/api/intel/graphs?limit=8');
    if (payload) recent.value = payload.graphs || [];
  }

  async function loadLegend() {
    if (sansServeur.value) return;
    const response = await fetch('/api/businesses/registries', { cache: 'no-store' });
    if (response.ok) {
      const payload = await response.json();
      legend.value = payload.legend || [];
    }
  }

  /**
   * One probe, one answer: a published site says one sentence once, and asks
   * nothing. An unmount aborts the chain and leaves no pending promise behind.
   */
  async function preload(signal) {
    if (await serveurAbsent(signal)) {
      sansServeur.value = true;
      return;
    }
    if (signal?.aborted) return;
    await Promise.all([
      loadLegend(),
      loadRecent(),
      loadSources(),
      loadIntelligences(),
      loadDistribution(),
      loadScout(),
      loadInventory(),
      loadWorld(),
    ]);
  }

  // A StarNet restart at mount could leave the inventory error on screen long
  // after the endpoint recovered. Reopening Sources asks again instead of
  // presenting a stale "unavailable" state.
  async function tabOpened(tab) {
    if (tab === 'sources') await loadInventory();
  }

  return {
    active,
    activeScenario,
    error,
    sansServeur,
    phraseSansServeur: PHRASE_SANS_SERVEUR,
    busy,
    legend,
    recent,
    studyForm,
    study,
    dedicatedStudy,
    dedicatedCounters,
    territoryForm,
    territory,
    reference,
    tourForm,
    tour,
    sources,
    dimensions,
    catalog,
    scout,
    inventory,
    world,
    classifyForm,
    classified,
    distribution,
    sourceForm,
    scenarios,
    preload,
    tabOpened,
    subject,
    buildStudy,
    openStudy,
    buildDedicated,
    dedicatedMetrics,
    similar,
    loadTerritory,
    planTour,
    loadSources,
    loadInventory,
    sectorName,
    barWidth,
    metricLine,
    classifyName,
    refreshScout,
    runCensus,
    loadWorld,
    runWorld,
    activateMacro,
    activateScenario,
    analyze,
    removeSource,
    declareSource,
  };
}
