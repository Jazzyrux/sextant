<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';
import worldMap from '../../data/factionWorldMap.json' with { type: 'json' };
import { createStationScene } from '../factionStation.js';
import { createDungeonScene } from '../factionDungeon.js';
import { t } from '../../i18n/index.js';
import {
  ensureSiteRoutes,
  routeDisabled,
  routeReason,
} from '../../tools/siteRoutes.js';

// The factions' own room, away from the side panels: a clickable world map
// first, then one country's station — a real 3D render (factionStation.js) of
// eight workstations, one crewmate per role, Ultron on his dais and the
// orchestrator on its round. Agents get up to complain, and Ultron kicks them
// back to their console; he never leaves the dais.
//
// Everything shown here is read from `/api/businesses/factions` through the
// panel that opens this screen: a workstation's status, its last result, its
// next attempt and its error are the role's own state, and so are JARVIS's
// hands. The only invented thing is the walking: the station is a staging of
// the roles' state, and the note under it says so.

const props = defineProps({
  payload: { type: Object, default: null },
  busy: { type: String, default: '' },
  error: { type: String, default: null },
});
const emit = defineEmits(['close', 'wake', 'refresh', 'scope']);

const VIEW_W = worldMap.width;
const VIEW_H = worldMap.height;

const ROLE_LABEL = {
  ok: 'a répondu',
  open: 'en attente',
  retrying: 'en relance',
  blocked: 'situation',
  idle: 'inactif',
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

const mode = ref('map');
const selectedCountry = ref('');
const hoveredCountry = ref('');
const query = ref('');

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
  if (!value) return null;
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return null;
  const seconds = Math.round((stamp - Date.now()) / 1000);
  if (seconds <= 0) return 'maintenant';
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
};

const factions = computed(() => props.payload?.factions || []);
const byCountry = computed(
  () => new Map(factions.value.map((faction) => [faction.country, faction])),
);
const counts = computed(() => props.payload?.counts || {});

const shapes = computed(() =>
  worldMap.countries.map((country) => ({
    ...country,
    faction: country.a2 ? byCountry.value.get(country.a2) || null : null,
  })),
);

const markers = computed(() =>
  worldMap.markers
    .map((marker) => ({
      ...marker,
      faction: byCountry.value.get(marker.a2) || null,
    }))
    .filter((marker) => marker.faction),
);

const graticule = computed(() => {
  const lines = [];
  for (let lon = -180; lon <= 180; lon += 30)
    lines.push({ x: ((lon + 180) / 360) * VIEW_W, y: null });
  for (let lat = -60; lat <= 60; lat += 30)
    lines.push({ x: null, y: ((90 - lat) / 180) * VIEW_H });
  return lines;
});

function statusOf(faction) {
  return faction?.status || 'never';
}
function statusLabel(status) {
  return STATUS_LABEL[status] || status || '—';
}
function roleLabel(status) {
  return ROLE_LABEL[status] || status || '—';
}

const readout = computed(() => {
  const code = hoveredCountry.value;
  if (!code) return null;
  return byCountry.value.get(code) || null;
});

const visibleFactions = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return [...factions.value]
    .filter(
      (faction) =>
        !needle ||
        faction.country.toLowerCase().includes(needle) ||
        String(faction.name || '')
          .toLowerCase()
          .includes(needle),
    )
    .sort(
      (left, right) =>
        (STATUS_RANK[left.status] ?? 9) - (STATUS_RANK[right.status] ?? 9) ||
        right.progress - left.progress ||
        left.name.localeCompare(right.name),
    );
});

const faction = computed(
  () => byCountry.value.get(selectedCountry.value) || null,
);
const roles = computed(() => faction.value?.roles || []);
const roleById = computed(
  () => new Map(roles.value.map((role) => [role.id, role])),
);

// A faction's own log stays empty until one of its roles fails, so the panel
// falls back to what the roles did answer: their last result, their last error
// and when. Both are the agents' own words; nothing is written here.
const journalFromLog = computed(() => (faction.value?.log || []).length > 0);
const journal = computed(() => {
  const entries = [...(faction.value?.log || [])].reverse().slice(0, 10);
  if (entries.length) return entries;
  return [...roles.value]
    .filter((role) => role.lastRunAt)
    .sort((left, right) => right.lastRunAt - left.lastRunAt)
    .slice(0, 8)
    .map((role) => ({
      at: role.lastRunAt,
      role: role.label,
      message: role.lastError || role.lastResult || role.mission || role.status,
    }));
});

// ── The station ────────────────────────────────────────────────────────────
//
// The station below is a real 3D render (see `factionStation.js`): a
// perspective camera, painter-sorted geometry, projected sprites. It is a
// staging of the roles' own state — a crewmate's colour, posture and tooltip
// come from its role — and the only invented thing is the walking: an agent
// gets up, goes to tell Ultron it cannot go on, and Ultron kicks it back to its
// console.
//
// JARVIS is the one that adds hands. It only queues a helper once a role has
// finished its pass, and each helper runs one bounded call to completion.

const stationCanvas = ref(null);
const hoveredActor = ref(null);
const kicks = ref(0);
let scene = null;
let kickTimer = null;

// The dungeon is the same faction seen from inside: eight chambers behind
// blast doors, a spinal corridor, Ultron's hall and the JARVIS annex. It is
// the view the room opens on — the station is kept as the second tab. Both
// views read the same payload; neither invents a number.
const view = ref('dungeon');
const dungeonCanvas = ref(null);
const dungeonHover = ref(null);
let dungeon = null;

// The cell's thread: what this country's Ultron, its roles and JARVIS's hands
// actually said to each other. Written by the faction pass, read here.
const thread = ref([]);
const threadError = ref(null);
let threadTimer = null;

function clockOf(at) {
  const stamp = typeof at === 'number' ? at : Date.parse(at);
  if (!Number.isFinite(stamp)) return '—';
  return new Date(stamp).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function loadThread() {
  const country = faction.value?.country;
  if (!country) {
    thread.value = [];
    return;
  }
  await ensureSiteRoutes();
  if (routeDisabled('/api/businesses/factions/thread')) {
    thread.value = [];
    threadError.value = routeReason('/api/businesses/factions/thread');
    return;
  }
  try {
    const response = await fetch(
      `/api/businesses/factions/thread?country=${encodeURIComponent(country)}&limit=60`,
      { cache: 'no-store' },
    );
    const payload = await response.json().catch(() => ({}));
    if (response.ok) {
      thread.value = payload.messages || [];
      threadError.value = null;
    } else {
      threadError.value = payload.error || `fil non servi (${response.status})`;
    }
  } catch (error) {
    threadError.value = String(error?.message || error);
  }
}

watch(
  () => faction.value?.country,
  () => void loadThread(),
);
onMounted(() => {
  void loadThread();
  threadTimer = setInterval(() => void loadThread(), 12_000);
});
onBeforeUnmount(() => {
  if (threadTimer) clearInterval(threadTimer);
  threadTimer = null;
});

const jarvis = computed(() => faction.value?.jarvis || null);
const jarvisHelpers = computed(() => {
  const rank = { running: 0, queued: 1, failed: 2, done: 3, noop: 4 };
  return [...(jarvis.value?.helpers || [])].sort(
    (left, right) => (rank[left.status] ?? 9) - (rank[right.status] ?? 9),
  );
});
const jarvisActive = computed(() =>
  jarvisHelpers.value.filter(
    (helper) => helper.status === 'running' || helper.status === 'queued',
  ),
);
const jarvisDecisions = computed(() =>
  [...(jarvis.value?.decisions || [])].reverse().slice(0, 5),
);
const runningRole = computed(
  () =>
    roles.value.find((role) => role.busy) ||
    roles.value.find((role) => role.id === faction.value?.runningRole) ||
    null,
);
const situations = computed(() =>
  roles.value.filter(
    (role) => role.status === 'retrying' || role.status === 'blocked',
  ),
);
const nextWake = computed(() => {
  const times = roles.value
    .map((role) => Number(role.nextAttemptAt) || 0)
    .filter((at) => at > 0);
  return times.length ? Math.min(...times) : null;
});
const roleLabelById = (id) =>
  roleById.value.get(id)?.label || String(id || '—');

function roleTitle(role) {
  const lines = [
    `${role.label} — ${roleLabel(role.status)}`,
    `Mission : ${role.mission}`,
    `Dernier : ${role.lastError || role.lastResult || 'rien d’écrit'}`,
  ];
  if (role.busy) lines.push('Tâche en cours : elle finit avant toute relance.');
  if (role.nextAttemptAt)
    lines.push(`Prochaine tentative : ${soon(role.nextAttemptAt) || '—'}`);
  lines.push(`${fmt(role.attempts)} essai(s) · ${fmt(role.failures)} échec(s)`);
  if (role.dependsOn?.length)
    lines.push(
      `Dépend de : ${role.dependsOn.map((id) => roleLabelById(id)).join(', ')}`,
    );
  const hands = (jarvis.value?.helpers || []).filter(
    (helper) => helper.role === role.id,
  );
  if (hands.length)
    lines.push(
      `Mains JARVIS : ${hands
        .map((helper) => `${helper.label} (${helper.status})`)
        .join(', ')}`,
    );
  return lines.join('\n');
}

function mountStation() {
  destroyStation();
  const canvas = stationCanvas.value;
  if (!canvas || !faction.value) return;
  scene = createStationScene(canvas, {
    onHover: (entry) => {
      hoveredActor.value = entry;
    },
  });
  scene.setFaction(faction.value);
  kicks.value = 0;
  kickTimer = setInterval(() => {
    if (scene) kicks.value = scene.kicks;
  }, 1000);
}

function destroyStation() {
  if (kickTimer) clearInterval(kickTimer);
  kickTimer = null;
  scene?.destroy();
  scene = null;
  hoveredActor.value = null;
}

function mountDungeon() {
  destroyDungeon();
  const canvas = dungeonCanvas.value;
  if (!canvas || !faction.value) return;
  dungeon = createDungeonScene(canvas, {
    onHover: (entry) => {
      dungeonHover.value = entry;
    },
  });
  dungeon.setFaction(faction.value);
}

function destroyDungeon() {
  dungeon?.destroy();
  dungeon = null;
  dungeonHover.value = null;
}

function switchView(next) {
  if (view.value === next) return;
  view.value = next;
  if (next === 'dungeon') {
    destroyStation();
    nextTick(mountDungeon);
  } else {
    destroyDungeon();
    nextTick(mountStation);
  }
}

function focusRoom(roleId) {
  if (view.value !== 'dungeon') {
    view.value = 'dungeon';
    destroyStation();
    nextTick(() => {
      mountDungeon();
      dungeon?.focusRole(roleId);
    });
    return;
  }
  dungeon?.focusRole(roleId);
}

const openedRooms = computed(
  () => roles.value.filter((role) => role.status === 'ok').length,
);
const sealedRooms = computed(
  () =>
    roles.value.filter(
      (role) => role.status === 'retrying' || role.status === 'blocked',
    ).length,
);
const handsFor = (roleId) =>
  (jarvis.value?.helpers || []).filter((helper) => helper.role === roleId);

function enter(country) {
  if (!byCountry.value.has(country)) return;
  selectedCountry.value = country;
  mode.value = 'faction';
  nextTick(() => (view.value === 'dungeon' ? mountDungeon() : mountStation()));
}

function backToMap() {
  mode.value = 'map';
  destroyStation();
  destroyDungeon();
}

function onKey(event) {
  if (event.key !== 'Escape') return;
  if (mode.value === 'faction') backToMap();
  else emit('close');
}

onMounted(() => {
  globalThis.window?.addEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
  destroyStation();
  destroyDungeon();
  globalThis.window?.removeEventListener('keydown', onKey);
});

watch(
  () => props.payload,
  () => {
    if (selectedCountry.value && !byCountry.value.has(selectedCountry.value))
      selectedCountry.value = '';
    if (scene && faction.value) scene.update(faction.value);
    if (dungeon && faction.value) dungeon.update(faction.value);
  },
);
</script>

<template>
  <Teleport to="body">
    <div
      class="ft-root"
      role="dialog"
      aria-modal="true"
      :aria-label="t('Carte des factions, Ultron et ses agents')"
    >
      <header class="ft-top">
        <button
          v-if="mode === 'faction'"
          type="button"
          class="ft-btn ft-back"
          @click="backToMap"
        >
          {{ t('← CARTE') }}
        </button>
        <div class="ft-title">
          <strong>{{ t('SALLE DES FACTIONS') }}</strong>
          <span>
            <template v-if="mode === 'map'">
              {{ fmt(payload?.countries) }}
              {{ t('factions · un Ultron par pays ·') }}
              {{ fmt(payload?.revivals) }} {{ t('relances') }}
            </template>
            <template v-else-if="faction">
              {{ faction.flag }} {{ faction.name }} · {{ faction.country }} ·
              {{ statusLabel(faction.status) }}
            </template>
          </span>
        </div>
        <span class="ft-live" :class="{ on: payload?.running }">
          <i aria-hidden="true"></i>
          {{ payload?.running ? '24/7' : 'arrêté' }}
        </span>
        <span class="ft-chip"
          >{{ fmt(payload?.progress) }} {{ t('% des rôles') }}</span
        >
        <span class="ft-chip">
          {{ t('JARVIS ·') }} {{ fmt(payload?.jarvis?.active) }}
          {{ t('main(s)') }}
        </span>
        <button
          type="button"
          class="ft-btn"
          :disabled="busy !== ''"
          @click="emit('refresh')"
        >
          {{ t('Rafraîchir') }}
        </button>
        <button
          type="button"
          class="ft-close"
          :aria-label="t('Fermer')"
          @click="emit('close')"
        >
          ×
        </button>
      </header>

      <p v-if="error" class="ft-error">{{ error }}</p>

      <!-- ── Stage 1: the world map, one clickable country per faction ────── -->
      <div v-if="mode === 'map'" class="ft-map-stage">
        <div class="ft-map-wrap">
          <svg
            class="ft-map"
            :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
            role="img"
            aria-label="Carte du monde des factions"
            @mouseleave="hoveredCountry = ''"
          >
            <rect
              class="ft-ocean"
              x="0"
              y="0"
              :width="VIEW_W"
              :height="VIEW_H"
              rx="6"
            />
            <g class="ft-grid" aria-hidden="true">
              <line
                v-for="(line, index) in graticule"
                :key="index"
                :x1="line.x ?? 0"
                :x2="line.x ?? VIEW_W"
                :y1="line.y ?? 0"
                :y2="line.y ?? VIEW_H"
              />
            </g>
            <path
              v-for="shape in shapes"
              :key="`s-${shape.a2 || shape.name}`"
              class="ft-country"
              :class="[
                shape.faction ? statusOf(shape.faction) : 'unknown',
                {
                  picked:
                    shape.faction && shape.faction.country === selectedCountry,
                },
              ]"
              :d="shape.d"
              @mouseenter="hoveredCountry = shape.a2 || ''"
              @click="shape.faction && enter(shape.a2)"
            >
              <title>
                {{
                  shape.faction
                    ? `${shape.faction.flag} ${shape.faction.name} — ${statusLabel(shape.faction.status)} — ${shape.faction.rolesDone}/${shape.faction.rolesTotal} rôles — ${shape.faction.progress} %`
                    : shape.name
                }}
              </title>
            </path>
            <g class="ft-pins">
              <g
                v-for="marker in markers"
                :key="`p-${marker.a2}`"
                class="ft-pin"
                :class="statusOf(marker.faction)"
                @mouseenter="hoveredCountry = marker.a2"
                @click="enter(marker.a2)"
              >
                <circle
                  class="ft-pin-hit"
                  :cx="marker.x"
                  :cy="marker.y"
                  r="12"
                />
                <circle
                  class="ft-pin-dot"
                  :cx="marker.x"
                  :cy="marker.y"
                  r="4.5"
                />
                <circle
                  class="ft-pin-ring"
                  :cx="marker.x"
                  :cy="marker.y"
                  r="8"
                />
                <title>
                  {{
                    `${marker.faction.flag} ${marker.faction.name} — ${statusLabel(marker.faction.status)}`
                  }}
                </title>
              </g>
            </g>
          </svg>

          <div class="ft-legend">
            <span
              v-for="id in [
                'working',
                'retrying',
                'blocked',
                'idle',
                'done',
                'never',
              ]"
              :key="id"
              class="ft-legend-item"
            >
              <i :class="id" aria-hidden="true"></i>{{ statusLabel(id) }}
              <b>{{ fmt(counts[id]) }}</b>
            </span>
            <span class="ft-legend-note">
              {{
                t('Ce que les rôles ont répondu, pas une couverture du pays.')
              }}
            </span>
          </div>

          <div class="ft-readout" :class="{ empty: !readout }">
            <template v-if="readout">
              <span class="ft-readout-flag">{{ readout.flag }}</span>
              <div>
                <strong>{{ readout.name }} · {{ readout.country }}</strong>
                <span>
                  {{ statusLabel(readout.status) }} · {{ readout.rolesDone }}/{{
                    readout.rolesTotal
                  }}
                  {{ t('rôles ·') }} {{ readout.progress }} % ·
                  {{ fmt(readout.fiches) }} {{ t('fiches') }}
                </span>
                <em>{{
                  readout.mission?.text || 'attente du premier réveil'
                }}</em>
              </div>
              <button
                type="button"
                class="ft-btn ft-btn-primary"
                @click="enter(readout.country)"
              >
                {{ t('Entrer') }}
              </button>
            </template>
            <template v-else>
              <span class="ft-readout-flag">🌍</span>
              <div>
                <strong>{{ t('Survolez un pays') }}</strong>
                <span>
                  {{
                    t(
                      'Cliquez pour entrer dans sa salle et voir ses agents travailler.',
                    )
                  }}
                </span>
              </div>
            </template>
          </div>
        </div>

        <aside class="ft-list">
          <label class="ft-search">
            <span class="material-symbols-rounded" aria-hidden="true"
              >search</span
            >
            <input
              v-model="query"
              type="search"
              :placeholder="t('Pays, code…')"
            />
          </label>
          <ul>
            <li v-for="entry in visibleFactions" :key="entry.country">
              <button
                type="button"
                class="ft-list-item"
                :class="statusOf(entry)"
                @click="enter(entry.country)"
              >
                <span class="ft-list-flag">{{ entry.flag }}</span>
                <span class="ft-list-body">
                  <b>{{ entry.name }}</b>
                  <em
                    >{{ statusLabel(entry.status) }} · {{ entry.rolesDone }}/{{
                      entry.rolesTotal
                    }}</em
                  >
                </span>
                <span class="ft-list-progress">{{ entry.progress }}%</span>
              </button>
            </li>
            <li v-if="!visibleFactions.length" class="ft-list-empty">
              {{ t('Aucun pays ne correspond.') }}
            </li>
          </ul>
        </aside>
      </div>

      <!-- ── Stage 2: one faction's ship ─────────────────────────────────── -->
      <div v-else class="ft-ship-stage">
        <section
          class="ft-ship"
          :style="{ '--crew': faction?.color || '#c51111' }"
        >
          <header class="ft-ship-head">
            <span class="ft-ship-flag">{{ faction?.flag }}</span>
            <strong>{{ faction?.name }}</strong>
            <span class="ft-chip" :class="faction?.status">{{
              statusLabel(faction?.status)
            }}</span>
            <span class="ft-muted">
              {{ faction?.rolesDone }}/{{ faction?.rolesTotal }}
              {{ t('rôles répondus ·') }} {{ faction?.progress }} % ·
              {{ fmt(faction?.revivals) }} {{ t('relances · cycle') }}
              {{ fmt(faction?.cycle) }}
            </span>
            <button
              type="button"
              class="ft-btn ft-btn-primary"
              :disabled="busy !== ''"
              @click="emit('wake', faction?.country)"
            >
              {{
                busy === faction?.country
                  ? 'réveil…'
                  : 'Réveiller cette faction'
              }}
            </button>
          </header>

          <div class="ft-counters">
            <div class="ft-counter">
              <span>{{ t('Rôles répondus') }}</span>
              <strong
                >{{ faction?.rolesDone }}/{{ faction?.rolesTotal }}</strong
              >
              <em
                >{{ faction?.progress }} % ·
                {{ t('jamais une couverture') }}</em
              >
            </div>
            <div class="ft-counter">
              <span>{{ t('Tâche en cours') }}</span>
              <strong>{{ runningRole?.label || 'aucune' }}</strong>
              <em>{{
                runningRole
                  ? 'elle finit avant toute relance'
                  : 'postes au repos'
              }}</em>
            </div>
            <div class="ft-counter" :class="{ alert: situations.length > 0 }">
              <span>{{ t('Situations') }}</span>
              <strong>{{ situations.length }}</strong>
              <em>{{
                situations.map((role) => role.label).join(', ') || 'aucune'
              }}</em>
            </div>
            <div class="ft-counter">
              <span>{{ t('Fiches') }}</span>
              <strong>{{ fmt(faction?.fiches) }}</strong>
              <em>{{ fmt(faction?.located) }} {{ t('localisées') }}</em>
            </div>
            <div class="ft-counter">
              <span>{{ t('Mains JARVIS') }}</span>
              <strong>{{ jarvisActive.length }}</strong>
              <em
                >×{{ jarvis?.multiplier || 1 }} · {{ jarvis?.done || 0 }}
                {{ t('faite(s)') }}</em
              >
            </div>
            <div class="ft-counter">
              <span>{{ t('Prochaine relance') }}</span>
              <strong>{{ soon(nextWake) || '—' }}</strong>
              <em>{{ nextWake ? 'heure de la base' : 'rien de programmé' }}</em>
            </div>
          </div>

          <div class="ft-viewport">
            <div
              class="ft-view-switch"
              role="group"
              :aria-label="t('Vue de la faction')"
            >
              <button
                type="button"
                :class="{ on: view === 'dungeon' }"
                :aria-pressed="view === 'dungeon'"
                @click="switchView('dungeon')"
              >
                {{ t('DONJON') }}
              </button>
              <button
                type="button"
                :class="{ on: view === 'bridge' }"
                :aria-pressed="view === 'bridge'"
                @click="switchView('bridge')"
              >
                {{ t('PONT') }}
              </button>
            </div>
            <canvas
              v-if="view === 'bridge'"
              ref="stationCanvas"
              class="ft-station"
              role="img"
              :aria-label="
                t(
                  'Station spatiale de la faction : huit postes de travail, les agents, Ultron au centre',
                )
              "
            ></canvas>
            <canvas
              v-else
              ref="dungeonCanvas"
              class="ft-station ft-dungeon"
              role="img"
              :aria-label="
                t(
                  'Donjon spatial de la faction : huit salles derrière des portes blindées, un couloir central, Ultron dans la salle de contrôle et l’annexe JARVIS',
                )
              "
            ></canvas>
            <span class="ft-viewport-tag" aria-hidden="true">
              {{
                view === 'dungeon'
                  ? `${faction?.country} · DONJON · 8 SALLES`
                  : `${faction?.country} · PONT · 8 POSTES`
              }}
            </span>
            <span
              v-if="view === 'bridge' && hoveredActor"
              class="ft-hover-line"
              >{{ hoveredActor.lines?.[0] }}</span
            >
            <span
              v-else-if="view === 'dungeon' && dungeonHover"
              class="ft-hover-line"
              >{{ dungeonHover.lines?.[0] }}</span
            >
            <p v-if="view === 'bridge'" class="ft-viewport-hint">
              {{
                t(
                  'Survolez un agent, une main ou ULTRON : le tooltip dit son état réel.',
                )
              }}
            </p>
            <p v-else class="ft-viewport-hint">
              {{
                t(
                  'Cliquez une salle pour y entrer, cliquez le vide pour revenir au plan. Une porte rouge est une situation, une porte ouverte un rôle qui a répondu.',
                )
              }}
            </p>
            <div class="ft-live-actions">
              <b>{{ t('ACTIONS EN COURS') }}</b>
              <ul>
                <li v-if="runningRole">
                  <i class="on" aria-hidden="true"></i>
                  {{ runningRole.label }}
                  {{ t('— tâche non terminée, aucune relance') }}
                </li>
                <li
                  v-for="helper in jarvisActive"
                  :key="`live-${helper.id}`"
                  :class="helper.status"
                >
                  <i aria-hidden="true"></i>
                  {{ helper.label }} · {{ roleLabelById(helper.role) }} —
                  {{ helper.mission }}
                </li>
                <li v-if="!runningRole && !jarvisActive.length">
                  <i aria-hidden="true"></i>
                  {{
                    t(
                      'aucune tâche ouverte : chaque rôle attend sa prochaine heure',
                    )
                  }}
                </li>
              </ul>
            </div>
          </div>

          <section class="ft-thread-panel">
            <header>
              <strong>{{ t('FIL DE LA CELLULE') }}</strong>
              <span class="ft-chip"
                >{{ thread.length }} {{ t('message(s)') }}</span
              >
              <span class="ft-muted">
                {{
                  t(
                    'Ce que l’Ultron, les rôles et les mains JARVIS se sont dit — écrit par le passage de la faction, jamais réécrit.',
                  )
                }}
              </span>
            </header>
            <ul class="ft-thread">
              <li
                v-for="(message, index) in thread"
                :key="`thread-${index}`"
                :class="message.status || message.kind"
              >
                <time>{{ clockOf(message.at) }}</time>
                <b>{{ message.from }}</b>
                <span class="ft-thread-arrow" aria-hidden="true">→</span>
                <em>{{ message.to }}</em>
                <p>{{ message.text }}</p>
              </li>
              <li v-if="!thread.length" class="ft-thread-empty">
                {{
                  threadError ||
                  'Aucun message encore : le prochain passage de la faction en écrit.'
                }}
              </li>
            </ul>
          </section>

          <section v-if="view === 'dungeon'" class="ft-dungeon-panel">
            <header>
              <strong>{{ t('DONJON') }}</strong>
              <span class="ft-chip"
                >{{ openedRooms }}/{{ roles.length }}
                {{ t('salles ouvertes') }}</span
              >
              <span class="ft-chip" :class="{ alert: sealedRooms > 0 }">
                {{ sealedRooms }} {{ t('porte(s) scellée(s)') }}
              </span>
              <span class="ft-muted">
                {{
                  t(
                    'Chaque salle est un rôle : elle s’ouvre quand il a répondu, se scelle quand il est en situation. Cliquez pour y entrer.',
                  )
                }}
              </span>
            </header>
            <ul class="ft-dungeon-rooms">
              <li
                v-for="role in roles"
                :key="`dungeon-${role.id}`"
                :class="role.status"
              >
                <button
                  type="button"
                  :title="roleTitle(role)"
                  @click="focusRoom(role.id)"
                >
                  <span class="ft-dungeon-dot" aria-hidden="true"></span>
                  <b>{{ role.label }}</b>
                  <em>{{ roleLabel(role.status) }}</em>
                  <span class="ft-dungeon-next">
                    {{ soon(role.nextAttemptAt) || '—' }}
                  </span>
                  <span v-if="handsFor(role.id).length" class="ft-dungeon-hand">
                    {{ t('main JARVIS ·') }} {{ handsFor(role.id)[0].label }}
                  </span>
                </button>
              </li>
            </ul>
          </section>

          <section class="ft-jarvis-panel">
            <header>
              <strong>{{ t('JARVIS') }}</strong>
              <span class="ft-chip">×{{ jarvis?.multiplier || 1 }}</span>
              <span class="ft-muted">
                {{ jarvisActive.length }} {{ t('main(s) active(s) ·') }}
                {{ jarvis?.done || 0 }} {{ t('faite(s) ·') }}
                {{ jarvis?.failed || 0 }} {{ t('échec(s) · plafond') }}
                {{ payload?.jarvis?.maxPerRole || 3 }}{{ t('/rôle ·') }}
                {{ payload?.jarvis?.maxPerFaction || 12 }}{{ t('/faction') }}
              </span>
            </header>
            <p v-if="jarvisDecisions.length" class="ft-jarvis-decision">
              {{ t('Dernière décision :') }}
              <b>{{ jarvisDecisions[0].action }}</b> ·
              {{ roleLabelById(jarvisDecisions[0].role) }} —
              {{ jarvisDecisions[0].reason }}
            </p>
            <p v-else class="ft-muted">
              {{
                t(
                  'Aucune main en plus pour l’instant : les huit rôles finissent leur passe. Si l’un rend sa copie avec une situation, JARVIS ouvre la main suivante.',
                )
              }}
            </p>
            <ul v-if="jarvisHelpers.length" class="ft-helpers">
              <li
                v-for="helper in jarvisHelpers"
                :key="helper.id"
                :class="helper.status"
                :title="`${helper.label} · ${helper.mission} · ${helper.result || helper.error || helper.reason}`"
              >
                <header>
                  <b>{{ helper.label }}</b>
                  <span>{{ roleLabelById(helper.role) }}</span>
                  <em>{{ helper.status }}</em>
                </header>
                <p>{{ helper.mission }}</p>
                <footer>
                  {{
                    helper.status === 'done'
                      ? helper.result
                      : helper.status === 'failed'
                        ? helper.error
                        : helper.reason
                  }}
                </footer>
              </li>
            </ul>
            <ul v-if="jarvisDecisions.length" class="ft-decisions">
              <li
                v-for="(decision, index) in jarvisDecisions"
                :key="`dec-${index}`"
              >
                <span>{{ ago(decision.at) }}</span>
                {{ decision.action }} · {{ roleLabelById(decision.role) }} —
                {{ decision.reason }}
              </li>
            </ul>
          </section>

          <p class="ft-deck-note">
            {{
              t(
                'Moteur maison : station, postes, Ultron et agents sont dessinés en perspective dans un canvas, sans WebGL ni image. Les états, essais, erreurs et prochaines heures sont ceux des rôles ; seuls les déplacements — venir se plaindre, coup de pied — sont mis en scène.',
              )
            }}
            {{ fmt(kicks) }} {{ t('coup(s) de pied depuis l’ouverture.') }}
          </p>
        </section>

        <aside class="ft-aside">
          <section class="ft-panel">
            <h3>{{ t('ÉTAT RÉEL') }}</h3>
            <ul class="ft-metrics">
              <li>
                <span>{{ t('Fiches') }}</span
                ><strong>{{ fmt(faction?.fiches) }}</strong>
              </li>
              <li>
                <span>{{ t('Localisées') }}</span
                ><strong>{{ fmt(faction?.located) }}</strong>
              </li>
              <li>
                <span>{{ t('Enrichies') }}</span
                ><strong>{{ fmt(faction?.enriched) }}</strong>
              </li>
              <li>
                <span>{{ t('Rôles répondus') }}</span
                ><strong
                  >{{ faction?.rolesDone }}/{{ faction?.rolesTotal }}</strong
                >
              </li>
              <li>
                <span>{{ t('Lignes registre') }}</span
                ><strong>{{ compact(faction?.census?.imported) }}</strong>
              </li>
              <li>
                <span>{{ t('Relances') }}</span
                ><strong>{{ fmt(faction?.revivals) }}</strong>
              </li>
            </ul>
            <p class="ft-muted">
              {{ t('Registre ·') }}
              {{ faction?.register || 'aucun catalogue' }} ·
              {{ t('recensement') }} {{ faction?.census?.status }} ·
              {{ t('macro') }} {{ faction?.macro?.status }}
            </p>
            <p class="ft-muted">
              {{
                t(
                  'Avancement = part des rôles qui ont répondu, jamais une couverture du pays.',
                )
              }}
            </p>
          </section>

          <section class="ft-panel">
            <h3>{{ t('RÔLES & AGENTS') }}</h3>
            <ul class="ft-roles">
              <li
                v-for="role in roles"
                :key="role.id"
                :class="role.status"
                :title="roleTitle(role)"
              >
                <header>
                  <b>{{ role.label }}</b>
                  <span class="ft-role-state">{{
                    roleLabel(role.status)
                  }}</span>
                  <span v-if="role.busy" class="ft-busy">
                    {{ t('en cours') }}
                  </span>
                </header>
                <p>{{ role.lastError || role.lastResult || role.mission }}</p>
                <footer>
                  <span>{{ t('essais') }} {{ fmt(role.attempts) }}</span>
                  <span v-if="role.failures"
                    >{{ fmt(role.failures) }} {{ t('échec(s)') }}</span
                  >
                  <span v-if="role.nextAttemptAt"
                    >{{ t('dans') }} {{ soon(role.nextAttemptAt) }}</span
                  >
                  <span v-if="role.lastRunAt"
                    >{{ t('il y a') }} {{ ago(role.lastRunAt) }}</span
                  >
                  <span v-if="role.dependsOn?.length" class="ft-dep">
                    {{ t('dépend de') }}
                    {{
                      role.dependsOn.map((id) => roleLabelById(id)).join(', ')
                    }}
                  </span>
                </footer>
                <em v-if="role.busy" class="ft-role-now">
                  {{ t('tâche en cours — elle finit avant toute relance') }}
                </em>
              </li>
            </ul>
          </section>

          <section class="ft-panel">
            <h3>{{ t('JOURNAL DE LA FACTION') }}</h3>
            <ul v-if="journal.length" class="ft-log">
              <li v-for="(entry, index) in journal" :key="index">
                <span>{{ ago(entry.at) }}</span>
                <b>{{ entry.role }}</b>
                {{ entry.message }}
              </li>
            </ul>
            <p v-else class="ft-muted">
              {{ t('Rien d’écrit pour l’instant.') }}
            </p>
            <p v-if="journal.length && !journalFromLog" class="ft-muted">
              {{
                t(
                  'Journal de faction vide : voici le dernier résultat de chaque rôle.',
                )
              }}
            </p>
          </section>

          <section class="ft-panel ft-actions">
            <button type="button" class="ft-btn" @click="emit('refresh')">
              {{ t('Relire l’état') }}
            </button>
            <button
              type="button"
              class="ft-btn"
              @click="emit('scope', faction?.country)"
            >
              {{ t('Globe') }}
            </button>
            <button type="button" class="ft-btn" @click="emit('scope', null)">
              {{ t('Monde') }}
            </button>
            <button type="button" class="ft-btn" @click="backToMap">
              {{ t('← Carte') }}
            </button>
          </section>
        </aside>
      </div>
    </div>
  </Teleport>
</template>
