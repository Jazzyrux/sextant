<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../../i18n/index.js';

// The platform's console: what the deployment can do (layers, agents,
// connectors, skills, use cases), whether each connector answers right now, and
// the queue of "demandes d'ajouts" that decides what comes next.
//
// Nothing here is hard-coded: the lists and the request kinds come from
// /api/platform/catalog and /api/platform/requests, so a drop-in plugin appears
// in this panel without a frontend change.

const catalog = ref(null);
const connectors = ref([]);
const requests = ref([]);
const requestMeta = ref({ kinds: [], statuses: [] });
const ai = ref(null);
const error = ref(null);
const busy = ref(false);
const form = ref({ kind: 'connector', title: '', detail: '', requester: '' });
const showForm = ref(false);
let poll = null;

const groups = computed(() => {
  const entries = catalog.value?.entries || [];
  return ['layer', 'agent', 'connector', 'skill', 'use-case'].map((kind) => ({
    kind,
    label: catalog.value?.kinds?.find((entry) => entry.id === kind)?.label || kind,
    entries: entries.filter((entry) => entry.kind === kind),
  }));
});

const healthOf = (id) =>
  connectors.value.find((entry) => entry.id === id)?.health || null;

async function load() {
  try {
    const [catalogResponse, requestResponse, aiResponse] = await Promise.all([
      fetch('/api/platform/catalog', { cache: 'no-store' }),
      fetch('/api/platform/requests?limit=30', { cache: 'no-store' }),
      fetch('/api/ai/status', { cache: 'no-store' }),
    ]);
    if (catalogResponse.ok) catalog.value = await catalogResponse.json();
    if (requestResponse.ok) {
      const payload = await requestResponse.json();
      requests.value = payload.requests || [];
      requestMeta.value = { kinds: payload.kinds || [], statuses: payload.statuses || [] };
    }
    if (aiResponse.ok) ai.value = await aiResponse.json();
    error.value = null;
  } catch (failure) {
    error.value = failure.message;
  }
}

async function loadConnectors() {
  try {
    const response = await fetch('/api/platform/connectors', { cache: 'no-store' });
    if (response.ok) connectors.value = (await response.json()).connectors || [];
  } catch {
    // Health is an indicator; a failed probe must not blank the catalog.
  }
}

async function submit() {
  if (!form.value.title.trim() || busy.value) return;
  busy.value = true;
  try {
    const response = await fetch('/api/platform/requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form.value),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    form.value = { kind: form.value.kind, title: '', detail: '', requester: '' };
    showForm.value = false;
    await load();
  } catch (failure) {
    error.value = failure.message;
  } finally {
    busy.value = false;
  }
}

async function vote(request) {
  try {
    await fetch(`/api/platform/requests/${request.id}/vote`, { method: 'POST' });
    await load();
  } catch (failure) {
    error.value = failure.message;
  }
}

function statusClass(status) {
  return `pp-status pp-status--${status}`;
}

onMounted(() => {
  void load();
  void loadConnectors();
  poll = setInterval(() => void loadConnectors(), 60_000);
});

onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
});
</script>

<template>
  <div class="pp-root ui-scroll bib-contrat">
    <p v-if="error" class="pp-error">{{ error }}</p>

    <section v-if="ai" class="pp-ai" :class="{ 'is-down': !ai.reachable }">
      <p class="pp-title">
        {{ t('AI model') }}
        <span class="pp-badge">{{ ai.free ? t('Local · free') : t('Hosted') }}</span>
      </p>
      <p class="pp-ai-line">
        <span translate="no">{{ ai.model }}</span>
        · {{ ai.reachable ? t('Ready') : t('Not running') }}
      </p>
      <p class="pp-ai-line">
        {{
          t('Calls this period: {used}/{limit}', {
            used: ai.quota?.used ?? 0,
            limit: ai.quota?.limit ?? '—',
          })
        }}
      </p>
      <p v-if="ai.hint" class="pp-ai-hint" translate="no">{{ ai.hint }}</p>
    </section>

    <div class="pp-head">
      <p class="pp-title">{{ t('Platform capabilities') }}</p>
      <button class="pp-mini" type="button" @click="loadConnectors">
        {{ t('Test connectors') }}
      </button>
    </div>

    <section v-for="group in groups" :key="group.kind" class="pp-group">
      <h4>{{ group.label }}<span class="pp-count">{{ group.entries.length }}</span></h4>
      <ul class="pp-list">
        <li
          v-for="entry in group.entries"
          :key="entry.id"
          class="pp-entry"
          :class="`pp-entry--${entry.status}`"
        >
          <span class="pp-name">{{ entry.label }}</span>
          <span class="pp-id" translate="no">{{ entry.id }}</span>
          <span v-if="entry.requires.length" class="pp-req" translate="no">
            {{ entry.requires.join(' · ') }}
          </span>
          <span
            v-if="entry.kind === 'connector'"
            class="pp-dot"
            :class="healthOf(entry.id)?.ok ? 'is-up' : healthOf(entry.id) ? 'is-down' : ''"
            :title="healthOf(entry.id)?.detail || t('Not probed yet')"
          ></span>
          <span v-else class="pp-dot" :class="entry.status === 'available' ? 'is-up' : ''"></span>
          <p v-if="entry.description" class="pp-desc">{{ entry.description }}</p>
          <p v-if="entry.input" class="pp-input" translate="no">
            {{ Object.keys(entry.input).join(', ') || '—' }}
          </p>
        </li>
      </ul>
    </section>

    <div class="pp-head">
      <p class="pp-title">{{ t('Requests for additions') }}</p>
      <button class="pp-mini" type="button" @click="showForm = !showForm">
        {{ showForm ? t('Cancel') : t('New request') }}
      </button>
    </div>

    <form v-if="showForm" class="pp-form" @submit.prevent="submit">
      <select v-model="form.kind" class="pp-select" :aria-label="t('Request kind')">
        <option v-for="kind in requestMeta.kinds" :key="kind" :value="kind">{{ kind }}</option>
      </select>
      <input
        v-model="form.title"
        class="pp-field"
        maxlength="200"
        :placeholder="t('What should be added?')"
        :aria-label="t('What should be added?')"
      />
      <textarea
        v-model="form.detail"
        class="pp-field"
        rows="2"
        maxlength="4000"
        :placeholder="t('Source, territory, expected outcome…')"
        :aria-label="t('Details')"
      ></textarea>
      <input
        v-model="form.requester"
        class="pp-field"
        maxlength="120"
        :placeholder="t('Who is asking?')"
        :aria-label="t('Who is asking?')"
      />
      <button class="pp-submit" type="submit" :disabled="busy || !form.title.trim()">
        {{ t('Queue the request') }}
      </button>
    </form>

    <ul class="pp-requests">
      <li v-for="request in requests" :key="request.id" class="pp-request">
        <div class="pp-request-top">
          <span :class="statusClass(request.status)" translate="no">{{ request.status }}</span>
          <span class="pp-kind" translate="no">{{ request.kind }}</span>
          <button
            class="pp-vote"
            type="button"
            :aria-label="t('Vote for this request')"
            @click="vote(request)"
          >
            ▲ {{ request.votes }}
          </button>
        </div>
        <strong>{{ request.title }}</strong>
        <p v-if="request.detail" class="pp-desc">{{ request.detail }}</p>
      </li>
      <li v-if="!requests.length" class="pp-empty">{{ t('No requests yet.') }}</li>
    </ul>
  </div>
</template>

<style scoped>
/* Une fiche de capacité est une carte : nom et identifiant sur une ligne qui
 * se replie, description et entrée sur toute la largeur. Le formulaire ne
 * peut pas dépasser la colonne. */
.pp-root {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
}
.pp-entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 2px 8px;
}
.pp-entry > .pp-desc,
.pp-entry > .pp-input {
  grid-column: 1 / -1;
}
.pp-form > * {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
}
.pp-head,
.pp-request-top {
  flex-wrap: wrap;
  min-inline-size: 0;
}
</style>
