<!--
  NON MONTÉ — décision en attente.

  Ce panneau (26 chemins `/api/…`, dont huit sondés toutes les 6 s) n'est
  importé par aucun fichier de `src/` : la page principale ne le monte pas, et
  le panneau AGENTS 24/7 du rail garde son lien StarNet. Il ne peut donc pas
  revenir dans une page qui doit marcher sans serveur sans une décision.

  Le relevé cuit est prêt : `public/data/agent-ops.json`, écrit au build par
  `scripts/export-agent-ops-snapshot.mjs` depuis le registre local. S'il est
  monté un jour, il lit ce relevé et affiche une phrase quand le serveur est
  absent ; en attendant, ce fichier reste tel quel. Décision : Jules.
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { probeServerPresence } from '../../../mechanics/serverPresence.js';
import { t } from '../../../i18n/index.js';

// The 24/7 operations screen: what the platform's agents are collecting right
// now, what they have written, and where they are thin. Every figure comes back
// from an existing owner route — nothing is computed client-side except the
// percentages and the elapsed times, and a route that fails is reported as a
// failure rather than shown as zero.
//
// Polls every 6 s while the panel is open; stops when the view unmounts.

const POLL_MS = 6000;
// Phrase unique d'un site publié : le livre local n'est pas dans le paquet.
const SANS_SERVEUR = t(
  'Ce site est publié sans serveur : le registre local n’est pas ici, seul le relevé cuit reste lisible.',
);
// The registers route rebuilds the whole country plan, so it is the expensive
// one: fetched at most once a minute, never twice at once. At 6 s it took over
// ten seconds to answer here and the overlapping polls starved every other
// route, which left the grid at zero.
const REGISTERS_TTL_MS = 60_000;

const platform = ref(null);
const army = ref(null);
const integration = ref(null);
const macro = ref(null);
const macroWorld = ref(null);
const regions = ref(null);
const countryMacro = ref(null);
const micro = ref(null);
// The book counted per country, and the two live feeds. Their failure is the
// feed's own state, not the panel's: a missing AIS key must not turn the whole
// panel into an error banner.
const registers = ref(null);
const vessels = ref(null);
const flights = ref(null);
const feedErrors = ref({});
const error = ref(null);
// Un relevé cuit remplace la sonde quand la page est servie sans serveur.
const sansServeur = ref(false);
const releve = ref(null);
const busy = ref('');
const updatedAt = ref(null);
// The archive the panel asks the model to classify, and what the last command
// answered: a message in the panel beats a result only the terminal saw.
const classifySource = ref('');
const lastAction = ref('');
let timer = null;
let registersAt = 0;
let registersInFlight = false;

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
const pct = (part, total) => {
  const whole = Number(total);
  if (!Number.isFinite(whole) || whole <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((Number(part) / whole) * 100)));
};
const minutes = (value) => {
  const total = Number(value);
  if (!Number.isFinite(total)) return '—';
  if (total < 1) return `${Math.round(total * 60)} s`;
  if (total < 60) return `${Math.round(total)} min`;
  return `${Math.round(total / 60)} h`;
};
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

async function getJson(path) {
  const response = await fetch(path, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} · ${path}`);
  return response.json();
}

async function getJsonTolerant(path) {
  const response = await fetch(path, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    return { error: payload.error || `HTTP ${response.status}`, status: response.status };
  return payload;
}

async function loadRegisters() {
  if (registersInFlight) return;
  if (registers.value && Date.now() - registersAt < REGISTERS_TTL_MS) return;
  registersInFlight = true;
  try {
    const payload = await getJsonTolerant('/api/businesses/registers');
    if (payload?.book) {
      registers.value = payload;
      registersAt = Date.now();
      feedErrors.value = { ...feedErrors.value, registers: null };
    } else {
      registersAt = 0;
      feedErrors.value = {
        ...feedErrors.value,
        registers: payload?.error || 'HTTP',
      };
    }
  } finally {
    registersInFlight = false;
  }
}

async function load() {
  const results = await Promise.allSettled([
    getJson('/api/businesses/platform'),
    getJson('/api/businesses/army'),
    getJson('/api/businesses/integration'),
    getJson('/api/macro/coverage'),
    getJson('/api/macro/world/status'),
    getJson('/api/macro/regions/points?limit=1'),
    getJson('/api/businesses/agents'),
    getJson('/api/macro/countries/status'),
  ]);
  const [p, a, i, m, w, r, g, c] = results;
  if (p.status === 'fulfilled') platform.value = p.value;
  if (a.status === 'fulfilled') army.value = a.value;
  if (i.status === 'fulfilled') integration.value = i.value;
  if (m.status === 'fulfilled') macro.value = m.value;
  if (w.status === 'fulfilled') macroWorld.value = w.value;
  if (r.status === 'fulfilled') regions.value = r.value;
  if (g.status === 'fulfilled') micro.value = g.value;
  if (c.status === 'fulfilled') countryMacro.value = c.value;
  const extras = await Promise.allSettled([
    getJsonTolerant('/api/vessels'),
    getJsonTolerant('/api/flights'),
  ]);
  const [ves, fl] = extras.map((result) =>
    result.status === 'fulfilled'
      ? result.value
      : { error: result.reason?.message || String(result.reason) },
  );
  vessels.value = ves || null;
  flights.value = fl || null;
  feedErrors.value = {
    registers: feedErrors.value.registers || null,
    vessels: ves?.error || null,
    flights: fl?.error || null,
  };
  void loadRegisters();
  // The two sections below start empty and would keep their dashes forever if
  // the first call landed while the dev server was restarting: retry until each
  // has answered once.
  if (!bulk.value) void loadBulk();
  if (!mergeReport.value) void loadMergeReport();
  void loadCompleteness();
  const failures = results.filter((result) => result.status === 'rejected');
  // One sentence, never a list of codes and URLs.
  error.value = failures.length
    ? t('{count} section(s) n’ont pas répondu. Les autres chiffres sont à jour.', {
        count: failures.length,
      })
    : null;
  updatedAt.value = Date.now();
  const sources = platform.value?.bulkSources || [];
  if (!classifySource.value && sources.length)
    classifySource.value = sources[0].id;
}

/** What a command answered, in one line the panel can show. */
function report(tag, payload) {
  if (tag === 'acquisition') {
    if (payload.action === 'cycle')
      return `${fmt(payload.selected?.length)} pays traités · ${fmt(payload.acquisition?.imported)} lignes importées`;
    return `Armée d’acquisition · ${payload.acquisition?.running ? 'en marche' : 'arrêtée'}`;
  }
  if (tag === 'classify') {
    if (payload.started)
      return `${t('Classement lancé')} · ${payload.source} · ${t('suivi dans la ligne IA')}`;
    const result = payload.result || {};
    if (!result.ok)
      return `${t('Classement impossible')} · ${result.reason || t('raison inconnue')}`;
    return `${fmt(result.industries)} ${t('activités classées')} · ${fmt(result.updated)} ${t('fiches')} · ${result.model || '—'}`;
  }
  if (tag === 'import-all') {
    const data = payload.summary || {};
    const failed = (data.results || []).filter((row) => !row.ok);
    return [
      `${fmt(data.imported)} ${t('archive(s) intégrée(s)')}`,
      failed.length
        ? `${failed.length} ${t('échec(s)')} : ${failed.map((row) => `${row.id} — ${row.reason}`).join(' · ')}`
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return '';
}

async function act(path, body, tag) {
  busy.value = tag;
  error.value = null;
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
    lastAction.value = report(tag, payload);
    await load();
  } catch (failure) {
    error.value = failure.message;
    lastAction.value = `${t('Échec')} · ${failure.message}`;
  } finally {
    busy.value = '';
  }
}

// Three operations that used to need a terminal: merging the sources into one
// golden record per company, turning blocked MCP servers into runnable
// recipes, and downloading+importing a bulk archive. Each reports what it did,
// and the merge only writes when the operator asks for the write.
const mergeReport = ref(null);
const mergeBusy = ref(false);
// What the census holds versus what the book carries, per source. A source
// truncated by the old 50 000-row promotion used to be indistinguishable from a
// complete register here; the badge is the difference.
const completeness = ref(null);
// What the book actually reconciled, not what it stacked: every absorbed row
// survives as a reversible alias, so this count is the proof of a merge.
const consolidation = ref(null);

async function loadCompleteness() {
  const payload = await getJsonTolerant('/api/businesses/completeness');
  if (payload?.sources) completeness.value = payload;
  const merged = await getJsonTolerant('/api/businesses/consolidation');
  if (merged && 'aliases' in merged) consolidation.value = merged;
}

const completenessRows = computed(() =>
  (completeness.value?.sources || []).filter(
    (row) => row.totalInCensus > 0 || row.promoted > 0 || row.attempts > 0,
  ),
);

function completenessLabel(row) {
  if (row.status === 'complete') return t('complet');
  if (row.status === 'truncated') return t('tronqué');
  if (row.status === 'blocked') return t('bloqué');
  if (row.status === 'absent') return t('absent');
  return row.status;
}
const recipes = ref(null);
const bulk = ref(null);
const downloadId = ref('');
const downloadBusy = ref(false);

async function postJson(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

/** The analysis is read-only (the GET route always is): run it on open so the
 * section shows real figures instead of three dashes. */
async function loadMergeReport() {
  const payload = await getJsonTolerant('/api/businesses/merge');
  if (payload?.clusters !== undefined) mergeReport.value = payload;
}

const dossiers = ref(null);
const dossier = ref(null);
const exploreBusy = ref(false);

/** Run the level-0 agent for a few jurisdictions, then show what it read. */
async function exploreCountryNow() {
  exploreBusy.value = true;
  error.value = null;
  try {
    const payload = await postJson('/api/businesses/country/US/explore', { limit: 6 });
    lastAction.value = `${fmt(payload.visited)} ${t('juridiction(s) lue(s)')} · ${fmt(payload.total)} ${t('au dossier')}`;
    await loadDossiers();
  } catch (failure) {
    error.value = failure.message;
  } finally {
    exploreBusy.value = false;
  }
}

/** Level 0 of the ladder: through which jurisdictions a country publishes its
 * register, what is free, what is sold, and what nobody has looked at yet.
 * The answer changes only when the explorer writes a dossier, so it is read
 * once on open instead of on every poll. */
async function loadDossiers() {
  const list = await getJsonTolerant('/api/businesses/country/dossiers');
  if (list?.dossiers) dossiers.value = list;
  const unitedStates = await getJsonTolerant('/api/businesses/country/US/dossier');
  if (unitedStates?.jurisdictions) dossier.value = unitedStates;
}

async function runMerge(dryRun) {
  mergeBusy.value = true;
  error.value = null;
  try {
    const payload = await postJson('/api/businesses/merge', { dryRun });
    lastAction.value = dryRun
      ? `${fmt(payload.clusters)} ${t('groupe(s)')} · ${fmt(payload.absorbed)} ${t('fiche(s) à absorber')}`
      : `${fmt(payload.written)} ${t('fusion(s)')} · ${fmt(payload.absorbed)} ${t('fiche(s) absorbée(s)')} · ${fmt(payload.remaining)} ${t('restantes')}`;
    if (dryRun) mergeReport.value = payload;
    else {
      // The POST answers with the plan it just executed: keeping it would show
      // "12 groupes" beside the 12 rows it already absorbed. The book is the
      // only source of truth after a write.
      await load();
      await loadMergeReport();
    }
  } catch (failure) {
    error.value = failure.message;
    lastAction.value = `${t('Échec')} · ${failure.message}`;
  } finally {
    mergeBusy.value = false;
  }
}

/**
 * Show one country's own companies on the globe, or go back to the world.
 * The Business Intelligence layer owns its points; this panel only asks the
 * manager for it, exactly as the intel panel turns a market layer on.
 */
async function scopeGlobe(country) {
  const manager = globalThis.window?.__godsEyeView?.dataManager;
  const layer = manager?.layers?.get?.('business-intel')?.module;
  if (!layer?.setScope) return;
  layer.setScope({ country: country || null });
  await manager.setEnabled?.('business-intel', true, { origin: 'panel' });
  // The layer frames a country on scope change, but enabling it afterwards
  // races that first load: ask once more, explicitly.
  if (country) layer.frame?.();
  lastAction.value = country
    ? `${t('Globe limité à')} ${country}`
    : t('Globe : toutes les entreprises');
}

async function writeRecipes() {
  busy.value = 'recipes';
  error.value = null;
  try {
    const payload = await postJson('/api/businesses/sources/mcp/recipes', {});
    recipes.value = payload;
    lastAction.value = `${fmt(payload.written)} ${t('fichiers écrits')} · ${payload.dir}`;
  } catch (failure) {
    error.value = failure.message;
    lastAction.value = `${t('Échec')} · ${failure.message}`;
  } finally {
    busy.value = '';
  }
}

async function loadBulk() {
  const payload = await getJsonTolerant('/api/businesses/bulk');
  if (payload?.directories) bulk.value = payload;
}

async function downloadArchive() {
  if (!downloadId.value) return;
  downloadBusy.value = true;
  error.value = null;
  try {
    const payload = await postJson('/api/businesses/bulk/download', {
      id: downloadId.value,
    });
    const imported = payload.import || {};
    lastAction.value = `${downloadId.value} · ${Math.round((payload.bytes || 0) / 1e6)} Mo · ${fmt(imported.extracted)} ${t('lignes lues')} · ${fmt(imported.written)} ${t('écrites')}`;
    await load();
  } catch (failure) {
    error.value = failure.message;
    lastAction.value = `${t('Échec')} · ${failure.message}`;
  } finally {
    downloadBusy.value = false;
  }
}

// The products the server can fetch itself: manual products have no stable
// URL, and a blocked one would only fail after the click.
const downloadProducts = computed(() => {
  const blocked = new Set(
    (bulk.value?.blockedProducts || []).map((entry) => entry.id || entry),
  );
  // A manual product has no stable URL; a blocked one would only fail after
  // the click. Everything else the server can fetch itself.
  return (bulk.value?.directories || []).filter(
    (product) =>
      product?.id &&
      product?.download?.type !== 'manual' &&
      !blocked.has(product.id),
  );
});

const harvest = computed(() => platform.value?.agents?.harvest || null);
const enrich = computed(() => platform.value?.agents?.enrich || null);
const book = computed(() => platform.value?.book || {});
// The book's own count per country: this is what the "Entreprises" counter
// adds up. The platform carries it (one GROUP BY), so the country grid never
// waits for the registers' slower country plan — otherwise the grid shows "—"
// while the KPI above shows 140 651 and the sentence reads "0 fiches ont un
// pays". The registers payload is only a fallback.
const bookByCountry = computed(
  () => platform.value?.book?.byCountry || registers.value?.book?.byCountry || {},
);
const bookCountryTotal = computed(() =>
  Object.values(bookByCountry.value).reduce(
    (sum, value) => sum + (Number(value) || 0),
    0,
  ),
);
const bookWithoutCountry = computed(() =>
  Math.max(0, (Number(book.value.total) || 0) - bookCountryTotal.value),
);
const fiches = (country) => Number(bookByCountry.value[country]) || 0;
// The army that actually collects country by country. `/api/businesses/army`
// is the legacy headquarters, kept for comparison; the acquisition army
// (218 units, one per country) is the one the platform runs by default.
const acquisition = computed(() => platform.value?.acquisition || null);
const queuePending = computed(() =>
  (platform.value?.queue || [])
    .filter((entry) => entry.status === 'pending')
    .reduce((total, entry) => total + (Number(entry.total) || 0), 0),
);
const queueDue = computed(() => Number(platform.value?.queueDue) || 0);
const live = computed(
  () =>
    Boolean(platform.value?.running) &&
    (Boolean(acquisition.value?.running) ||
      Boolean(army.value?.running) ||
      Boolean(macroWorld.value?.running)),
);

const kpis = computed(() => [
  {
    label: t('Entreprises'),
    value: fmt(book.value.total),
    note: `${fmt(book.value.located)} ${t('localisées')}`,
  },
  {
    label: t('Enrichies'),
    value: fmt(book.value.enriched),
    note: `${fmt(book.value.blocked)} ${t('bloquées')}`,
  },
  {
    label: t('File de collecte'),
    value: fmt(queuePending.value),
    note: `${fmt(queueDue.value)} ${t('dues maintenant')}`,
  },
  {
    label: t('Armée pays'),
    value: `${fmt(acquisition.value?.runs)} ${t('cycles')}`,
    note: `${fmt(acquisition.value?.countries)} ${t('unités')} · ${fmt(acquisition.value?.due)} ${t('dues')}`,
  },
  {
    label: t('Intégration'),
    value: fmt(integration.value?.candidates),
    note: `${fmt(integration.value?.reviewing)} ${t('en revue')}`,
  },
  {
    label: t('Points macro'),
    value: compact(
      (Number(macro.value?.points) || 0) + (Number(regions.value?.total) || 0),
    ),
    note: t('monde entier'),
  },
]);

// Every country unit, with the two counts the panel shows side by side:
// `fiches` is what the country contributed to the book (the "Entreprises"
// counter), `census.imported` is how many raw register rows were read. Sorted
// on the book, so the grid adds up to the counter above it.
const rankedUnits = computed(() =>
  (acquisition.value?.countriesStatus || [])
    .map((unit) => ({ ...unit, fiches: fiches(unit.country) }))
    .sort(
      (left, right) =>
        right.fiches - left.fiches ||
        (Number(right.census?.imported) || 0) -
          (Number(left.census?.imported) || 0) ||
        String(left.country).localeCompare(String(right.country)),
    ),
);
const armyUnits = computed(() => rankedUnits.value);

// A chip opens one unit's own detail instead of stacking every figure in a
// tooltip: the grid stays scannable and the numbers are readable without a
// hover, which is what a touch screen never gets.
const selectedCountry = ref('');
const selectedUnit = computed(
  () =>
    armyUnits.value.find((unit) => unit.country === selectedCountry.value) ||
    null,
);
const toggleUnit = (country) => {
  selectedCountry.value = selectedCountry.value === country ? '' : country;
};
const censusModeLabel = (mode) =>
  mode === 'national' ? t('registre national') : t('échelons administratifs');
const levelLabel = (key) =>
  ({
    state: t('États / régions'),
    region: t('Régions'),
    department: t('Départements / comtés'),
    city: t('Villes / communes'),
    neighbourhood: t('Quartiers'),
  })[key] || key || '—';
// Macro points the country's own integration army put on the globe.
const macroPoints = (country) =>
  Number(countryMacro.value?.byCountry?.[country]?.points) || 0;
// The census stores the machine's own abort message ("terminated") as its last
// error, and parks an exhausted retry at Number.MAX_SAFE_INTEGER. Both are
// translated instead of being printed raw in the unit's detail.
const errorLabel = (value) => {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^(terminated|aborted|the operation was aborted)/i.test(text))
    return t('interrompu (cycle abandonné ou serveur redémarré)');
  return text;
};
const attemptLabel = (value) => {
  const stamp = Number(value) || (value ? Date.parse(value) : 0);
  if (!stamp) return '—';
  if (stamp > Date.now() + 10 * 365 * 86_400_000) return t('non planifiée');
  return soon(stamp);
};

// The detail table keeps only the twelve biggest contributors; the chip grid
// above shows the whole army.
const acquisitionCountries = computed(() => rankedUnits.value.slice(0, 12));

// The two live feeds are not scheduled armies: they stream positions while a
// key is configured, so their "units" are the contacts seen right now.
const flightCount = computed(() => {
  const states = flights.value?.states;
  const rows = flights.value?.rows;
  if (Array.isArray(states)) return states.length;
  if (Array.isArray(rows)) return rows.length;
  return null;
});
const vesselCount = computed(() =>
  Array.isArray(vessels.value?.rows) ? vessels.value.rows.length : null,
);
// A live feed reports its own state; a numeric status from the adapter (503)
// or a missing key is not something to print raw in a chip.
const feedState = (payload, failed) => {
  if (failed) return t('indisponible');
  if (!payload) return t('veille');
  const status = String(payload.status || '').toLowerCase();
  if (!status || status === 'live' || status === 'connected') return t('live');
  if (status === 'missing-key') return t('clé absente');
  return t('indisponible');
};

// Every army the platform runs, one row per data type. The country registers
// are only the first: integration, both macro echelons, the regional snapshot
// and the live map feeds each have their own units, cycle and state.
const armies = computed(() => {
  const acq = acquisition.value;
  const int = integration.value;
  const world = macroWorld.value;
  const country = countryMacro.value;
  const region = regions.value;
  const feed = feedErrors.value;
  const rows = [
    {
      id: 'acquisition',
      label: t('Registres pays'),
      on: Boolean(acq?.running),
      state: acq?.running ? t('en cours') : t('arrêtée'),
      units: `${fmt(acq?.countries)} ${t('unités')}`,
      cycle: `${minutes((acq?.intervalMs || 0) / 60000)} / ${t('cycle')}`,
      detail: `${fmt(acq?.runs)} ${t('passes')} · ${fmt(acq?.due)} ${t('dues')} · ${compact(acq?.imported)} ${t('lignes brutes')}`,
    },
    {
      id: 'integration',
      label: t('Intégration pays'),
      on: Boolean(int?.running),
      state: int?.running ? t('en cours') : t('arrêtée'),
      units: `${fmt(int?.countries)} ${t('équipes')}`,
      cycle: `${fmt(int?.runs)} ${t('passes')}`,
      detail: `${fmt(int?.candidates)} ${t('candidats')} · ${fmt(int?.queued)} ${t('en file')} · ${fmt(int?.needsConnector)} ${t('connecteur requis')}`,
    },
    {
      id: 'macro-world',
      label: t('Macro mondiale'),
      on: Boolean(world?.running),
      state: world?.running ? t('en cours') : t('veille'),
      units: `${fmt(world?.countries)} ${t('pays')}`,
      cycle: `${minutes((world?.intervalMs || 0) / 60000)} / ${t('cycle')}`,
      detail: `${fmt(world?.runs)} ${t('passes')} · ${fmt(world?.sources)} ${t('sources')} · ${t('prochain')} ${soon(world?.nextRunAt)}`,
    },
    {
      id: 'macro-country',
      label: t('Macro infranationale'),
      on: Number(country?.points) > 0,
      state: country?.available ? t('en cours') : t('veille'),
      units: `${fmt(country?.countries)} ${t('pays')}`,
      cycle: `${fmt(country?.sources)} ${t('jeux')}`,
      detail: `${fmt(country?.points)} ${t('points')} · ${t('dernier')} ${ago(country?.lastImportAt)}`,
    },
    {
      id: 'regions',
      label: t('Régions NUTS 3'),
      on: Boolean(region?.available) && !region?.stale,
      state: region?.stale ? t('périmé') : t('en cours'),
      units: `${fmt(region?.total)} ${t('régions')}`,
      cycle: 'Eurostat GISCO',
      detail: `${t('généré')} ${ago(region?.generatedAt)}`,
    },
    {
      id: 'micro',
      label: t('Micro du compte'),
      on: microAgents.value.length > 0,
      state: microAgents.value.length ? t('en cours') : t('aucun agent'),
      units: `${fmt(microAgents.value.length)}${micro.value?.limits?.agents ? `/${fmt(micro.value.limits.agents)}` : ''} ${t('agents')}`,
      cycle: micro.value?.plan ? `${t('plan')} ${micro.value.plan}` : '—',
      detail: `${fmt(findings.value.length)} ${t('pistes')} · ${micro.value?.account || '—'}`,
    },
    {
      id: 'flights',
      label: t('Vols · OpenSky'),
      on: flightCount.value !== null && !feed.flights,
      warn: Boolean(feed.flights),
      state: feedState(flights.value, feed.flights),
      units: flightCount.value === null ? '—' : `${fmt(flightCount.value)} ${t('appareils')}`,
      cycle: t('flux temps réel'),
      detail: feed.flights || t('positions autour de la vue'),
    },
    {
      id: 'vessels',
      label: t('Navires · AISStream'),
      on: vesselCount.value !== null && !feed.vessels,
      warn: Boolean(feed.vessels),
      state: feedState(vessels.value, feed.vessels),
      units: vesselCount.value === null ? '—' : `${fmt(vesselCount.value)} ${t('navires')}`,
      cycle: t('flux temps réel'),
      detail: feed.vessels || t('positions reçues par websocket'),
    },
  ];
  return rows;
});

// The integration army reports its own internal state in English; the panel is
// in French, and a chip reading "working" says nothing about progress.
const teamStatusLabel = (status) =>
  ({
    working: 'en cours',
    queued: 'en attente',
    reviewing: 'en revue',
    ready: 'prête',
    integrated: 'intégrée',
    blocked: 'bloquée',
    idle: 'au repos',
  })[status] ||
  status ||
  '—';

const censusStatusLabel = (status) =>
  ({
    complete: 'complet',
    partial: 'partiel',
    national: 'national',
    'active-only': 'actifs seulement',
    aggregate: 'agrégat',
    candidate: 'candidat',
    blocked: 'bloqué',
    pending: 'en attente',
    absent: 'absent',
  })[status] ||
  status ||
  '—';

const teams = computed(() => (integration.value?.topTeams || []).slice(0, 6));

const granularities = computed(() => {
  const entries = Object.entries(macro.value?.coverage?.byGranularity || {});
  const total = entries.reduce((sum, [, count]) => sum + Number(count || 0), 0);
  return entries
    .map(([id, count]) => ({
      id,
      count: Number(count) || 0,
      share: pct(count, total),
    }))
    .sort((left, right) => right.count - left.count);
});

const macroCountries = computed(() => {
  const entries = Object.entries(macro.value?.coverage?.byCountry || {});
  const total = entries.reduce((sum, [, count]) => sum + Number(count || 0), 0);
  return entries
    .map(([code, count]) => ({
      code,
      count: Number(count) || 0,
      share: pct(count, total),
    }))
    .sort((left, right) => right.count - left.count);
});

const activity = computed(() => {
  const entries = [
    {
      at: harvest.value?.lastRunAt,
      label: t('Agent 1 · collecte'),
      detail: `${fmt(harvest.value?.cycles)} ${t('cycles')} · ${fmt(harvest.value?.found)} ${t('trouvées')}`,
    },
    {
      at: enrich.value?.lastRunAt,
      label: t('Agent 2 · enrichissement'),
      detail: `${fmt(enrich.value?.cycles)} ${t('cycles')} · ${fmt(enrich.value?.updated)} ${t('enrichies')}`,
    },
    {
      at: acquisition.value?.lastRunAt,
      label: t('Armée d’acquisition'),
      detail: `${fmt(acquisition.value?.runs)} ${t('cycles')} · ${fmt(acquisition.value?.census?.complete)} ${t('recensements complets')} · ${fmt(acquisition.value?.imported)} ${t('lignes')}`,
    },
    {
      at: army.value?.lastRunAt,
      label: t('État-major pays'),
      detail: `${fmt(army.value?.runs)} ${t('cycles')} · ${fmt(army.value?.visited)} ${t('pays visités')}`,
    },
    {
      at: integration.value?.lastRunAt,
      label: t('Armée d’intégration'),
      detail: `${fmt(integration.value?.runs)} ${t('cycles')} · ${fmt(integration.value?.queued)} ${t('en attente')}`,
    },
    {
      at: macroWorld.value?.lastRunAt,
      label: t('Macro mondiale'),
      detail: `${fmt(macroWorld.value?.countries)} ${t('pays')} · ${fmt(macroWorld.value?.sources)} ${t('sources')}`,
    },
    {
      at: regions.value?.generatedAt,
      label: t('Macro régionale'),
      detail: `${fmt(regions.value?.total)} ${t('régions NUTS 3')}`,
    },
  ];
  return entries
    .filter((entry) => entry.at)
    .sort((left, right) => {
      const leftStamp = typeof left.at === 'number' ? left.at : Date.parse(left.at);
      const rightStamp =
        typeof right.at === 'number' ? right.at : Date.parse(right.at);
      return (rightStamp || 0) - (leftStamp || 0);
    });
});

const countrySources = computed(() => countryMacro.value?.recent || []);

// Loading progress per register and per country, read from the local database.
// One row per source first: a hundred register pages must not push the file
// download, the MCP attempt or the AI classification out of the list.
const loads = computed(() => {
  const all = platform.value?.loads || [];
  const seen = new Set();
  const pinned = [];
  for (const row of all) {
    if (seen.has(row.source)) continue;
    seen.add(row.source);
    pinned.push(row);
  }
  const rest = all.filter((row) => !pinned.includes(row));
  return [...pinned, ...rest].slice(0, 12);
});
const loadCount = computed(() => (platform.value?.loads || []).length);
const bulkSources = computed(() => platform.value?.bulkSources || []);
const loadTotals = computed(() =>
  (platform.value?.loads || []).reduce(
    (totals, row) => ({
      extracted: totals.extracted + (Number(row.extracted) || 0),
      total: totals.total + (Number(row.total) || 0),
    }),
    { extracted: 0, total: 0 },
  ),
);
const loadPct = (row) => {
  const total = Number(row.total);
  if (!Number.isFinite(total) || total <= 0) return null;
  return Math.min(100, Math.round(((Number(row.extracted) || 0) / total) * 100));
};
const byteLabel = (value) => {
  const size = Number(value) || 0;
  if (size >= 1024 ** 3) return `${(size / 1024 ** 3).toFixed(1)} Go`;
  if (size >= 1024 ** 2) return `${(size / 1024 ** 2).toFixed(0)} Mo`;
  if (size >= 1024) return `${(size / 1024).toFixed(0)} Ko`;
  return `${size} o`;
};
const loadValue = (row, value) =>
  row.unit === 'octets' ? byteLabel(value) : fmt(value);
const loadUnit = (row) =>
  row.unit === 'octets'
    ? t('octets')
    : row.unit === 'jeux'
      ? t('jeux')
      : row.unit === 'industries'
        ? t('activités')
        : t('lignes');
const loadStatus = (status) =>
  ({
    running: t('chargement'),
    queued: t('en file'),
    idle: t('veille'),
    done: t('terminé'),
    blocked: t('bloqué'),
  })[status] || status;

// One row per country: candidates the team found, how many datasets it
// integrated, and the points that actually reached the globe.
const countryRows = computed(() => {
  const rows = (integration.value?.countryTable || []).map((row) => ({
    ...row,
    companies: Number(row.companies) || 0,
    mapPoints: 0,
    sources: 0,
  }));
  const byCode = new Map(rows.map((row) => [row.country, row]));
  for (const [code, entry] of Object.entries(
    countryMacro.value?.byCountry || {},
  )) {
    const row = byCode.get(code);
    if (row) {
      row.mapPoints = Number(entry.points) || 0;
      row.sources = Number(entry.sources) || 0;
    } else {
      rows.push({
        country: code,
        name: code,
        candidates: 0,
        integrated: 0,
        points: 0,
        companies: 0,
        needsConnector: 0,
        queued: 0,
        mapPoints: Number(entry.points) || 0,
        sources: Number(entry.sources) || 0,
      });
    }
  }
  return rows.sort(
    (left, right) =>
      right.mapPoints + right.points - (left.mapPoints + left.points) ||
      right.integrated - left.integrated ||
      right.candidates - left.candidates ||
      left.country.localeCompare(right.country),
  );
});

const countryTotals = computed(() =>
  countryRows.value.reduce(
    (totals, row) => ({
      candidates: totals.candidates + row.candidates,
      integrated: totals.integrated + row.integrated,
      points: totals.points + row.points,
      companies: totals.companies + row.companies,
      mapPoints: totals.mapPoints + row.mapPoints,
    }),
    { candidates: 0, integrated: 0, points: 0, companies: 0, mapPoints: 0 },
  ),
);

const microAgents = computed(() => micro.value?.agents || []);
const findings = computed(() => micro.value?.findings || []);

/** Le relevé cuit du build : le seul contenu qu'un site statique peut montrer. */
async function loadReleve() {
  try {
    const response = await fetch('/data/agent-ops.json', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(String(response.status));
    const payload = await response.json();
    releve.value = payload;
    if (payload?.bulk) bulk.value = payload.bulk;
  } catch {
    releve.value = null;
  }
}

onMounted(() => {
  void (async () => {
    // One probe decides: with a server the panel polls as before; without one
    // it reads nothing, asks nothing every 6 s, and shows one sentence.
    const presence = await probeServerPresence();
    if (presence.absent) {
      sansServeur.value = true;
      await loadReleve();
      return;
    }
    void load();
    void loadBulk();
    void loadMergeReport();
    void loadDossiers();
    timer = setInterval(() => void load(), POLL_MS);
  })();
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
  timer = null;
});
</script>

<template>
  <div class="ao-root bib-contrat">
    <header class="ao-head">
      <span class="ao-live" :class="{ on: live }">
        <i aria-hidden="true"></i>
        {{ live ? '24/7' : t('arrêté') }}
      </span>
      <span
        class="ao-chip"
        :class="{
          on: platform?.ai?.ready,
          warn: platform?.ai && !platform?.ai.ready,
        }"
        :title="`${platform?.ai?.model || ''}${platform?.ai?.missing?.length ? ` — clés : ${platform.ai.missing.join(', ')}` : ''}${platform?.ai?.note ? ` — ${platform.ai.note}` : ''}`"
      >
        {{ platform?.ai?.display || '—' }}
      </span>
      <span class="ao-updated">{{ t('Mis à jour il y a') }} {{ ago(updatedAt) }}</span>
      <button
        class="ao-mini"
        type="button"
        :disabled="busy !== ''"
        @click="load"
      >
        {{ t('Rafraîchir') }}
      </button>
    </header>

    <p v-if="sansServeur" class="ao-note">
      {{ SANS_SERVEUR }}
      {{ releve?.bulk ? t('Relevé cuit : répertoires en masse.') : t('Relevé cuit absent.') }}
    </p>
    <p v-else-if="error" class="ao-error">{{ error }}</p>

    <section class="ao-kpis">
      <article v-for="kpi in kpis" :key="kpi.label" class="ao-kpi">
        <span>{{ kpi.label }}</span>
        <strong>{{ kpi.value }}</strong>
        <em>{{ kpi.note }}</em>
      </article>
    </section>

    <!-- Two different counters sit next to each other: the registers' raw rows
         and the book's fiches. Saying so here is what stops the grid from
         looking wrong against the "Entreprises" KPI. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Du registre au carnet') }}
        <span class="ao-sub">{{ t('deux compteurs, deux mesures') }}</span>
      </p>
      <ul class="ao-metrics ao-metrics-wide">
        <li>
          <span>{{ t('Lignes de registre importées') }}</span
          ><strong>{{ compact(acquisition?.imported) }}</strong>
        </li>
        <li>
          <span>{{ t('Fiches au carnet') }}</span
          ><strong>{{ fmt(book.total) }}</strong>
        </li>
        <li>
          <span>{{ t('Localisées') }}</span
          ><strong>{{ fmt(book.located) }}</strong>
        </li>
        <li>
          <span>{{ t('Enrichies') }}</span
          ><strong>{{ fmt(book.enriched) }}</strong>
        </li>
      </ul>
      <p class="ao-muted ao-small">
        {{ t('Une ligne de registre n’est pas une fiche : doublons, entités non-entreprises et collecte OSM partielle sont écartés avant le carnet.') }}
        {{ fmt(bookCountryTotal) }} {{ t('fiches ont un pays') }}<template
          v-if="bookWithoutCountry"
          >, {{ fmt(bookWithoutCountry) }} {{ t('sans pays') }}</template
        >.
      </p>
    </section>

    <!-- Census versus book, per source. The old promotion copied 50 000 rows
         of eight complete registers; nothing in this panel said so. A row here
         carries the verdict, the two counts and the real error when there is
         one, so a truncated source cannot pass for a complete register. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Complétude par source') }}
        <span class="ao-sub">
          {{ t('recensement') }} {{ compact(completeness?.totals?.totalInCensus) }}
          → {{ t('carnet') }} {{ compact(completeness?.totals?.promoted) }} ·
          {{ fmt(completeness?.totals?.truncated) }} {{ t('tronquée(s)') }} ·
          {{ fmt(completeness?.totals?.blocked) }} {{ t('bloquée(s)') }}
        </span>
      </p>
      <ul class="ao-list">
        <li
          v-for="row in completenessRows"
          :key="`complete-${row.source}`"
          class="ao-load"
        >
          <div class="ao-row">
            <strong>{{ row.label }}</strong>
            <span
              class="ao-chip"
              :class="{
                on: row.status === 'complete',
                warn: row.status === 'truncated' || row.status === 'blocked',
              }"
            >
              {{ completenessLabel(row) }}
            </span>
          </div>
          <div class="ao-bars">
            <span class="ao-bar">
              <i :style="{ width: `${Math.round((row.share || 0) * 100)}%` }"></i>
            </span>
            <span class="ao-muted">
              {{ fmt(row.promoted) }} / {{ fmt(row.totalInCensus) }}
              {{ t('lignes') }} · {{ Math.round((row.share || 0) * 100) }} %
            </span>
          </div>
          <span class="ao-muted ao-small">
            <template v-if="row.located">
              {{ fmt(row.located) }} {{ t('localisées') }} ·
            </template>
            <template v-if="row.attempts">
              {{ fmt(row.attempts) }} {{ t('tentative(s)') }} ·
            </template>
            <template v-if="row.cappedImport">
              {{ t('import plafonné à') }} {{ fmt(row.importLimit) }} ·
            </template>
            <template v-if="row.lastUpdated !== null">
              {{ t('maj') }} {{ ago(row.lastUpdated) }}
            </template>
            <template v-else>{{ t('jamais importée') }}</template>
          </span>
          <span v-if="row.lastError" class="ao-error ao-small">
            {{ row.lastError }}
          </span>
        </li>
        <li v-if="!completenessRows.length" class="ao-muted">
          {{ t('Aucune couverture mesurée.') }}
        </li>
      </ul>
    </section>

    <!-- Consolidation : un registre par pays, empilé 27 fois, n'est pas une
         base. Ce bloc montre ce qui a réellement été rapproché, pas importé. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Consolidation des sources') }}
        <span
          class="ao-chip"
          :class="{ on: consolidation?.aliases > 0, warn: !consolidation?.aliases }"
        >
          {{ fmt(consolidation?.aliases) }} {{ t('alias') }}
        </span>
      </p>
      <p class="ao-muted ao-small">
        {{ t('Chaque doublon absorbé garde son identifiant comme alias réversible.') }}
      </p>
      <ul class="ao-list">
        <li v-if="consolidation?.lastRun" class="ao-row">
          <strong>{{ consolidation.lastRun.mode }}</strong>
          <span class="ao-muted">
            {{ fmt(consolidation.lastRun.clusters) }} {{ t('groupes') }} ·
            {{ fmt(consolidation.lastRun.absorbed) }} {{ t('absorbées') }} ·
            {{ consolidation.lastRun.applied ? t('appliqué') : t('simulation') }}
          </span>
        </li>
        <li
          v-for="(count, kind) in consolidation?.lastRun?.byKind || {}"
          :key="`kind-${kind}`"
          class="ao-row"
        >
          <span>{{ kind }}</span>
          <span class="ao-muted">{{ fmt(count) }}</span>
        </li>
        <li v-if="!consolidation?.lastRun" class="ao-muted">
          {{ t('Aucun rapprochement exécuté pour le moment.') }}
        </li>
      </ul>
    </section>

    <!-- The army comes first: 218 country units run at once, and the two
         shared workers below only drain the common queue. Buried after them,
         the panel read as "only two agents are working". -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Armée pays') }}
        <span
          class="ao-chip"
          :class="{ on: acquisition?.running, warn: !acquisition?.running }"
        >
          {{ acquisition?.running ? t('en cours') : t('arrêtée') }}
        </span>
        <span class="ao-sub">
          {{ t('pays travaillés par cycle') }}
          {{ fmt(acquisition?.selectedLastRun?.length) }} / {{ fmt(acquisition?.countries) }} ·
          {{ t('cycle toutes les') }}
          {{ Math.round((acquisition?.intervalMs || 0) / 60000) }} {{ t('min') }} ·
          {{ compact(acquisition?.imported) }} {{ t('lignes brutes') }} →
          {{ fmt(book.total) }} {{ t('fiches') }}
        </span>
      </p>
      <ul class="ao-metrics ao-metrics-wide">
        <li>
          <span>{{ t('Cycles') }}</span
          ><strong>{{ fmt(acquisition?.runs) }}</strong>
        </li>
        <li>
          <span>{{ t('Pays dus') }}</span
          ><strong>{{ fmt(acquisition?.due) }}</strong>
        </li>
        <li>
          <span>{{ t('Pays au dernier cycle') }}</span
          ><strong>{{ fmt(acquisition?.selectedLastRun?.length) }}</strong>
        </li>
        <li>
          <span>{{ t('Recensements complets') }}</span
          ><strong>{{ fmt(acquisition?.census?.complete) }}</strong>
        </li>
        <li>
          <span>{{ t('Lignes importées') }}</span
          ><strong>{{ compact(acquisition?.imported) }}</strong>
        </li>
      </ul>
      <p class="ao-sub-title">
        {{ t('Chaque pays est un agent') }} ·
        {{ fmt(armyUnits.length) }} {{ t('unités enrôlées') }} ·
        {{ t('nombre = fiches au carnet') }}
      </p>
      <!-- Each chip is a button: it opens the unit's detail under the grid
           rather than putting the whole record in a tooltip. -->
      <ul class="ao-army" :aria-label="t('Armée pays, pays par pays')">
        <li
          v-for="unit in armyUnits"
          :key="`unit-${unit.country}`"
          class="ao-army-cell"
        >
          <button
            type="button"
            class="ao-unit"
            :class="{
              complete: unit.census?.status === 'complete',
              partial: unit.census?.status === 'partial',
              blocked: unit.census?.status === 'blocked',
            }"
            :title="unit.name"
            :aria-pressed="selectedCountry === unit.country"
            :aria-label="`${unit.country} · ${unit.name} · ${fmt(unit.fiches)} ${t('fiches au carnet')}`"
            @click="toggleUnit(unit.country)"
          >
            <b>{{ unit.country }}</b>
            <span>{{ registers ? compact(unit.fiches) : '—' }}</span>
          </button>
        </li>
        <li v-if="!armyUnits.length" class="ao-muted">
          {{ t('Aucune unité pays chargée.') }}
        </li>
      </ul>

      <section
        v-if="selectedUnit"
        class="ao-unit-card"
        :aria-label="`${selectedUnit.country} · ${selectedUnit.name} · ${t('détail de l’unité')}`"
      >
        <header class="ao-unit-head">
          <strong>{{ selectedUnit.country }} · {{ selectedUnit.name }}</strong>
          <span
            class="ao-chip"
            :class="{
              on: selectedUnit.census?.status === 'complete',
              warn: ['blocked', 'failed', 'needs-adapter'].includes(
                selectedUnit.census?.status,
              ),
            }"
          >
            {{ censusStatusLabel(selectedUnit.census?.status) }}
          </span>
          <button
            type="button"
            class="ao-unit-close"
            :aria-label="t('Fermer le détail')"
            @click="selectedCountry = ''"
          >
            ×
          </button>
        </header>
        <ul class="ao-metrics ao-metrics-wide">
          <li>
            <span>{{ t('Registre') }}</span
            ><strong>{{ selectedUnit.register || t('aucun registre') }}</strong>
          </li>
          <li>
            <span>{{ t('Voie') }}</span
            ><strong>{{ censusModeLabel(selectedUnit.census?.mode) }}</strong>
          </li>
          <li>
            <span>{{ t('Lignes importées') }}</span
            ><strong>{{ compact(selectedUnit.census?.imported) }}</strong>
          </li>
          <li>
            <span>{{ t('Fiches au carnet') }}</span
            ><strong>{{ registers ? fmt(selectedUnit.fiches) : '—' }}</strong>
          </li>
          <li>
            <span>{{ t('Part du carnet') }}</span
            ><strong
              >{{
                registers ? `${pct(selectedUnit.fiches, book.total)} %` : '—'
              }}</strong
            >
          </li>
          <li>
            <span>{{ t('Points macro') }}</span
            ><strong>{{ fmt(macroPoints(selectedUnit.country)) }}</strong>
          </li>
        </ul>
        <p v-if="registers" class="ao-muted ao-small">
          {{ compact(selectedUnit.census?.imported) }} {{ t('lignes de registre lues') }}
          → {{ fmt(selectedUnit.fiches) }} {{ t('fiches au carnet') }}.
          {{ t('Le carnet compte aussi les fiches trouvées hors registre (collecte OSM) ; doublons et entités non-entreprises sont écartés.') }}
        </p>
        <p class="ao-sub-title">{{ t('État du recensement') }}</p>
        <ul class="ao-detail">
          <li v-if="selectedUnit.census?.level">
            <span>{{ t('Échelon courant') }}</span
            ><b>{{ levelLabel(selectedUnit.census.level) }}</b>
          </li>
          <li v-if="selectedUnit.census?.product">
            <span>{{ t('Produit') }}</span><b>{{ selectedUnit.census.product }}</b>
          </li>
          <li>
            <span>{{ t('Prochaine tentative') }}</span>
            <b>{{ attemptLabel(selectedUnit.census?.nextAttemptAt) }}</b>
          </li>
          <li>
            <span>{{ t('Prochain cycle d’armée') }}</span>
            <b>{{ acquisition?.nextRunAt ? soon(acquisition.nextRunAt) : '—' }}</b>
          </li>
        </ul>
        <p v-if="selectedUnit.census?.reason" class="ao-muted ao-small">
          {{ t('Raison') }} · {{ selectedUnit.census.reason }}
        </p>
        <p v-if="selectedUnit.census?.lastError" class="ao-warn">
          {{ t('Dernière erreur') }} · {{ errorLabel(selectedUnit.census.lastError) }}
        </p>
        <p
          v-else-if="
            ['blocked', 'failed', 'needs-adapter'].includes(
              selectedUnit.census?.status,
            ) && !selectedUnit.census?.reason
          "
          class="ao-muted ao-small"
        >
          {{ t('Aucun motif d’échec enregistré par le recensement.') }}
        </p>
        <p class="ao-sub-title">{{ t('Macro du pays') }}</p>
        <ul class="ao-detail">
          <li>
            <span>{{ t('État') }}</span
            ><b>{{ censusStatusLabel(selectedUnit.macro?.status) }}</b>
          </li>
          <li>
            <span>{{ t('Indicateurs nationaux') }}</span
            ><b>{{ fmt(selectedUnit.macro?.indicators) }}</b>
          </li>
          <li>
            <span>{{ t('Candidats macro') }}</span
            ><b>{{ fmt(selectedUnit.macro?.candidates) }}</b>
          </li>
          <li>
            <span>{{ t('Prochaine tentative') }}</span>
            <b>{{ attemptLabel(selectedUnit.macro?.nextAttemptAt) }}</b>
          </li>
        </ul>
        <p v-if="selectedUnit.macro?.reason" class="ao-muted ao-small">
          {{ t('Raison') }} · {{ selectedUnit.macro.reason }}
        </p>
        <p v-if="selectedUnit.macro?.lastError" class="ao-warn">
          {{ t('Dernière erreur') }} · {{ errorLabel(selectedUnit.macro.lastError) }}
        </p>
        <div class="ao-actions">
          <button
            type="button"
            class="ao-mini"
            @click="scopeGlobe(selectedUnit.country)"
          >
            {{ t('Voir ce pays sur le globe') }}
          </button>
          <button type="button" class="ao-mini" @click="scopeGlobe(null)">
            {{ t('Monde entier') }}
          </button>
        </div>
      </section>
      <table class="ao-table">
        <thead>
          <tr>
            <th>{{ t('Pays') }}</th>
            <th>{{ t('Registre') }}</th>
            <th>{{ t('Lignes') }}</th>
            <th>{{ t('Fiches') }}</th>
            <th>{{ t('Recensement') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="unit in acquisitionCountries" :key="unit.country">
            <td :title="unit.name">
              <strong>{{ unit.country }}</strong>
            </td>
            <td :class="unit.register ? 'ao-good' : 'ao-muted'">
              {{ unit.register || '—' }}
            </td>
            <td>{{ compact(unit.census?.imported) }}</td>
            <td :class="unit.fiches ? 'ao-good' : 'ao-muted'">
              {{ fmt(unit.fiches) }}
            </td>
            <td>
              <span
                class="ao-chip"
                :class="{
                  on: unit.census?.status === 'complete',
                  warn: unit.census?.status === 'blocked',
                }"
                :title="unit.census?.lastError || unit.census?.reason || ''"
              >
                {{ censusStatusLabel(unit.census?.status) }}
              </span>
            </td>
          </tr>
          <tr v-if="!acquisitionCountries.length">
            <td colspan="5" class="ao-muted">
              {{ t('Aucune unité pays chargée.') }}
            </td>
          </tr>
        </tbody>
      </table>
      <p class="ao-muted ao-small">
        {{ acquisitionCountries.length }}/{{ fmt(acquisition?.countries) }} {{ t('plus gros registres détaillés') }} ·
        {{ acquisition?.lastRunAt ? `${t('dernier')} ${ago(acquisition.lastRunAt)}` : t('jamais lancée') }}
      </p>
      <div class="ao-actions">
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/businesses/census', { action: 'cycle' }, 'acquisition')"
        >
          {{ t('Cycle d’acquisition') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== '' || acquisition?.running"
          @click="act('/api/businesses/census', { action: 'start' }, 'acquisition')"
        >
          {{ t('Démarrer l’armée') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== '' || !acquisition?.running"
          @click="act('/api/businesses/census', { action: 'stop' }, 'acquisition')"
        >
          {{ t('Arrêter l’armée') }}
        </button>
      </div>
    </section>

    <!-- One company, one row: the merge engine resolves a golden record per
         group of duplicates and keeps the absorbed ids as aliases. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Fusion des sources') }}
        <span class="ao-sub">{{ t('registre, annuaire, outil : une seule fiche') }}</span>
      </p>
      <ul class="ao-metrics ao-metrics-wide">
        <li>
          <span>{{ t('Fiches') }}</span>
          <strong>{{ fmt(book.total) }}</strong>
        </li>
        <li>
          <span>{{ t('Groupes détectés') }}</span>
          <strong>{{ fmt(mergeReport?.clusters) }}</strong>
        </li>
        <li>
          <span>{{ t('À absorber') }}</span>
          <strong>{{ fmt(mergeReport?.absorbed) }}</strong>
        </li>
        <li>
          <span>{{ t('Alias') }}</span>
          <strong>{{ fmt(mergeReport?.aliases) }}</strong>
        </li>
      </ul>
      <p v-if="mergeReport" class="ao-muted ao-small">
        {{ t('registre') }} {{ fmt(mergeReport.reasons?.registry) }} ·
        {{ t('domaine') }} {{ fmt(mergeReport.reasons?.domain) }} ·
        {{ t('téléphone') }} {{ fmt(mergeReport.reasons?.phone) }} ·
        {{ t('nom') }} {{ fmt(mergeReport.reasons?.name) }}
        <template v-if="mergeReport.dryRun">
          · {{ t('analyse seule, rien écrit') }}
        </template>
      </p>
      <!-- Why "0 par LEI" is a fact about the book, not a broken matcher: the
           number of rows that actually carry an LEI, and the distinct keys. -->
      <p v-if="mergeReport" class="ao-muted ao-small">
        {{ t('LEI') }} · {{ fmt(mergeReport.carriers?.lei) }}
        {{ t('fiches en portent un') }} · {{ fmt(mergeReport.keys?.lei) }}
        {{ t('clés distinctes') }} · {{ fmt(mergeReport.links?.lei) }}
        {{ t('liens') }} · {{ fmt(mergeReport.keys?.domain) }}
        {{ t('domaines') }} · {{ fmt(mergeReport.keys?.phone) }}
        {{ t('téléphones') }}
      </p>
      <div class="ao-actions">
        <button
          type="button"
          class="ao-mini"
          :disabled="mergeBusy || busy !== ''"
          @click="runMerge(true)"
        >
          {{ t('Analyser les doublons') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="mergeBusy || !mergeReport?.absorbed"
          @click="runMerge(false)"
        >
          {{ t('Fusionner') }}
        </button>
      </div>
      <ul v-if="mergeReport?.samples?.length" class="ao-list">
        <li
          v-for="sample in mergeReport.samples.slice(0, 3)"
          :key="sample.kept"
          class="ao-load"
        >
          <strong>{{ sample.name }}</strong>
          <span class="ao-muted ao-small">
            {{ sample.city || '—' }} · {{ sample.absorbed.length }}
            {{ t('absorbée(s)') }} ·
            {{ sample.absorbed.map((alias) => alias.source).join(', ') }}
          </span>
        </li>
      </ul>
    </section>

    <!-- A blocked MCP server is a missing key, not a dead end: the recipe says
         which variable to set and how to call the server once it is set. -->
    <!-- A country is not one register: the dossier says through which
         jurisdictions it publishes, and counts what is still unexplored. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Dossiers pays') }}
        <span class="ao-sub">
          <template v-if="dossier">
            {{ dossier.total }} {{ t('juridictions') }} · {{ dossier.ready }}
            {{ t('prêtes') }} · {{ dossier.ceiling }} {{ t('au plafond') }} ·
            {{ dossier.unknown }} {{ t('à explorer') }}
          </template>
          <template v-else>{{ t('découverte en cours') }}</template>
        </span>
      </p>
      <p class="ao-muted ao-small">
        {{ t('Niveau 0 : un agent découvre les juridictions du pays et lit chaque registre. Aucune règle n’est écrite à la main.') }}
      </p>
      <div class="ao-actions">
        <button type="button" class="ao-mini" :disabled="exploreBusy" @click="exploreCountryNow">
          {{ exploreBusy ? t('exploration…') : t('Explorer les pays') }}
        </button>
      </div>
      <template v-if="dossier">
        <p class="ao-note">{{ dossier.headline }}</p>
        <ul class="ao-list">
          <li v-for="row in dossier.jurisdictions.slice(0, 6)" :key="row.id" class="ao-load">
            <div class="ao-row">
              <strong>{{ row.name }}</strong>
              <span
                class="ao-chip"
                :class="{
                  on: /free/.test(row.access || ''),
                  warn: row.access === 'paid',
                }"
              >
                {{ row.accessLabel }}
              </span>
            </div>
            <span class="ao-muted">
              {{ row.url || row.reasonLabel || row.reason }}
              <template v-if="!row.url && row.readAt">
                · {{ t('lu il y a') }} {{ ago(Date.parse(row.readAt)) }}
              </template>
              <template v-if="row.evidence && row.evidence.length">
                · « {{ row.evidence[0] }} »
              </template>
            </span>
          </li>
        </ul>
        <p class="ao-muted ao-small">
          {{ t('Échelle d’escalade') }} :
          {{ dossier.escalation.map((rung) => rung.label).join(' → ') }}
        </p>
      </template>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Recettes MCP') }}
        <span class="ao-sub">{{ t('clé fournie, recette prête') }}</span>
      </p>
      <p class="ao-muted ao-small">
        {{ fmt(platform?.mcp?.servers) }} {{ t('serveurs catalogués') }} ·
        {{ fmt(integration?.needsConnector) }} {{ t('sans connecteur') }}
      </p>
      <div class="ao-actions">
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="writeRecipes"
        >
          {{ t('Générer les recettes') }}
        </button>
      </div>
      <p v-if="recipes" class="ao-muted ao-small">
        {{ fmt(recipes.recipes.length) }} {{ t('recettes') }} ·
        {{ fmt(recipes.written) }} {{ t('fichiers') }} · {{ recipes.dir }}
      </p>
    </section>

    <!-- The archives the directory catalogue publishes, downloaded and imported
         by the server, with the same 512 MiB ceiling as the CLI. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Archives à intégrer') }}
        <span class="ao-sub">{{ t('télécharger, puis importer') }}</span>
      </p>
      <select v-model="downloadId" class="ao-select" :aria-label="t('Registre à télécharger')">
        <option value="">{{ t('Choisir un registre') }}</option>
        <option
          v-for="product in downloadProducts"
          :key="product.id"
          :value="product.id"
        >
          {{ product.label || product.id }} · {{ product.country || '—' }}
        </option>
      </select>
      <p v-if="!downloadProducts.length" class="ao-muted ao-small">
        {{ t('catalogue des archives indisponible pour le moment') }}
      </p>
      <div class="ao-actions">
        <button
          type="button"
          class="ao-mini"
          :disabled="!downloadId || downloadBusy"
          @click="downloadArchive"
        >
          {{ downloadBusy ? t('Téléchargement…') : t('Télécharger et importer') }}
        </button>
      </div>
      <p class="ao-muted ao-small">
        {{ fmt(platform?.bulkSources?.length) }} {{ t('archives sur disque') }} ·
        {{ t('plafond 512 Mo par fichier') }}
      </p>
    </section>

    <!-- Registers are one army among several: macro, integration, micro and the
         live map feeds each run their own units on their own schedule. -->
    <section class="ao-block">
      <p class="ao-title">
        {{ t('Armées par type de données') }}
        <span class="ao-sub">
          {{ t('registres, macro, micro, flux live') }}
        </span>
      </p>
      <ul class="ao-list">
        <li v-for="row in armies" :key="row.id" class="ao-load">
          <div class="ao-row">
            <strong>{{ row.label }}</strong>
            <span class="ao-chip" :class="{ on: row.on, warn: row.warn }">{{
              row.state
            }}</span>
          </div>
          <span class="ao-muted ao-small">
            {{ row.units }} · {{ row.cycle }}
          </span>
          <span class="ao-muted ao-small">{{ row.detail }}</span>
        </li>
      </ul>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Ouvriers de collecte') }}
        <span class="ao-sub">
          {{ t('2 ouvriers partagés · l’armée pays travaille en parallèle') }}
        </span>
      </p>
      <article class="ao-agent">
        <header>
          <strong>{{ t('Agent 1 · collecte') }}</strong>
          <span
            class="ao-chip"
            :class="{ on: harvest && !harvest.busy && queueDue > 0, busy: harvest?.busy }"
          >
            {{
              harvest?.busy
                ? t('en cours')
                : queueDue > 0
                  ? t('prêt')
                  : t('veille')
            }}
          </span>
        </header>
        <ul class="ao-metrics">
          <li>
            <span>{{ t('Cycles') }}</span><strong>{{ fmt(harvest?.cycles) }}</strong>
          </li>
          <li>
            <span>{{ t('Entreprises trouvées') }}</span
            ><strong>{{ fmt(harvest?.found) }}</strong>
          </li>
          <li>
            <span>{{ t('Toutes les') }}</span
            ><strong>{{ minutes((harvest?.intervalMs || 0) / 60000) }}</strong>
          </li>
          <li>
            <span>{{ t('Dernier passage') }}</span
            ><strong>{{ ago(harvest?.lastRunAt) }}</strong>
          </li>
          <li>
            <span>{{ t('Prochaine tâche') }}</span
            ><strong>{{ platform?.nextTaskAt ? soon(platform.nextTaskAt) : '—' }}</strong>
          </li>
        </ul>
        <p v-if="!queueDue && harvest?.lastNote" class="ao-muted ao-small">
          {{ harvest.lastNote }} · {{ fmt(queuePending) }} {{ t('tâches en attente') }}
        </p>
        <p v-if="harvest?.lastError" class="ao-warn">{{ harvest.lastError }}</p>
      </article>

      <article class="ao-agent">
        <header>
          <strong>{{ t('Agent 2 · enrichissement') }}</strong>
          <span class="ao-chip" :class="{ on: enrich && !enrich.busy }">
            {{ enrich?.busy ? t('en cours') : t('prêt') }}
          </span>
        </header>
        <ul class="ao-metrics">
          <li>
            <span>{{ t('Cycles') }}</span><strong>{{ fmt(enrich?.cycles) }}</strong>
          </li>
          <li>
            <span>{{ t('Fiches enrichies') }}</span
            ><strong>{{ fmt(enrich?.updated) }}</strong>
          </li>
          <li>
            <span>{{ t('Toutes les') }}</span
            ><strong>{{ minutes((enrich?.intervalMs || 0) / 60000) }}</strong>
          </li>
          <li>
            <span>{{ t('Dernier passage') }}</span
            ><strong>{{ ago(enrich?.lastRunAt) }}</strong>
          </li>
        </ul>
        <p v-if="enrich?.lastError" class="ao-warn">{{ enrich.lastError }}</p>
      </article>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Chargements de bases') }}
        <span class="ao-sub">
          {{ fmt(loadTotals.extracted) }} {{ t('lignes lues, reprises incluses') }} ·
          {{ loadCount }} {{ t('chargements') }}
        </span>
      </p>
      <div class="ao-actions ao-tools">
        <select
          v-model="classifySource"
          class="ao-select"
          :aria-label="t('Base à classer')"
        >
          <option value="">{{ t('Choisir une base importée') }}</option>
          <option
            v-for="source in bulkSources"
            :key="source.id"
            :value="source.id"
            :disabled="!source.present"
          >
            {{ source.label }}
            · {{ source.rows ? `${fmt(source.rows)} ${t('lignes')}` : t('non importée') }}
          </option>
        </select>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== '' || !classifySource"
          @click="act('/api/businesses/platform', { action: 'classify', source: classifySource, limit: 40 }, 'classify')"
        >
          {{ t('Classer les secteurs (IA)') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== '' || !bulkSources.length"
          @click="act('/api/businesses/platform', { action: 'import-all' }, 'import-all')"
        >
          {{ t('Tout intégrer') }}
        </button>
      </div>
      <p v-if="lastAction" class="ao-note">{{ lastAction }}</p>
      <ul class="ao-list">
        <li v-for="row in loads" :key="row.id" class="ao-load">
          <div class="ao-row">
            <strong>{{ row.label || row.source }}</strong>
            <span
              class="ao-chip"
              :class="{
                on: row.status === 'done',
                warn: row.status === 'blocked',
                busy: row.status === 'running',
              }"
            >
              {{ loadStatus(row.status) }}
            </span>
          </div>
          <div class="ao-bars">
            <span class="ao-bar">
              <i :style="{ width: `${loadPct(row) ?? 0}%` }"></i>
            </span>
            <span class="ao-muted">
              {{ loadValue(row, row.extracted) }} /
              {{ row.total ? loadValue(row, row.total) : '—' }}
              {{ loadUnit(row) }}
              <template v-if="loadPct(row) !== null">
                · {{ loadPct(row) }} %
              </template>
              <template v-if="row.unit !== 'octets' && row.page > 0">
                · {{ t('page') }} {{ fmt(row.page) }}
              </template>
            </span>
          </div>
          <span class="ao-muted ao-small">
            {{ row.scope }} · {{ t('maj') }} {{ ago(row.updated_at) }}
            <template v-if="row.error"> · {{ row.error }}</template>
          </span>
        </li>
        <li v-if="!loads.length" class="ao-muted">
          {{ t('Aucun chargement enregistré.') }}
        </li>
      </ul>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Armée d’intégration') }}
        <span class="ao-sub">
          {{ fmt(integration?.countries) }} {{ t('pays') }} ·
          {{ fmt(integration?.sources?.mcp) }} {{ t('MCP') }} ·
          {{ fmt(integration?.sources?.inventory) }} {{ t('inventaire') }}
        </span>
      </p>
      <ul class="ao-metrics ao-metrics-wide">
        <li>
          <span>{{ t('Candidats') }}</span
          ><strong>{{ fmt(integration?.candidates) }}</strong>
        </li>
        <li>
          <span>{{ t('En attente') }}</span
          ><strong>{{ fmt(integration?.queued) }}</strong>
        </li>
        <li>
          <span>{{ t('En revue') }}</span
          ><strong>{{ fmt(integration?.reviewing) }}</strong>
        </li>
        <li>
          <span>{{ t('Connecteur requis') }}</span
          ><strong>{{ fmt(integration?.needsConnector) }}</strong>
        </li>
        <li>
          <span>{{ t('Prêts') }}</span
          ><strong>{{ fmt(integration?.ready) }}</strong>
        </li>
      </ul>
      <ul class="ao-list">
        <li v-for="team in teams" :key="team.country" class="ao-team">
          <div class="ao-row">
            <strong>{{ team.country }} · {{ team.name }}</strong>
            <span class="ao-chip">{{ teamStatusLabel(team.status) }}</span>
          </div>
          <span class="ao-muted ao-small">
            {{ fmt(team.candidates) }} {{ t('candidats') }} ·
            {{ fmt(team.reviewing) }} {{ t('en revue') }} ·
            {{ team.nextRunAt ? `${t('prochain')} ${soon(team.nextRunAt)}` : '—' }}
          </span>
        </li>
      </ul>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Macro mondiale') }}
        <span class="ao-sub">
          {{ fmt(macroWorld?.withNationalData) }}/{{ fmt(macroWorld?.countries) }}
          {{ t('pays avec données') }}
        </span>
      </p>
      <ul class="ao-metrics ao-metrics-wide">
        <li>
          <span>{{ t('PIB') }}</span
          ><strong>{{ fmt(macroWorld?.withGdp) }}</strong>
        </li>
        <li>
          <span>{{ t('Population') }}</span
          ><strong>{{ fmt(macroWorld?.withPopulation) }}</strong>
        </li>
        <li>
          <span>{{ t('Portails liés') }}</span
          ><strong>{{ fmt(macroWorld?.countriesWithPortal) }}</strong>
        </li>
        <li>
          <span>{{ t('Sources découvertes') }}</span
          ><strong>{{ fmt(macroWorld?.sources) }}</strong>
        </li>
        <li>
          <span>{{ t('Régions NUTS 3') }}</span
          ><strong>{{ fmt(regions?.total) }}</strong>
        </li>
      </ul>
      <div class="ao-split">
        <div>
          <p class="ao-sub-title">{{ t('Par échelon (France, Chine, Europe)') }}</p>
          <div
            v-for="entry in granularities"
            :key="entry.id"
            class="ao-bar-row"
          >
            <span class="ao-muted">{{ entry.id }}</span>
            <span class="ao-bar"><i :style="{ width: `${entry.share}%` }"></i></span>
            <b>{{ fmt(entry.count) }}</b>
          </div>
          <p v-if="!granularities.length" class="ao-muted">
            {{ t('Aucun point macro chargé.') }}
          </p>
        </div>
        <div>
          <p class="ao-sub-title">{{ t('Par pays') }}</p>
          <div v-for="entry in macroCountries.slice(0, 6)" :key="entry.code" class="ao-bar-row">
            <span class="ao-muted">{{ entry.code }}</span>
            <span class="ao-bar"><i :style="{ width: `${entry.share}%` }"></i></span>
            <b>{{ fmt(entry.count) }}</b>
          </div>
        </div>
      </div>
      <p v-if="regions?.stale" class="ao-warn">
        {{ t('Snapshot régional périmé : relancer la macro.') }}
      </p>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Données intégrées par les armées pays') }}
        <span class="ao-sub">
          {{ fmt(countryMacro?.countries) }} {{ t('pays') }} ·
          {{ fmt(countryMacro?.sources) }} {{ t('jeux de données') }}
        </span>
      </p>
      <ul class="ao-metrics ao-metrics-wide">
        <li>
          <span>{{ t('Points intégrés') }}</span
          ><strong>{{ fmt(countryMacro?.points) }}</strong>
        </li>
        <li>
          <span>{{ t('Jeux intégrés') }}</span
          ><strong>{{ fmt(countryTotals.integrated) }}</strong>
        </li>
        <li>
          <span>{{ t('Candidats trouvés') }}</span
          ><strong>{{ fmt(countryTotals.candidates) }}</strong>
        </li>
        <li>
          <span>{{ t('Entreprises intégrées') }}</span
          ><strong>{{ fmt(countryTotals.companies) }}</strong>
        </li>
        <li>
          <span>{{ t('Dernier import') }}</span
          ><strong>{{ ago(countryMacro?.lastImportAt) }}</strong>
        </li>
      </ul>
      <table class="ao-table">
        <thead>
          <tr>
            <th>{{ t('Pays') }}</th>
            <th>{{ t('Candidats') }}</th>
            <th>{{ t('Intégrés') }}</th>
            <th>{{ t('Entreprises') }}</th>
            <th>{{ t('Points') }}</th>
            <th>{{ t('Points carte') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in countryRows" :key="row.country">
            <td>
              <strong>{{ row.country }}</strong>
              <span class="ao-muted ao-small">{{ row.name }}</span>
            </td>
            <td>{{ fmt(row.candidates) }}</td>
            <td>{{ fmt(row.integrated) }}</td>
            <td :class="{ 'ao-good': row.companies > 0 }">
              {{ fmt(row.companies) }}
            </td>
            <td>{{ fmt(row.points) }}</td>
            <td :class="{ 'ao-good': row.mapPoints > 0 }">
              {{ fmt(row.mapPoints) }}
            </td>
          </tr>
          <tr v-if="!countryRows.length">
            <td colspan="6" class="ao-muted">
              {{ t('Aucune équipe pays chargée.') }}
            </td>
          </tr>
        </tbody>
      </table>
      <ul class="ao-list">
        <li
          v-for="source in countrySources"
          :key="`${source.country}:${source.dataset}`"
          class="ao-team"
        >
          <div class="ao-row">
            <strong>{{ source.country }} · {{ source.dataset }}</strong>
            <span class="ao-chip">{{ fmt(source.points) }} {{ t('points') }}</span>
          </div>
          <span class="ao-muted ao-small">
            {{ Object.values(source.fields || {}).filter(Boolean).join(' · ') || t('colonnes détectées') }}
            · {{ ago(source.importedAt) }}
          </span>
        </li>
        <li v-if="!countrySources.length" class="ao-muted">
          {{ t('Aucun jeu de données pays intégré pour l’instant.') }}
        </li>
      </ul>
      <div class="ao-actions">
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/macro/countries/run', {}, 'country-integration')"
        >
          {{ t('Cycle d’intégration pays') }}
        </button>
      </div>
    </section>

    <section class="ao-block">
      <p class="ao-title">
        {{ t('Agents micro du compte') }}
        <span class="ao-sub">{{ micro?.account || '—' }} · {{ micro?.plan || '—' }}</span>
      </p>
      <ul class="ao-metrics">
        <li>
          <span>{{ t('Agents') }}</span
          ><strong>{{ fmt(microAgents.length) }}/{{ micro?.limits?.agents ?? '∞' }}</strong>
        </li>
        <li>
          <span>{{ t('Pistes') }}</span><strong>{{ fmt(findings.length) }}</strong>
        </li>
      </ul>
      <ul class="ao-list">
        <li v-for="agent in microAgents" :key="agent.id" class="ao-row">
          <strong>{{ agent.name }}</strong>
          <span class="ao-chip">{{ agent.status }}</span>
          <span class="ao-muted ao-small">
            {{ [agent.brief?.sector, agent.brief?.city, agent.brief?.country].filter(Boolean).join(' · ') }}
          </span>
        </li>
        <li v-if="!microAgents.length" class="ao-muted">
          {{ t('Aucun agent micro.') }}
        </li>
      </ul>
    </section>

    <section class="ao-block">
      <p class="ao-title">{{ t('Activité récente') }}</p>
      <ul class="ao-activity">
        <li v-for="entry in activity" :key="entry.label">
          <strong>{{ entry.label }}</strong>
          <span class="ao-muted">{{ entry.detail }}</span>
          <time class="ao-muted">{{ ago(entry.at) }}</time>
        </li>
      </ul>
    </section>

    <section class="ao-block">
      <p class="ao-title">{{ t('Commandes') }}</p>
      <div class="ao-actions">
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/businesses/platform', { action: 'start' }, 'start')"
        >
          {{ t('Démarrer les agents') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/businesses/platform', { action: 'harvest' }, 'harvest')"
        >
          {{ t('Collecter maintenant') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/businesses/platform', { action: 'enrich' }, 'enrich')"
        >
          {{ t('Enrichir maintenant') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/businesses/army', { action: 'cycle' }, 'army')"
        >
          {{ t('Cycle état-major pays') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/macro/regions/refresh', {}, 'regions')"
        >
          {{ t('Rafraîchir la macro Europe') }}
        </button>
        <button
          type="button"
          class="ao-mini"
          :disabled="busy !== ''"
          @click="act('/api/businesses/platform', { action: 'stop' }, 'stop')"
        >
          {{ t('Arrêter les agents') }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
/* Le pupitre d'opérations est un bloc du flux, borné par son panneau. */
.ao-root {
  inline-size: 100%;
  max-inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
  overflow-x: clip;
}
.ao-root > * {
  min-inline-size: 0;
  max-inline-size: 100%;
}
.ao-head {
  flex-wrap: wrap;
  min-inline-size: 0;
}
</style>
