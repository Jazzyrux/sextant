<script setup>
import { onMounted, ref } from 'vue';
import { t } from '../../../i18n/index.js';

// Two levels, one console. Level 1 is the owner's platform census; level 2 is
// the signed-in account's micro workspace. The server decides which level the
// caller can see, and every micro call is scoped by account server-side.

const consoleData = ref(null);
const sectors = ref([]);
const error = ref(null);
const busy = ref(false);
const form = ref({
  name: '',
  sector: '',
  country: 'NO',
  city: '',
  query: '',
  minEmployees: '',
  requireContact: true,
  requireWebsite: false,
  intervalMinutes: 60,
  limit: 25,
});

async function call(path, options = {}) {
  busy.value = true;
  error.value = null;
  try {
    const response = await fetch(path, {
      cache: 'no-store',
      ...options,
      headers: options.body
        ? { 'Content-Type': 'application/json' }
        : undefined,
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

async function load() {
  const payload = await call('/api/businesses/agents');
  if (payload) consoleData.value = payload;
  const registry = await fetch('/api/businesses/registries', {
    cache: 'no-store',
  });
  if (registry.ok) {
    const data = await registry.json();
    sectors.value = data.legend || [];
  }
}

async function createAgent() {
  const brief = {
    sector: form.value.sector || null,
    country: form.value.country || null,
    city: form.value.city || null,
    query: form.value.query || null,
    minEmployees:
      form.value.minEmployees === '' ? null : Number(form.value.minEmployees),
    requireContact: form.value.requireContact,
    requireWebsite: form.value.requireWebsite,
    limit: Number(form.value.limit) || 25,
  };
  const payload = await call('/api/businesses/agents', {
    method: 'POST',
    body: JSON.stringify({
      name: form.value.name,
      brief,
      intervalMinutes: Number(form.value.intervalMinutes) || 60,
    }),
  });
  if (payload) {
    consoleData.value = payload;
    form.value = {
      ...form.value,
      name: '',
      city: '',
      query: '',
    };
  }
}

async function runAgent(id) {
  const payload = await call(`/api/businesses/agents/${encodeURIComponent(id)}/run`, {
    method: 'POST',
  });
  if (payload) consoleData.value = payload;
}

async function toggleAgent(agent) {
  const action = agent.status === 'paused' ? 'resume' : 'pause';
  const payload = await call(
    `/api/businesses/agents/${encodeURIComponent(agent.id)}/${action}`,
    { method: 'POST' },
  );
  if (payload) consoleData.value = payload;
}

async function removeAgent(id) {
  const payload = await call(`/api/businesses/agents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (payload) consoleData.value = payload;
}

async function setFindingStatus(finding, status) {
  const payload = await call(`/api/businesses/agents/findings/${finding.id}`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
  if (payload) consoleData.value = payload;
}

async function armyAction(action) {
  const payload = await call('/api/businesses/army', {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
  if (payload?.army) {
    consoleData.value = {
      ...consoleData.value,
      platform: { ...consoleData.value.platform, army: payload.army },
    };
  }
}

async function platformAction(action) {
  const payload = await call('/api/businesses/platform', {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
  if (payload?.platform) {
    consoleData.value = { ...consoleData.value, platform: payload.platform };
  }
}

async function visualAction() {
  const payload = await call('/api/businesses/sources/visual/run', {
    method: 'POST',
    body: JSON.stringify({ limit: 3 }),
  });
  if (payload?.visual) {
    consoleData.value = {
      ...consoleData.value,
      platform: { ...consoleData.value.platform, visual: payload.visual },
    };
  }
}

const statuses = ['new', 'contacted', 'qualified', 'won', 'dismissed'];

onMounted(() => {
  void load();
});
</script>

<template>
  <div class="pi-agent-console bib-contrat">
    <p v-if="error" class="pi-error">{{ error }}</p>

    <section v-if="consoleData?.platform" class="pi-block">
      <p class="pi-sub">{{ t('Level 1 · platform') }}</p>
      <ul class="pi-metrics">
        <li>
          <span>{{ t('Census') }}</span>
          <strong>{{ consoleData.platform.book?.total ?? 0 }}</strong>
        </li>
        <li>
          <span>{{ t('Harvest now') }}</span>
          <strong>{{ consoleData.platform.agents?.harvest?.cycles ?? 0 }}</strong>
        </li>
        <li>
          <span>{{ t('Agent 2 · enrichment') }}</span>
          <strong>{{ consoleData.platform.agents?.enrich?.cycles ?? 0 }}</strong>
        </li>
        <li>
          <span>{{ t('Source watch') }}</span>
          <strong>
            {{ consoleData.platform.sourceWatch?.candidates ?? 0 }} ·
            {{ consoleData.platform.visual?.queued ?? 0 }}/{{ consoleData.platform.visual?.total ?? 0 }}
          </strong>
        </li>
        <li>
          <span>{{ t('Sources') }}</span>
          <strong>
            {{ consoleData.platform.sources?.counts?.total ?? 0 }} ·
            {{ consoleData.platform.sources?.counts?.actionable ?? 0 }} {{ t('Ready') }}
          </strong>
        </li>
      </ul>
      <div class="pi-actions">
        <button class="pi-mini" type="button" :disabled="busy" @click="platformAction('start')">
          {{ t('Start both agents') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="platformAction('harvest')">
          {{ t('Harvest now') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="platformAction('enrich')">
          {{ t('Agent 2 · enrichment') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="platformAction('scout')">
          {{ t('Source watch') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="visualAction">
          {{ t('Run the watch again') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="platformAction('stop')">
          {{ t('Stop both agents') }}
        </button>
      </div>
    </section>

    <section v-if="consoleData?.platform?.army" class="pi-block">
      <p class="pi-sub">
        {{ t('Country army') }}
        <span class="pi-chip">{{ consoleData.platform.army.running ? '24/7' : 'off' }}</span>
      </p>
      <ul class="pi-metrics">
        <li>
          <span>{{ t('Units') }}</span>
          <strong>
            {{ consoleData.platform.army.units ?? 0 }} ·
            {{ consoleData.platform.army.visited ?? 0 }} {{ t('Visited') }}
          </strong>
        </li>
        <li>
          <span>{{ t('Census') }}</span>
          <strong>{{ consoleData.platform.army.withBook ?? 0 }}</strong>
        </li>
        <li>
          <span>{{ t('Quantitative') }}</span>
          <strong>{{ consoleData.platform.army.withQuantitative ?? 0 }}</strong>
        </li>
        <li>
          <span>{{ t('Qualitative') }}</span>
          <strong>{{ consoleData.platform.army.withQualitative ?? 0 }}</strong>
        </li>
        <li>
          <span>{{ t('Sources') }}</span>
          <strong>{{ consoleData.platform.army.withSourceRole ?? 0 }}</strong>
        </li>
      </ul>
      <p class="pi-muted">
        {{ consoleData.platform.army.runs ?? 0 }} {{ t('Army cycle') }} ·
        {{ consoleData.platform.army.lastRunAt || '—' }}
      </p>
      <div class="pi-actions">
        <button class="pi-mini" type="button" :disabled="busy" @click="armyAction('start')">
          {{ t('Start both agents') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="armyAction('cycle')">
          {{ t('Run an army cycle') }}
        </button>
        <button class="pi-mini" type="button" :disabled="busy" @click="armyAction('stop')">
          {{ t('Stop both agents') }}
        </button>
      </div>
      <ul class="pi-list">
        <li
          v-for="unit in (consoleData.platform.army.topUnits || []).slice(0, 8)"
          :key="unit.country"
        >
          <strong>{{ unit.country }} · {{ unit.name }}</strong>
          <span class="pi-muted">
            {{ t('Census') }} {{ unit.book ?? 0 }} ·
            {{ t('Quantitative') }} {{ unit.quantitative ?? 0 }} ·
            {{ t('Qualitative') }} {{ unit.qualitative ?? 0 }}
          </span>
        </li>
      </ul>
    </section>

    <section class="pi-block">
      <p class="pi-sub">{{ t('Level 2 · my micro agents') }}</p>
      <p class="pi-muted">
        {{ consoleData?.account || '—' }} · {{ consoleData?.plan || '—' }} ·
        {{ consoleData?.agents?.length ?? 0 }}/{{ consoleData?.limits?.agents ?? '∞' }}
      </p>

      <div class="pi-form">
        <input
          v-model="form.name"
          class="pi-field"
          :placeholder="t('Agent name')"
          :aria-label="t('Agent name')"
        />
        <select v-model="form.sector" class="pi-select" :aria-label="t('Sector')">
          <option value="">{{ t('All sectors') }}</option>
          <option v-for="sector in sectors" :key="sector.id" :value="sector.id">
            {{ sector.label }}
          </option>
        </select>
        <input
          v-model="form.city"
          class="pi-field"
          :placeholder="t('City')"
          :aria-label="t('City')"
        />
        <input
          v-model="form.country"
          class="pi-field"
          maxlength="2"
          :placeholder="t('Country')"
          :aria-label="t('Country')"
        />
        <input
          v-model="form.query"
          class="pi-field"
          :placeholder="t('Keyword')"
          :aria-label="t('Keyword')"
        />
        <input
          v-model="form.minEmployees"
          class="pi-field"
          type="number"
          min="0"
          :placeholder="t('Min employees')"
          :aria-label="t('Min employees')"
        />
        <label class="pi-check">
          <input v-model="form.requireContact" type="checkbox" />
          {{ t('Public contact') }}
        </label>
        <label class="pi-check">
          <input v-model="form.requireWebsite" type="checkbox" />
          {{ t('Website') }}
        </label>
        <input
          v-model.number="form.intervalMinutes"
          class="pi-field"
          type="number"
          min="15"
          max="1440"
          :aria-label="t('Every (minutes)')"
        />
        <input
          v-model.number="form.limit"
          class="pi-field"
          type="number"
          min="1"
          max="100"
          :aria-label="t('Max findings')"
        />
        <button class="pi-button" type="button" :disabled="busy" @click="createAgent">
          {{ t('Create') }}
        </button>
      </div>

      <ul class="pi-list">
        <li v-for="agent in consoleData?.agents || []" :key="agent.id">
          <strong>{{ agent.name }}</strong>
          <span class="pi-chip">{{ agent.status }}</span>
          <span class="pi-muted">
            {{ [agent.brief.sector, agent.brief.city, agent.brief.country].filter(Boolean).join(' · ') }}
          </span>
          <span class="pi-muted">{{ agent.intervalMinutes }} {{ t('Minutes') }}</span>
          <button class="pi-mini" type="button" :disabled="busy" @click="runAgent(agent.id)">
            {{ t('Run') }}
          </button>
          <button class="pi-link" type="button" :disabled="busy" @click="toggleAgent(agent)">
            {{ agent.status === 'paused' ? t('Resume') : t('Pause') }}
          </button>
          <button class="pi-link" type="button" :disabled="busy" @click="removeAgent(agent.id)">
            {{ t('Delete') }}
          </button>
        </li>
        <li v-if="!(consoleData?.agents || []).length" class="pi-muted">
          {{ t('No agents yet.') }}
        </li>
      </ul>
    </section>

    <section class="pi-block">
      <p class="pi-sub">{{ t('Findings') }}</p>
      <article v-for="finding in consoleData?.findings || []" :key="finding.id" class="pi-intel-card">
        <header>
          <strong>{{ finding.name }}</strong>
          <span class="pi-score">{{ finding.score }}</span>
        </header>
        <p class="pi-muted">{{ finding.reason }}</p>
        <p class="pi-muted">
          {{ [finding.sector, finding.city, finding.country].filter(Boolean).join(' · ') }}
        </p>
        <select
          class="pi-select"
          :value="finding.status"
          @change="setFindingStatus(finding, $event.target.value)"
        >
          <option v-for="status in statuses" :key="status" :value="status">{{ status }}</option>
        </select>
      </article>
      <p v-if="!(consoleData?.findings || []).length" class="pi-muted">
        {{ t('No findings yet.') }}
      </p>
    </section>
  </div>
</template>

<style scoped>
/* Le registre d'agents se lit dans la largeur de son panneau : une racine
 * bornée, des blocs qui rétrécissent, aucune largeur de contenu imposée. */
.pi-agent-console {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
  overflow-x: clip;
}
.pi-agent-console > * {
  min-inline-size: 0;
  max-inline-size: 100%;
}
</style>
