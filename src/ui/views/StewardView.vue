<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { t } from '../../i18n/index.js';

// The night shift's own room, away from the faction grid.
//
// The faction screen answers "what is this country's crew doing"; this screen
// answers "who is growing the project itself, and what did they change". It
// reads `/api/businesses/steward`, which is written by the team that forges the
// missing skills and wakes one country per pass. Nothing here is a promise: the
// numbers are the ones the inventory read from the recipe directory and the
// faction state.

const emit = defineEmits(['close']);

// The screen is a live window on the shift: the journal is re-read this often,
// so a pass that just happened shows up without a manual refresh.
const POLL_MS = 8_000;

const payload = ref(null);
const busy = ref('');
const error = ref(null);
const note = ref('');
let timer = null;

const integerFormat = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
});

const fmt = (value) =>
  Number.isFinite(Number(value)) && value !== null
    ? integerFormat.format(Number(value))
    : '—';

const when = (value) => {
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return '—';
  return new Date(stamp).toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const ago = (value) => {
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - stamp) / 1000));
  if (seconds < 60) return 'à l’instant';
  if (seconds < 3600) return `il y a ${Math.round(seconds / 60)} min`;
  if (seconds < 86_400) return `il y a ${Math.round(seconds / 3600)} h`;
  return `il y a ${Math.round(seconds / 86_400)} j`;
};

const soon = (value) => {
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return '—';
  const seconds = Math.round((stamp - Date.now()) / 1000);
  if (seconds <= 0) return 'maintenant';
  if (seconds < 3600) return `dans ${Math.round(seconds / 60)} min`;
  return `dans ${Math.round(seconds / 3600)} h`;
};

const totals = computed(() => payload.value?.inventory?.totals || {});
const inventory = computed(() => payload.value?.inventory || null);
const actions = computed(() => payload.value?.actions || []);
const skills = computed(() => payload.value?.skills || []);
const missing = computed(() =>
  (inventory.value?.withoutRecipe || []).slice(0, 8),
);
const intents = computed(() => payload.value?.intents || []);
// One row per role, in the team's own order, with the last action the journal
// recorded for it. A role with no line has not worked since the journal began.
const roster = computed(() => payload.value?.roster || []);
// What the programmer actually kept, read from its own ledger. A draft is not
// a module until its suite is green and its hash is written there.
const output = computed(() => payload.value?.output || null);
// Items no observation can reach: writing a file for them changes no status.
const unobservable = computed(
  () => Number(payload.value?.inventory?.totals?.codeUnobservable) || 0,
);
// A shift that missed more than one interval is not "24/7": the screen says it.
const late = computed(() => {
  const now = payload.value;
  if (!now?.running || !now?.nextPassAt || !now?.intervalMs) return false;
  return Date.now() > Number(now.nextPassAt) + Number(now.intervalMs);
});
// The subject registry is a separate read: it measures what the corpora hold,
// so it is not part of the shift's own inventory.
const subjects = ref(null);
// The road map is its own read too: it measures the app against what each item
// declares as its observation, and never against an estimate of effort.
const roadmap = ref(null);
// The MCP token agent's request list: one line per host that answered 401. A
// token typed here is sent to the server-side vault and never comes back.
const tokens = ref(null);
const tokenDrafts = reactive({});
const tokenSchemes = reactive({});

async function load() {
  try {
    const response = await fetch('/api/businesses/steward', { cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.error || `atelier indisponible (${response.status})`;
      return;
    }
    payload.value = body;
    error.value = null;
    void loadSubjects();
    void loadRoadmap();
    void loadTokens();
  } catch (e) {
    error.value = String(e?.message || e);
  }
}

async function loadSubjects() {
  try {
    const response = await fetch('/api/businesses/subjects', { cache: 'no-store' });
    if (response.ok) subjects.value = await response.json();
  } catch {
    // The atelier keeps its own numbers if the registry cannot be read.
  }
}

async function loadRoadmap() {
  try {
    const response = await fetch('/api/businesses/roadmap', { cache: 'no-store' });
    if (response.ok) roadmap.value = await response.json();
  } catch {
    // The atelier keeps its own numbers if the road map cannot be read.
  }
}

async function loadTokens() {
  try {
    const response = await fetch('/api/businesses/integration/tokens', {
      cache: 'no-store',
    });
    if (response.ok) tokens.value = await response.json();
  } catch {
    // The atelier keeps its own numbers if the token list cannot be read.
  }
}

// Asking again is a read of the army's own verdicts: the agent writes its dated
// list, it does not invent a credential.
async function askTokens() {
  busy.value = 'tokens:ask';
  note.value = '';
  error.value = null;
  try {
    const response = await fetch('/api/businesses/integration/tokens', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'ask' }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.error || `refus (${response.status})`;
      return;
    }
    note.value = `Demande écrite : ${body.totals?.hosts || 0} hôte(s), ${
      body.totals?.servers || 0
    } serveur(s) · ${body.file || 'fichier de demandes'}`;
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
    await load();
  }
}

// The host's own consent page: Sextant registers itself as a client, and this
// opens the exact authorization URL. The token comes back to the callback and
// into the vault, never through this screen.
async function authorize(row) {
  busy.value = `auth:${row.host}`;
  note.value = '';
  error.value = null;
  try {
    const response = await fetch('/api/businesses/integration/tokens', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'authorize',
        host: row.host,
        resource: row.endpoint || undefined,
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.url) {
      error.value = body.reason || body.error || `refus (${response.status})`;
      return;
    }
    window.open(body.url, '_blank', 'noopener');
    note.value = `Consentement ouvert pour ${row.host} : autorise l’accès, le jeton revient tout seul dans le coffre.`;
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
  }
}

// The value typed here leaves the browser once, over the same-origin gate; the
// answer says which host was requeued, never what was stored.
async function provideToken(row) {
  const token = String(tokenDrafts[row.host] || '').trim();
  if (!token) {
    error.value = 'jeton vide';
    return;
  }
  busy.value = `token:${row.host}`;
  note.value = '';
  error.value = null;
  try {
    const response = await fetch('/api/businesses/integration/tokens', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        host: row.host,
        token,
        scheme: tokenSchemes[row.host] || undefined,
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.error || `refus (${response.status})`;
      return;
    }
    note.value = body.note || `jeton enregistré pour ${row.host}`;
    tokenDrafts[row.host] = '';
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
    await load();
  }
}

// Loading the modules the road map declares: the sentinelle does it on its own
// pass, this button only asks for it now. The answer says what was loaded and
// what broke — a file in the repository proves nothing by itself.
async function probe() {
  busy.value = 'probe';
  note.value = '';
  error.value = null;
  try {
    const response = await fetch('/api/businesses/roadmap', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'probe' }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.error || `refus (${response.status})`;
      return;
    }
    const probe = body.probe || {};
    note.value = `${probe.inspected || 0} module(s) inspectés · ${probe.ok || 0} chargés · ${
      probe.exercised || 0
    } exercent leur propre suite${
      probe.exercising?.length ? `, ${probe.exercising.length} suite(s) rouge(s)` : ''
    }${probe.broken?.length ? `, ${probe.broken.length} ne se chargent pas` : ''}.`;
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
    await load();
  }
}

// Adopting an item writes a real intention: the shift will measure it at its
// next pass. The screen says which file was written, not just "done".
async function adopt(id) {
  busy.value = `adopt:${id}`;
  note.value = '';
  error.value = null;
  try {
    const response = await fetch('/api/businesses/roadmap', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'adopt', id }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.reason || body.error || `refus (${response.status})`;
      return;
    }
    // What was written is not what matters: what the next pass will do about
    // it. The answer carries the role, so the screen cannot promise a vague
    // "le quart la mesure" while nothing is planned.
    note.value = body.trigger
      ? `Intention écrite : ${body.file} — ${body.trigger.role} ${body.trigger.label} au prochain passage.`
      : `Intention écrite : ${body.file} — aucune action du quart ne la sert.`;
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
    await load();
  }
}

async function act(action) {
  busy.value = action;
  note.value = '';
  error.value = null;
  try {
    const response = await fetch('/api/businesses/steward', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.error || `refus (${response.status})`;
      return;
    }
    if (action === 'run') {
      const done = (body.actions || []).length;
      note.value = body.skipped
        ? `Rien de neuf : ${body.skipped}.`
        : done
          ? `Passage fait : ${done} action(s) — ${(body.actions || [])
              .map((entry) => entry.title)
              .join(' · ')}`
          : 'Passage fait : rien ne manquait.';
      if (body.inventory) payload.value = { ...payload.value, inventory: body.inventory };
    }
    if (body.steward) payload.value = { ...payload.value, ...body.steward };
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
    await load();
  }
}

async function importArchive(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  busy.value = 'import';
  note.value = '';
  error.value = null;
  try {
    const buffer = await file.arrayBuffer();
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < bytes.length; index += 1)
      binary += String.fromCharCode(bytes[index]);
    const response = await fetch('/api/businesses/connectors/archive', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file: btoa(binary) }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.value = body.error || `import refusé (${response.status})`;
      return;
    }
    note.value = `Import : ${body.imported?.length || 0} recette(s)${
      body.rejected?.length ? `, ${body.rejected.length} rejetée(s)` : ''
    }.`;
  } catch (e) {
    error.value = String(e?.message || e);
  } finally {
    busy.value = '';
    if (event.target) event.target.value = '';
  }
}

function onKey(event) {
  if (event.key === 'Escape') emit('close');
}

onMounted(() => {
  void load();
  timer = setInterval(() => void load(), POLL_MS);
  globalThis.window?.addEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  timer = null;
  globalThis.window?.removeEventListener('keydown', onKey);
});
</script>

<template>
  <Teleport to="body">
    <div
      class="st-root"
      role="dialog"
      aria-modal="true"
      :aria-label="t('Atelier du quart de nuit')"
    >
      <header class="st-top">
        <div class="st-title">
          <strong>{{ t('ATELIER · QUART DE NUIT') }}</strong>
          <span>
            {{
              t(
                '{passes} passage(s) · prochain {soon} · équipe de {roles} agents',
                {
                  passes: payload?.passes || 0,
                  soon: soon(payload?.nextPassAt),
                  roles: (payload?.roles || []).length,
                },
              )
            }}
          </span>
        </div>
        <span class="st-live" :class="{ on: payload?.running, late }">
          <i aria-hidden="true"></i>
          {{ payload?.running ? (late ? 'en retard' : '24/7') : 'arrêté' }}
        </span>
        <button
          type="button"
          class="st-btn"
          :disabled="busy !== ''"
          @click="act('run')"
        >
          {{ busy === 'run' ? 'Passage en cours…' : 'Un passage maintenant' }}
        </button>
        <button
          type="button"
          class="st-btn"
          :disabled="busy !== ''"
          @click="act(payload?.running ? 'stop' : 'start')"
        >
          {{ payload?.running ? 'Arrêter' : 'Démarrer' }}
        </button>
        <button
          type="button"
          class="st-close"
          :aria-label="t('Fermer')"
          @click="emit('close')"
        >
          ✕
        </button>
      </header>

      <p v-if="note" class="st-note">{{ note }}</p>
      <p v-if="output" class="st-note st-produced">
        <b>{{ t('PRODUIT') }}</b> —
        {{
          t(
            '{kept} module(s) gardé(s) par le programmeur · {passed} test(s) verts',
            { kept: output.kept, passed: output.testsPassed },
          )
        }}<template v-if="output.testsUncounted">{{
          t(' (+{n} module(s) dont la suite n’est pas chiffrée)', {
            n: output.testsUncounted,
          })
        }}</template>
        {{ t('· {n} tentative(s)', { n: output.attempts }) }}
        <template v-if="output.loaded?.total">
          {{
            t('· {ok}/{total} se chargent pour de vrai', {
              ok: output.loaded.ok,
              total: output.loaded.total,
            })
          }}
          {{
            t('· {n} exercent leur propre suite ({passed} test(s) verts)', {
              n: output.loaded.exercised || 0,
              passed: output.loaded.testsPassed || 0,
            })
          }}
        </template>
        <template v-if="output.lastDetail">{{
          t('· dernier : {detail}', { detail: output.lastDetail })
        }}</template>
      </p>
      <p v-if="output?.loaded?.broken?.length" class="st-note st-warn">
        {{
          t('{n} module(s) gardé(s) ne se chargent plus : {list}', {
            n: output.loaded.broken.length,
            list: output.loaded.broken.map((row) => row.module).join(', '),
          })
        }}
      </p>
      <p v-if="output?.loaded?.failing?.length" class="st-note st-warn">
        {{
          t(
            '{n} module(s) chargent mais leur propre suite échoue : {list}',
            {
              n: output.loaded.failing.length,
              list: output.loaded.failing
                .map((row) => `${row.module} — ${row.error}`)
                .join(' · '),
            },
          )
        }}
      </p>
      <p v-if="unobservable" class="st-note st-warn">
        {{
          t(
            '{n} item(s) de la feuille de route ne déclarent aucune observation : aucun fichier écrit ne peut les faire avancer, donc le programmeur n’en écrit plus un seul pour eux.',
            { n: unobservable },
          )
        }}
      </p>
      <p v-if="!totals.codeTasks" class="st-note">
        {{
          t(
            'Aucun module à écrire : les items qui déclarent un module l’ont déjà, et un brouillon ne change pas un statut.',
          )
        }}
      </p>
      <p v-if="error" class="st-error">{{ error }}</p>

      <div class="st-body">
        <section class="st-block st-wide">
          <header>
            <strong>{{ t('QUI A TRAVAILLÉ — ET QUAND') }}</strong>
            <span class="st-muted">
              {{
                t(
                  'relu toutes les {seconds} s · chaque ligne vient du journal du quart, pas d’un plan',
                  { seconds: POLL_MS / 1000 },
                )
              }}
            </span>
          </header>
          <ul class="st-roster">
            <li
              v-for="row in roster"
              :key="row.id"
              :class="{ idle: !row.lastAt, ko: row.lastOk === false }"
            >
              <b>{{ row.label }}</b>
              <time>{{ row.lastAt ? ago(row.lastAt) : 'pas encore dans le journal' }}</time>
              <span>{{ row.lastTitle || '—' }}</span>
              <em v-if="row.lastAt">{{ when(row.lastAt) }}</em>
            </li>
            <li v-if="!roster.length" class="st-muted">
              {{
                t(
                  'Le journal est vide : le premier passage n’a pas encore eu lieu.',
                )
              }}
            </li>
          </ul>
        </section>

        <section class="st-block">
          <header>
            <strong>{{ t("L'ÉQUIPE") }}</strong>
            <span class="st-muted">{{ payload?.note }}</span>
          </header>
          <ul class="st-roles">
            <li v-for="role in payload?.roles || []" :key="role.id">
              <b>{{ role.label }}</b>
              <p>{{ role.mission }}</p>
            </li>
          </ul>
        </section>

        <section class="st-block">
          <header>
            <strong>{{ t('CE QUI MANQUE') }}</strong>
            <span class="st-muted">
              {{ t("lu dans les recettes et l'état des factions, pas estimé") }}
            </span>
          </header>
          <ul class="st-stats">
            <li>
              <span>{{ t('Pays du carnet') }}</span>
              <strong>{{ fmt(totals.countries) }}</strong>
            </li>
            <li>
              <span>{{ t('Pays avec une recette') }}</span>
              <strong class="good">{{ fmt(totals.withRecipe) }}</strong>
            </li>
            <li>
              <span>{{ t('Pays sans recette') }}</span>
              <strong class="warn">{{ fmt(totals.withoutRecipe) }}</strong>
            </li>
            <li>
              <span>{{ t('Recettes non recoupées') }}</span>
              <strong class="alert">{{ fmt(totals.uncrossChecked) }}</strong>
            </li>
            <li>
              <span>{{ t('Rôles en situation') }}</span>
              <strong class="alert">{{ fmt(totals.blockedRoles) }}</strong>
            </li>
            <li>
              <span>{{ t('Compétences') }}</span>
              <strong>{{ fmt(totals.skills) }}</strong>
            </li>
            <li>
              <span>{{ t('Items à coder') }}</span>
              <strong class="warn">{{ fmt(totals.codeTasks) }}</strong>
            </li>
          </ul>
          <p v-if="totals.codeModel === false" class="st-gate">
            {{
              t(
                'Modèle des agents : non configuré — une seule clé pour toute l’équipe,',
              )
            }}
            <code>ORCAROUTER_API_KEY</code> {{ t('ou') }}
            <code>DEEPSEEK_API_KEY</code> {{ t('dans') }} <code>.env</code>,
            {{
              t(
                'puis redémarrage. Le programmeur attend ; les autres boucles n’en ont pas besoin.',
              )
            }}
          </p>
          <ul v-if="missing.length" class="st-missing">
            <li v-for="row in missing" :key="row.country">
              <b>{{ row.country }}</b>
              <span>{{ row.name || '—' }}</span>
              <em>{{ fmt(row.fiches) }} {{ t('fiche(s)') }}</em>
            </li>
          </ul>
        </section>

        <section class="st-block">
          <header>
            <strong>{{ t('INTENTIONS') }}</strong>
            <span class="st-muted">
              {{
                t(
                  'lues dans data/intentions — le quart n’agit que sur celles qui échouent à une mesure',
                )
              }}
            </span>
          </header>
          <ul class="st-intents">
            <li
              v-for="intent in intents"
              :key="intent.id"
              :class="{ met: intent.met === true, blind: intent.met === null }"
            >
              <b>{{ intent.id }}</b>
              <span>{{ intent.ask }}</span>
              <em v-if="intent.measure">
                {{ intent.measure.name }} = {{ fmt(intent.measure.value) }}
                {{ t('/ attente') }} {{ intent.measure.op }}
                {{ fmt(intent.measure.target) }}
              </em>
              <em v-else>{{ intent.problem }}</em>
            </li>
            <li v-if="!intents.length" class="st-muted">
              {{
                t(
                  'Aucune intention lisible : déposer un .json dans data/intentions.',
                )
              }}
            </li>
          </ul>
        </section>

        <section class="st-block">
          <header>
            <strong>{{ t('SUJETS') }}</strong>
            <span class="st-muted">
              {{
                t(
                  'un sujet est un fichier — couverture = pays où son corpus tient au moins une unité',
                )
              }}
            </span>
          </header>
          <ul class="st-intents">
            <li
              v-for="row in subjects?.subjects || []"
              :key="row.id"
              :class="{ met: row.measured, blind: !row.measured }"
            >
              <b>{{ row.label }}</b>
              <span>{{ row.question }}</span>
              <em v-if="row.measured">
                {{
                  t('{countries}/{reference} pays · {units} unité(s)', {
                    countries: fmt(row.countries),
                    reference: fmt(row.reference),
                    units: fmt(row.units),
                  })
                }}
              </em>
              <em v-else>{{ row.problem }}</em>
            </li>
            <li v-if="!subjects?.subjects?.length" class="st-muted">
              {{
                t('Aucun sujet lisible : déposer un .json dans data/subjects.')
              }}
            </li>
          </ul>
        </section>

        <section class="st-block st-wide st-roadmap-block">
          <header>
            <strong>{{ t('FEUILLE DE ROUTE') }}</strong>
            <span class="st-muted">
              {{
                t(
                  '{shipped}/{items} items prouvés par une mesure · {present} seulement présents dans le dépôt, hors du compte · {blocked} bloqués',
                  {
                    shipped: fmt(roadmap?.totals?.shipped ?? 0),
                    items: fmt(roadmap?.totals?.items ?? 0),
                    present: fmt(
                      (roadmap?.totals?.loaded ?? 0) +
                        (roadmap?.totals?.present ?? 0),
                    ),
                    blocked: fmt(roadmap?.totals?.blocked ?? 0),
                  },
                )
              }}
            </span>
          </header>
          <p class="st-gate">
            {{
              t(
                '{measure} item(s) portent une mesure et peuvent donc changer d’état · {probe} n’ont qu’une sonde ou un fichier, donc ne peuvent pas dépasser « chargé » ou « présent » · {none} n’ont aucune observation déclarée',
                {
                  measure: fmt(roadmap?.totals?.proofs?.measure ?? 0),
                  probe: fmt(
                    (roadmap?.totals?.proofs?.probe ?? 0) +
                      (roadmap?.totals?.proofs?.file ?? 0),
                  ),
                  none: fmt(roadmap?.totals?.proofs?.none ?? 0),
                },
              )
            }}
          </p>
          <p class="st-gate">
            {{
              t(
                '{probed} module(s) chargé(s) par un agent · {exercised} exercent leur propre suite',
                {
                  probed: fmt(roadmap?.evidence?.probed ?? 0),
                  exercised: fmt(roadmap?.totals?.exercised ?? 0),
                },
              )
            }}
            <template v-if="roadmap?.totals?.exercising">{{
              t(' · {n} suite(s) rouge(s)', {
                n: fmt(roadmap.totals.exercising),
              })
            }}</template>
            {{ t('· dernière preuve {at}', { at: when(roadmap?.evidence?.at) }) }}
            <button
              type="button"
              class="st-btn st-adopt"
              :disabled="busy !== ''"
              @click="probe()"
            >
              {{ busy === 'probe' ? 'chargement…' : 'charger les modules maintenant' }}
            </button>
          </p>
          <div class="st-roadmap">
          <div v-for="phase in roadmap?.phases || []" :key="phase.id" class="st-phase">
            <header class="st-phase-top">
              <b>{{ phase.label }}</b>
              <em>{{ phase.window || '—' }}</em>
              <span class="st-bar" :title="`${phase.progress || 0} % des items prouvés`">
                <i :style="{ width: `${phase.progress || 0}%` }"></i>
              </span>
              <span class="st-muted">
                {{ fmt(phase.totals.shipped) }}/{{ fmt(phase.totals.items) }}
              </span>
            </header>
            <p v-if="phase.gate" class="st-gate">
              {{ t('Porte : {gate}', { gate: phase.gate }) }}
            </p>
            <ul class="st-road">
              <li v-for="item in phase.items" :key="item.id" :class="`st-${item.status}`">
                <b>{{ item.title }}</b>
                <span>{{ item.ask }}</span>
                <em>
                  {{ item.reason }}<template v-if="item.source"> · {{ item.source }}</template>
                </em>
                <button
                  v-if="item.adopt?.ok && item.status !== 'shipped' && !item.adopted"
                  type="button"
                  class="st-btn st-adopt"
                  :disabled="busy !== ''"
                  :title="`adopter déclenche : ${item.adopt.trigger?.label || '—'}`"
                  @click="adopt(item.id)"
                >
                  {{
                    busy === `adopt:${item.id}`
                      ? 'adoption…'
                      : `adopter → ${item.adopt.trigger?.role || 'quart'}`
                  }}
                </button>
                <span v-else-if="item.adopted && item.adopt?.ok" class="st-muted">
                  {{
                    t('objectif adopté → {role} :', {
                      role: item.adopt.trigger?.role,
                    })
                  }}
                  {{ item.adopt.trigger?.label }}
                </span>
                <span v-else-if="item.adopted" class="st-muted st-noact">
                  {{ t('adopté, mais aucune action ne le sert :') }}
                  {{ item.adopt?.reason }}
                </span>
                <span
                  v-else-if="(item.intent || item.proof?.measure) && item.status !== 'shipped'"
                  class="st-muted st-noact"
                >
                  {{ t('adoption sans effet :') }} {{ item.adopt?.reason }}
                </span>
              </li>
            </ul>
          </div>
          </div>
          <p v-if="!roadmap?.phases?.length" class="st-muted">
            {{
              t('Aucune phase lisible : déposer un .json dans data/roadmap.')
            }}
          </p>
        </section>

        <section class="st-block st-wide">
          <header>
            <strong>{{ t('JETONS MCP DEMANDÉS') }}</strong>
            <span class="st-muted">
              {{
                t(
                  '{hosts} hôte(s) · {servers} serveur(s) en 401 · {provided} fourni(s)',
                  {
                    hosts: tokens?.totals?.hosts || 0,
                    servers: tokens?.totals?.servers || 0,
                    provided: tokens?.totals?.provided || 0,
                  },
                )
              }}<template v-if="tokens?.at">{{
                t(' · demande du {at}', { at: when(tokens.at) })
              }}</template>
            </span>
          </header>
          <p class="st-gate">
            {{
              t(
                'Un jeton par hôte ouvre tous ses serveurs. Il part dans le coffre chiffré (AES-256-GCM) ; il n’entre ni dans un prompt, ni dans le journal, ni dans le fichier de demandes.',
              )
            }}
            <button
              type="button"
              class="st-btn st-adopt"
              :disabled="busy !== ''"
              @click="askTokens"
            >
              {{ busy === 'tokens:ask' ? 'demande…' : 'redemander tous les jetons' }}
            </button>
          </p>
          <ul v-if="tokens?.hosts?.length" class="st-tokens">
            <li v-for="row in tokens.hosts" :key="row.host">
              <b>{{ row.host }}</b>
              <span>
                {{ t('{n} serveur(s) ·', { n: row.servers }) }}
                {{ Object.keys(row.schemes || {}).join(', ') }}
                <template v-if="row.realm">
                  {{ t(' · realm') }} {{ row.realm }}</template
                >
              </span>
              <em class="st-muted">{{ (row.samples || []).join(' · ') }}</em>
              <em v-if="row.provided" class="st-muted">
                {{ t('jeton fourni ({provider})', { provider: row.provider }) }}
              </em>
              <template v-else>
                <button
                  type="button"
                  class="st-btn st-adopt"
                  :disabled="busy !== ''"
                  :title="`enregistrer Sextant chez ${row.host} et ouvrir sa page de consentement`"
                  @click="authorize(row)"
                >
                  {{ busy === `auth:${row.host}` ? 'ouverture…' : 'se connecter' }}
                </button>
                <input
                  v-model="tokenSchemes[row.host]"
                  class="st-token-scheme"
                  :placeholder="Object.keys(row.schemes || {})[0] || 'Bearer'"
                  :aria-label="`schéma pour ${row.host}`"
                />
                <input
                  v-model="tokenDrafts[row.host]"
                  class="st-token-input"
                  type="password"
                  autocomplete="off"
                  :placeholder="t('jeton')"
                  :aria-label="`jeton pour ${row.host}`"
                  :disabled="busy !== ''"
                />
                <button
                  type="button"
                  class="st-btn st-adopt"
                  :disabled="busy !== '' || !tokenDrafts[row.host]"
                  @click="provideToken(row)"
                >
                  {{ busy === `token:${row.host}` ? 'ajout…' : 'ajouter' }}
                </button>
              </template>
            </li>
          </ul>
          <p v-else class="st-muted">
            {{ tokens?.note || 'L’agent n’a pas encore écrit sa liste.' }}
          </p>
          <p v-if="tokens?.hidden" class="st-muted">
            {{
              t('{n} autre(s) hôte(s) dans {file}', {
                n: tokens.hidden,
                file: tokens.file,
              })
            }}
          </p>
        </section>

        <section class="st-block st-wide">
          <header>
            <strong>{{ t("CE QU'ILS ONT FAIT") }}</strong>
            <span class="st-muted">
              {{
                t('chaque ligne est une action réelle, avec son fichier ou son pays')
              }}
            </span>
          </header>
          <ul v-if="actions.length" class="st-actions">
            <li v-for="(action, index) in actions" :key="`st-act-${index}`" :class="{ ko: !action.ok }">
              <time>{{ when(action.at) }}</time>
              <b>{{ action.role }}</b>
              <span>{{ action.title }}</span>
              <em>{{ action.detail }}</em>
            </li>
          </ul>
          <p v-else class="st-muted">
            {{
              t(
                "Aucune action encore : le premier passage lit l'état et forge ce qui manque.",
              )
            }}
          </p>
        </section>

        <section class="st-block">
          <header>
            <strong>{{ t('COMPÉTENCES') }}</strong>
            <span class="st-muted">{{ payload?.skillRoot }}</span>
          </header>
          <ul class="st-skills">
            <li v-for="skill in skills" :key="skill.slug">
              <b>{{ skill.slug }}</b>
              <span>{{ skill.description || 'sans description' }}</span>
            </li>
            <li v-if="!skills.length" class="st-muted">
              {{ t('Aucune compétence dans ce dossier.') }}
            </li>
          </ul>
        </section>

        <section class="st-block">
          <header>
            <strong>{{ t('RECETTES') }}</strong>
            <span class="st-muted">{{ t('archive ZIP, lecture et réimport') }}</span>
          </header>
          <p class="st-muted">
            {{ t('Chaque recette est un fichier') }}
            <code>&lt;CC&gt;.json</code>. {{ t('Une recette') }}
            <code>crossChecked: false</code>
            {{ t('ne remplit pas le niveau 0.') }}
          </p>
          <div class="st-archive">
            <a class="st-btn" href="/api/businesses/connectors/archive">
              {{ t('Télécharger les recettes (.zip)') }}
            </a>
            <label class="st-btn st-file">
              {{ busy === 'import' ? 'Import…' : 'Importer un .zip' }}
              <input
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                :disabled="busy !== ''"
                @change="importArchive"
              />
            </label>
          </div>
        </section>
      </div>

      <footer class="st-foot">
        <span class="st-muted">
          {{
            t(
              "Le quart de nuit lit, forge et réveille — il ne remplit jamais une fiche et n'invente aucun chiffre.",
            )
          }}
        </span>
        <span class="st-muted">
          {{
            t('Dernier passage {at} · {ms} ms', {
              at: when(payload?.lastPassAt),
              ms: payload?.lastPassMs ?? '—',
            })
          }}
        </span>
      </footer>
    </div>
  </Teleport>
</template>

<style scoped>
.st-root {
  position: fixed;
  inset: 0;
  z-index: 2400;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 22px 14px;
  background:
    radial-gradient(circle at 18% 12%, rgba(56, 254, 220, 0.08), transparent 45%),
    radial-gradient(circle at 82% 78%, rgba(255, 90, 106, 0.07), transparent 42%),
    #04090e;
  color: #cfe3ee;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  overflow: hidden;
}

.st-top {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.st-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-right: auto;
}

.st-title strong {
  font-size: 13px;
  letter-spacing: 0.16em;
  color: #dff6ff;
}

.st-title span,
.st-muted {
  font-size: 11px;
  color: #8fa4b8;
}

.st-live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #8fa4b8;
}

.st-live i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ff5a6a;
}

.st-live.on i {
  background: #4dffa8;
  box-shadow: 0 0 8px #4dffa8;
}

.st-live.late i {
  background: #ffb020;
  box-shadow: 0 0 8px #ffb020;
}

.st-produced b {
  color: #4dffa8;
  letter-spacing: 0.12em;
}

.st-warn {
  color: #ffb020;
}

.st-tokens {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 260px;
  overflow-y: auto;
}

.st-tokens li {
  display: grid;
  grid-template-columns: minmax(130px, 1fr) auto minmax(110px, 1.1fr) 92px 96px 130px 78px;
  align-items: center;
  gap: 8px;
  padding: 3px 6px;
  border-bottom: 1px solid rgba(56, 254, 220, 0.08);
  font-size: 11px;
}

.st-tokens b {
  color: #dff6ff;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.st-token-input,
.st-token-scheme {
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid rgba(56, 254, 220, 0.25);
  background: rgba(4, 9, 14, 0.7);
  color: #cfe3ee;
  font: inherit;
  font-size: 11px;
}

.st-token-scheme {
  color: #8fa4b8;
}

.st-btn {
  border: 1px solid rgba(56, 254, 220, 0.35);
  background: rgba(56, 254, 220, 0.08);
  color: #d8fff7;
  padding: 7px 12px;
  font: inherit;
  font-size: 11px;
  letter-spacing: 0.08em;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
}

.st-btn:hover:not(:disabled) {
  background: rgba(56, 254, 220, 0.16);
}

.st-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.st-file {
  position: relative;
  overflow: hidden;
}

.st-file input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.st-close {
  border: 1px solid rgba(255, 90, 106, 0.4);
  background: transparent;
  color: #ff8b96;
  width: 32px;
  height: 30px;
  cursor: pointer;
  font: inherit;
}

.st-note,
.st-error {
  margin: 0;
  padding: 8px 10px;
  font-size: 11px;
  border-left: 2px solid #4dffa8;
  background: rgba(77, 255, 168, 0.07);
  color: #bfffe0;
}

.st-error {
  border-left-color: #ff5a6a;
  background: rgba(255, 90, 106, 0.08);
  color: #ffc2c9;
}

.st-body {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 12px;
  overflow-y: auto;
  padding-bottom: 4px;
  /* Every row keeps its content height and the body scrolls. Without this, a
     tall block made the other rows shrink under their own text, which painted
     over the neighbouring sections. */
  grid-auto-rows: max-content;
  align-content: start;
}

.st-block {
  border: 1px solid rgba(56, 254, 220, 0.16);
  background: rgba(6, 16, 24, 0.78);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.st-block > header {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.st-block > header strong {
  font-size: 11px;
  letter-spacing: 0.14em;
  color: #9be8ff;
}

.st-wide {
  grid-column: 1 / -1;
}

.st-roles {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}

.st-roles li b {
  color: #dff6ff;
  font-size: 12px;
}

.st-roles li p {
  margin: 2px 0 0;
  font-size: 11px;
  color: #9fb3c4;
}

.st-stats {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 8px;
}

.st-stats li {
  border: 1px solid rgba(143, 164, 184, 0.18);
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.st-stats li span {
  font-size: 10px;
  color: #8fa4b8;
}

.st-stats li strong {
  font-size: 16px;
  color: #dff6ff;
}

.st-stats li strong.good { color: #4dffa8; }
.st-stats li strong.warn { color: #f5cb5c; }
.st-stats li strong.alert { color: #ff8b96; }

.st-missing {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
}

.st-missing li {
  display: grid;
  grid-template-columns: 34px 1fr auto;
  gap: 8px;
  color: #b9c9d6;
}

.st-missing li em {
  color: #8fa4b8;
  font-style: normal;
}

.st-roster {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: minmax(96px, 130px) 130px minmax(0, 1fr) 108px;
  gap: 4px 10px;
  align-items: baseline;
}

.st-roster li {
  display: contents;
}

.st-roster li > * {
  padding: 3px 0;
  border-bottom: 1px solid rgba(143, 164, 184, 0.1);
  font-size: 11px;
  min-width: 0;
}

.st-roster li b {
  color: #9be8ff;
  border-left: 2px solid #4dffa8;
  padding-left: 7px;
}

.st-roster li time {
  color: #4dffa8;
  font-variant-numeric: tabular-nums;
}

.st-roster li span {
  color: #dff6ff;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.st-roster li em {
  color: #7f95a8;
  font-style: normal;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.st-roster li.idle > * {
  color: #6b7f90;
}

.st-roster li.idle b {
  border-left-color: #4a5f72;
  color: #8fa4b8;
}

.st-roster li.ko b {
  border-left-color: #ff5a6a;
}

.st-roster li.ko time {
  color: #ff8b96;
}

.st-actions {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 260px;
  overflow-y: auto;
}

.st-actions li {
  display: grid;
  grid-template-columns: 108px 82px 1fr;
  gap: 8px;
  padding: 5px 7px;
  border-left: 2px solid #4dffa8;
  font-size: 11px;
  background: rgba(77, 255, 168, 0.04);
}

.st-actions li.ko {
  border-left-color: #ff5a6a;
  background: rgba(255, 90, 106, 0.05);
}

.st-actions li time {
  color: #7f95a8;
  font-variant-numeric: tabular-nums;
}

.st-actions li b {
  color: #9be8ff;
}

.st-actions li span {
  color: #dff6ff;
}

.st-actions li em {
  grid-column: 3 / -1;
  color: #9fb3c4;
  font-style: normal;
}

.st-skills {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 200px;
  overflow-y: auto;
}

.st-skills li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
}

.st-skills li b {
  color: #dff6ff;
}

.st-skills li span {
  color: #9fb3c4;
}

.st-archive {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.st-foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid rgba(143, 164, 184, 0.14);
  padding-top: 8px;
  flex-wrap: wrap;
}

.st-intents {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 240px;
  overflow-y: auto;
}

.st-intents li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 7px;
  border-left: 2px solid #f5cb5c;
  font-size: 11px;
}

.st-intents li b {
  color: #dff6ff;
}

.st-intents li span {
  color: #b9c9d6;
}

.st-intents li em {
  color: #8fa4b8;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.st-intents li.met {
  border-left-color: #4dffa8;
}

.st-intents li.blind {
  border-left-color: #ff5a6a;
}

.st-phase {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 0;
  border-top: 1px solid rgba(143, 164, 184, 0.12);
}

.st-phase-top {
  display: grid;
  grid-template-columns: minmax(140px, 1fr) 90px 120px 54px;
  align-items: center;
  gap: 8px;
}

.st-phase-top b {
  color: #dff6ff;
  font-size: 12px;
}

.st-phase-top em {
  color: #7f95a8;
  font-size: 11px;
  font-style: normal;
}

.st-bar {
  display: block;
  height: 5px;
  background: rgba(143, 164, 184, 0.18);
  border-radius: 3px;
  overflow: hidden;
}

.st-bar i {
  display: block;
  height: 100%;
  background: #4dffa8;
}

.st-gate {
  margin: 0;
  color: #8fa4b8;
  font-size: 11px;
}

/* One scroller for the whole road map. Six inner lists each with their own
   max-height pushed the block taller than its grid row, and the overflow painted
   over the neighbour sections: the block scrolls, it does not spill. The grid
   row shrinks every block to fit the panel, so this one keeps a readable floor
   and lets its own content scroll. */
.st-roadmap-block {
  min-height: 360px;
  max-height: 460px;
}

.st-roadmap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}

.st-road {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.st-road li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 7px;
  border-left: 2px solid #8fa4b8;
  font-size: 11px;
}

.st-road li b {
  color: #dff6ff;
}

.st-road li span {
  color: #b9c9d6;
}

.st-road li em {
  color: #8fa4b8;
  font-style: normal;
}

.st-road li.st-shipped {
  border-left-color: #4dffa8;
}

.st-road li.st-partial {
  border-left-color: #f5cb5c;
}

.st-road li.st-loaded {
  border-left-color: #9be8ff;
}

.st-road li.st-present {
  border-left-color: #4a5f72;
}

.st-road li.st-broken {
  border-left-color: #ff5a6a;
  background: rgba(255, 90, 106, 0.05);
}

.st-road li.st-todo {
  border-left-color: #9be8ff;
}

.st-road li.st-blocked {
  border-left-color: #ff5a6a;
}

.st-road li.st-unmeasured {
  border-left-color: #6b7f90;
}

.st-adopt {
  align-self: flex-start;
  margin-top: 2px;
  padding: 2px 8px;
  font-size: 10px;
}

code {
  color: #9be8ff;
}
</style>
