<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../../../i18n/index.js';
import {
  ensureSiteRoutes,
  routeDisabled,
  routeReason,
} from '../../../tools/siteRoutes.js';
import FactionTheater from '../FactionTheater.vue';
import StewardView from '../StewardView.vue';

// The factions screen: one crewmate per country, one Ultron per crewmate.
// Every number comes from `/api/businesses/factions`, which reads the armies'
// own state files and the book. `progress` is the share of roles that answered,
// never a claim of national coverage; the note under the global bar says so.
//
// Polls while open, stops on unmount. A wake-up answers immediately (“started”)
// because a pass reaches the network; the grid then follows the state file.

const POLL_MS = 8000;

const payload = ref(null);
const error = ref(null);
// Set when this edition does not expose the route: a reason, never a request.
const disabled = ref(null);
const busy = ref('');
const updatedAt = ref(null);
const selectedCountry = ref('');
const filter = ref('all');
// The world map / ship screen is a separate, full-screen surface: it reads the
// same payload and wakes a faction through this panel's own route.
const theater = ref(false);
const atelier = ref(false);
let timer = null;

const integerFormat = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
});
const compactFormat = new Intl.NumberFormat('fr-FR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
const fmt = (value) =>
  Number.isFinite(Number(value)) ? integerFormat.format(Number(value)) : '—';
const compact = (value) =>
  Number.isFinite(Number(value)) ? compactFormat.format(Number(value)) : '—';
const ago = (value) => {
  if (!value) return '—';
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - stamp) / 1000));
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} j`;
};
const soon = (value) => {
  if (!value) return '—';
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return '—';
  const seconds = Math.round((stamp - Date.now()) / 1000);
  if (seconds <= 0) return t('maintenant');
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
};

const STATUS_LABEL = {
  working: 'en mission',
  retrying: 'relance',
  blocked: 'situation',
  idle: 'en veille',
  done: 'rôles complets',
  never: 'jamais réveillé',
};
const STATUS_RANK = {
  working: 0,
  retrying: 1,
  blocked: 2,
  idle: 3,
  done: 4,
  never: 5,
};
const ROLE_LABEL = {
  ok: 'répondu',
  open: 'en attente',
  retrying: 'relance planifiée',
  blocked: 'situation',
  idle: 'inactif',
};

const statusLabel = (status) => STATUS_LABEL[status] || status || '—';
const roleStatusLabel = (status) => ROLE_LABEL[status] || status || '—';

async function getJson(path) {
  const response = await fetch(path, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(body.error || `HTTP ${response.status} · ${path}`);
  return body;
}

async function load() {
  await ensureSiteRoutes();
  if (routeDisabled('/api/businesses/factions')) {
    disabled.value = routeReason('/api/businesses/factions');
    payload.value = null;
    error.value = null;
    return;
  }
  disabled.value = null;
  try {
    payload.value = await getJson('/api/businesses/factions');
    error.value = null;
    updatedAt.value = Date.now();
  } catch (failure) {
    error.value = failure.message;
  }
}

async function act(body, tag) {
  busy.value = tag;
  error.value = null;
  try {
    const response = await fetch('/api/businesses/factions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(answer.error || `HTTP ${response.status}`);
    await load();
  } catch (failure) {
    error.value = failure.message;
  } finally {
    busy.value = '';
  }
}

const wake = (country = null) =>
  act({ action: 'cycle', country }, country || 'all');

const factions = computed(() => payload.value?.factions || []);

const ordered = computed(() =>
  [...factions.value].sort(
    (left, right) =>
      (STATUS_RANK[left.status] ?? 9) - (STATUS_RANK[right.status] ?? 9) ||
      right.progress - left.progress ||
      left.country.localeCompare(right.country),
  ),
);

const counts = computed(() => payload.value?.counts || {});

const filterChips = computed(() => [
  { id: 'all', label: 'toutes', count: factions.value.length },
  ...['working', 'retrying', 'blocked', 'idle', 'done', 'never'].map((id) => ({
    id,
    label: statusLabel(id),
    count: Number(counts.value[id]) || 0,
  })),
]);

const visible = computed(() =>
  filter.value === 'all'
    ? ordered.value
    : ordered.value.filter((faction) => faction.status === filter.value),
);

const selected = computed(
  () =>
    factions.value.find(
      (faction) => faction.country === selectedCountry.value,
    ) || null,
);

const roleText = (role) =>
  role.lastResult || role.lastError || role.mission || '—';

const missionText = (faction) =>
  faction.mission?.text || 'attente du premier réveil';

/**
 * Show one country's own companies on the globe, exactly as the agent panel
 * does: the Business Intelligence layer owns its points, the panel only asks.
 */
async function scopeGlobe(country) {
  const manager = globalThis.window?.__godsEyeView?.dataManager;
  const layer = manager?.layers?.get?.('business-intel')?.module;
  if (!layer?.setScope) return;
  layer.setScope({ country: country || null });
  await manager.setEnabled?.('business-intel', true, { origin: 'panel' });
  if (country) layer.frame?.();
}

onMounted(() => {
  void load();
  timer = setInterval(() => void load(), POLL_MS);
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  timer = null;
});
</script>

<template>
  <div class="fa-root bib-contrat">
    <header class="fa-head">
      <span class="fa-live" :class="{ on: payload?.running }">
        <i aria-hidden="true"></i>
        {{ payload?.running ? '24/7' : t('arrêté') }}
      </span>
      <span class="fa-chip">{{ fmt(payload?.countries) }} {{ t('factions') }}</span>
      <span class="fa-updated">{{ t('maj') }} {{ ago(updatedAt) }}</span>
      <button type="button" class="fa-btn" @click="theater = true">
        {{ t('SALLE DES FACTIONS · 3D') }}
      </button>
      <button type="button" class="fa-btn" @click="atelier = true">
        {{ t('ATELIER · QUART DE NUIT') }}
      </button>
      <button type="button" class="fa-btn" :disabled="busy !== ''" @click="load">
        {{ t('Rafraîchir') }}
      </button>
    </header>

    <p v-if="error" class="fa-error">{{ error }}</p>
    <p v-if="disabled" class="fa-error">
      {{ t('Factions non exposées sur cette adresse :') }} {{ disabled }}
    </p>

    <section class="fa-global">
      <span class="fa-stage fa-stage-big" aria-hidden="true">
        <span class="fa-ultron fa-ultron-big"><i class="fa-eye"></i></span>
      </span>
      <div class="fa-global-text">
        <strong><span translate="no">ULTRON</span> · {{ fmt(payload?.countries) }} {{ t('factions') }}</strong>
        <span>
          {{ fmt(payload?.revivals) }} {{ t('relance(s) automatique(s)') }} ·
          {{ fmt(payload?.runs) }} {{ t('passage(s)') }} ·
          {{ Math.round((payload?.intervalMs || 0) / 60000) }} {{ t('min') }}
        </span>
        <div class="fa-bar fa-bar-big">
          <i :style="{ width: `${payload?.progress || 0}%` }"></i>
        </div>
        <em>
          {{ payload?.progress || 0 }} % {{ t('des rôles ont répondu — pas une couverture du pays') }}
        </em>
      </div>
    </section>

    <ul class="fa-filters" :aria-label="t('Filtrer les factions')">
      <li v-for="entry in filterChips" :key="entry.id">
        <button
          type="button"
          class="fa-chip"
          :class="{ on: filter === entry.id }"
          @click="filter = entry.id"
        >
          {{ entry.label }} <b>{{ fmt(entry.count) }}</b>
        </button>
      </li>
    </ul>

    <p class="fa-muted">{{ payload?.note }}</p>

    <ul class="fa-grid" :aria-label="t('Salle des factions')">
      <li v-for="faction in visible" :key="faction.country">
        <button
          type="button"
          class="fa-card"
          :class="faction.status"
          :style="{ '--crew': faction.color }"
          :title="`${faction.name} · ${statusLabel(faction.status)} · ${faction.progress}%`"
          :aria-label="`${faction.country} · ${faction.name} · ${statusLabel(faction.status)} · ${faction.progress}%`"
          :aria-pressed="selectedCountry === faction.country"
          @click="
            selectedCountry =
              selectedCountry === faction.country ? '' : faction.country
          "
        >
          <span class="fa-stage" aria-hidden="true">
            <span class="fa-ultron"><i class="fa-eye"></i></span>
            <span class="fa-crew"><i class="fa-visor"></i><i class="fa-pack"></i></span>
          </span>
          <span class="fa-name">
            <span>{{ faction.flag }} {{ faction.country }}</span>
            <b>{{ faction.progress }}%</b>
          </span>
          <span class="fa-bar"><i :style="{ width: `${faction.progress}%` }"></i></span>
          <span class="fa-mission">{{ missionText(faction) }}</span>
          <span v-if="faction.revivals" class="fa-revivals">
            {{ fmt(faction.revivals) }} {{ t('relance(s)') }}
          </span>
        </button>
      </li>
      <li v-if="!visible.length" class="fa-muted">
        {{ t('Aucune faction dans ce filtre.') }}
      </li>
    </ul>

    <section v-if="selected" class="fa-detail">
      <header class="fa-detail-head">
        <span class="fa-detail-flag">{{ selected.flag }}</span>
        <strong>{{ selected.country }} · {{ selected.name }}</strong>
        <span class="fa-chip" :class="selected.status">
          {{ statusLabel(selected.status) }}
        </span>
        <button
          type="button"
          class="fa-close"
          :aria-label="t('Fermer le détail')"
          @click="selectedCountry = ''"
        >
          ×
        </button>
      </header>

      <ul class="fa-metrics">
        <li>
          <span>{{ t('Rôles répondus') }}</span>
          <strong>{{ selected.rolesDone }}/{{ selected.rolesTotal }}</strong>
        </li>
        <li>
          <span>{{ t('Avancement rôles') }}</span>
          <strong>{{ selected.progress }} %</strong>
        </li>
        <li>
          <span>{{ t('Fiches') }}</span>
          <strong>{{ fmt(selected.fiches) }}</strong>
        </li>
        <li>
          <span>{{ t('Localisées') }}</span>
          <strong>{{ fmt(selected.located) }}</strong>
        </li>
        <li>
          <span>{{ t('Lignes registre') }}</span>
          <strong>{{ compact(selected.census.imported) }}</strong>
        </li>
        <li>
          <span>{{ t('Relances') }}</span>
          <strong>{{ fmt(selected.revivals) }}</strong>
        </li>
      </ul>

      <p class="fa-muted">
        {{ t('Registre') }} · {{ selected.register || t('aucun catalogue') }} ·
        {{ t('recensement') }} {{ selected.census.status }} ·
        {{ t('macro') }} {{ selected.macro.status }}
      </p>
      <p class="fa-mission-line">
        <b>{{ selected.mission?.label || '—' }}</b> ·
        {{ selected.mission?.text || '—' }}
        <template v-if="selected.nextAttemptAt">
          · {{ t('prochaine tentative') }} {{ soon(selected.nextAttemptAt) }}
        </template>
      </p>

      <ul class="fa-roles">
        <li
          v-for="role in selected.roles"
          :key="role.id"
          :class="role.status"
          :title="role.mission"
        >
          <span class="fa-dot" aria-hidden="true"></span>
          <span class="fa-role-body">
            <b>{{ role.label }}</b>
            <em>{{ roleText(role) }}</em>
          </span>
          <span class="fa-role-status">{{ roleStatusLabel(role.status) }}</span>
          <span class="fa-role-next">
            {{ role.nextAttemptAt ? soon(role.nextAttemptAt) : '—' }}
          </span>
        </li>
      </ul>

      <ul v-if="selected.log?.length" class="fa-log">
        <li v-for="(entry, index) in selected.log" :key="index">
          <span>{{ ago(entry.at) }}</span>
          <b>{{ entry.role }}</b> {{ entry.message }}
        </li>
      </ul>

      <div class="fa-actions">
        <button
          type="button"
          class="fa-btn"
          :disabled="busy !== ''"
          @click="wake(selected.country)"
        >
          {{ t('Réveiller cette faction') }}
        </button>
        <button type="button" class="fa-btn" @click="scopeGlobe(selected.country)">
          {{ t('Globe') }}
        </button>
        <button type="button" class="fa-btn" @click="scopeGlobe(null)">
          {{ t('Monde') }}
        </button>
      </div>
    </section>

    <div class="fa-actions">
      <button
        type="button"
        class="fa-btn fa-btn-primary"
        :disabled="busy !== ''"
        @click="wake(null)"
      >
        {{ busy === 'all' ? t('réveil…') : t('Réveiller Ultron') }}
      </button>
      <button
        type="button"
        class="fa-btn"
        :disabled="busy !== '' || payload?.running"
        @click="act({ action: 'start' }, 'start')"
      >
        {{ t('Démarrer') }}
      </button>
      <button
        type="button"
        class="fa-btn"
        :disabled="busy !== '' || !payload?.running"
        @click="act({ action: 'stop' }, 'stop')"
      >
        {{ t('Arrêter') }}
      </button>
    </div>

    <StewardView v-if="atelier" @close="atelier = false" />

    <FactionTheater
      v-if="theater"
      :payload="payload"
      :busy="busy"
      :error="error"
      @close="theater = false"
      @refresh="load"
      @wake="wake"
      @scope="scopeGlobe"
    />
  </div>
</template>

<style scoped>
/* La racine est un bloc du flux, borné par son panneau ; aucune ligne ne peut
 * élargir la colonne au-delà de sa largeur. */
.fa-root {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
  overflow-x: clip;
}
.fa-root > * {
  min-inline-size: 0;
  max-inline-size: 100%;
}
.fa-head {
  flex-wrap: wrap;
  min-inline-size: 0;
}
</style>
