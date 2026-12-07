<script setup>
import { onMounted, ref, watch } from 'vue';
import { t } from '../../../i18n/index.js';
import { MAP_SCENARIOS } from '../../mapScenarios.js';


// The intelligence console: per-subject context (graph + feature vector),
// sectorisation, route planning, the reference comparison and the owner's own
// datasets. Every number shown here comes back from /api/intel with the basis
// it was computed on; nothing is filled in client-side.
//
// The camera is read from the debugging handle the application publishes, so
// this file imports no Cesium and the package boundary stays where it is.

const RADIANS = Math.PI / 180;
const mineUrl = `http://${location.hostname || '127.0.0.1'}:4180`;
const tabs = ['study', 'territory', 'tour', 'agents', 'intelligences', 'sources'];
const TAB_LABELS = {
  study: t('Study'),
  territory: t('Territory'),
  tour: t('Route'),
  agents: t('Agents'),
  intelligences: t('Intelligences'),
  sources: t('Sources'),
};
const active = ref('study');
const scenarios = MAP_SCENARIOS.list();
const activeScenario = ref(null);
const error = ref(null);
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
  mapping: '{"name":"company","city":"city","metrics":{"headcount":"employees"}}',
});

async function call(path, options = {}) {
  busy.value = true;
  error.value = null;
  try {
    const response = await fetch(path, {
      cache: 'no-store',
      ...options,
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    return payload;
  } catch (failure) {
    error.value = failure.message;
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

function dedicatedMetrics(study) {
  if (!study) return {};
  if (study.kind === 'quantitative')
    return {
      companies: study.scope?.companies ?? 0,
      employees: study.summary?.employees?.total ?? null,
      revenue: study.summary?.revenue?.total ?? null,
      described: study.coverage?.description?.count ?? null,
    };
  return {
    profiles: study.profiles?.length ?? 0,
    terms: study.terms?.length ?? 0,
    described: study.coverage?.description?.count ?? null,
    products: study.coverage?.products?.count ?? null,
  };
}

async function similar() {
  const payload = await call('/api/intel/similar', {
    method: 'POST',
    body: JSON.stringify({ subject: subject(), limit: 8 }),
  });
  if (payload && study.value) study.value = { ...study.value, neighbours: payload.similar };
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

const percent = (value) => `${Math.round((value || 0) * 100)} %`;
const price = (cents) =>
  cents == null || cents <= 0 ? t('Laboratory') : `${Math.round(cents / 100)} € / ${t('month')}`;

async function analyze(id) {
  await call(`/api/intel/sources/${encodeURIComponent(id)}/analyze`, { method: 'POST' });
  await loadSources();
}

async function removeSource(id) {
  await call(`/api/intel/sources/${encodeURIComponent(id)}`, { method: 'DELETE' });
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
  const response = await fetch('/api/businesses/registries', { cache: 'no-store' });
  if (response.ok) {
    const payload = await response.json();
    legend.value = payload.legend || [];
  }
}

// A StarNet restart at mount could leave the inventory error on screen long
// after the endpoint recovered. Reopening Sources asks again instead of
// presenting a stale "unavailable" state.
watch(active, (tab, previous) => {
  if (tab === 'sources' && previous !== 'sources') void loadInventory();
});

onMounted(() => {
  void loadLegend();
  void loadRecent();
  void loadSources();
  void loadIntelligences();
  void loadDistribution();
  void loadScout();
  void loadInventory();
  void loadWorld();
});
</script>

<template>
  <div class="pi-root ui-scroll bib-contrat">
    <div class="pi-tabs" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab"
        class="pi-tab"
        type="button"
        role="tab"
        :aria-selected="String(active === tab)"
        :class="{ 'is-active': active === tab }"
        @click="active = tab"
      >
        {{ TAB_LABELS[tab] }}
      </button>
    </div>

    <p v-if="error" class="pi-error">{{ error }}</p>

    <template v-if="active === 'study'">
      <div class="pi-form">
        <select v-model="studyForm.type" class="pi-select" :aria-label="t('Subject type')">
          <option value="company">{{ t('Company') }}</option>
          <option value="sector">{{ t('Sector') }}</option>
          <option value="city">{{ t('City') }}</option>
          <option value="custom">{{ t('Entity under study') }}</option>
        </select>
        <input
          v-if="studyForm.type === 'company' || studyForm.type === 'custom'"
          v-model="studyForm.name"
          class="pi-field"
          :placeholder="t('Name')"
          :aria-label="t('Name')"
        />
        <select
          v-if="studyForm.type === 'sector' || studyForm.type === 'custom'"
          v-model="studyForm.sector"
          class="pi-select"
          :aria-label="t('Sector')"
        >
          <option v-for="sector in legend" :key="sector.id" :value="sector.id">
            {{ sector.label }}
          </option>
        </select>
        <input
          v-if="studyForm.type === 'city' || studyForm.type === 'custom'"
          v-model="studyForm.city"
          class="pi-field"
          :placeholder="t('City')"
          :aria-label="t('City')"
        />
        <button class="pi-button" type="button" :disabled="busy" @click="buildStudy">
          {{ t('Build the context') }}
        </button>
      </div>

      <section v-if="study" class="pi-block">
        <p class="pi-title">
          {{ study.subject.key || study.subject.name || study.subject.city || study.subject.sector }}
          <span class="pi-rev">r{{ study.revision }}</span>
        </p>
        <ul class="pi-metrics">
          <li v-for="(value, key) in study.graph.metrics" :key="key">
            <span>{{ key }}</span><strong>{{ value ?? '—' }}</strong>
          </li>
        </ul>

        <p class="pi-sub">{{ t('Nearest entities') }}</p>
        <ul class="pi-list">
          <li v-for="peer in study.graph.neighbours || study.graph.similar || []" :key="peer.id">
            <strong>{{ peer.name }}</strong>
            <span class="pi-muted">{{ peer.city || '' }}</span>
            <span class="pi-score">{{ Math.round((peer.score || 0) * 100) }}</span>
          </li>
          <li v-if="!(study.graph.neighbours || study.graph.similar || []).length" class="pi-muted">
            {{ t('No comparable entity yet.') }}
          </li>
        </ul>

        <p class="pi-sub">{{ t('ML context') }}</p>
        <ul class="pi-chips">
          <li
            v-for="(value, key) in study.graph.ml.features"
            :key="key"
            class="pi-chip"
          >
            {{ key }}: {{ typeof value === 'number' ? value : value }}
          </li>
        </ul>

        <p class="pi-sub">{{ t('Missing dimensions') }}</p>
        <ul class="pi-chips">
          <li
            v-for="dimension in study.graph.missing || []"
            :key="dimension"
            class="pi-chip pi-chip--missing"
          >
            {{ dimension }}
          </li>
          <li v-if="!(study.graph.missing || []).length" class="pi-muted">
            {{ t('Every declared dimension has data.') }}
          </li>
        </ul>

        <div class="pi-actions">
          <button class="pi-mini" type="button" :disabled="busy" @click="similar">
            {{ t('Find neighbours') }}
          </button>
        </div>
      </section>

      <p class="pi-sub">{{ t('Study') }} · {{ t('Quantitative') }} / {{ t('Qualitative') }}</p>
      <div class="pi-actions">
        <button
          class="pi-mini"
          type="button"
          :disabled="busy"
          @click="buildDedicated('quantitative')"
        >
          {{ t('Quantitative') }}
        </button>
        <button
          class="pi-mini"
          type="button"
          :disabled="busy"
          @click="buildDedicated('qualitative')"
        >
          {{ t('Qualitative') }}
        </button>
      </div>

      <section v-if="dedicatedStudy" class="pi-block">
        <p class="pi-title">
          {{ dedicatedStudy.title }}
          <span class="pi-rev">r{{ dedicatedStudy.revision }}</span>
        </p>
        <ul class="pi-metrics">
          <li v-for="(value, key) in dedicatedMetrics(dedicatedStudy)" :key="key">
            <span>{{ key }}</span><strong>{{ value ?? '—' }}</strong>
          </li>
        </ul>
        <p class="pi-sub">
          {{ t('Study') }} · {{ t('Quantitative') }} {{ dedicatedCounters.quantitative }} ·
          {{ t('Qualitative') }} {{ dedicatedCounters.qualitative }}
        </p>
      </section>

      <p class="pi-sub">{{ t('Recent studies') }}</p>
      <ul class="pi-list">
        <li v-for="entry in recent" :key="entry.subjectKey">
          <button class="pi-link" type="button" @click="openStudy(entry.subjectKey)">
            {{ entry.subjectKey }}
          </button>
          <span class="pi-muted">r{{ entry.revision }}</span>
        </li>
        <li v-if="!recent.length" class="pi-muted">{{ t('No study yet.') }}</li>
      </ul>
    </template>

    <template v-else-if="active === 'territory'">
      <div class="pi-form">
        <select v-model="territoryForm.sector" class="pi-select" :aria-label="t('Sector')">
          <option value="">{{ t('All sectors') }}</option>
          <option v-for="sector in legend" :key="sector.id" :value="sector.id">
            {{ sector.label }}
          </option>
        </select>
        <select v-model="territoryForm.weight" class="pi-select" :aria-label="t('Reference weight')">
          <option value="population">{{ t('Population') }}</option>
          <option value="gdp">{{ t('GDP per capita') }}</option>
        </select>
        <input
          v-model.number="territoryForm.cellKm"
          class="pi-field"
          type="number"
          min="0.5"
          max="100"
          step="0.5"
          :aria-label="t('Cell size in km')"
        />
        <button class="pi-button" type="button" :disabled="busy" @click="loadTerritory">
          {{ t('Sectorise') }}
        </button>
      </div>

      <section v-if="territory" class="pi-block">
        <p class="pi-title">
          {{ t('Concentration') }} : {{ territory.concentration }}
          <span class="pi-rev" translate="no">HHI {{ territory.hhi }}</span>
        </p>
        <p class="pi-muted">
          {{ territory.cells.length }} {{ t('cells') }} ·
          {{ territory.located }}/{{ territory.total }} {{ t('located') }}
        </p>
        <ul class="pi-list">
          <li v-for="cell in territory.topCells.slice(0, 8)" :key="cell.key">
            <strong>{{ cell.count }}</strong>
            <span class="pi-muted">{{ cell.lat }}, {{ cell.lon }}</span>
            <span class="pi-score">{{ percent(cell.share) }}</span>
          </li>
        </ul>
        <p class="pi-sub">{{ t('Reference cities with no record') }}</p>
        <ul class="pi-chips">
          <li
            v-for="city in territory.gaps.emptyCities.slice(0, 12)"
            :key="city"
            class="pi-chip pi-chip--missing"
          >
            {{ city }}
          </li>
          <li v-if="!territory.gaps.emptyCities.length" class="pi-muted">
            {{ t('Every reference city has a record.') }}
          </li>
        </ul>
      </section>

      <section v-if="reference" class="pi-block">
        <p class="pi-title">{{ t('Observed vs theoretical') }}</p>
        <p class="pi-muted">{{ reference.label }}</p>
        <ul class="pi-list">
          <li v-for="row in reference.rows.slice(0, 10)" :key="row.name">
            <strong>{{ row.name }}</strong>
            <span class="pi-muted">
              {{ row.observed }} · {{ Math.round((row.observedShare || 0) * 100) }} % /
              {{ Math.round((row.theoreticalShare || 0) * 100) }} %
            </span>
            <span class="pi-score" translate="no">{{ row.points > 0 ? '+' : '' }}{{ row.points }} pts</span>
          </li>
        </ul>
      </section>
    </template>

    <template v-else-if="active === 'tour'">
      <div class="pi-form">
        <select v-model="tourForm.sector" class="pi-select" :aria-label="t('Sector')">
          <option value="">{{ t('All sectors') }}</option>
          <option v-for="sector in legend" :key="sector.id" :value="sector.id">
            {{ sector.label }}
          </option>
        </select>
        <input
          v-model="tourForm.city"
          class="pi-field"
          :placeholder="t('City (optional)')"
          :aria-label="t('City (optional)')"
        />
        <input
          v-model.number="tourForm.speedKmH"
          class="pi-field"
          type="number"
          min="5"
          max="130"
          :aria-label="t('Average speed in km/h')"
        />
        <label class="pi-check">
          <input v-model="tourForm.returnToStart" type="checkbox" />
          {{ t('Return to start') }}
        </label>
        <button class="pi-button" type="button" :disabled="busy" @click="planTour">
          {{ t('Plan the route') }}
        </button>
      </div>

      <section v-if="tour" class="pi-block">
        <p class="pi-title" translate="no">
          {{ tour.km }} km · {{ tour.minutes }} min
          <span class="pi-rev">{{ tour.stops.length }} {{ t('stops') }}</span>
        </p>
        <ol class="pi-stops">
          <li v-for="stop in tour.stops" :key="stop.order">
            {{ stop.name }} <span class="pi-muted">{{ stop.city || '' }}</span>
          </li>
        </ol>
        <p class="pi-muted">{{ tour.note }}</p>
      </section>
    </template>

    <template v-else-if="active === 'agents'">
      <p class="pi-muted">
        {{ t('Les agents et leur console vivent désormais dans') }}
        <a :href="mineUrl" target="_blank" rel="noopener" translate="no">STARNET</a>.
        {{ t('Le globe ne garde que les couches qu’ils produisent.') }}
      </p>
    </template>

    <template v-else-if="active === 'intelligences'">
      <p class="pi-muted">
        {{ t('Ten detectors trained on the Norwegian register. Only those above the quality threshold are sold; the rest stay in the lab.') }}
      </p>

      <section v-if="distribution" class="pi-block">
        <p class="pi-sub">{{ t('Macro · book distribution') }}</p>
        <p class="pi-muted">
          {{ distribution.total }} {{ t('companies') }} ·
          {{ percent(distribution.coverage?.coordinates) }} {{ t('mapped') }} ·
          {{ percent(distribution.coverage?.contact) }} {{ t('with contact') }}
        </p>
        <div class="pi-bars">
          <div v-for="row in distribution.bySector.slice(0, 6)" :key="row.key" class="pi-bar-row">
            <span>{{ sectorName(row.key) }}</span>
            <span class="pi-bar-count">{{ row.count }}</span>
            <i class="pi-bar" :style="{ width: barWidth(row.count) }"></i>
          </div>
        </div>
      </section>

      <div v-if="catalog" class="pi-intel-grid">
        <article v-for="item in catalog.items" :key="item.id" class="pi-intel-card">
          <header>
            <strong>{{ item.label }}</strong>
            <span class="pi-price">{{ price(item.priceCents) }}</span>
          </header>
          <p class="pi-muted">{{ item.pitch }}</p>
          <p v-if="item.metrics" class="pi-intel-metric">
            {{ metricLine(item) }}
          </p>
        </article>
      </div>

      <section v-if="catalog" class="pi-block">
        <p class="pi-sub">{{ t('Bundles') }}</p>
        <ul class="pi-list">
          <li v-for="bundle in catalog.bundles" :key="bundle.id">
            <strong>{{ bundle.label }}</strong>
            <span class="pi-muted">{{ bundle.items.join(' · ') }}</span>
            <span class="pi-price">{{ price(bundle.priceCents) }}</span>
          </li>
        </ul>
        <p class="pi-scout-note">{{ catalog.note }}</p>
      </section>

      <section class="pi-block">
        <p class="pi-sub">{{ t('Test a name') }}</p>
        <div class="pi-form">
          <input
            v-model="classifyForm.name"
            class="pi-field"
            :placeholder="t('Company name')"
            :aria-label="t('Company name')"
            @keyup.enter="classifyName"
          />
          <button class="pi-button" type="button" :disabled="busy" @click="classifyName">
            {{ t('Classify') }}
          </button>
        </div>
        <ul v-if="classified" class="pi-list">
          <li v-for="entry in classified.specialists.slice(0, 5)" :key="entry.id">
            <strong>{{ entry.label }}</strong>
            <span class="pi-score">{{ percent(entry.probability) }}</span>
            <span class="pi-chip" :class="{ 'pi-chip--missing': entry.status === 'lab' }">{{ entry.status }}</span>
          </li>
        </ul>
      </section>

      <section class="pi-block">
        <p class="pi-sub">{{ t('Map scenarios') }}</p>
        <div class="pi-scenarios">
          <button
            v-for="scenario in scenarios"
            :key="scenario.id"
            class="pi-button"
            :class="{ 'is-active': activeScenario === scenario.id }"
            type="button"
            :aria-pressed="String(activeScenario === scenario.id)"
            :title="scenario.representation"
            @click="activateScenario(scenario.id)"
          >
            {{ t(scenario.label) }}
          </button>
        </div>
      </section>

      <section class="pi-block">
        <p class="pi-sub">{{ t('Source watch') }}</p>
        <p class="pi-muted">
          {{ scout?.status?.candidates ?? 0 }} {{ t('candidates') }} ·
          {{ scout?.status?.newCandidates ?? 0 }} {{ t('new') }} ·
          {{ scout?.status?.errors ?? 0 }} {{ t('errors') }}
        </p>
        <button class="pi-mini" type="button" :disabled="busy" @click="refreshScout">
          {{ t('Run the watch again') }}
        </button>
      </section>

      <section class="pi-block">
        <p class="pi-sub">{{ t('Global macro agent') }}</p>
        <p class="pi-muted">
          {{ world?.countries ?? 0 }} {{ t('countries') }} ·
          {{ world?.withNationalData ?? 0 }} {{ t('with national data') }} ·
          {{ world?.countriesWithPortal ?? 0 }} {{ t('with an open portal') }}
        </p>
        <p class="pi-muted">
          {{ world?.sources ?? 0 }} {{ t('macro sources found') }} ·
          {{ world?.runs ?? 0 }} {{ t('cycles') }} ·
          {{ world?.running ? t('running') : t('stopped') }}
        </p>
        <ul v-if="world?.state?.sources?.length" class="pi-list">
          <li v-for="source in world.state.sources.slice(0, 5)" :key="source.url || source.title">
            <strong>{{ source.title }}</strong>
            <span class="pi-muted">
              {{ source.countryIso }} · {{ source.granularity }} · {{ source.nature || 'reported' }}
            </span>
          </li>
        </ul>
        <div class="pi-actions">
          <button class="pi-mini" type="button" :disabled="busy" @click="runWorld">
            {{ t('Run a global cycle') }}
          </button>
          <button class="pi-mini" type="button" :disabled="busy" @click="loadWorld">
            {{ t('Refresh') }}
          </button>
        </div>
      </section>

      <section v-if="inventory" class="pi-block">
        <p class="pi-sub">{{ t('Sources') }}</p>
        <p class="pi-muted">
          {{ inventory.counts.total }} · {{ inventory.counts.actionable }} {{ t('Ready') }}
        </p>
        <div class="pi-actions">
          <button class="pi-mini" type="button" :disabled="busy" @click="runCensus">
            {{ t('Run the watch again') }}
          </button>
          <button class="pi-mini" type="button" @click="activateMacro">
            {{ t('Macro Data') }}
          </button>
        </div>
        <details v-for="family in inventory.families" :key="family.id" class="pi-block">
          <summary>
            <strong>{{ family.label }}</strong>
            <span class="pi-muted">{{ family.count }}</span>
          </summary>
          <ul class="pi-list">
            <li
              v-for="entry in inventory.entries
                .filter((row) => row.family === family.id)
                .slice(0, family.id === 'macro' ? 24 : 12)"
              :key="entry.id"
            >
              <strong>{{ entry.label }}</strong>
              <span class="pi-chip">{{ entry.status }}</span>
              <span class="pi-muted">{{ entry.provider }}</span>
              <code>{{ entry.sourceFile }}</code>
            </li>
          </ul>
        </details>
      </section>
    </template>

    <template v-else>
      <div class="pi-form">
        <select v-model="sourceForm.kind" class="pi-select" :aria-label="t('Source type')">
          <option value="sqlite" translate="no">SQLite</option>
          <option value="http" translate="no">HTTP JSON</option>
        </select>
        <select v-model="sourceForm.dimension" class="pi-select" :aria-label="t('Dimension')">
          <option v-for="dimension in ['hr', 'logistics', 'finance', 'product', 'commercial', 'mobility', 'custom']" :key="dimension" :value="dimension">
            {{ dimension }}
          </option>
        </select>
        <input
          v-model="sourceForm.label"
          class="pi-field"
          :placeholder="t('Source label')"
          :aria-label="t('Source label')"
        />
        <input
          v-model="sourceForm.location"
          class="pi-field"
          :placeholder="sourceForm.kind === 'sqlite' ? t('Path to the SQLite file') : t('https URL returning JSON')"
          :aria-label="t('Location')"
        />
        <textarea
          v-model="sourceForm.mapping"
          class="pi-field"
          rows="3"
          :aria-label="t('Column mapping')"
        ></textarea>
        <button class="pi-button" type="button" :disabled="busy" @click="declareSource">
          {{ t('Declare the source') }}
        </button>
      </div>

      <ul class="pi-list">
        <li v-for="source in sources" :key="source.id">
          <strong>{{ source.label }}</strong>
          <span class="pi-chip">{{ source.dimension }}</span>
          <span class="pi-muted">{{ source.rows }} {{ t('metrics') }}</span>
          <span class="pi-dot" :class="source.lastRunOk ? 'is-up' : source.lastRunOk === false ? 'is-down' : ''"></span>
          <button class="pi-mini" type="button" :disabled="busy" @click="analyze(source.id)">
            {{ t('Analyse') }}
          </button>
          <button class="pi-link" type="button" @click="removeSource(source.id)">✕</button>
          <p v-if="source.lastError" class="pi-error">{{ source.lastError }}</p>
        </li>
        <li v-if="!sources.length" class="pi-muted">{{ t('No source declared yet.') }}</li>
      </ul>

      <p class="pi-sub">{{ t('Attached dimensions') }}</p>
      <ul class="pi-list">
        <li v-for="row in dimensions" :key="row.source_id">
          <strong>{{ row.dimension }}</strong>
          <span class="pi-muted">{{ row.entities }} {{ t('entities') }} · {{ row.metrics }} {{ t('metrics') }}</span>
        </li>
        <li v-if="!dimensions.length" class="pi-muted">
          {{ t('Attach a source to fill these dimensions.') }}
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
/* Les onglets du renseignement se replient : trois onglets ne doivent pas
 * sortir d'une colonne de 300px. */
.pi-root {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
}
.pi-tabs {
  flex-wrap: wrap;
  min-inline-size: 0;
}
.pi-tab {
  flex: 1 1 auto;
  min-inline-size: 0;
}
</style>
