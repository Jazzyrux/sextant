<script setup>
import { onMounted } from 'vue';
import { t } from '../../../i18n/index.js';
import { createAgentPanel } from './agentPanelLogic.js';

// State and calls live in `agentPanelLogic.js`; this file keeps the markup.
const {
  consoleData,
  sectors,
  error,
  busy,
  form,
  statuses,
  load,
  createAgent,
  runAgent,
  toggleAgent,
  removeAgent,
  setFindingStatus,
  armyAction,
  platformAction,
  visualAction,
} = createAgentPanel();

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
