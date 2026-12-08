// The published content of this edition, loaded once for the whole shell.
//
// The split between what the site serves and what it does not is not decided
// here: `/api/capabilities` carries the table compiled at deploy time from
// `server/site/capabilities.mjs`. This module only reads it, refuses a disabled
// route through the same guard the rest of the application installs, and keeps
// the two content payloads in reactive refs so a sheet renders real values.
//
// Nothing is copied into source: a plan price, a faction progress and a country
// count all come from the answer, never from a constant in a component.
import { ref } from 'vue';

import {
  installApiGuard,
  routeDisabled,
  routeReason,
} from '../tools/siteRoutes.js';

/** The published route table, or null when the server does not publish one. */
export const capabilities = ref(null);
/** `planCatalog()` as the deployment compiled it (array). */
export const plans = ref([]);
/** Currency of the plan table, as the answer declares it. */
export const plansCurrency = ref(null);
/** `factionStatusPayload()` as the deployment compiled it (object). */
export const factions = ref(null);
export const loading = ref(false);
export const error = ref(null);
/** Readable reason per content route the edition does not expose. */
export const off = ref({ plans: null, factions: null });

let started = null;

async function getJson(path) {
  const response = await fetch(path, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(body?.error || `HTTP ${response.status} · ${path}`);
  return body;
}

/**
 * Load one content route. A route the deployment turned off never leaves the
 * browser: its published reason is stored instead, and the sheet shows it.
 */
async function content(path, key, apply) {
  if (routeDisabled(path)) {
    off.value = { ...off.value, [key]: routeReason(path) };
    return;
  }
  try {
    apply(await getJson(path));
  } catch (failure) {
    error.value = failure?.message || String(failure);
  }
}

/**
 * Start the load once per page. The first call installs the API guard, so every
 * later `/api` call — this module's or a sheet's — is refused before the network
 * when the deployment does not serve it. Never throws, never blocks the map.
 */
export function loadSiteData() {
  if (started) return started;
  installApiGuard();
  loading.value = true;
  started = (async () => {
    try {
      capabilities.value = await getJson('/api/capabilities');
    } catch {
      // A server without the document implements every route: the guard lets
      // the calls through and the sheets show the real answers.
      capabilities.value = null;
    }
    await Promise.all([
      content('/api/billing/plans', 'plans', (body) => {
        plans.value = Array.isArray(body?.plans) ? body.plans : [];
        plansCurrency.value = body?.currency || null;
      }),
      content('/api/businesses/factions', 'factions', (body) => {
        factions.value = body || null;
      }),
    ]);
    loading.value = false;
  })();
  return started;
}
