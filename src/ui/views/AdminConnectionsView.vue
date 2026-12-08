<script setup>
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  useTemplateRef,
  watch,
} from 'vue';
import { bind } from '../overlayRuntime.js';
import {
  ensureSiteRoutes,
  routeDisabled,
  routeReason,
} from '../../tools/siteRoutes.js';

/**
 * The owner's connection console.
 *
 * Credentials are write-only: the server never sends a stored value back. This
 * view keeps typed values in memory until the save response, then clears them.
 * The vault itself is server-side and encrypted; the browser is only a console.
 */

const available = ref(null);
const vaultFault = ref(null);
const open = ref(false);
const loading = ref(false);
const busy = ref(null);
const connections = ref([]);
const selectedId = ref(null);
const draft = reactive({});
const notice = ref(null);
const fault = ref(null);
const search = ref('');
const vault = ref(null);
const tab = ref('connections');
// The console is a `role=dialog` surface; the modal contract is bound while it
// is open, so focus enters, Tab cycles inside and Escape dismisses it the way
// the platform would.
const consoleDialog = useTemplateRef('consoleDialog');
let overlayBinding = null;
watch(
  open,
  (isOpen) => {
    if (isOpen) {
      if (overlayBinding) return;
      overlayBinding = bind(consoleDialog.value, { onClose: closeConsole });
      return;
    }
    overlayBinding?.destroy();
    overlayBinding = null;
  },
  { flush: 'post' },
);
const report = ref(null);
const reportLoading = ref(false);
const reportError = ref(null);
const ecosystem = ref(null);
const ecosystemLoading = ref(false);
const ecosystemError = ref(null);
const ecosystemNotice = ref(null);
// The pipeline's own MCP server is a separate process. This screen reads its
// catalogue and calls its tools from here; when that process is down only this
// card says so and the rest of the tab keeps working.
const mcpSurface = ref(null);
const mcpSurfaceLoading = ref(false);
const mcpSurfaceError = ref(null);
const mcpTool = ref('');
const mcpArgs = ref('{}');
const mcpCallBusy = ref(false);
const mcpCallResult = ref(null);
const mcpCallError = ref(null);
const sourcesResyncBusy = ref(false);
const sourcesResyncNotice = ref(null);
const sourcesResyncError = ref(null);
const revitInventory = ref(null);
const inventoryCounts = ref(null);
const manualSourceOpen = ref(false);
const manualSourceBusy = ref(false);
const manualSourceNotice = ref(null);
const manualSource = reactive({
  label: '',
  kind: 'http',
  location: '',
  dimension: 'custom',
  mapping: '{\n  "name": "name"\n}',
});

let controller = null;
let reportController = null;

const selected = computed(
  () => connections.value.find((item) => item.id === selectedId.value) || null,
);
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase();
  if (!query) return connections.value;
  return connections.value.filter((item) =>
    `${item.label} ${item.vendor} ${item.categoryLabel} ${item.id}`
      .toLowerCase()
      .includes(query),
  );
});
const connectedCount = computed(
  () => connections.value.filter((item) => item.configured).length,
);
const payment = computed(
  () => connections.value.find((item) => item.kind === 'payment') || null,
);
const recentTest = computed(() => {
  if (!selected.value?.testedAt) return null;
  return `${selected.value.testOk ? 'OK' : 'ÉCHEC'} · ${formatDate(
    selected.value.testedAt,
  )}`;
});
const tabTitle = computed(() =>
  tab.value === 'report'
    ? 'Rapport consolidé'
    : tab.value === 'ecosystem'
      ? 'Écosystème God Eye'
      : 'Connexions & encaissement',
);
const tabKicker = computed(() =>
  tab.value === 'report'
    ? 'COUVERTURE · LECTURE SEULE'
    : tab.value === 'ecosystem'
      ? 'AGENTS · SOURCES · BASES · MCP'
      : 'COFFRE · ACCÈS PROPRIÉTAIRE',
);
const databaseConnectors = computed(() =>
  connections.value.filter((item) =>
    ['database', 'warehouse'].includes(item.category),
  ),
);
const configuredDatabases = computed(
  () => databaseConnectors.value.filter((item) => item.configured).length,
);

function formatDate(value) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return '—';
  }
}

function formatCount(value) {
  return new Intl.NumberFormat('fr-FR').format(Number(value) || 0);
}

function formatBytes(value) {
  const numeric = Number(value) || 0;
  if (numeric >= 1024 ** 3) return `${(numeric / 1024 ** 3).toFixed(1)} Go`;
  if (numeric >= 1024 ** 2) return `${(numeric / 1024 ** 2).toFixed(0)} Mo`;
  if (numeric >= 1024) return `${(numeric / 1024).toFixed(0)} Ko`;
  return `${Math.round(numeric)} o`;
}

function formatPercent(value) {
  return `${Math.round((Number(value) || 0) * 100)} %`;
}

function clearDraft() {
  for (const key of Object.keys(draft)) delete draft[key];
}

async function api(path, options = {}) {
  const response = await fetch(`/api/admin/connections${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || `Erreur HTTP ${response.status}`);
    error.code = payload.code || null;
    error.missing = payload.missing || null;
    throw error;
  }
  return payload;
}

/**
 * Whether this console may run here at all — a different question from whether
 * the vault answers. On a hosted origin behind a tunnel the screen opens, the
 * connections tab says the vault is owner-only, and the ecosystem and MCP cards
 * keep working. `null` means the server has no probe route: the vault fetch
 * decides, as it always did.
 */
async function availability(signal) {
  try {
    const response = await fetch('/api/admin/connections/availability', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function refresh({ quiet = false } = {}) {
  if (controller) controller.abort();
  controller = new AbortController();
  if (!quiet) loading.value = true;
  await ensureSiteRoutes();
  if (routeDisabled('/api/admin/connections')) {
    // The vault lives on the server; the public edition keeps the console
    // hidden instead of calling a route that would answer nothing.
    available.value = false;
    vaultFault.value = routeReason('/api/admin/connections');
    loading.value = false;
    return;
  }
  try {
    const probe = await availability(controller.signal);
    if (probe?.available === false) {
      available.value = false;
      return;
    }
    try {
      const payload = await api('', { signal: controller.signal });
      connections.value = Array.isArray(payload.connections)
        ? payload.connections
        : [];
      vault.value = payload.vault || null;
      vaultFault.value = null;
    } catch (error) {
      if (error?.name === 'AbortError') return;
      // The shell runs, the vault does not: keep the reason for the tab that
      // asked for credentials instead of hiding the whole console.
      if (!probe?.available) throw error;
      connections.value = [];
      vault.value = null;
      vaultFault.value = error.message;
    }
    available.value = true;
    if (!selectedId.value && payment.value) selectedId.value = payment.value.id;
    const requested = new URLSearchParams(window.location.search).get(
      'admin',
    );
    if (
      requested === 'connections' ||
      requested === 'report' ||
      requested === 'ecosystem'
    ) {
      tab.value = requested;
      open.value = true;
      if (requested === 'report') loadReport();
      if (requested === 'ecosystem') loadEcosystem();
    }
  } catch (error) {
    if (error?.name === 'AbortError') return;
    // A public deployment without owner credentials simply never shows the
    // console. It must not render an error chip over the globe.
    available.value = false;
    if (open.value) fault.value = error.message;
  } finally {
    controller = null;
    if (!quiet) loading.value = false;
  }
}

function selectConnection(id) {
  selectedId.value = id;
  clearDraft();
  notice.value = null;
  fault.value = null;
}

async function ecosystemJson(path, options = {}) {
  const response = await fetch(path, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(payload.error || `Erreur HTTP ${response.status}`);
  return payload;
}

async function loadEcosystem() {
  ecosystemLoading.value = true;
  ecosystemError.value = null;
  try {
    const [platform, macro, mcp] = await Promise.all([
      ecosystemJson('/api/businesses/platform'),
      ecosystemJson('/api/macro/world/status'),
      ecosystemJson('/api/businesses/sources/mcp?limit=60'),
    ]);
    ecosystem.value = { platform, macro, mcp };
  } catch (error) {
    ecosystemError.value = error.message;
  } finally {
    ecosystemLoading.value = false;
  }
  loadMcpSurface();
}

const MCP_OUTPUT_LIMIT = 4000;
const CENSUS_FIELDS = Object.freeze([
  ['checked', 'source(s) sondée(s)'],
  ['probed', 'sonde(s) exécutée(s)'],
  ['entries', 'entrée(s) de l’inventaire'],
  ['records', 'enregistrement(s) récupéré(s)'],
  ['ok', 'réussite(s)'],
  ['failed', 'échec(s)'],
  ['candidatePool', 'sonde(s) disponible(s)'],
]);

function prettyJson(value) {
  let text = '';
  try {
    text = JSON.stringify(value, null, 2) || '';
  } catch {
    text = String(value);
  }
  return text.length > MCP_OUTPUT_LIMIT
    ? `${text.slice(0, MCP_OUTPUT_LIMIT)}\n… tronqué (${formatCount(text.length)} caractères)`
    : text;
}

/**
 * A read/write badge only when the server or the tool's own text says so. A
 * badge invented for a tool that documents nothing would be a claim.
 */
function toolAccess(tool) {
  const declared = `${tool?.access || ''} ${tool?.mode || ''}`.toLowerCase();
  if (/write|écri/.test(declared)) return 'écriture';
  if (/read|lecture/.test(declared)) return 'lecture';
  if (tool?.readOnly === true) return 'lecture';
  const text = `${tool?.title || ''} ${tool?.description || ''}`.toLowerCase();
  if (/\b(écrit|écriture|write|writes|writeback|modifie|mutation|mutating|supprime|delete|patch)\b/.test(text))
    return 'écriture';
  if (/\b(lecture|read|reads|lit|lisent|consulte)\b/.test(text)) return 'lecture';
  return null;
}

async function loadMcpSurface() {
  if (mcpSurfaceLoading.value) return;
  mcpSurfaceLoading.value = true;
  mcpSurfaceError.value = null;
  try {
    const payload = await ecosystemJson('/api/pipeline/mcp');
    if (!Array.isArray(payload?.tools))
      throw new Error('réponse sans catalogue d’outils');
    mcpSurface.value = {
      server:
        payload.server && typeof payload.server === 'object'
          ? payload.server
          : null,
      tools: payload.tools,
      resources: Array.isArray(payload.resources) ? payload.resources : [],
      sources: Array.isArray(payload.sources) ? payload.sources : [],
    };
    if (!mcpSurface.value.tools.some((tool) => tool?.name === mcpTool.value))
      mcpTool.value = mcpSurface.value.tools[0]?.name || '';
  } catch (error) {
    mcpSurface.value = null;
    mcpSurfaceError.value = error?.message || 'erreur réseau';
  } finally {
    mcpSurfaceLoading.value = false;
  }
}

async function callMcpTool() {
  if (mcpCallBusy.value) return;
  mcpCallResult.value = null;
  mcpCallError.value = null;
  if (!mcpTool.value) {
    mcpCallError.value = 'Choisissez d’abord un outil.';
    return;
  }
  let args;
  try {
    args = mcpArgs.value.trim() ? JSON.parse(mcpArgs.value) : {};
  } catch {
    mcpCallError.value = 'Les arguments doivent être un JSON valide.';
    return;
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    mcpCallError.value = 'Les arguments doivent être un objet JSON.';
    return;
  }
  mcpCallBusy.value = true;
  const started = Date.now();
  try {
    const response = await fetch('/api/pipeline/mcp', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ tool: mcpTool.value, arguments: args }),
    });
    const raw = await response.text().catch(() => '');
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }
    const ms = Date.now() - started;
    if (!response.ok)
      throw new Error(
        payload?.error || `Erreur HTTP ${response.status}`,
      );
    if (!payload) throw new Error('Le serveur MCP n’a pas répondu en JSON.');
    mcpCallResult.value = {
      tool: payload.tool || mcpTool.value,
      ok: payload.ok !== false && payload.result?.isError !== true,
      ms,
      body: prettyJson(payload),
    };
  } catch (error) {
    mcpCallError.value = error?.message || 'appel impossible';
  } finally {
    mcpCallBusy.value = false;
  }
}

async function reconnectSources() {
  if (sourcesResyncBusy.value) return;
  sourcesResyncBusy.value = true;
  sourcesResyncNotice.value = null;
  sourcesResyncError.value = null;
  try {
    const payload = await ecosystemJson('/api/businesses/sources/census/run', {
      method: 'POST',
      body: JSON.stringify({ all: true }),
    });
    const result =
      payload?.result && typeof payload.result === 'object'
        ? payload.result
        : {};
    const measured = CENSUS_FIELDS.filter(
      ([key]) =>
        result[key] !== null &&
        result[key] !== undefined &&
        Number.isFinite(Number(result[key])),
    ).map(([key, label]) => `${formatCount(result[key])} ${label}`);
    const [revit, inventory] = await Promise.all([
      ecosystemJson('/api/businesses/sources/inventory?family=revit'),
      ecosystemJson('/api/businesses/sources/inventory'),
    ]);
    revitInventory.value = Array.isArray(revit?.entries) ? revit.entries : [];
    inventoryCounts.value = inventory?.counts || null;
    sourcesResyncNotice.value = [
      measured.length
        ? measured.join(' · ')
        : 'Réponse reçue sans compteur exploitable.',
      `${formatCount(revitInventory.value.length)} source(s) Revit/BIM dans l’inventaire`,
    ].join(' · ');
  } catch (error) {
    sourcesResyncError.value = error?.message || 'reconnexion impossible';
  } finally {
    sourcesResyncBusy.value = false;
  }
}

async function loadReport({ force = false } = {}) {
  if (!force && (report.value || reportLoading.value)) return;
  reportController?.abort();
  reportController = new AbortController();
  reportLoading.value = true;
  reportError.value = null;
  try {
    const response = await fetch('/api/businesses/report', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: reportController.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload.error || `Erreur HTTP ${response.status}`);
    report.value = payload;
  } catch (error) {
    if (error?.name === 'AbortError') return;
    reportError.value = error.message;
  } finally {
    reportLoading.value = false;
    reportController = null;
  }
}

function setTab(next) {
  if (next !== 'connections' && next !== 'report' && next !== 'ecosystem')
    return;
  tab.value = next;
  fault.value = null;
  notice.value = null;
  if (next === 'report') loadReport();
  if (next === 'ecosystem') loadEcosystem();
}

function configureDatabase(id) {
  tab.value = 'connections';
  selectConnection(id);
  open.value = true;
}

async function ecosystemAction(action) {
  if (busy.value) return;
  busy.value = `ecosystem-${action}`;
  ecosystemError.value = null;
  ecosystemNotice.value = null;
  try {
    if (action === 'start') {
      await ecosystemJson('/api/businesses/platform', {
        method: 'POST',
        body: JSON.stringify({ action: 'start' }),
      });
      ecosystemNotice.value =
        'Agents démarrés. La découverte MCP et la veille des sources tournent avec le serveur ; les équipes pays d’intégration reçoivent les candidats automatiquement.';
    } else if (action === 'stop') {
      await ecosystemJson('/api/businesses/platform', {
        method: 'POST',
        body: JSON.stringify({ action: 'stop' }),
      });
      await ecosystemJson('/api/businesses/census', {
        method: 'POST',
        body: JSON.stringify({ action: 'stop' }),
      });
      ecosystemNotice.value = 'Agents de collecte arrêtés.';
    } else if (action === 'sources') {
      const payload = await ecosystemJson('/api/businesses/sources/census/run', {
        method: 'POST',
        body: JSON.stringify({ limit: 6 }),
      });
      ecosystemNotice.value = `${payload.result?.checked || 0} source(s) sondée(s).`;
    } else if (action === 'mcp') {
      const payload = await ecosystemJson('/api/businesses/sources/mcp', {
        method: 'POST',
        body: JSON.stringify({ pages: 3 }),
      });
      ecosystemNotice.value = `${payload.result?.newServers || 0} nouveau(x) serveur(s) MCP découvert(s).`;
    } else if (action === 'macro') {
      await ecosystemJson('/api/macro/world/run', { method: 'POST' });
      ecosystemNotice.value = 'Cycle macro mondial terminé.';
    }
    await loadEcosystem();
  } catch (error) {
    ecosystemError.value = error.message;
  } finally {
    busy.value = null;
  }
}

async function declareManualSource() {
  if (manualSourceBusy.value) return;
  let mapping;
  try {
    mapping = JSON.parse(manualSource.mapping || '{}');
  } catch {
    manualSourceNotice.value = 'Le mapping doit être un JSON valide.';
    return;
  }
  if (!mapping.name) {
    manualSourceNotice.value = 'Le mapping doit contenir au moins "name".';
    return;
  }
  manualSourceBusy.value = true;
  manualSourceNotice.value = null;
  try {
    const config =
      manualSource.kind === 'sqlite'
        ? { path: manualSource.location, query: 'SELECT * FROM companies' }
        : { url: manualSource.location };
    const payload = await ecosystemJson('/api/intel/sources', {
      method: 'POST',
      body: JSON.stringify({
        kind: manualSource.kind,
        label: manualSource.label,
        dimension: manualSource.dimension,
        config,
        mapping,
      }),
    });
    manualSourceNotice.value = `Source « ${payload.source?.label || manualSource.label} » ajoutée.`;
    manualSource.label = '';
    manualSource.location = '';
    manualSourceOpen.value = false;
    await loadEcosystem();
  } catch (error) {
    manualSourceNotice.value = error.message;
  } finally {
    manualSourceBusy.value = false;
  }
}

function openManualSource() {
  tab.value = 'ecosystem';
  open.value = true;
  manualSourceOpen.value = true;
  manualSourceNotice.value = null;
  loadEcosystem();
}

function openConsole() {
  open.value = true;
  fault.value = null;
  if (!selectedId.value && payment.value) selectedId.value = payment.value.id;
  refresh({ quiet: true });
  if (tab.value === 'report') loadReport();
  if (tab.value === 'ecosystem') loadEcosystem();
}

function closeConsole() {
  clearDraft();
  notice.value = null;
  fault.value = null;
  reportController?.abort();
  reportController = null;
  reportLoading.value = false;
  open.value = false;
}

async function save() {
  if (!selected.value || busy.value) return;
  const values = {};
  for (const field of selected.value.fields) {
    const value = draft[field.name];
    if (typeof value === 'string' && value.trim()) values[field.name] = value;
  }
  if (!Object.keys(values).length) {
    fault.value = 'Saisissez au moins une valeur à enregistrer.';
    return;
  }
  busy.value = 'save';
  fault.value = null;
  notice.value = null;
  try {
    const payload = await api(`/${encodeURIComponent(selected.value.id)}`, {
      method: 'POST',
      body: JSON.stringify({ values }),
    });
    const index = connections.value.findIndex(
      (item) => item.id === payload.connection.id,
    );
    if (index >= 0) connections.value[index] = payload.connection;
    clearDraft();
    notice.value = {
      tone: 'ok',
      text: 'Valeurs chiffrées et enregistrées sur le serveur.',
    };
  } catch (error) {
    fault.value = error.message;
  } finally {
    busy.value = null;
  }
}

async function testConnection() {
  if (!selected.value || busy.value || !selected.value.configured) return;
  busy.value = 'test';
  fault.value = null;
  notice.value = null;
  try {
    const payload = await api(`/${encodeURIComponent(selected.value.id)}/test`, {
      method: 'POST',
    });
    const index = connections.value.findIndex(
      (item) => item.id === payload.connection.id,
    );
    if (index >= 0) connections.value[index] = payload.connection;
    notice.value = {
      tone: payload.test.ok ? 'ok' : 'warn',
      text: payload.test.ok
        ? `Connexion vérifiée en ${payload.test.ms} ms.`
        : `Test refusé : ${payload.test.detail || 'réponse invalide'}`,
    };
  } catch (error) {
    fault.value = error.message;
  } finally {
    busy.value = null;
  }
}

async function revoke() {
  if (!selected.value || busy.value) return;
  const confirmed = window.confirm(
    `Révoquer la connexion ${selected.value.label} ? Les valeurs chiffrées seront supprimées du serveur.`,
  );
  if (!confirmed) return;
  busy.value = 'revoke';
  fault.value = null;
  notice.value = null;
  try {
    await api(`/${encodeURIComponent(selected.value.id)}`, { method: 'DELETE' });
    clearDraft();
    await refresh({ quiet: true });
    selectedId.value = selected.value?.id || payment.value?.id || null;
    notice.value = { tone: 'ok', text: 'Connexion révoquée et supprimée.' };
  } catch (error) {
    fault.value = error.message;
  } finally {
    busy.value = null;
  }
}

onMounted(() => {
  refresh();
});
onBeforeUnmount(() => {
  overlayBinding?.destroy();
  overlayBinding = null;
  controller?.abort();
  reportController?.abort();
});
</script>

<template>
  <div
    v-if="available"
    class="admin-connections-root"
    translate="no"
  >
    <button
      id="admin-connections-chip"
      type="button"
      title="Coffre de connexions administrateur"
      aria-haspopup="dialog"
      aria-controls="admin-connections"
      @click="openConsole"
    >
      <span class="material-symbols-outlined" aria-hidden="true">settings</span>
      <span>ADMIN · CONNEXIONS</span>
      <span class="admin-connections-chip-count">{{ connectedCount }}</span>
    </button>

    <div
      v-if="open"
      class="admin-connections-backdrop ui-overlay is-open"
      @click.self="closeConsole"
    >
      <span class="ui-overlay__scrim" aria-hidden="true" @click="closeConsole"></span>
      <section
        id="admin-connections"
        ref="consoleDialog"
        class="admin-connections-dialog ui-overlay__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-connections-title"
      >
        <header class="admin-connections-header ui-overlay__header">
          <div class="ui-overlay__heading">
            <p class="admin-connections-kicker ui-overlay__kicker">{{ tabKicker }}</p>
            <h2 id="admin-connections-title" class="ui-overlay__title">{{ tabTitle }}</h2>
          </div>
          <button
            type="button"
            class="admin-connections-close ui-overlay__close"
            aria-label="Fermer les connexions"
            @click="closeConsole"
          >
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </header>

        <nav class="admin-connections-tabs" aria-label="Sections administrateur">
          <button
            type="button"
            data-admin-tab="connections"
            :class="{ 'is-active': tab === 'connections' }"
            :aria-current="tab === 'connections' ? 'page' : undefined"
            @click="setTab('connections')"
          >CONNEXIONS</button>
          <button
            type="button"
            data-admin-tab="report"
            :class="{ 'is-active': tab === 'report' }"
            :aria-current="tab === 'report' ? 'page' : undefined"
            @click="setTab('report')"
          >RAPPORT CONSOLIDÉ</button>
          <button
            type="button"
            data-admin-tab="ecosystem"
            :class="{ 'is-active': tab === 'ecosystem' }"
            :aria-current="tab === 'ecosystem' ? 'page' : undefined"
            @click="setTab('ecosystem')"
          >ÉCOSYSTÈME</button>
        </nav>

        <p v-if="tab === 'connections'" class="admin-connections-intro">
          Les secrets sont chiffrés côté serveur en AES-256-GCM et ne sont
          jamais renvoyés au navigateur. Ils restent disponibles après un
          redémarrage ; seule une révocation explicite les supprime. Sauvegardez
          la clé locale avec la base, sinon les valeurs deviennent illisibles.
        </p>
        <p v-else-if="tab === 'report'" class="admin-connections-intro">
          Quatre lectures distinctes : les fichiers bulk téléchargés, le
          recensement par agents, la couverture réelle du livre et les études
          persistées. Aucun de ces chiffres n’est additionné à un autre.
        </p>
        <p v-else class="admin-connections-intro">
          Le poste de commandement de la bêta : lancer les agents, suivre la
          base mère et configurer les connecteurs de bases de données. La
          découverte MCP et des sources est faite par les agents ; ils versent
          les candidats dans une équipe d’intégration par pays. Un serveur
          découvert reste un candidat à vérifier, jamais un accès approuvé
          automatiquement.
        </p>

        <div v-if="tab === 'connections'" class="admin-connections-summary">
          <span><strong>{{ connectedCount }}</strong> / {{ connections.length }} connectés</span>
          <span v-if="vault" class="admin-connections-vault">
            Coffre {{ vault.keyConfigured ? 'prêt' : 'à initialiser' }}
          </span>
          <button
            type="button"
            class="admin-connections-secondary"
            data-admin-add-api
            @click="openManualSource"
          >AJOUTER UNE API</button>
          <span v-if="loading" class="admin-connections-loading">SYNCHRONISATION…</span>
        </div>
        <div v-else-if="tab === 'ecosystem'" class="admin-connections-summary">
          <span v-if="ecosystem?.platform">
            <strong>{{ formatCount(ecosystem.platform.book?.total) }}</strong>
            fiches · {{ ecosystem.platform.running ? 'agents actifs' : 'agents arrêtés' }}
          </span>
          <span v-if="ecosystem?.mcp">
            <strong>{{ formatCount(ecosystem.mcp.status?.servers) }}</strong>
            serveurs MCP
          </span>
          <span v-if="ecosystem?.platform?.integration">
            <strong>{{ formatCount(ecosystem.platform.integration.teams) }}</strong>
            équipes pays d’intégration
          </span>
          <span v-if="ecosystemLoading" class="admin-connections-loading">CHARGEMENT…</span>
        </div>

        <div v-if="tab === 'connections'" class="admin-connections-body">
          <aside class="admin-connections-list" aria-label="Connecteurs">
            <label class="admin-connections-search">
              <span class="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                v-model="search"
                type="search"
                placeholder="Rechercher un fournisseur…"
                autocomplete="off"
              />
            </label>
            <div class="admin-connections-scroll">
              <button
                v-for="item in filtered"
                :key="item.id"
                type="button"
                class="admin-connections-item"
                :class="{ 'is-selected': item.id === selectedId }"
                @click="selectConnection(item.id)"
              >
                <span class="admin-connections-item-main">
                  <strong>{{ item.label }}</strong>
                  <small>{{ item.categoryLabel }}</small>
                </span>
                <span
                  class="admin-connections-state"
                  :data-state="
                    !item.configured
                      ? 'off'
                      : item.complete
                        ? 'ok'
                        : 'partial'
                  "
                >
                  {{
                    !item.configured
                      ? 'NON CONNECTÉ'
                      : item.complete
                        ? 'CONNECTÉ'
                        : 'PARTIEL'
                  }}
                </span>
              </button>
              <p v-if="!filtered.length" class="admin-connections-empty">
                Aucun connecteur ne correspond.
              </p>
            </div>
          </aside>

          <section v-if="selected" class="admin-connections-detail">
            <div class="admin-connections-detail-head">
              <div>
                <p class="admin-connections-kicker">
                  {{ selected.categoryLabel }} · {{ selected.kind === 'payment' ? 'ENCAISSEMENT' : 'CONNECTEUR' }}
                </p>
                <h3>{{ selected.label }}</h3>
                <p>{{ selected.description }}</p>
              </div>
              <a
                v-if="selected.docs"
                class="admin-connections-docs"
                :href="selected.docs"
                target="_blank"
                rel="noopener noreferrer"
              >DOCUMENTATION ↗</a>
            </div>

            <div class="admin-connections-meta">
              <span v-if="selected.auth">Auth : {{ selected.auth }}</span>
              <span v-if="selected.updatedAt">Modifié : {{ formatDate(selected.updatedAt) }}</span>
              <span v-if="recentTest" :data-ok="selected.testOk ? 'true' : 'false'">{{ recentTest }}</span>
            </div>

            <p v-if="selected.kind === 'payment'" class="admin-connections-payment-note">
              Stripe lit ces valeurs en priorité sur l’environnement. Le webhook
              et les prix sont nécessaires pour un encaissement complet.
            </p>

            <form class="admin-connections-form" @submit.prevent="save">
              <label
                v-for="field in selected.fields"
                :key="field.name"
                class="admin-connections-field"
              >
                <span class="admin-connections-field-label">
                  {{ field.name }}
                  <em v-if="field.required">REQUIS</em>
                  <em v-else>OPTIONNEL</em>
                </span>
                <input
                  v-model="draft[field.name]"
                  :type="field.secret ? 'password' : 'text'"
                  :name="`admin-${selected.id}-${field.name}`"
                  :autocomplete="field.secret ? 'new-password' : 'off'"
                  autocapitalize="off"
                  spellcheck="false"
                  :placeholder="
                    field.configured
                      ? 'Déjà enregistré · laisser vide pour conserver'
                      : field.hint || `Saisir ${field.name}`
                  "
                />
                <small v-if="field.hint">{{ field.hint }}</small>
              </label>

              <p v-if="selected.missing.length" class="admin-connections-warning">
                Manquant : {{ selected.missing.join(', ') }}
              </p>
              <p
                v-else-if="selected.missingRecommended.length"
                class="admin-connections-hint"
              >
                Pour compléter l’encaissement : {{ selected.missingRecommended.join(', ') }}
              </p>

              <div class="admin-connections-actions">
                <button
                  type="submit"
                  class="admin-connections-primary"
                  :disabled="busy === 'save'"
                >
                  {{ busy === 'save' ? 'CHIFFREMENT…' : 'ENREGISTRER' }}
                </button>
                <button
                  type="button"
                  class="admin-connections-secondary"
                  :disabled="!selected.configured || !selected.testable || Boolean(busy)"
                  @click="testConnection"
                >
                  {{ busy === 'test' ? 'TEST…' : 'TESTER' }}
                </button>
                <button
                  v-if="selected.configured"
                  type="button"
                  class="admin-connections-danger"
                  :disabled="Boolean(busy)"
                  @click="revoke"
                >RÉVOQUER</button>
              </div>
            </form>

            <p
              v-if="notice"
              class="admin-connections-notice"
              :data-tone="notice.tone"
              role="status"
            >{{ notice.text }}</p>
            <p v-if="fault" class="admin-connections-error" role="alert">{{ fault }}</p>
            <p v-if="!selected.testable && selected.configured" class="admin-connections-hint">
              Ce connecteur n’a pas encore de sonde de test. Les valeurs sont
              enregistrées et chiffrées, mais la synchronisation n’est pas
              encore active.
            </p>
          </section>

          <section v-else class="admin-connections-detail admin-connections-detail-empty">
            <span class="material-symbols-outlined" aria-hidden="true">settings</span>
            <p v-if="vaultFault" class="admin-connections-error" role="alert" data-admin-vault-fault>
              Coffre de connexions : {{ vaultFault }}
            </p>
            <p v-else>Sélectionnez un connecteur pour configurer ses accès.</p>
          </section>
        </div>

        <section v-else-if="tab === 'ecosystem'" class="admin-ecosystem" aria-label="Écosystème God Eye">
          <header class="admin-eco-toolbar">
            <div>
              <p class="admin-connections-kicker">POSTE DE COMMANDEMENT · BÊTA</p>
              <h3>Un écosystème, pas un import isolé</h3>
              <p>
                Les agents collectent, découvrent et compilent. Vous gardez le
                contrôle : démarrage, cycles bornés, accès aux bases et revue des
                candidats.
              </p>
            </div>
            <div class="admin-eco-actions">
              <button
                type="button"
                class="admin-connections-primary"
                :disabled="Boolean(busy)"
                @click="ecosystemAction('start')"
              >LANCER L’ÉCOSYSTÈME</button>
              <button
                type="button"
                class="admin-connections-secondary"
                :disabled="Boolean(busy)"
                @click="ecosystemAction('stop')"
              >ARRÊTER</button>
            </div>
          </header>

          <p v-if="ecosystemError" class="admin-connections-error" role="alert">
            {{ ecosystemError }}
          </p>
          <p
            v-if="ecosystemNotice"
            class="admin-connections-notice"
            data-tone="ok"
            role="status"
          >{{ ecosystemNotice }}</p>

          <p v-if="ecosystemLoading && !ecosystem" class="admin-report-state">
            LECTURE DE L’ÉCOSYSTÈME…
          </p>

          <template v-else-if="ecosystem">
            <div class="admin-eco-grid">
              <article class="admin-eco-card" data-eco-section="database">
                <header class="admin-report-card-head">
                  <p>01 · BASE MÈRE</p>
                  <h3>Le livre des agents</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.book?.total) }}</strong>
                    <small>fiches</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.book?.located) }}</strong>
                    <small>géolocalisées</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.sources?.counts?.total) }}</strong>
                    <small>sources inventoriées</small>
                  </span>
                </div>
                <p class="admin-report-copy">
                  {{ ecosystem.platform.running ? 'Agents actifs' : 'Agents arrêtés' }} ·
                  {{ formatCount(ecosystem.platform.queue?.length) }} file(s) de collecte ·
                  {{ formatCount(ecosystem.platform.sources?.counts?.actionable) }} source(s)
                  actionnable(s).
                </p>
                <code class="admin-eco-path">{{ ecosystem.platform.store }}</code>
                <p class="admin-report-method">
                  La base mère est locale et chiffrable par sauvegarde. Les
                  connecteurs externes s’ajoutent dans CONNEXIONS ; une connexion
                  testée ne synchronise pas encore ses tables.
                </p>
              </article>

              <article class="admin-eco-card" data-eco-section="connectors">
                <header class="admin-report-card-head">
                  <p>02 · ACCÈS BASES</p>
                  <h3>Connecteurs de données</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ configuredDatabases }}</strong>
                    <small>/ {{ databaseConnectors.length }} configurés</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.sources?.counts?.enterpriseOperational) }}</strong>
                    <small>sondes enterprise</small>
                  </span>
                </div>
                <ul class="admin-eco-list">
                  <li
                    v-for="connector in databaseConnectors"
                    :key="connector.id"
                  >
                    <span>
                      <strong>{{ connector.label }}</strong>
                      <small>{{ connector.categoryLabel }}</small>
                    </span>
                    <button
                      type="button"
                      class="admin-eco-link"
                      @click="configureDatabase(connector.id)"
                    >{{ connector.configured ? 'MODIFIER' : 'CONFIGURER' }}</button>
                  </li>
                  <li v-if="!databaseConnectors.length" class="admin-report-empty">
                    Aucun connecteur de base catalogué.
                  </li>
                </ul>
                <p class="admin-report-method">
                  PostgreSQL et MySQL ont une sonde réelle. Les autres bases
                  restent des descripteurs tant que leur driver n’est pas installé.
                </p>
              </article>

              <article class="admin-eco-card" data-eco-section="mcp">
                <header class="admin-report-card-head">
                  <p>03 · REGISTRE MCP</p>
                  <h3>Découverte mondiale</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(ecosystem.mcp.status?.servers) }}</strong>
                    <small>serveurs</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.mcp.status?.databases) }}</strong>
                    <small>bases / SQL</small>
                  </span>
                </div>
                <p class="admin-report-copy">
                  {{ formatCount(ecosystem.mcp.status?.remotes) }} remote(s) ·
                  {{ formatCount(ecosystem.mcp.status?.packages) }} package(s) ·
                  {{ formatCount(ecosystem.mcp.status?.runs) }} passage(s).
                </p>
                <ul class="admin-eco-list">
                  <li
                    v-for="server in (ecosystem.mcp.servers || []).slice(0, 7)"
                    :key="server.id"
                  >
                    <span>
                      <strong>{{ server.title }}</strong>
                      <small>{{ (server.tags || []).join(' · ') || server.kind }}</small>
                    </span>
                    <a
                      v-if="server.url"
                      class="admin-eco-link"
                      :href="server.url"
                      target="_blank"
                      rel="noopener noreferrer"
                    >OUVRIR ↗</a>
                  </li>
                  <li v-if="!(ecosystem.mcp.servers || []).length" class="admin-report-empty">
                    Aucun serveur MCP découvert pour le moment.
                  </li>
                </ul>
                <div class="admin-eco-actions">
                  <button
                    type="button"
                    class="admin-connections-secondary"
                    :disabled="Boolean(busy)"
                    @click="ecosystemAction('mcp')"
                  >SCANNER 3 PAGES</button>
                </div>
                <p class="admin-report-method">
                  Découverte automatique par l’agent MCP, registre officiel
                  uniquement, pagination persistée. Un serveur listé n’est ni
                  installé ni approuvé : il est affecté à une équipe pays
                  d’intégration. Le scan manuel force une passe de l’agent
                  sans créer de flux séparé.
                </p>
              </article>

              <article class="admin-eco-card" data-eco-section="manual-source">
                <header class="admin-report-card-head">
                  <p>03 BIS · AJOUT MANUEL</p>
                  <h3>Brancher une API</h3>
                </header>
                <p class="admin-report-copy">
                  Une API HTTP JSON ou un fichier SQLite devient une dimension
                  d’intelligence, sans attendre le prochain agent. Le mapping
                  indique le nom, la clé et les métriques à lire.
                </p>
                <div class="admin-eco-actions">
                  <button
                    type="button"
                    class="admin-connections-secondary"
                    data-admin-manual-source
                    :disabled="manualSourceBusy"
                    @click="manualSourceOpen = !manualSourceOpen"
                  >{{ manualSourceOpen ? 'FERMER' : 'AJOUTER UNE API' }}</button>
                </div>
                <form
                  v-if="manualSourceOpen"
                  class="admin-eco-manual-form"
                  @submit.prevent="declareManualSource"
                >
                  <label>
                    <span>NOM DE LA SOURCE</span>
                    <input
                      v-model="manualSource.label"
                      data-manual-source="label"
                      required
                      placeholder="Douane, WMS, CRM…"
                      autocomplete="off"
                    />
                  </label>
                  <label>
                    <span>TYPE</span>
                    <select v-model="manualSource.kind">
                      <option value="http">API HTTP JSON</option>
                      <option value="sqlite">SQLite</option>
                    </select>
                  </label>
                  <label>
                    <span>URL OU CHEMIN</span>
                    <input
                      v-model="manualSource.location"
                      data-manual-source="location"
                      required
                      :placeholder="manualSource.kind === 'sqlite' ? '/data/douane.sqlite' : 'https://api.exemple.com/companies'"
                      autocomplete="off"
                    />
                  </label>
                  <label>
                    <span>DIMENSION</span>
                    <select v-model="manualSource.dimension">
                      <option v-for="dimension in ['hr', 'logistics', 'finance', 'product', 'commercial', 'mobility', 'custom']" :key="dimension" :value="dimension">{{ dimension }}</option>
                    </select>
                  </label>
                  <label class="admin-eco-manual-wide">
                    <span>MAPPING JSON</span>
                    <textarea v-model="manualSource.mapping" data-manual-source="mapping" rows="4" spellcheck="false"></textarea>
                  </label>
                  <button
                    type="submit"
                    class="admin-connections-primary admin-eco-manual-wide"
                    :disabled="manualSourceBusy"
                  >{{ manualSourceBusy ? 'AJOUT…' : 'AJOUTER LA SOURCE' }}</button>
                </form>
                <p
                  v-if="manualSourceNotice"
                  class="admin-connections-notice"
                  data-tone="ok"
                  role="status"
                >{{ manualSourceNotice }}</p>
              </article>

              <article class="admin-eco-card" data-eco-section="integration">
                <header class="admin-report-card-head">
                  <p>04 · ÉQUIPES PAYS</p>
                  <h3>Intégration des données</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.integration?.teams) }}</strong>
                    <small>équipes</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.integration?.candidates) }}</strong>
                    <small>candidats affectés</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.integration?.needsConnector) }}</strong>
                    <small>connecteurs à construire</small>
                  </span>
                </div>
                <p class="admin-report-copy">
                  {{ formatCount(ecosystem.platform.integration?.queued) }} en file ·
                  {{ formatCount(ecosystem.platform.integration?.reviewing) }} en revue ·
                  {{ formatCount(ecosystem.platform.integration?.countries) }} pays couverts.
                  Chaque équipe ne fait que l’intégration des données : pas de
                  recensement, pas de macro, pas d’approbation automatique.
                </p>
                <ul class="admin-eco-list">
                  <li
                    v-for="team in (ecosystem.platform.integration?.topTeams || []).slice(0, 6)"
                    :key="team.country"
                  >
                    <span>
                      <strong>{{ team.name }} · {{ team.country }}</strong>
                      <small>{{ team.focus }} · {{ (team.roles || []).join(' / ') }}</small>
                    </span>
                    <span>{{ formatCount(team.candidates) }} candidat(s)</span>
                  </li>
                  <li v-if="!(ecosystem.platform.integration?.topTeams || []).length" class="admin-report-empty">
                    Aucune équipe n’a encore reçu de candidat. Les agents
                    remplissent les équipes automatiquement.
                  </li>
                </ul>
                <p class="admin-report-method">
                  L’armée d’intégration répartit les candidats par pays, vérifie
                  licence et endpoint, puis prépare un connecteur. Aucun fichier
                  ni serveur n’est installé par l’admin.
                </p>
              </article>

              <article class="admin-eco-card" data-eco-section="agents">
                <header class="admin-report-card-head">
                  <p>05 · AGENTS</p>
                  <h3>La meute en mouvement</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.sourceWatch?.candidates) }}</strong>
                    <small>candidats CKAN</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.platform.sourceCensus?.checked) }}</strong>
                    <small>sources sondées</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(ecosystem.macro?.countries) }}</strong>
                    <small>pays macro</small>
                  </span>
                </div>
                <ul class="admin-eco-list">
                  <li>
                    <span><strong>Veille des sources</strong><small>CKAN / licences</small></span>
                    <span>{{ ecosystem.platform.sourceWatch?.candidates || 0 }} candidat(s)</span>
                  </li>
                  <li>
                    <span><strong>Recensement des sources</strong><small>sondes publiques</small></span>
                    <span>{{ ecosystem.platform.sourceCensus?.reachable || 0 }} joignable(s)</span>
                  </li>
                  <li>
                    <span><strong>Macro mondial</strong><small>Banque mondiale + portails</small></span>
                    <span>{{ ecosystem.macro?.running ? 'EN MARCHE' : 'ARRÊTÉ' }}</span>
                  </li>
                  <li>
                    <span><strong>Armée pays</strong><small>acquisition</small></span>
                    <span>{{ ecosystem.platform.acquisition?.countries || 0 }} unité(s)</span>
                  </li>
                </ul>
                <div class="admin-eco-actions">
                  <button
                    type="button"
                    class="admin-connections-secondary"
                    :disabled="Boolean(busy)"
                    @click="ecosystemAction('sources')"
                  >CYCLE SOURCES</button>
                  <button
                    type="button"
                    class="admin-connections-secondary"
                    :disabled="Boolean(busy)"
                    @click="ecosystemAction('macro')"
                  >CYCLE MACRO</button>
                </div>
              </article>

              <article class="admin-eco-card admin-eco-wide" data-eco-section="mcp-surface">
                <header class="admin-report-card-head">
                  <p>06 · SURFACE MCP</p>
                  <h3>Le serveur MCP du pipeline, ici</h3>
                </header>
                <p class="admin-report-copy">
                  Le front end lit le catalogue du serveur MCP du pipeline, même
                  origine sur /api/pipeline/mcp, et appelle n’importe lequel de
                  ses outils. Un outil est étiqueté écriture ou lecture
                  seulement si sa propre description le dit.
                </p>

                <div class="admin-eco-actions">
                  <button
                    type="button"
                    class="admin-connections-secondary"
                    data-eco-mcp-reload
                    :disabled="mcpSurfaceLoading"
                    @click="loadMcpSurface"
                  >{{ mcpSurfaceLoading ? 'LECTURE…' : 'RELIRE LE CATALOGUE MCP' }}</button>
                  <button
                    type="button"
                    class="admin-connections-primary"
                    data-eco-reconnect
                    :disabled="sourcesResyncBusy"
                    @click="reconnectSources"
                  >{{ sourcesResyncBusy ? 'RECONNEXION…' : 'RECONNECTER TOUTES LES SOURCES' }}</button>
                </div>

                <p v-if="mcpSurfaceError" class="admin-connections-error" role="alert" data-eco-mcp-error>
                  Serveur MCP du pipeline non joignable : {{ mcpSurfaceError }}
                </p>
                <p v-else-if="mcpSurfaceLoading && !mcpSurface" class="admin-report-state">
                  LECTURE DU CATALOGUE MCP…
                </p>

                <template v-else-if="mcpSurface">
                  <p v-if="mcpSurface.server" class="admin-report-copy" data-eco-mcp-server>
                    {{ mcpSurface.server.name || mcpSurface.server.title || 'Serveur MCP du pipeline' }}
                    <template v-if="mcpSurface.server.version">· v{{ mcpSurface.server.version }}</template>
                  </p>
                  <div class="admin-report-kpis">
                    <span>
                      <strong>{{ formatCount(mcpSurface.tools.length) }}</strong>
                      <small>outils appelables</small>
                    </span>
                    <span>
                      <strong>{{ formatCount(mcpSurface.resources.length) }}</strong>
                      <small>ressources</small>
                    </span>
                    <span>
                      <strong>{{ formatCount(mcpSurface.sources.length) }}</strong>
                      <small>sources du registre</small>
                    </span>
                  </div>

                  <p class="admin-report-subhead">OUTILS · {{ formatCount(mcpSurface.tools.length) }}</p>
                  <ul class="admin-eco-list admin-eco-scroll" data-eco-mcp-tools>
                    <li v-for="tool in mcpSurface.tools" :key="tool.name">
                      <span>
                        <strong>{{ tool.name }}<template v-if="tool.title"> — {{ tool.title }}</template></strong>
                        <small>{{ tool.description || 'Sans description.' }}</small>
                      </span>
                      <span v-if="toolAccess(tool)" :data-access="toolAccess(tool)">{{ toolAccess(tool).toUpperCase() }}</span>
                    </li>
                  </ul>

                  <p class="admin-report-subhead">RESSOURCES · {{ formatCount(mcpSurface.resources.length) }}</p>
                  <ul v-if="mcpSurface.resources.length" class="admin-eco-list admin-eco-scroll" data-eco-mcp-resources>
                    <li v-for="resource in mcpSurface.resources" :key="resource.uri">
                      <span>
                        <strong>{{ resource.name || resource.uri }}</strong>
                        <small>{{ resource.uri }}<template v-if="resource.mimeType"> · {{ resource.mimeType }}</template></small>
                      </span>
                    </li>
                  </ul>
                  <p v-else class="admin-report-empty">Aucune ressource annoncée par le serveur.</p>

                  <p class="admin-report-subhead">SOURCES DU REGISTRE · {{ formatCount(mcpSurface.sources.length) }}</p>
                  <ul v-if="mcpSurface.sources.length" class="admin-eco-list admin-eco-scroll" data-eco-mcp-sources>
                    <li v-for="source in mcpSurface.sources" :key="source.id">
                      <span>
                        <strong>{{ source.label || source.id }}</strong>
                        <small>{{ (source.capabilities || []).join(' · ') || source.description || source.kind || '—' }}</small>
                      </span>
                      <span v-if="source.id">{{ source.id }}</span>
                    </li>
                  </ul>
                  <p v-else class="admin-report-empty">Aucune source annoncée par le serveur.</p>

                  <div class="admin-eco-bench">
                    <label>
                      <span>OUTIL À APPELER</span>
                      <select v-model="mcpTool" data-eco-mcp-tool>
                        <option v-for="tool in mcpSurface.tools" :key="tool.name" :value="tool.name">{{ tool.name }}</option>
                      </select>
                    </label>
                    <label>
                      <span>ARGUMENTS JSON</span>
                      <textarea v-model="mcpArgs" rows="3" spellcheck="false" data-eco-mcp-args></textarea>
                    </label>
                    <button
                      type="button"
                      class="admin-connections-primary admin-eco-manual-wide"
                      data-eco-mcp-call
                      :disabled="mcpCallBusy || !mcpSurface.tools.length"
                      @click="callMcpTool"
                    >{{ mcpCallBusy ? 'APPEL…' : 'APPELER L’OUTIL' }}</button>
                  </div>

                  <p v-if="mcpCallError" class="admin-connections-error" role="alert" data-eco-mcp-call-error>
                    {{ mcpCallError }}
                  </p>
                  <template v-if="mcpCallResult">
                    <p class="admin-report-copy" data-eco-mcp-call-state>
                      {{ mcpCallResult.tool }} ·
                      {{ mcpCallResult.ok ? 'RÉPONSE' : 'ERREUR OUTIL' }} ·
                      {{ formatCount(mcpCallResult.ms) }} ms
                    </p>
                    <pre class="admin-eco-output" data-eco-mcp-output>{{ mcpCallResult.body }}</pre>
                  </template>
                </template>

                <p
                  v-if="sourcesResyncError"
                  class="admin-connections-error"
                  role="alert"
                  data-eco-resync-error
                >Reconnexion des sources impossible : {{ sourcesResyncError }}</p>
                <p
                  v-if="sourcesResyncNotice"
                  class="admin-connections-notice"
                  data-tone="ok"
                  role="status"
                  data-eco-resync-notice
                >{{ sourcesResyncNotice }}</p>
                <ul v-if="revitInventory?.length" class="admin-eco-list admin-eco-scroll" data-eco-revit>
                  <li v-for="entry in revitInventory" :key="entry.id">
                    <span>
                      <strong>{{ entry.label }}</strong>
                      <small>{{ entry.provider || entry.endpoint || entry.note || '—' }}</small>
                    </span>
                    <span>{{ entry.status }}</span>
                  </li>
                </ul>
                <p v-else-if="revitInventory" class="admin-report-empty">
                  Aucune source Revit/BIM dans l’inventaire pour le moment.
                </p>
                <p v-if="inventoryCounts" class="admin-report-copy">
                  Inventaire : {{ formatCount(inventoryCounts.total) }} entrées ·
                  {{ formatCount(inventoryCounts.actionable) }} actionnables ·
                  {{ formatCount(inventoryCounts.gaps) }} avec une étape à lever.
                </p>
                <p class="admin-report-method">
                  Le recensement sonde ce que la licence et l’accès permettent ;
                  une source sans compte reste visible avec son statut réel et
                  n’est jamais comptée comme connectée.
                </p>
              </article>
            </div>

            <p class="admin-report-method admin-eco-footnote">
              Le lancement démarre la collecte, la veille des sources, le
              registre MCP et l’armée d’intégration. Les équipes pays travaillent
              les candidats automatiquement, mais l’admin peut toujours forcer
              un scan MCP ou ajouter une API/source manuellement. Les imports
              volumineux restent des commandes explicites : aucun agent ne
              télécharge un fichier de plusieurs gigaoctets sans manifeste.
            </p>
          </template>
        </section>

        <section v-else-if="tab === 'report'" class="admin-report" aria-label="Rapport consolidé">
          <p v-if="reportLoading" class="admin-report-state">CHARGEMENT DU RAPPORT…</p>
          <p v-else-if="reportError" class="admin-connections-error" role="alert">
            {{ reportError }}
          </p>
          <template v-else-if="report">
            <header class="admin-report-head">
              <span>Généré le {{ formatDate(report.generatedAt) }}</span>
              <span>
                {{ formatCount(report.book.real) }} fiches réelles ·
                {{ formatCount(report.book.demo) }} démos ·
                {{ formatCount(report.book.sources) }} sources
              </span>
            </header>

            <p v-if="report.warnings?.length" class="admin-report-warning">
              {{ report.warnings.join(' · ') }}
            </p>

            <div class="admin-report-grid">
              <article class="admin-report-card" data-report-section="bulk">
                <header class="admin-report-card-head">
                  <p>01 · IMPORT BULK</p>
                  <h3>Fichiers téléchargés</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(report.bulk.downloads.present) }}</strong>
                    <small>/ {{ formatCount(report.bulk.downloads.total) }} fichiers</small>
                  </span>
                  <span>
                    <strong>{{ formatBytes(report.bulk.downloads.bytesOnDisk) }}</strong>
                    <small>sur disque</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(report.bulk.catalog.total) }}</strong>
                    <small>produits catalogués</small>
                  </span>
                </div>
                <p class="admin-report-copy">
                  {{ formatCount(report.bulk.catalog.countriesCount) }} pays couverts par
                  le catalogue · {{ formatCount(report.bulk.catalog.blocked) }} produits
                  bloqués par une licence ou un compte.
                </p>
                <ul v-if="report.bulk.downloads.files.length" class="admin-report-list">
                  <li v-for="file in report.bulk.downloads.files" :key="file.id">
                    <span>{{ file.label }}</span>
                    <span :data-present="file.present ? 'true' : 'false'">
                      {{ file.present ? 'PRÉSENT' : 'ABSENT' }} ·
                      {{ formatBytes(file.present ? file.bytesOnDisk : file.bytes) }}
                    </span>
                  </li>
                </ul>
                <p v-else class="admin-report-empty">
                  Aucun fichier téléchargé. Le catalogue ne remplace pas un import.
                </p>
                <p class="admin-report-method">
                  Un fichier présent n’est pas une fiche importée : l’import dans le
                  livre reste une opération distincte, non revendiquée ici.
                </p>
              </article>

              <article class="admin-report-card" data-report-section="census">
                <header class="admin-report-card-head">
                  <p>02 · RECENSEMENT PAR AGENTS</p>
                  <h3>Armée par pays</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(report.census.units) }}</strong>
                    <small>unités</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(report.census.visited) }}</strong>
                    <small>pays visités</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(report.census.withBook) }}</strong>
                    <small>pays avec livre</small>
                  </span>
                </div>
                <p class="admin-report-copy">
                  {{ formatCount(report.census.runs) }} passage(s) · dernier
                  {{ formatDate(report.census.lastRunAt) }} ·
                  {{ formatCount(report.census.due) }} unité(s) à échéance.
                </p>
                <p class="admin-report-copy">
                  {{ formatCount(report.census.withQuantitative) }} pays ont du
                  quantitatif · {{ formatCount(report.census.withQualitative) }} ont du
                  qualitatif · {{ formatCount(report.census.withSourceRole) }} ont une
                  source rattachée.
                </p>
                <ul v-if="report.census.top.length" class="admin-report-list">
                  <li v-for="unit in report.census.top" :key="unit.country">
                    <span>{{ unit.country }} · {{ unit.name }}</span>
                    <span>{{ formatCount(unit.book) }} fiches</span>
                  </li>
                </ul>
                <p v-else class="admin-report-empty">
                  Aucun passage de recensement enregistré pour le moment.
                </p>
              </article>

              <article class="admin-report-card" data-report-section="coverage">
                <header class="admin-report-card-head">
                  <p>03 · COUVERTURE DU LIVRE RÉEL</p>
                  <h3>Quantitatif / qualitatif</h3>
                </header>
                <div class="admin-report-coverage">
                  <div>
                    <p class="admin-report-subhead">QUANTITATIF</p>
                    <p class="admin-report-rate">
                      {{ formatPercent(report.coverage.quantitative.any.rate) }}
                    </p>
                    <p class="admin-report-copy">
                      {{ formatCount(report.coverage.quantitative.any.count) }} /
                      {{ formatCount(report.coverage.real) }} fiches réelles
                    </p>
                    <ul class="admin-report-metrics">
                      <li
                        v-for="field in report.coverage.quantitative.fields"
                        :key="field.key"
                      >
                        <span>{{ field.label }}</span>
                        <span>{{ formatPercent(field.rate) }}</span>
                      </li>
                    </ul>
                  </div>
                  <div>
                    <p class="admin-report-subhead">QUALITATIF</p>
                    <p class="admin-report-rate">
                      {{ formatPercent(report.coverage.qualitative.any.rate) }}
                    </p>
                    <p class="admin-report-copy">
                      {{ formatCount(report.coverage.qualitative.any.count) }} /
                      {{ formatCount(report.coverage.real) }} fiches réelles
                    </p>
                    <ul class="admin-report-metrics">
                      <li
                        v-for="field in report.coverage.qualitative.fields"
                        :key="field.key"
                      >
                        <span>{{ field.label }}</span>
                        <span>{{ formatPercent(field.rate) }}</span>
                      </li>
                    </ul>
                  </div>
                </div>
                <p class="admin-report-method">
                  Coordonnées : {{ formatPercent(report.coverage.location.coordinates.rate) }} ·
                  enrichies : {{ formatPercent(report.coverage.enrichment.enriched.rate) }} ·
                  démos exclues du calcul.
                </p>
              </article>

              <article class="admin-report-card" data-report-section="studies">
                <header class="admin-report-card-head">
                  <p>04 · ÉTUDES RÉELLES</p>
                  <h3>Études persistées</h3>
                </header>
                <div class="admin-report-kpis">
                  <span>
                    <strong>{{ formatCount(report.studies.total) }}</strong>
                    <small>études dédiées</small>
                  </span>
                  <span>
                    <strong>{{ formatCount(report.studies.sources.declared) }}</strong>
                    <small>sources déclarées</small>
                  </span>
                  <span>
                    <strong>{{ formatDate(report.studies.latestAt) }}</strong>
                    <small>dernière mise à jour</small>
                  </span>
                </div>
                <p v-if="report.studies.dedicated" class="admin-report-copy">
                  {{ formatCount(report.studies.byType.quantitative) }} quantitative(s)
                  · {{ formatCount(report.studies.byType.qualitative) }} qualitative(s)
                  · {{ formatCount(report.studies.graphs.total) }} graphe(s)
                  historique(s).
                </p>
                <ul v-if="report.studies.recent.length" class="admin-report-list">
                  <li v-for="study in report.studies.recent" :key="study.subjectKey">
                    <span>{{ study.name || study.subjectKey }}</span>
                    <span>{{ study.type }} · r{{ study.revision }}</span>
                  </li>
                </ul>
                <p v-else class="admin-report-empty">
                  Aucune étude persistée dans le store Intel.
                </p>
                <p class="admin-report-method">
                  Le store contient aussi {{ formatCount(report.studies.sources.metrics) }}
                  métrique(s) de sources déclarées et
                  {{ formatCount(report.studies.graphs.total) }} graphe(s)
                  historique(s). Aucune étude n’est générée pour remplir ce rapport.
                </p>
              </article>
            </div>

            <p class="admin-report-method admin-report-footnote">
              {{ report.method.bulk }} {{ report.method.census }}
              {{ report.method.coverage }} {{ report.method.studies }}
            </p>
          </template>
        </section>

        <footer v-if="tab === 'connections'" class="admin-connections-footer">
          <span>Clé locale dédiée : fichier <code>0600</code></span>
          <span>Write-only · same-origin · aucune valeur stockée dans le navigateur</span>
        </footer>
        <footer v-else-if="tab === 'report'" class="admin-connections-footer">
          <span>Rapport consolidé · lecture seule</span>
          <span>Quatre sections séparées · aucun chiffre additionné entre sections</span>
        </footer>
        <footer v-else class="admin-connections-footer">
          <span>Bêta écosystème · agents et sources</span>
          <span>Découverte ≠ import · toute source reste soumise à licence et vérification</span>
        </footer>
      </section>
    </div>
  </div>
</template>
