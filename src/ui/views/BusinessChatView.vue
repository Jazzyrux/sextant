<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../i18n/index.js';
import {
  ensureSiteRoutes,
  routeDisabled,
  routeReason,
} from '../../tools/siteRoutes.js';
import { UiBar, UiBarAction, UiBarInput } from '../kit/index.js';
import PlatformPanel from './panels/PlatformPanel.vue';
import IntelPanel from './panels/IntelPanel.vue';

// Cesium belongs to the map modules, not to a view: the camera is reached
// through the standalone debugging handle the application publishes, and the
// ellipsoid the viewer already holds does the cartographic conversion, so this
// file imports no Cesium and the package boundary stays where it was.
const RADIANS = Math.PI / 180;

// A commercial question bar. It starts as one line across the top of the globe
// and docks to the right side as soon as a conversation begins, so the map
// stays visible while the answers, the company cards and the agent counters
// take their place beside it.
//
// Everything it shows comes from `/api/businesses/*`: the agents' book, their
// status and the chat engine's structured answer. No answer is invented here.

const open = ref(false);
const extensions = ref(false);
const intelOpen = ref(false);
const busy = ref(false);
const draft = ref('');
const messages = ref([]);
const dossiers = ref({});
const status = ref(null);
const error = ref(null);
const thread = ref(null);
const lastView = ref(null);
const collapsed = ref(false);
const registers = ref(null);
// The published document lands after the first paint: counting it makes the
// pill re-evaluate instead of freezing on a pre-document answer.
const routesTick = ref(0);
let poll = null;
let barObserver = null;
const barEl = ref(null);

const EXAMPLES = [
  'je cherche les chocolatiers de ma ville',
  'je suis une entreprise qui vend du chocolat, qui sont mes cibles ?',
  'combien d’entreprises par secteur à Lyon ?',
];

const book = computed(() => status.value?.book || null);
const agentsRunning = computed(() => Boolean(status.value?.running));
const registersLine = computed(() => {
  const coverage = registers.value?.coverage;
  if (!coverage) return t('World registers');
  return t('{count} countries · {open} readable', {
    count: coverage.directory,
    open: coverage.machineReadable,
  });
});
const swarmLine = computed(() => {
  const swarm = registers.value?.swarm;
  if (!swarm) return t('Swarm');
  return t('{lanes} lanes · {processed} done', {
    lanes: swarm.lanes,
    processed: swarm.stats?.processed ?? 0,
  });
});
const swarmRunning = computed(() => Boolean(registers.value?.swarm?.running));

const agentLine = computed(() => {
  const ready = routesTick.value > 0;
  if (ready && routeDisabled('/api/businesses/status'))
    return `${t('Agents')} · ${routeReason('/api/businesses/status') || t('non exposés ici')}`;
  if (!book.value) return t('Agents');
  return t('{count} companies · {pending} queued', {
    count: book.value.total,
    pending: book.value.pending,
  });
});

function cameraPoint() {
  const viewer = globalThis.window?.__godsEyeView?.viewer;
  const cartographic = viewer?.camera?.positionCartographic;
  if (!cartographic) return null;
  return {
    lat: cartographic.latitude / RADIANS,
    lon: cartographic.longitude / RADIANS,
  };
}

function flyTo(view) {
  const viewer = globalThis.window?.__godsEyeView?.viewer;
  const ellipsoid = viewer?.scene?.globe?.ellipsoid;
  if (!viewer || !ellipsoid || !view) return;
  viewer.camera.flyTo({
    destination: ellipsoid.cartographicToCartesian({
      longitude: view.lon * RADIANS,
      latitude: view.lat * RADIANS,
      height: view.height || 20000,
    }),
    duration: 1.6,
  });
  lastView.value = view;
}

async function loadStatus() {
  await ensureSiteRoutes();
  if (routeDisabled('/api/businesses/status')) {
    status.value = null;
    return;
  }
  try {
    const response = await fetch('/api/businesses/status', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    status.value = await response.json();
    error.value = null;
  } catch {
    status.value = null;
  }
}

async function loadRegisters() {
  await ensureSiteRoutes();
  if (routeDisabled('/api/businesses/registers')) {
    registers.value = null;
    return;
  }
  try {
    const response = await fetch('/api/businesses/registers', {
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    registers.value = await response.json();
  } catch {
    registers.value = null;
  }
}

async function toggleSwarm() {
  try {
    await fetch('/api/businesses/swarm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: swarmRunning.value ? 'stop' : 'start' }),
    });
    await loadRegisters();
  } catch (failure) {
    error.value = failure.message;
  }
}

async function toggleAgents() {
  const action = agentsRunning.value ? 'stop' : 'start';
  try {
    await fetch('/api/businesses/agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    await loadStatus();
  } catch (failure) {
    error.value = failure.message;
  }
}

async function runOnce(which) {
  try {
    await fetch('/api/businesses/agents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: which }),
    });
  } catch (failure) {
    error.value = failure.message;
  }
  await loadStatus();
}

async function ask(text) {
  const message = String(text ?? draft.value).trim();
  if (!message || busy.value) return;
  open.value = true;
  collapsed.value = false;
  draft.value = '';
  messages.value = [...messages.value, { role: 'user', text: message }];
  busy.value = true;
  error.value = null;
  await nextTick();
  scrollToEnd();
  try {
    const response = await fetch('/api/businesses/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, at: cameraPoint() }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    messages.value = [
      ...messages.value,
      { role: 'assistant', text: payload.answer || '', response: payload },
    ];
    if (payload.view) flyTo(payload.view);
  } catch (failure) {
    messages.value = [
      ...messages.value,
      {
        role: 'assistant',
        text: t('The business agents answered with an error: {message}', {
          message: failure.message,
        }),
        response: null,
      },
    ];
  } finally {
    busy.value = false;
    await nextTick();
    scrollToEnd();
    void loadStatus();
  }
}

function scrollToEnd() {
  const node = thread.value;
  if (node) node.scrollTop = node.scrollHeight;
}

function useExample(example) {
  void ask(example);
}

function close() {
  open.value = false;
  collapsed.value = false;
}

function collapse() {
  collapsed.value = !collapsed.value;
}

function money(value, currency) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const symbol = currency === 'GBP' ? '£' : currency === 'USD' ? '$' : '€';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')} M${symbol}`;
  if (value >= 1000) return `${Math.round(value / 1000)} k${symbol}`;
  return `${Math.round(value)} ${symbol}`;
}

function setDossierEntry(id, value) {
  dossiers.value = { ...dossiers.value, [id]: value };
}

/**
 * The enrichment agent stores a dossier on the row it worked on; when there is
 * none yet, the research route reads the registry, the legal notice and the
 * platform pages now. Either way every value shown is one the fiche holds.
 */
async function openDossier(company) {
  if (!company?.id) return;
  if (dossiers.value[company.id]) {
    const next = { ...dossiers.value };
    delete next[company.id];
    dossiers.value = next;
    return;
  }
  setDossierEntry(company.id, { loading: true });
  try {
    const stored = await fetch(
      `/api/businesses/company?id=${encodeURIComponent(company.id)}`,
      { cache: 'no-store' },
    );
    let payload = stored.ok ? await stored.json() : {};
    if (!payload.dossier) {
      const response = await fetch('/api/businesses/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: company.id }),
      });
      payload = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(payload.error || `HTTP ${response.status}`);
    }
    if (!payload.dossier)
      throw new Error('Le dossier n’a rien pu établir pour cette entreprise.');
    setDossierEntry(company.id, { dossier: payload.dossier });
    if (payload.company) Object.assign(company, payload.company);
  } catch (failure) {
    setDossierEntry(company.id, { error: failure.message });
  }
}

// The bar publishes its own bottom edge so the chrome under it (the globe
// actions row) can hang beneath it: with a fixed offset the actions sat on the
// bar's command sub-row as soon as the bar grew a second line.
const publishBarBottom = () => {
  const node = barEl.value;
  if (!node) return;
  document.documentElement.style.setProperty(
    '--bc-bar-bottom',
    `${Math.round(node.getBoundingClientRect().bottom)}px`,
  );
};

onMounted(() => {
  void ensureSiteRoutes().then(() => {
    routesTick.value += 1;
  });
  void loadStatus();
  void loadRegisters();
  publishBarBottom();
  if (typeof ResizeObserver === 'function' && barEl.value) {
    barObserver = new ResizeObserver(publishBarBottom);
    barObserver.observe(barEl.value);
  }
  poll = setInterval(() => {
    void loadStatus();
    void loadRegisters();
  }, 20_000);
});

onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
  barObserver?.disconnect();
  barObserver = null;
  document.documentElement.style.removeProperty('--bc-bar-bottom');
});
</script>

<template>
  <!-- A question bar: one line at the top, then a conversation docked right. -->
  <section
    id="business-chat"
    :class="{
      'business-chat': true,
      'business-chat--open': open,
      'business-chat--collapsed': collapsed,
    }"
    :aria-label="t('Business intelligence chat')"
  >
    <form ref="barEl" class="bc-bar" @submit.prevent="ask()">
      <UiBar :label="t('Business intelligence chat')">
        <span class="bc-mark" aria-hidden="true">◆</span>
        <span class="bc-wordmark" translate="no">BI</span>
        <UiBarInput
          v-model="draft"
          class="bc-input"
          :label="t('Ask about a market, a sector or your targets')"
          :placeholder="t('Ask about a market, a sector or your targets…')"
        />
        <button class="bc-send" type="submit" :disabled="busy || !draft.trim()">
          {{ busy ? '···' : '↵' }}
        </button>
        <button
          v-if="open"
          class="bc-icon"
          type="button"
          :aria-label="collapsed ? t('Expand conversation') : t('Collapse conversation')"
          @click="collapse"
        >
          {{ collapsed ? '▴' : '▾' }}
        </button>
        <button v-if="open" class="bc-icon" type="button" :aria-label="t('Close conversation')" @click="close">✕</button>
        <template #actions>
          <UiBarAction
            class="bc-agents"
            icon="◉"
            :label="agentLine"
            :live="agentsRunning"
            :hint="agentsRunning ? t('Stop both agents') : t('Start both agents')"
            @click="toggleAgents"
          >
            <span class="bc-agents-text">{{ agentLine }}</span>
          </UiBarAction>
          <UiBarAction
            class="bc-agents bc-intel"
            icon="◈"
            :label="t('Intelligence')"
            :pressed="intelOpen"
            :hint="t('Intelligence: studies, sectorisation, routes, datasets')"
            @click="intelOpen = !intelOpen; extensions = false; open = true"
          >
            <span class="bc-agents-text">{{ t('Intelligence') }}</span>
          </UiBarAction>
          <UiBarAction
            class="bc-agents bc-ext"
            icon="◇"
            :label="t('Extensions')"
            :pressed="extensions"
            :hint="t('Platform: layers, agents, connectors, skills and requests')"
            @click="extensions = !extensions; intelOpen = false; open = true"
          >
            <span class="bc-agents-text">{{ t('Extensions') }}</span>
          </UiBarAction>
        </template>
      </UiBar>
    </form>

    <div v-if="open" class="bc-panel" :hidden="collapsed">
      <PlatformPanel v-if="extensions" />
      <IntelPanel v-else-if="intelOpen" />
      <div v-else class="bc-thread ui-scroll" ref="thread" role="log" aria-live="polite">
        <template v-if="!messages.length">
          <p class="bc-intro">
            {{ t('Two question shapes: a sector and a place, or your company and who buys from it.') }}
          </p>
          <button
            v-for="example in EXAMPLES"
            :key="example"
            class="bc-example"
            type="button"
            @click="useExample(example)"
          >
            {{ example }}
          </button>
        </template>

        <article
          v-for="(message, index) in messages"
          :key="index"
          class="bc-message"
          :class="`bc-message--${message.role}`"
        >
          <p class="bc-text">{{ message.text }}</p>

          <template v-if="message.response?.companies?.length">
            <div class="bc-cards">
              <div
                v-for="company in message.response.companies"
                :key="company.id"
                class="bc-card"
                :class="{ 'bc-card--demo': company.demo }"
              >
                <header>
                  <strong>{{ company.name }}</strong>
                  <span class="bc-sector">{{ company.sectorLabel }}</span>
                </header>
                <p class="bc-meta">
                  <span v-if="company.city">{{ company.city }}</span>
                  <span v-if="company.country">{{ company.country }}</span>
                  <span v-if="company.distanceKm != null" translate="no">{{ company.distanceKm }} km</span>
                  <span v-if="company.score != null" class="bc-score">{{ company.score }}/100</span>
                </p>
                <p class="bc-facts">
                  <span v-if="company.phone">☎ {{ company.phone }}</span>
                  <span v-if="company.email">✉ {{ company.email }}</span>
                  <span v-if="company.employeesBand">👥 {{ company.employeesBand }}</span>
                  <span v-else-if="company.employees != null">{{ company.employees }} {{ t('staff') }}</span>
                  <span v-if="company.legalForm">⚖ {{ company.legalForm }}</span>
                  <span v-if="company.legalCapital">{{ t('capital') }} {{ money(company.legalCapital, company.legalCapitalCurrency) }}</span>
                  <span v-if="company.naf" translate="no">NAF {{ company.naf }}</span>
                  <span v-if="company.founded">{{ t('depuis') }} {{ company.founded }}</span>
                  <span v-if="money(company.revenue, null)">
                    {{ money(company.revenue, null) }}
                    <em>{{ company.revenueBasis === 'reported' ? t('published') : t('estimated') }}</em>
                  </span>
                </p>
                <p v-if="company.director" class="bc-facts bc-officers">⚑ {{ company.director }}</p>
                <p v-if="company.reasons?.length" class="bc-reasons">{{ company.reasons.join(' · ') }}</p>
                <footer>
                  <a v-if="company.website" :href="company.website" target="_blank" rel="noopener" translate="no">site</a>
                  <a v-if="company.linkedin" :href="company.linkedin" target="_blank" rel="noopener" translate="no">linkedin</a>
                  <a v-if="company.instagram" :href="company.instagram" target="_blank" rel="noopener" translate="no">instagram</a>
                  <a v-if="company.facebook" :href="company.facebook" target="_blank" rel="noopener" translate="no">facebook</a>
                  <button class="bc-mini" type="button" @click="openDossier(company)">
                    {{ dossiers[company.id] ? 'fermer la fiche' : 'fiche complète' }}
                  </button>
                  <span class="bc-complete">{{ company.completeness }}%</span>
                </footer>

                <div v-if="dossiers[company.id]" class="bc-dossier">
                  <p v-if="dossiers[company.id].loading" class="bc-busy">
                    {{ t('Registre, mentions légales et pages publiques…') }}
                  </p>
                  <p v-else-if="dossiers[company.id].error" class="bc-error">
                    {{ dossiers[company.id].error }}
                  </p>
                  <template v-else>
                    <div
                      v-for="d in [dossiers[company.id].dossier]"
                      :key="d.builtAt"
                      class="bc-dossier-body"
                    >
                    <p v-if="d.activity.summary" class="bc-dossier-summary">{{ d.activity.summary }}</p>
                    <!-- The ladder is the answer to "how deep is this fiche":
                         identity from a learned register, notices from the site,
                         footprint from search. Each rung says what it filled. -->
                    <div v-if="d.levels?.levels?.length" class="bc-levels">
                      <p class="bc-dossier-title">
                        {{ t('Niveaux {depth}/{total} · {agents} agents · puissance {power}', {
                          depth: d.levels.depth,
                          total: d.levels.levels.length,
                          agents: d.levels.agents,
                          power: d.levels.power,
                        }) }}
                      </p>
                      <ol>
                        <li
                          v-for="level in d.levels.levels"
                          :key="level.id"
                          :class="`is-${level.status}`"
                        >
                          <span class="bc-level-dot" aria-hidden="true"></span>
                          <span
                            class="bc-level-label"
                            :title="(level.roles || []).map((role) => role.label).join(' · ')"
                          >N{{ level.level }} · {{ level.label }}</span>
                          <span class="bc-level-state">
                            {{ level.status === 'ok' ? 'complet' : level.status === 'partial' ? `${level.found.length} champ(s)` : 'absent' }}
                          </span>
                          <em v-if="level.connector?.source" translate="no">
                            {{ level.connector.source }}
                          </em>
                          <em v-else-if="level.missing?.length" class="bc-muted">
                            {{ level.missing.slice(0, 3).join(' · ') }}
                          </em>
                        </li>
                      </ol>
                    </div>
                    <ul class="bc-dossier-list">
                      <li v-if="d.identity.legalForm">
                        <span>{{ t('Forme juridique') }}</span>
                        <strong>{{ d.identity.legalForm.label || `code ${d.identity.legalForm.code}` }}</strong>
                      </li>
                      <li v-if="d.identity.capital">
                        <span>{{ t('Capital social') }}</span>
                        <strong>{{ money(d.identity.capital.value, d.identity.capital.currency) }}</strong>
                      </li>
                      <li v-if="d.identity.registration">
                        <span>{{ t('Identifiant') }}</span>
                        <strong translate="no">
                          {{ d.identity.registration }}
                          <template v-if="d.identity.registrationKind"> · {{ d.identity.registrationKind }}</template>
                        </strong>
                      </li>
                      <li v-if="d.identity.siren">
                        <span>{{ t('Identifiant') }}</span>
                        <strong translate="no">
                          {{ d.identity.siren }}
                          <template v-if="d.identity.siret"> · {{ d.identity.siret }}</template>
                          <template v-if="d.identity.vat"> · TVA {{ d.identity.vat }}</template>
                        </strong>
                      </li>
                      <li v-if="d.identity.naf">
                        <span>{{ t('Activité (NAF)') }}</span>
                        <strong translate="no">
                          {{ d.identity.naf.code }}
                          <template v-if="d.activity.section"> · {{ d.activity.section }}</template>
                        </strong>
                      </li>
                      <li v-if="d.identity.staff">
                        <span>{{ t('Effectif') }}</span>
                        <strong>{{ d.identity.staff.label }}<template v-if="d.identity.staffYear"> ({{ d.identity.staffYear }})</template></strong>
                      </li>
                      <li v-if="d.identity.category">
                        <span>{{ t('Catégorie') }}</span>
                        <strong>{{ d.identity.category.label }}</strong>
                      </li>
                      <li v-if="d.identity.establishments">
                        <span>{{ t('Établissements') }}</span>
                        <strong>{{ d.identity.establishments.open ?? '?' }} {{ t('ouverts') }} / {{ d.identity.establishments.total ?? '?' }}</strong>
                      </li>
                      <li v-if="d.identity.founded">
                        <span>{{ t('Créée en') }}</span>
                        <strong>{{ d.identity.founded }}</strong>
                      </li>
                      <li v-if="d.identity.status">
                        <span>{{ t('État') }}</span>
                        <strong>{{ d.identity.status }}</strong>
                      </li>
                      <li v-if="d.finance.revenue">
                        <span>{{ t('Chiffre d’affaires') }}</span>
                        <strong>
                          {{ money(d.finance.revenue, d.finance.currency) }}
                          <em v-if="d.finance.year"> {{ d.finance.year }}</em>
                        </strong>
                      </li>
                      <li v-if="d.identity.address">
                        <span>{{ t('Siège') }}</span>
                        <strong>{{ d.identity.address }}</strong>
                      </li>
                    </ul>

                    <div v-if="d.people.length" class="bc-dossier-block">
                      <p class="bc-dossier-title">{{ t('Qui dirige') }}</p>
                      <ul class="bc-people">
                        <li v-for="person in d.people.slice(0, 6)" :key="`${person.name}-${person.role}`">
                          <strong>{{ person.name }}</strong>
                          <span v-if="person.role">{{ person.role }}</span>
                          <span v-if="person.birthYear" class="bc-muted">{{ t('né en') }} {{ person.birthYear }}</span>
                        </li>
                      </ul>
                    </div>

                    <div class="bc-dossier-links">
                      <a v-if="d.contact.website" :href="d.contact.website" target="_blank" rel="noopener" translate="no">site</a>
                      <a :href="d.links.googleMaps.url" target="_blank" rel="noopener">
                        <span translate="no">google maps</span><em v-if="d.links.googleMaps.kind === 'search'"> · {{ t('recherche') }}</em>
                      </a>
                      <a :href="d.links.tripadvisor.url" target="_blank" rel="noopener">
                        <span translate="no">tripadvisor</span><em v-if="d.links.tripadvisor.kind === 'search'"> · {{ t('recherche') }}</em>
                      </a>
                      <a v-if="d.contact.socials.linkedin" :href="d.contact.socials.linkedin" target="_blank" rel="noopener" translate="no">linkedin</a>
                      <a :href="d.links.linkedinPeople.url" target="_blank" rel="noopener">
                        {{ t('salariés sur linkedin') }}<em> · {{ t('recherche') }}</em>
                      </a>
                      <a v-if="d.contact.socials.youtube" :href="d.contact.socials.youtube" target="_blank" rel="noopener" translate="no">youtube</a>
                      <a v-if="d.contact.socials.instagram" :href="d.contact.socials.instagram" target="_blank" rel="noopener" translate="no">instagram</a>
                      <a v-if="d.contact.socials.facebook" :href="d.contact.socials.facebook" target="_blank" rel="noopener" translate="no">facebook</a>
                      <a v-if="d.links.registry" :href="d.links.registry.url" target="_blank" rel="noopener">{{ t('fiche officielle') }}</a>
                    </div>

                    <p v-if="d.missing.length" class="bc-missing">
                      {{ t('Manque :') }} {{ d.missing.map((entry) => entry.field).join(' · ') }}
                    </p>
                    <p v-if="d.notes.length" class="bc-muted">{{ d.notes.join(' · ') }}</p>
                    <p class="bc-dossier-score">
                      {{ t('Dossier {score}% · {sources} source(s) · {depth}/{total} niveaux renseignés', {
                        score: d.score,
                        sources: d.sources.length,
                        depth: d.levels?.depth ?? 0,
                        total: d.levels?.levels?.length ?? 0,
                      }) }}
                    </p>
                    </div>
                  </template>
                </div>
              </div>
            </div>
            <button
              v-if="message.response.view"
              class="bc-action"
              type="button"
              @click="flyTo(message.response.view)"
            >
              {{ t('Recenter the globe') }}
            </button>
          </template>
        </article>

        <p v-if="busy" class="bc-busy">{{ t('Cross-checking the book…') }}</p>
      </div>

      <div v-if="!extensions && !intelOpen" class="bc-agent-strip">
        <span>{{ t('Agent 1 · registries') }} <b>{{ status?.agents?.harvest?.cycles ?? 0 }}</b></span>
        <span>{{ t('Agent 2 · enrichment') }} <b>{{ status?.agents?.enrich?.cycles ?? 0 }}</b></span>
        <button type="button" class="bc-mini" @click="runOnce('harvest')">{{ t('Harvest now') }}</button>
        <button type="button" class="bc-mini" @click="runOnce('enrich')">{{ t('Enrich now') }}</button>
      </div>
      <div
        v-if="!extensions && !intelOpen"
        class="bc-agent-strip bc-registers"
        :title="t('Register directory and swarm control')"
      >
        <span>◉ {{ registersLine }}</span>
        <span :class="{ 'is-live': swarmRunning }">⇢ {{ swarmLine }}</span>
        <span v-if="status?.discovery">◎ {{ status.discovery.candidates }} {{ t('sources watched') }}</span>
        <button type="button" class="bc-mini" @click="toggleSwarm">
          {{ swarmRunning ? t('Stop the swarm') : t('Start the swarm') }}
        </button>
      </div>
      <p v-if="!extensions && !intelOpen && status?.searchProvider" class="bc-foot">
        {{ t('Search provider: {provider}', { provider: status.searchProvider }) }}
      </p>
      <p v-else-if="!extensions && !intelOpen" class="bc-foot">
        {{ t('No search provider configured: enrichment stays on the company’s own public pages.') }}
      </p>
    </div>

    <p v-if="error" class="bc-error">{{ error }}</p>
  </section>
</template>
