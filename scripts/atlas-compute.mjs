/**
 * ATLAS — calcul partagé entre le serveur Node (SQLite) et le Worker publié
 * (R2/KV `AI_SESSIONS` ou dépôt `ASSETS`).
 *
 * Une seule logique de validation, de comptage et de composition est utilisée
 * par les quatre routes `/api/atlas/plans`, `/api/atlas/shards`,
 * `/api/atlas/market` et `/api/atlas/collab`, ainsi que par l'outil IA
 * `atlas_compute`. Aucun résultat n'est codé en dur : les plans et discussions
 * sont persistés en révisions immuables, le marché compose des offres réelles
 * publiées, et les shards recomptent les points réels des couches du dépôt.
 */

export const COMPUTE_ROUTES = Object.freeze([
  '/api/atlas/plans',
  '/api/atlas/shards',
  '/api/atlas/market',
  '/api/atlas/collab',
]);
export const COMPUTE_STORAGE_KEY = 'atlas-compute/state.json';
const MAX_BODY_BYTES = 131072;

export function check(ok, message, status = 422) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

export function foldText(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function validId(id) {
  return typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
}

export function textField(value, limit = 160) {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= limit, 'Champ manquant ou trop long');
  return value.trim();
}

export function cents(value, message = 'Estimation en AUD invalide.') {
  check(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e10
    && Math.abs(value * 100 - Math.round(value * 100)) < 1e-4, message);
  return Math.round(value * 100);
}

export function instant(s) {
  check(typeof s === 'string'
    && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(s)
    && Number.isFinite(Date.parse(s))
    && new Date(s.slice(0, 10)).toISOString().startsWith(s.slice(0, 10)),
  'Date ou fuseau invalide');
  return Date.parse(s);
}

export async function sha256Hex(value) {
  const data = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- Plans ---------- */

export function validatePlanRequest(body) {
  const { action, missionId, version, steps } = body || {};
  check(['get', 'save'].includes(action) && validId(missionId), 'Demande de plan invalide.');
  return { action, missionId, version, steps };
}

export function validatePlanSteps(mission, list) {
  const tasks = new Map((mission?.tasks || []).map((task) => [task.id, task]));
  check(Array.isArray(list) && list.length > 0 && list.length <= tasks.size, 'Plan vide ou trop de mandats.');
  const free = cents(mission.budget, 'Estimation en AUD invalide.')
    - (mission.items || []).reduce((n, item) => n + cents(item.cost, 'Estimation en AUD invalide.'), 0);
  const byId = new Map();
  let total = 0;
  for (const step of list) {
    check(tasks.has(step?.id) && !byId.has(step.id), 'Mandat absent ou dupliqué.');
    const { id, agent, priority, cost, deps } = step;
    check(typeof agent === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(agent), 'Identifiant d’agent invalide.');
    check([1, 2, 3].includes(priority), 'Priorité invalide.');
    check(Array.isArray(deps) && deps.every((d) => d !== id && tasks.has(d)) && new Set(deps).size === deps.length,
      'Prérequis inconnus, répétés ou circulaires.');
    const price = cents(cost, 'Estimation en AUD invalide.');
    total += price;
    check(total <= free, 'Les ressources et les fiches dépassent le plafond de la mission.');
    byId.set(id, { id, agent, priority, cost: price / 100, deps: [...deps] });
  }
  check((mission.tasks || []).every((task) => task.proof || byId.has(task.id)),
    'Configure tous les mandats encore ouverts avant de publier.');
  const outgoing = new Map();
  const pending = new Map();
  const queue = [];
  for (const step of byId.values()) {
    const deps = step.deps.filter((dep) => byId.has(dep));
    pending.set(step.id, deps.length);
    if (!deps.length) queue.push(step.id);
    for (const dep of deps) {
      if (!outgoing.has(dep)) outgoing.set(dep, []);
      outgoing.get(dep).push(step.id);
    }
  }
  for (const id of queue) {
    for (const child of outgoing.get(id) || []) {
      pending.set(child, pending.get(child) - 1);
      if (pending.get(child) === 0) queue.push(child);
    }
  }
  check(queue.length === byId.size, 'Cycle de dépendances. Retire au moins un prérequis.');
  return [...byId.values()];
}

/* ---------- Shards ---------- */

function fields(object, allowed) {
  return object && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).every((key) => allowed.includes(key));
}

export function validateShardRequest(body, actor) {
  check(actor?.id && ['owner', 'reviewer'].includes(actor.role), 'Identité de calcul requise', 403);
  check(fields(body, ['id', 'origin', 'limits', 'readAt', 'part', 'slices', 'fingerprint']), 'Paramètres de calcul invalides');
  const { id, origin, limits, readAt } = body;
  check(typeof id === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,159}$/.test(id), 'Identifiant de relevé invalide');
  check(fields(origin, ['lat', 'lon']) && Number.isFinite(origin.lat) && Number.isFinite(origin.lon)
    && Math.abs(origin.lat) <= 90 && Math.abs(origin.lon) <= 180, 'Coordonnées invalides');
  check(Array.isArray(limits) && limits.length === 3
    && limits.every((value, index) => Number.isFinite(value) && value >= 0.001 && value <= 20016
      && (!index || value > limits[index - 1])), 'Rayons invalides');
  check(Number.isSafeInteger(readAt) && readAt > 0, 'Horodatage de relevé requis');
  if (body.part === undefined) {
    check(body.fingerprint === undefined && body.slices === undefined, 'Partition non demandée');
  }
  return body;
}

export function validShardPoint(point) {
  const valid = (value, max) => (typeof value === 'number' || (typeof value === 'string' && value.trim()))
    && Math.abs(value) <= max;
  return valid(point?.lat, 90) && valid(point?.lon, 180);
}

/** Compte les points réels d'une tranche [start, end) dans les 5 classes de rayon. */
export function countPointsRange(points, start, end, { origin, limits }) {
  const counts = [0, 0, 0, 0, 0];
  const rad = Math.PI / 180;
  const cos = Math.cos(origin.lat * rad);
  for (let i = start; i < end; i += 1) {
    const point = points[i];
    if (!validShardPoint(point)) {
      counts[4] += 1;
      continue;
    }
    const lat = Number(point.lat);
    const lon = Number(point.lon);
    const h = Math.sin((lat - origin.lat) * rad / 2) ** 2
      + cos * Math.cos(lat * rad) * Math.sin((lon - origin.lon) * rad / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
    counts[km <= limits[0] ? 0 : km <= limits[1] ? 1 : km <= limits[2] ? 2 : 3] += 1;
  }
  return counts;
}

/* ---------- Marché ---------- */

const KINDS = new Set(['vessel', 'crew', 'other']);

export function validateOfferInput(input, actor, now) {
  check(input && KINDS.has(input.kind), 'Type de ressource invalide');
  const source = textField(input.source, 2048);
  let url = null;
  try { url = new URL(source); } catch { url = null; }
  check(url?.protocol === 'https:' && !url.username && !url.password, 'Lien HTTPS public requis');
  check(Number.isSafeInteger(input.capacity) && (input.kind === 'vessel' ? input.capacity > 0 : input.capacity === 0),
    'Capacité invalide');
  check(Number.isFinite(input.cost) && input.cost >= 0 && input.cost <= 1e10
    && Math.abs(input.cost * 100 - Math.round(input.cost * 100)) < 1e-4, 'Prix en AUD invalide');
  const start = instant(input.start);
  const end = instant(input.end);
  check(start < end && end > now, 'Créneau expiré ou inversé');
  return {
    id: crypto.randomUUID(),
    name: textField(input.name),
    kind: input.kind,
    providerId: actor.id,
    provider: textField(input.provider),
    assetId: textField(input.assetId),
    cost: Math.round(input.cost * 100) / 100,
    capacity: input.capacity,
    source,
    zone: textField(input.zone),
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    createdAt: now,
    withdrawnAt: null,
  };
}

export function offerKey(offer) {
  return JSON.stringify([offer.providerId, offer.assetId]);
}

export function offerTerms(offer) {
  return foldText([offer.name, offer.provider, offer.assetId, offer.zone].join(' '));
}

function offerSearchClause(body, actor, now) {
  const args = [];
  const where = [];
  if (body.mine) {
    check(actor.role === 'provider' || actor.open, 'Accès fournisseur requis', 403);
    where.push((offer) => offer.providerId === actor.id);
  } else {
    where.push((offer) => !offer.withdrawnAt && Date.parse(offer.end) > now);
  }
  if (body.kind) {
    check(KINDS.has(body.kind), 'Type inconnu');
    where.push((offer) => offer.kind === body.kind);
  }
  if (body.capacity != null) {
    check(Number.isSafeInteger(body.capacity) && body.capacity >= 0, 'Capacité invalide');
    where.push((offer) => offer.capacity >= body.capacity);
  }
  if (body.start || body.end) {
    const start = instant(body.start);
    const end = instant(body.end);
    check(start < end, 'Créneau inversé');
    where.push((offer) => Date.parse(offer.start) <= start && Date.parse(offer.end) >= end);
    args.push(start, end);
  }
  if (body.zone) {
    const zone = foldText(textField(body.zone));
    where.push((offer) => foldText(offer.zone).includes(zone));
  }
  if (body.q) {
    for (const word of foldText(textField(body.q)).split(/\s+/)) {
      where.push((offer) => offerTerms(offer).includes(word));
    }
  }
  return where;
}

export function searchOffersList(offers, body, actor, now) {
  const filters = offerSearchClause(body, actor, now);
  const offset = body.offset ?? 0;
  check(Number.isSafeInteger(offset) && offset >= 0, 'Page invalide');
  const limit = 20;
  const matching = (Array.isArray(offers) ? offers : [])
    .filter((offer) => filters.every((test) => test(offer)))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || String(a.id).localeCompare(String(b.id)));
  return { total: matching.length, offers: matching.slice(offset, offset + limit), offset, limit };
}

export function findOfferForItem(offers, item, mission, now) {
  check(validId(item?.offerId), 'Identifiant d’offre invalide');
  const offer = (Array.isArray(offers) ? offers : []).find((entry) => entry.id === item.offerId);
  check(offer, 'Offre introuvable', 404);
  check(!offer.withdrawnAt && Date.parse(offer.end) > now, 'Offre retirée ou expirée', 409);
  check(['name', 'assetId', 'providerId', 'provider', 'kind', 'capacity', 'cost', 'source']
    .every((key) => offer[key] === item[key])
    && ['zone', 'start', 'end'].every((key) => item[key] == null || offer[key] === item[key]),
  'Les conditions diffèrent de l’offre publiée', 409);
  const start = instant(mission.start);
  const end = instant(mission.end);
  check(start < end && Date.parse(offer.start) <= start && Date.parse(offer.end) >= end,
    'Créneau non couvert par l’offre', 409);
  return offer;
}

export function composeMarket({ offers, missions = [], mission: m, zone: zoneInput, actor, now }) {
  check(actor.role === 'owner', 'Compte du mandant requis', 403);
  check(validId(m?.id) && !m.remote && !m.proof && Array.isArray(m.items), 'Brouillon invalide');
  const zone = foldText(textField(zoneInput));
  const start = instant(m.start);
  const end = instant(m.end);
  check(start < end && end > now, 'Créneau expiré ou inversé');
  check(Number.isSafeInteger(m.pax) && m.pax > 0, 'Passagers invalides');
  const budget = cents(m.budget, 'Plafond AUD invalide');
  const key = offerKey;
  const reserved = new Set();
  const used = new Set();
  for (const other of missions) {
    check(other.id !== m.id, 'Cette mission est déjà enregistrée', 409);
    if (Date.parse(other.start) < end && Date.parse(other.end) > start) {
      for (const item of other.items || []) if (item.ok) reserved.add(key(item));
    }
  }
  let existing = 0;
  let places = 0;
  let staffed = false;
  for (const item of m.items) {
    check(validId(item?.offerId), 'Une ressource manuelle empêche de vérifier la zone et la disponibilité. Utilise des offres du marché.');
    const offer = findOfferForItem(offers, item, m, now);
    const k = key(offer);
    check(!used.has(k) && offer.providerId !== actor.id, 'Ressource en double ou fournisseur invalide');
    check(!reserved.has(k), 'Ressource du brouillon déjà réservée', 409);
    check(foldText(offer.zone) === zone, 'Une offre du brouillon ne couvre pas la zone choisie', 409);
    used.add(k);
    existing += cents(offer.cost, 'Estimation en AUD invalide.');
    if (offer.kind === 'vessel') places += offer.capacity;
    if (offer.kind === 'crew') staffed = true;
  }
  const rejected = { zone: 0, schedule: 0, conflict: 0, duplicate: 0, budget: 0 };
  const result = { missionId: m.id, existing: existing / 100, bundles: [], rejected, reasons: [], partial: false };
  if (existing > budget) {
    result.reasons.push('Les offres du brouillon dépassent déjà le plafond.');
    return result;
  }
  if (places >= m.pax && staffed) {
    result.reasons.push('Le brouillon couvre déjà les places et l’équipage.');
    return result;
  }
  const boats = [];
  const crews = [];
  const active = (Array.isArray(offers) ? offers : [])
    .filter((offer) => !offer.withdrawnAt && Date.parse(offer.end) > now && ['vessel', 'crew'].includes(offer.kind))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const offer of active) {
    if (foldText(offer.zone) !== zone) { rejected.zone += 1; continue; }
    if (Date.parse(offer.start) > start || Date.parse(offer.end) < end) { rejected.schedule += 1; continue; }
    const k = key(offer);
    if (offer.providerId === actor.id || used.has(k)) { rejected.duplicate += 1; continue; }
    if (reserved.has(k)) { rejected.conflict += 1; continue; }
    if (existing + cents(offer.cost, 'Estimation en AUD invalide.') > budget) { rejected.budget += 1; continue; }
    used.add(k);
    (offer.kind === 'crew' ? crews : boats).push(offer);
  }
  const need = Math.max(0, m.pax - places);
  if (!staffed && !crews.length) result.reasons.push('Aucune offre d’équipage compatible.');
  if (boats.reduce((n, offer) => n + offer.capacity, 0) < need) result.reasons.push('Nombre de places disponibles insuffisant.');
  if (result.reasons.length) return result;
  const order = (a, b) => a.price - b.price || a.offers.length - b.offers.length || a.seats - b.seats;
  const costOrder = (a, b) => a.cost - b.cost || b.capacity - a.capacity;
  const base = (staffed ? [null] : crews.sort(costOrder).slice(0, 3)).map((offer) => ({
    offers: offer ? [offer] : [],
    price: existing + (offer ? cents(offer.cost, 'Estimation en AUD invalide.') : 0),
    seats: places,
  }));
  const states = new Map([[Math.min(m.pax, places), base]]);
  let iterations = 0;
  if (need) {
    outer: for (const boat of boats.sort(costOrder)) {
      for (const [capacity, plans] of [...states]) {
        if (capacity >= m.pax) continue;
        for (const plan of plans) {
          iterations += 1;
          if (iterations > 100000) { result.partial = true; break outer; }
          const price = plan.price + cents(boat.cost, 'Estimation en AUD invalide.');
          if (price > budget) continue;
          const seats = plan.seats + boat.capacity;
          const slot = Math.min(m.pax, seats);
          if (seats >= m.pax && plan.offers.some((offer) => offer.kind === 'vessel' && seats - offer.capacity >= m.pax)) continue;
          const next = { price, seats, offers: [...plan.offers, boat] };
          states.set(slot, [...(states.get(slot) || []), next].sort(order).slice(0, 3));
        }
      }
    }
  }
  result.bundles = (states.get(m.pax) || []).map((plan) => ({
    offers: plan.offers,
    seats: plan.seats,
    cost: plan.price / 100,
    remaining: (budget - plan.price) / 100,
  }));
  if (!result.bundles.length) {
    result.reasons.push(result.partial ? 'Recherche partielle. Précise le créneau.' : 'Le cumul des offres compatibles dépasse le plafond.');
  }
  return result;
}

/* ---------- Collaboration ---------- */

export function collabAccess(mission, actor) {
  const owner = actor.role === 'owner' && actor.id === mission.owner;
  const allowed = owner || (actor.role === 'provider' && (mission.items || []).some((item) => item.providerId === actor.id));
  return { owner, allowed };
}

export function validateCollabWrite({ body, mission, actor, owner, closed, current, now }) {
  const { action, id, version, replyTo, verdict, text } = body || {};
  check(validId(id), 'Identifiant de mission invalide');
  check(['comment', 'opinion', 'decision'].includes(action), 'Action inconnue');
  check(!closed, 'Discussion archivée après clôture', 409);
  check(action !== 'decision' || owner, 'Décision réservée au mandant', 403);
  check(version === current, 'Une nouvelle contribution existe. Actualise puis relis avant de publier.', 409);
  check(typeof text === 'string' && text.trim() && text.length <= 2000,
    'Le message doit contenir entre 1 et 2 000 caractères.');
  check(replyTo == null || (Number.isSafeInteger(replyTo) && replyTo > 0 && replyTo <= current),
    'Réponse sans référence valide');
  const entry = {
    revision: current + 1,
    author: actor.id,
    role: actor.role === 'owner' ? 'owner' : actor.role,
    action,
    text: text.trim(),
    at: now,
    replyTo: replyTo ?? null,
  };
  if (action !== 'comment') {
    check(['yes', 'revise', 'no'].includes(verdict), 'Choisis une position');
    entry.verdict = verdict;
  }
  return entry;
}

export function collabPage({ id, mission, owner, closed, current, entries, before }) {
  const end = before != null ? before : current + 1;
  check(Number.isSafeInteger(end) && end >= 1 && end <= current + 1, 'Page invalide');
  const visible = entries
    .filter((entry) => entry.revision < end)
    .sort((a, b) => b.revision - a.revision)
    .slice(0, 40);
  const earliest = visible.at(-1)?.revision;
  return {
    id,
    title: mission.title,
    owner,
    closed,
    version: current,
    entries: visible,
    before: earliest > 1 ? earliest : null,
  };
}

/* ---------- Stockage Worker (R2/KV) et routage HTTP ---------- */

const MEMORY_STORES = new WeakMap();
const FALLBACK_KEY = {};

function emptyState() {
  return { version: 1, missions: {}, plans: {}, offers: [], discussions: {}, events: [] };
}

function normalizeState(raw) {
  const state = raw && typeof raw === 'object' ? raw : {};
  return {
    version: 1,
    missions: state.missions && typeof state.missions === 'object' && !Array.isArray(state.missions) ? state.missions : {},
    plans: state.plans && typeof state.plans === 'object' && !Array.isArray(state.plans) ? state.plans : {},
    offers: Array.isArray(state.offers) ? state.offers : [],
    discussions: state.discussions && typeof state.discussions === 'object' && !Array.isArray(state.discussions) ? state.discussions : {},
    events: Array.isArray(state.events) ? state.events : [],
  };
}

function hasKv(env) {
  const binding = env?.AI_SESSIONS;
  return Boolean(binding && typeof binding.get === 'function' && typeof binding.put === 'function');
}

async function readState(env) {
  if (hasKv(env)) {
    const raw = await env.AI_SESSIONS.get(COMPUTE_STORAGE_KEY);
    if (!raw) return emptyState();
    let text;
    if (typeof raw === 'string') text = raw;
    else if (typeof raw.text === 'function') text = await raw.text();
    else if (typeof raw.json === 'function') return normalizeState(await raw.json());
    else text = JSON.stringify(raw);
    try { return normalizeState(JSON.parse(text)); } catch { return emptyState(); }
  }
  const key = env && typeof env === 'object' ? env : FALLBACK_KEY;
  const saved = MEMORY_STORES.get(key);
  return normalizeState(saved ? JSON.parse(saved) : null);
}

async function writeState(env, state) {
  const text = JSON.stringify(state);
  if (hasKv(env)) {
    await env.AI_SESSIONS.put(COMPUTE_STORAGE_KEY, text);
    return 'r2';
  }
  const key = env && typeof env === 'object' ? env : FALLBACK_KEY;
  MEMORY_STORES.set(key, text);
  return 'memory';
}

async function resolveActor(request, env) {
  const rawIdentities = env?.ATLAS_IDENTITIES;
  if (rawIdentities != null && rawIdentities !== '') {
    let identities;
    try {
      identities = typeof rawIdentities === 'string' ? JSON.parse(rawIdentities) : rawIdentities;
    } catch {
      return { status: 503, error: 'Identités serveur illisibles.' };
    }
    const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') || '')?.[1];
    if (!token) return { status: 401, error: 'Identité inconnue' };
    const id = await sha256Hex(token);
    const actor = identities?.[id];
    if (!actor || !actor.id || !['provider', 'owner', 'reviewer'].includes(actor.role)) {
      return { status: 401, error: 'Identité inconnue' };
    }
    return { actor: { id: actor.id, role: actor.role } };
  }
  // Sans politique d'identités configurée dans le déploiement, le Worker
  // accepte les calculs publics avec un acteur unique documenté. Les en-têtes
  // `x-atlas-role` / `x-atlas-id` permettent alors de distinguer mandant,
  // fournisseur et réviseur pour les tests et démonstrations en ligne. Dès que
  // ATLAS_IDENTITIES est fourni, l'authentification par jeton devient stricte
  // et ces en-têtes sont ignorés.
  const roleHeader = String(request.headers.get('x-atlas-role') || '').trim().toLowerCase();
  const role = ['owner', 'provider', 'reviewer'].includes(roleHeader) ? roleHeader : 'owner';
  const idHeader = String(request.headers.get('x-atlas-id') || '').trim();
  const id = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(idHeader)
    ? idHeader
    : (role === 'owner' ? 'public' : `public-${role}`);
  return { actor: { id, role, open: true } };
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function readAssetJson(env, path) {
  check(env?.ASSETS?.fetch, 'Dépôt des couches indisponible', 503);
  const response = await env.ASSETS.fetch(new Request(`https://atlas.local${path}`, { method: 'GET' }));
  if (!response?.ok) throw Object.assign(new Error(`Asset introuvable : ${path}`), { status: 404 });
  const text = await response.text();
  return { data: JSON.parse(text), bytes: new TextEncoder().encode(text) };
}

async function plansAction(request, env, body, actor, path) {
  const { action, missionId, version, steps } = validatePlanRequest(body);
  const denied = 'Plan réservé au propriétaire de la mission.';
  check(actor.role === 'owner', denied, 403);
  const state = await readState(env);
  let mission = state.missions[missionId] || null;
  const supplied = body?.mission && typeof body.mission === 'object' && body.mission.id === missionId ? body.mission : null;
  if (!mission && supplied) {
    check(typeof supplied.owner === 'string' && Array.isArray(supplied.tasks), 'Mission invalide.');
    mission = supplied;
  }
  check(mission?.owner === actor.id, denied, 403);
  const revisions = Array.isArray(state.plans[missionId]) ? state.plans[missionId] : [];
  let plan = revisions.length
    ? revisions[revisions.length - 1]
    : { missionId, version: 0, steps: [], updatedAt: null };
  if (action === 'save') {
    check(!mission.proof, 'Mission clôturée. Le plan est en lecture seule.', 409);
    check(version === plan.version, 'Conflit de versions. Consulte la version ' + plan.version + ' avant de publier.', 409);
    plan = { missionId, version: version + 1, steps: validatePlanSteps(mission, steps), updatedAt: Date.now() };
    if (!state.missions[missionId]) state.missions[missionId] = mission;
    state.plans[missionId] = [...revisions, plan];
    const encoded = JSON.stringify(plan);
    state.events.push({
      kind: 'plan', id: missionId, actor: actor.id, action: 'save', at: plan.updatedAt, digest: await sha256Hex(encoded),
    });
    await writeState(env, state);
  }
  check(path === '/api/atlas/plans', 'Route incohérente', 400);
  return { plan };
}

async function shardsAction(body, env, actor) {
  validateShardRequest(body, actor);
  const { id, origin, limits, readAt, part } = body;
  const started = performance.now();
  const parts = await readAssetJson(env, '/data/layers/index.json');
  const layer = (parts.data.layers || []).find((entry) => entry.id === id);
  check(layer && Number.isSafeInteger(layer.points) && layer.points > 0, 'Relevé ponctuel embarqué requis', 404);
  check(readAt === layer.readAt, 'Version différente du relevé', 409);
  const partCount = layer.parts || 1;
  check(Number.isInteger(partCount) && partCount > 0 && partCount <= 32, 'Découpage non pris en charge');
  const files = partCount === 1
    ? [`${id}.json`]
    : Array.from({ length: partCount }, (_, index) => `${id}.part-${String(index + 1).padStart(2, '0')}.json`);
  let hash;
  let points;
  let fileBytes = 0;
  if (part !== undefined) {
    const slices = partCount === 1 ? body.slices : partCount;
    check(Number.isInteger(part) && part >= 0 && part < slices && typeof body.fingerprint === 'string', 'Partition invalide');
    check(partCount > 1 || (Number.isInteger(slices) && slices >= 1), 'Nombre de partitions invalide');
    const file = await readAssetJson(env, `/data/layers/${files[partCount === 1 ? 0 : part]}`);
    check(file.bytes.length <= 64 * 1024 * 1024, 'Fichier trop volumineux pour ce calcul');
    check(Array.isArray(file.data.points) && file.data.ok !== false && (!file.data.id || file.data.id === id),
      'Contenu du relevé invalide', 409);
    points = file.data.points;
    fileBytes = file.bytes.length;
    hash = await sha256Hex(file.bytes);
    const begin = partCount === 1 ? Math.floor(points.length * part / slices) : 0;
    const end = partCount === 1 ? Math.floor(points.length * (part + 1) / slices) : points.length;
    const fingerprint = await sha256Hex(JSON.stringify([hash, id, readAt, origin.lat, origin.lon, limits, part, slices]));
    check(fingerprint === body.fingerprint, 'Empreinte différente', 409);
    return {
      mode: 'part', id, readAt, fingerprint, part, slices, total: end - begin,
      counts: countPointsRange(points, begin, end, body),
    };
  }
  let firstHash = '';
  const combined = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = await readAssetJson(env, `/data/layers/${files[index]}`);
    check(file.bytes.length <= 64 * 1024 * 1024, 'Fichier trop volumineux pour ce calcul');
    check(Array.isArray(file.data.points) && file.data.ok !== false && (!file.data.id || file.data.id === id),
      'Contenu du relevé invalide', 409);
    fileBytes += file.bytes.length;
    if (index === 0) firstHash = await sha256Hex(file.bytes);
    hash = hash || firstHash;
    combined.push(...file.data.points);
  }
  points = combined;
  check(points.length === layer.points, 'Nombre de positions différent du manifeste', 409);
  const slices = partCount;
  const counts = countPointsRange(points, 0, points.length, body);
  check(counts.reduce((a, b) => a + b, 0) === layer.points, 'Nombre de positions différent du manifeste', 409);
  return {
    id, readAt, mode: 'local', total: layer.points, counts,
    remoteParts: 0, localParts: slices, fallbackParts: 0, peers: 0,
    ms: Math.round((performance.now() - started) * 1000) / 1000,
    bytes: fileBytes,
  };
}

async function marketAction(request, env, body, actor) {
  check(actor && typeof actor.id === 'string' && actor.id.trim() && ['owner', 'provider'].includes(actor.role),
    'Compte propriétaire ou fournisseur requis', 403);
  check(body && typeof body === 'object' && !Array.isArray(body), 'Demande invalide');
  const now = Date.now();
  const action = body.action;
  if (action === 'search') {
    const state = await readState(env);
    return searchOffersList(state.offers, body, actor, now);
  }
  if (action === 'compose') {
    const state = await readState(env);
    const mission = body.mission;
    check(actor.role === 'owner', 'Compte du mandant requis', 403);
    return composeMarket({
      offers: state.offers,
      missions: Object.values(state.missions),
      mission,
      zone: body.zone,
      actor,
      now,
    });
  }
  if (action === 'publish') {
    check(actor.role === 'provider' || actor.open, 'Accès fournisseur requis', 403);
    const offer = validateOfferInput(body.offer, actor, now);
    const state = await readState(env);
    const start = Date.parse(offer.start);
    const end = Date.parse(offer.end);
    check(!state.offers.some((existing) => existing.providerId === offer.providerId
      && existing.assetId === offer.assetId && !existing.withdrawnAt
      && Date.parse(existing.start) < end && Date.parse(existing.end) > start),
    'Une offre existe déjà pour cette ressource sur ce créneau', 409);
    state.offers.push(offer);
    await writeState(env, state);
    return { offer };
  }
  if (action !== 'get' && action !== 'withdraw') check(false, 'Demande invalide');
  check(validId(body.id), 'Demande invalide');
  const state = await readState(env);
  const offer = state.offers.find((entry) => entry.id === body.id);
  check(offer, 'Offre introuvable', 404);
  if (action === 'withdraw') {
    check(actor.id === offer.providerId, 'Retrait réservé au fournisseur de cette offre', 403);
    if (!offer.withdrawnAt) {
      offer.withdrawnAt = now;
      await writeState(env, state);
    }
  } else {
    check(!offer.withdrawnAt && Date.parse(offer.end) > now, 'Offre retirée ou expirée', 409);
  }
  return { offer };
}

async function collabAction(request, env, body, actor) {
  const { action, id, before } = body || {};
  check(typeof id === 'string' && validId(id), 'Identifiant de mission invalide');
  check(['get', 'comment', 'opinion', 'decision'].includes(action), 'Action inconnue');
  const denied = 'Mission absente ou accès refusé';
  check(actor?.id && actor.id.trim(), denied, 403);
  const state = await readState(env);
  const mission = state.missions[id];
  check(mission, denied, 403);
  const { owner, allowed } = collabAccess(mission, actor);
  check(allowed, denied, 403);
  const closed = Boolean(mission.proof);
  const stored = Array.isArray(state.discussions[id]) ? state.discussions[id] : [];
  const current = stored.reduce((max, entry) => Math.max(max, Number(entry.revision) || 0), 0);
  let entries = stored;
  if (action !== 'get') {
    const entry = validateCollabWrite({ body, mission, actor, owner, closed, current, now: Date.now() });
    entries = [...stored, entry];
    state.discussions[id] = entries;
    const encoded = JSON.stringify(entry);
    state.events.push({
      kind: 'discussion', id, actor: actor.id, action, at: entry.at, digest: await sha256Hex(encoded),
    });
    await writeState(env, state);
  }
  const nextCurrent = action === 'get' ? current : current + 1;
  check(!(action === 'get' && before != null && !Number.isSafeInteger(before)), 'Page invalide');
  return collabPage({ id, mission, owner, closed, current: nextCurrent, entries, before: action === 'get' ? before : null });
}

export async function atlasComputeRoute(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (!COMPUTE_ROUTES.includes(path)) return null;
  if (request.method !== 'POST') return json(405, { error: 'POST requis' });
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json(415, { error: 'JSON requis' });
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return json(413, { error: 'Dossier trop volumineux' });
  let body;
  try { body = JSON.parse(raw); } catch { return json(400, { error: 'JSON invalide' }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json(400, { error: 'Objet requis' });
  const resolved = await resolveActor(request, env);
  if (!resolved.actor) return json(resolved.status || 401, { error: resolved.error || 'Identité inconnue' });
  const actor = resolved.actor;
  try {
    if (path === '/api/atlas/plans') return json(200, await plansAction(request, env, body, actor, path));
    if (path === '/api/atlas/shards') return json(200, await shardsAction(body, env, actor));
    if (path === '/api/atlas/market') return json(200, await marketAction(request, env, body, actor));
    if (path === '/api/atlas/collab') return json(200, await collabAction(request, env, body, actor));
    return json(404, { error: 'Route de calcul inconnue' });
  } catch (error) {
    const status = error?.status;
    if ([400, 401, 403, 404, 409, 413, 415, 422, 503].includes(status)) return json(status, { error: error.message });
    return json(503, { error: 'Service indisponible. Aucune confirmation reçue.' });
  }
}

export default atlasComputeRoute;
