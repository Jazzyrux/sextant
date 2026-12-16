/* ATLAS — fiche de lieu à catégories et graphe de liens.
 *
 * Toute entité cliquable reçoit six catégories : En direct, Identité, Histoire,
 * Actualités, Autour, Liens. Les sources ne sont jamais nommées par une liste
 * de communes ou de codes : Wikidata/Wikipédia sont interrogés par coordonnées
 * ou par nom, GTFS-Realtime est découvert dans le catalogue public
 * transport.data.gouv.fr, et chaque flux est décodé sur place.
 *
 * Un point est une source pour d'autres points : chaque fiche liste des
 * entités liées cliquables (revendications Wikidata, entités proches,
 * enregistrements des couches chargées) et chaque clic ouvre leur fiche.
 */
(function (root) {
  'use strict';

  const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
  const TRANSPORT_API = 'https://transport.data.gouv.fr/api/datasets';
  const NEWS_ROUTE = '/api/atlas/news';
  const SOURCES = [];
  const sourceById = new Map();
  const cacheJson = new Map();
  const entityCache = new Map();
  const propertyLabels = new Map();

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const nowIso = () => new Date().toISOString();
  const nf = new Intl.NumberFormat('fr-FR');

  function safeUrl(raw) {
    try {
      const url = new URL(String(raw));
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      if (url.username || url.password) return '';
      return url.href;
    } catch { return ''; }
  }
  function link(raw, label) {
    const href = safeUrl(raw);
    if (!href) return '';
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(label || 'Source lue')} ↗</a>`;
  }
  function time(value) {
    if (value == null || value === '') return '—';
    if (typeof value === 'string' && /^\d{4}(-\d{2}){0,2}$/.test(value)) return value;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(date) + ' UTC';
  }
  function clock(seconds) {
    if (!Number.isFinite(Number(seconds))) return '—';
    return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Number(seconds) * 1000)) + ' UTC';
  }
  function norm(value) {
    return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  function tokens(value) {
    const stop = new Set(['les', 'des', 'une', 'dans', 'pour', 'avec', 'sur', 'par', 'du', 'de', 'la', 'le', 'the', 'and', 'gare', 'station', 'stade', 'stadium', 'aeroport', 'airport', 'ville', 'city', 'transport', 'transports', 'reseau', 'network', 'public', 'publique', 'donnees', 'data', 'mobilite', 'mobilites']);
    return [...new Set(norm(value).match(/[a-z0-9]{3,}/g) || [])].filter(token => !stop.has(token));
  }
  function overlap(a, b) {
    const ta = tokens(a), tb = new Set(tokens(b));
    if (!ta.length || !tb.size) return 0;
    return ta.filter(token => tb.has(token)).length / ta.length;
  }
  function inside(value) { return value != null && value !== ''; }
  function dateText(iso) {
    const m = /^([+-]?\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    return m[2] === '01' && m[3] === '01' ? m[1] : `${m[1]}-${m[2]}-${m[3]}`;
  }

  /* ---------- sources branchées (panneau des sources) ---------- */
  function registerSource(entry) {
    if (!entry?.id || sourceById.has(entry.id)) return;
    const row = { id: entry.id, label: entry.label || entry.id, url: entry.url || '', family: entry.family || 'Fiche de lieu', cadence: entry.cadence || 'à la demande', status: 'branché', detail: entry.detail || '', count: null, lastReadAt: null };
    sourceById.set(row.id, row);
    SOURCES.push(row);
  }
  function recordSource(id, patch = {}) {
    if (!sourceById.has(id)) registerSource({ id, label: patch.label || id, url: patch.url || '', family: patch.family || 'Fiche de lieu', detail: patch.detail || '' });
    const row = sourceById.get(id);
    Object.assign(row, patch, { lastReadAt: patch.lastReadAt || nowIso() });
  }
  function sources() { return SOURCES.map(row => ({ ...row })); }

  registerSource({ id: 'wikidata', label: 'Wikidata — entité, revendications, géorecherche', url: 'https://www.wikidata.org/w/api.php', family: 'Fiche de lieu' });
  registerSource({ id: 'wikipedia', label: 'Wikipédia — résumé et page liée', url: 'https://www.wikipedia.org/', family: 'Fiche de lieu' });
  registerSource({ id: 'news', label: 'Actualités — Google News RSS via le relais du site', url: NEWS_ROUTE, family: 'Fiche de lieu' });
  registerSource({ id: 'weather', label: 'Météo courante — Open-Meteo', url: 'https://open-meteo.com/', family: 'Fiche de lieu' });
  registerSource({ id: 'transport-discovery', label: 'transport.data.gouv.fr — découverte des jeux et ressources GTFS-RT', url: TRANSPORT_API, family: 'Transports' });
  registerSource({ id: 'gtfsrt', label: 'GTFS-Realtime — horaires, alertes et positions (URL découverte à l’exécution)', url: '', family: 'Transports' });

  async function fetchJson(url, { timeoutMs = 12000, cache = false, sourceId = null } = {}) {
    const key = url;
    if (cache && cacheJson.has(key)) return cacheJson.get(key);
    const promise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' }, cache: cache ? 'force-cache' : 'no-store' });
        const text = await response.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch { throw new Error(`réponse non JSON (HTTP ${response.status})`); }
        if (!response.ok) throw new Error(`HTTP ${response.status}${data?.reason ? ' — ' + String(data.reason).slice(0, 100) : ''}`);
        return data;
      } finally { clearTimeout(timer); }
    })();
    if (cache) cacheJson.set(key, promise);
    try {
      const data = await promise;
      if (sourceId) recordSource(sourceId, { status: 'branché', url, detail: 'réponse JSON lue' });
      return data;
    } catch (error) {
      if (cache) cacheJson.delete(key);
      if (sourceId) recordSource(sourceId, { status: 'indisponible', url, detail: String(error?.message || error).slice(0, 120) });
      throw error;
    }
  }
  async function fetchBuffer(url, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/x-protobuf, application/octet-stream, */*' }, cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) throw new Error('réponse vide');
      return bytes;
    } finally { clearTimeout(timer); }
  }

  /* ---------- protobuf GTFS-Realtime (lecture minimale, sans dépendance) ---------- */
  function protobufFields(bytes) {
    const out = [];
    let pos = 0;
    const len = bytes.length;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    function varint() {
      let result = 0n, shift = 0n;
      for (let i = 0; i < 10; i += 1) {
        if (pos >= len) throw new Error('varint tronqué');
        const b = bytes[pos++];
        result |= BigInt(b & 0x7f) << shift;
        if (!(b & 0x80)) return result;
        shift += 7n;
      }
      throw new Error('varint trop long');
    }
    while (pos < len) {
      const tag = varint();
      const field = Number(tag >> 3n), wire = Number(tag & 7n);
      if (wire === 0) out.push({ field, wire, value: varint() });
      else if (wire === 1) { if (pos + 8 > len) break; out.push({ field, wire, value: view.getFloat64(pos, true) }); pos += 8; }
      else if (wire === 2) { const n = Number(varint()); if (pos + n > len) break; out.push({ field, wire, value: bytes.subarray(pos, pos + n) }); pos += n; }
      else if (wire === 5) { if (pos + 4 > len) break; out.push({ field, wire, value: view.getFloat32(pos, true) }); pos += 4; }
      else throw new Error(`type de fil protobuf non géré : ${wire}`);
    }
    return out;
  }
  const textDecoder = new TextDecoder('utf-8');
  const asText = value => (value instanceof Uint8Array ? textDecoder.decode(value) : '');
  const asNumber = value => (typeof value === 'bigint' ? Number(value) : Number(value));
  const asInt32 = value => (typeof value === 'bigint' ? Number(BigInt.asIntN(32, value)) : Number(value));
  const firstField = (bytes, field) => protobufFields(bytes).find(entry => entry.field === field) || null;
  const allFields = (bytes, field) => protobufFields(bytes).filter(entry => entry.field === field);

  function decodeTranslatedString(bytes) {
    if (!bytes) return '';
    const translations = [];
    for (const entry of protobufFields(bytes)) {
      if (entry.field !== 1 || entry.wire !== 2) continue;
      let text = '', language = '';
      for (const t of protobufFields(entry.value)) {
        if (t.field === 1 && t.wire === 2) text = asText(t.value);
        if (t.field === 2 && t.wire === 2) language = asText(t.value);
      }
      if (text) translations.push({ text, language });
    }
    const fr = translations.find(t => /^fr/i.test(t.language));
    const en = translations.find(t => /^en/i.test(t.language));
    return (fr || en || translations[0])?.text || '';
  }
  function decodeStopTimeEvent(bytes) {
    if (!bytes) return null;
    const event = {};
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 0) event.delay = asInt32(entry.value);
      if (entry.field === 2 && entry.wire === 0) event.time = asNumber(entry.value);
      if (entry.field === 3 && entry.wire === 0) event.uncertainty = asNumber(entry.value);
    }
    return Object.keys(event).length ? event : null;
  }
  function decodeTripDescriptor(bytes) {
    if (!bytes) return {};
    const trip = {};
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 2) trip.tripId = asText(entry.value);
      if (entry.field === 2 && entry.wire === 2) trip.startTime = asText(entry.value);
      if (entry.field === 3 && entry.wire === 2) trip.startDate = asText(entry.value);
      if (entry.field === 4 && entry.wire === 0) trip.scheduleRelationship = asNumber(entry.value);
      if (entry.field === 5 && entry.wire === 2) trip.routeId = asText(entry.value);
      if (entry.field === 6 && entry.wire === 0) trip.directionId = asNumber(entry.value);
    }
    return trip;
  }
  function decodeStopTimeUpdate(bytes) {
    const update = { arrival: null, departure: null };
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 0) update.stopSequence = asNumber(entry.value);
      if (entry.field === 2 && entry.wire === 2) update.arrival = decodeStopTimeEvent(entry.value);
      if (entry.field === 3 && entry.wire === 2) update.departure = decodeStopTimeEvent(entry.value);
      if (entry.field === 4 && entry.wire === 2) update.stopId = asText(entry.value);
      if (entry.field === 5 && entry.wire === 0) update.scheduleRelationship = asNumber(entry.value);
    }
    return update;
  }
  function decodeTripUpdate(bytes) {
    const update = { trip: {}, stopTimeUpdates: [] };
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 2) update.trip = decodeTripDescriptor(entry.value);
      if (entry.field === 2 && entry.wire === 2) update.stopTimeUpdates.push(decodeStopTimeUpdate(entry.value));
      if (entry.field === 4 && entry.wire === 0) update.timestamp = asNumber(entry.value);
      if (entry.field === 5 && entry.wire === 0) update.delay = asInt32(entry.value);
    }
    return update;
  }
  function decodePosition(bytes) {
    if (!bytes) return null;
    const pos = {};
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 5) pos.lat = entry.value;
      if (entry.field === 2 && entry.wire === 5) pos.lon = entry.value;
      if (entry.field === 3 && entry.wire === 5) pos.bearing = entry.value;
      if (entry.field === 5 && entry.wire === 5) pos.speed = entry.value;
    }
    return Number.isFinite(pos.lat) && Number.isFinite(pos.lon) && Math.abs(pos.lat) <= 90 && Math.abs(pos.lon) <= 180 ? pos : null;
  }
  function decodeVehiclePosition(bytes) {
    const vehicle = { trip: {} };
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 2) vehicle.trip = decodeTripDescriptor(entry.value);
      if (entry.field === 2 && entry.wire === 2) vehicle.position = decodePosition(entry.value);
      if (entry.field === 5 && entry.wire === 0) vehicle.timestamp = asNumber(entry.value);
      if (entry.field === 8 && entry.wire === 2) {
        for (const d of protobufFields(entry.value)) {
          if (d.field === 1 && d.wire === 2) vehicle.id = asText(d.value);
          if (d.field === 2 && d.wire === 2) vehicle.label = asText(d.value);
        }
      }
    }
    return vehicle;
  }
  function decodeAlert(bytes) {
    const alert = { stopIds: [], routeIds: [], activePeriods: [] };
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 2) {
        const period = {};
        for (const p of protobufFields(entry.value)) {
          if (p.field === 1 && p.wire === 0) period.start = asNumber(p.value);
          if (p.field === 2 && p.wire === 0) period.end = asNumber(p.value);
        }
        alert.activePeriods.push(period);
      }
      if (entry.field === 5 && entry.wire === 2) {
        for (const e of protobufFields(entry.value)) {
          if (e.field === 2 && e.wire === 2) alert.routeIds.push(asText(e.value));
          if (e.field === 5 && e.wire === 2) alert.stopIds.push(asText(e.value));
        }
      }
      if (entry.field === 6 && entry.wire === 0) alert.cause = asNumber(entry.value);
      if (entry.field === 7 && entry.wire === 0) alert.effect = asNumber(entry.value);
      if (entry.field === 8 && entry.wire === 2) alert.url = decodeTranslatedString(entry.value);
      if (entry.field === 10 && entry.wire === 2) alert.header = decodeTranslatedString(entry.value);
      if (entry.field === 11 && entry.wire === 2) alert.description = decodeTranslatedString(entry.value);
    }
    return alert;
  }
  function decodeGtfsRt(bytes) {
    const feed = { header: { timestamp: null }, tripUpdates: [], vehicles: [], alerts: [], entities: 0, skipped: 0 };
    for (const entry of protobufFields(bytes)) {
      if (entry.field === 1 && entry.wire === 2) {
        for (const h of protobufFields(entry.value)) {
          if (h.field === 3 && h.wire === 0) feed.header.timestamp = asNumber(h.value);
          if (h.field === 4 && h.wire === 2) feed.header.version = asText(h.value);
        }
      }
      if (entry.field !== 2 || entry.wire !== 2) continue;
      feed.entities += 1;
      let counted = false;
      for (const e of protobufFields(entry.value)) {
        if (e.field === 3 && e.wire === 2) { feed.tripUpdates.push(decodeTripUpdate(e.value)); counted = true; }
        if (e.field === 4 && e.wire === 2) { feed.vehicles.push(decodeVehiclePosition(e.value)); counted = true; }
        if (e.field === 5 && e.wire === 2) { feed.alerts.push(decodeAlert(e.value)); counted = true; }
      }
      if (!counted) feed.skipped += 1;
    }
    if (!feed.entities && !feed.header.version) throw new Error('réponse non GTFS-Realtime');
    return feed;
  }
  function stopCode(stopId) {
    const text = String(stopId || '');
    const tail = /([0-9]{6,12})$/.exec(text);
    return tail ? tail[1] : text.replace(/^[^0-9]*/, '').slice(0, 12);
  }
  function stationCodes(entity) {
    const attrs = entity.attrs || {};
    const codes = [];
    for (const [field, value] of Object.entries(attrs)) {
      if (value == null || typeof value === 'object') continue;
      const text = String(value).trim();
      if (/^\d{8,9}$/.test(text)) codes.push({ field, value: text });
      if (/^StopPoint:/i.test(text)) codes.push({ field, value: stopCode(text) });
    }
    for (const c of entity.stopCodes || []) if (!codes.some(x => x.value === c.value)) codes.push(c);
    return codes;
  }

  /* ---------- découverte GTFS-RT dans transport.data.gouv.fr ---------- */
  function isGtfsRt(resource) {
    const hay = norm(`${resource?.format || ''} ${resource?.title || ''} ${resource?.url || ''}`);
    return /gtfs[\s_-]*rt|gtfsrt|realtime|temps reel|temps-reel/.test(hay) && !/netex|siri/.test(norm(`${resource?.format || ''}`));
  }
  function classifyResource(resource) {
    const hay = norm(`${resource?.title || ''} ${resource?.url || ''}`);
    if (/position|vehicle|vehicule/.test(hay)) return 'positions';
    if (/alert|disruption|perturbation|service.?alert|situation/.test(hay)) return 'alerts';
    return 'tripUpdates';
  }
  async function transportDatasets() {
    const data = await fetchJson(TRANSPORT_API, { timeoutMs: 30000, cache: true, sourceId: 'transport-discovery' });
    const list = Array.isArray(data) ? data : [];
    recordSource('transport-discovery', { status: 'branché', url: TRANSPORT_API, count: list.length, detail: `${nf.format(list.length)} jeux examinés` });
    return list;
  }
  function discoverGtfsFeeds(datasets, terms) {
    const termList = [...new Set((terms || []).flatMap(t => tokens(t)))];
    const rtDatasets = [];
    let totalRtResources = 0;
    for (const dataset of datasets || []) {
      const resources = [...(dataset.resources || []), ...(dataset.community_resources || [])].filter(isGtfsRt);
      if (!resources.length) continue;
      totalRtResources += resources.length;
      const hay = [
        dataset.title, dataset.publisher?.name,
        ...(dataset.covered_area || []).map(a => `${a.nom || ''} ${a.type || ''}`),
        ...resources.map(r => `${r.title || ''} ${r.format || ''}`),
      ].join(' ');
      const normHay = norm(hay);
      const matched = termList.filter(term => normHay.includes(term));
      const score = matched.reduce((sum, term) => sum + Math.max(2, term.length), 0);
      if (!score) continue;
      rtDatasets.push({
        dataset: { id: dataset.id, title: dataset.title, pageUrl: dataset.page_url, publisher: dataset.publisher?.name || '', updatedAt: dataset.updated_at || null },
        score,
        matched,
        resources: resources.map(r => ({ title: r.title || '', format: r.format || '', url: r.url || r.original_url || '', updated: r.updated || null, kind: classifyResource(r) })),
      });
    }
    rtDatasets.sort((a, b) => b.score - a.score || String(b.dataset.updatedAt || '').localeCompare(String(a.dataset.updatedAt || '')));
    return {
      examinedDatasets: (datasets || []).length,
      rtDatasets: totalRtResources,
      matchingDatasets: rtDatasets.length,
      selected: rtDatasets[0] || null,
      candidates: rtDatasets.slice(0, 8).map(entry => ({ title: entry.dataset.title, pageUrl: entry.dataset.pageUrl, score: entry.score, resources: entry.resources.length, matched: entry.matched })),
      terms: termList,
    };
  }

  /* ---------- Wikidata / Wikipédia ---------- */
  function preferredLangs() {
    const docLang = root.document?.documentElement?.lang;
    const raw = [docLang, ...(root.navigator?.languages || []), root.navigator?.language || 'fr'].filter(Boolean);
    const base = raw.flatMap(code => String(code).split('-')[0].toLowerCase()).filter(code => /^[a-z]{2,3}$/.test(code));
    return [...new Set([...base, 'fr', 'en'])].slice(0, 4);
  }
  async function geosearchWikidata(lat, lon, radius = 350, limit = 25) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const url = `${WIKIDATA_API}?action=query&list=geosearch&gscoord=${lat}|${lon}&gsradius=${radius}&gslimit=${limit}&format=json&origin=*`;
    const data = await fetchJson(url, { sourceId: 'wikidata' });
    return data?.query?.geosearch || [];
  }
  async function loadWikidataEntities(ids) {
    const unique = [...new Set((ids || []).filter(Boolean))];
    const missing = unique.filter(id => !entityCache.get(id)?.claims);
    if (missing.length) {
      for (let i = 0; i < missing.length; i += 40) {
        const chunk = missing.slice(i, i + 40);
        const url = `${WIKIDATA_API}?action=wbgetentities&ids=${encodeURIComponent(chunk.join('|'))}&props=labels|descriptions|claims|sitelinks&languages=${preferredLangs().join('|')}&format=json&origin=*`;
        const data = await fetchJson(url, { sourceId: 'wikidata' });
        for (const id of chunk) {
          const entity = data?.entities?.[id];
          if (entity && !entity.missing) entityCache.set(id, entity);
        }
      }
    }
    const out = new Map();
    for (const id of unique) if (entityCache.has(id)) out.set(id, entityCache.get(id));
    return out;
  }
  async function loadLightEntities(ids) {
    const unique = [...new Set((ids || []).filter(Boolean))];
    const missing = unique.filter(id => !entityCache.has(id));
    for (let i = 0; i < missing.length; i += 40) {
      const chunk = missing.slice(i, i + 40);
      const url = `${WIKIDATA_API}?action=wbgetentities&ids=${encodeURIComponent(chunk.join('|'))}&props=labels|descriptions&languages=${preferredLangs().join('|')}&format=json&origin=*`;
      const data = await fetchJson(url, { sourceId: 'wikidata' });
      for (const id of chunk) {
        const entity = data?.entities?.[id];
        if (entity && !entity.missing) entityCache.set(id, entity);
      }
    }
    const out = new Map();
    for (const id of unique) if (entityCache.has(id)) out.set(id, entityCache.get(id));
    return out;
  }
  async function propertyLabel(pid) {
    if (propertyLabels.has(pid)) return propertyLabels.get(pid);
    try {
      const data = await fetchJson(`${WIKIDATA_API}?action=wbgetentities&ids=${pid}&props=labels&languages=fr|en&format=json&origin=*`);
      const labels = data?.entities?.[pid]?.labels || {};
      const label = labels.fr?.value || labels.en?.value || pid;
      propertyLabels.set(pid, label);
      return label;
    } catch { return pid; }
  }
  function claimValues(entity, pid) {
    return (entity?.claims?.[pid] || []).map(claim => claim?.mainsnak?.datavalue?.value).filter(inside);
  }
  function claimEntityIds(entity, pid) {
    return claimValues(entity, pid).filter(value => value && typeof value === 'object' && typeof value.id === 'string').map(value => value.id);
  }
  function claimTimes(entity, pid) {
    return claimValues(entity, pid).filter(value => value && typeof value === 'object' && typeof value.time === 'string')
      .map(value => dateText(value.time));
  }
  function claimStrings(entity, pid) {
    return claimValues(entity, pid).filter(value => typeof value === 'string');
  }
  function claimCoord(entity) {
    const values = claimValues(entity, 'P625');
    for (const value of values) {
      const lat = Number(value?.latitude), lon = Number(value?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
    }
    return null;
  }
  function entityLabel(entity, fallback = '') {
    if (!entity) return fallback;
    const labels = entity.labels || {};
    for (const lang of preferredLangs()) if (labels[lang]?.value) return labels[lang].value;
    return Object.values(labels)[0]?.value || fallback;
  }
  function entityDescription(entity) {
    if (!entity) return '';
    const descriptions = entity.descriptions || {};
    for (const lang of preferredLangs()) if (descriptions[lang]?.value) return descriptions[lang].value;
    return Object.values(descriptions)[0]?.value || '';
  }
  function domainHint(ctx, description) {
    const hay = norm(`${ctx.name} ${ctx.layerText}`), desc = norm(description || '');
    if (!desc) return 0;
    const groups = [
      [/(gare|station|rail|train|ferroviaire)/, /(gare|station|rail|train|ferroviaire)/],
      [/(stade|stadium|arena|sportif)/, /(stade|stadium|arena|sportif)/],
      [/(aeroport|airport|a[eé]rodrome|heliport|helipad)/, /(aeroport|airport|a[eé]rodrome|heliport|helipad)/],
    ];
    return groups.some(([a, b]) => a.test(hay) && b.test(desc)) ? 2.5 : 0;
  }
  async function wbSearch(name) {
    if (!name) return [];
    const url = `${WIKIDATA_API}?action=wbsearchentities&search=${encodeURIComponent(name)}&language=${preferredLangs()[0] || 'fr'}&limit=5&format=json&origin=*`;
    try {
      const data = await fetchJson(url, { sourceId: 'wikidata' });
      return (data?.search || []).map(entry => entry.id).filter(Boolean);
    } catch { return []; }
  }
  async function resolveWikidata(ctx) {
    if (ctx.qid) {
      const map = await loadWikidataEntities([ctx.qid]);
      return { id: ctx.qid, entity: map.get(ctx.qid) || null, distanceM: 0, selectedBy: 'identifiant fourni' };
    }
    let candidates = [];
    if (Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)) {
      const hits = await geosearchWikidata(ctx.lat, ctx.lon, 400, 30);
      const light = await loadLightEntities(hits.slice(0, 20).map(hit => hit.title));
      for (const hit of hits.slice(0, 20)) {
        const entity = light.get(hit.title);
        if (!entity) continue;
        const label = entityLabel(entity);
        const description = entityDescription(entity);
        const hint = domainHint(ctx, description);
        const score = overlap(ctx.name, label) * 4 + (norm(label) === norm(ctx.name) ? 6 : 0) + hint + Math.max(0, 1 - (hit.dist || 0) / 400);
        candidates.push({ id: hit.title, score, label, dist: hit.dist, description });
      }
      candidates.sort((a, b) => b.score - a.score);
    }
    if (!candidates.length && ctx.name) {
      const ids = await wbSearch(ctx.name);
      const map = await loadLightEntities(ids.slice(0, 5));
      for (const id of ids.slice(0, 5)) {
        const entity = map.get(id);
        if (!entity) continue;
        const label = entityLabel(entity);
        const description = entityDescription(entity);
        candidates.push({ id, score: overlap(ctx.name, label) * 4 + (norm(label) === norm(ctx.name) ? 6 : 0) + domainHint(ctx, description), label, dist: null, description });
      }
      candidates.sort((a, b) => b.score - a.score);
    }
    const best = candidates.find(c => c.score >= 0.7) || (candidates[0] && candidates[0].dist != null && candidates[0].dist <= 80 ? candidates[0] : null);
    if (!best) return { id: null, entity: null, distanceM: null, selectedBy: 'aucune correspondance' };
    const full = await loadWikidataEntities([best.id]);
    return { id: best.id, entity: full.get(best.id) || null, distanceM: best.dist, selectedBy: 'géorecherche + libellé' };
  }
  async function resolveWikipedia(ctx, wd) {
    const langs = preferredLangs();
    const sitelinks = wd?.entity?.sitelinks || {};
    const candidates = [];
    for (const lang of langs) {
      const site = sitelinks[`${lang}wiki`];
      if (site?.title) candidates.push({ lang, title: site.title });
    }
    for (const lang of langs) if (!candidates.some(c => c.lang === lang) && ctx.name) candidates.push({ lang, title: ctx.name, search: true });
    let lastError = null;
    for (const candidate of candidates.slice(0, 6)) {
      let title = candidate.title;
      try {
        if (candidate.search) {
          const searchUrl = `https://${candidate.lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(ctx.name)}&srlimit=3&format=json&origin=*`;
          const data = await fetchJson(searchUrl, { timeoutMs: 9000, sourceId: 'wikipedia' });
          const hit = data?.query?.search?.[0];
          if (!hit?.title) continue;
          title = hit.title;
        }
        const summaryUrl = `https://${candidate.lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
        const data = await fetchJson(summaryUrl, { timeoutMs: 9000, sourceId: 'wikipedia' });
        if (!data?.extract) continue;
        return {
          lang: candidate.lang,
          title: data.title || title,
          extract: String(data.extract).replace(/\s+/g, ' ').trim(),
          url: data.content_urls?.desktop?.page || `https://${candidate.lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
          description: data.description || '',
          coordinates: data.coordinates || null,
          readAt: nowIso(),
        };
      } catch (error) { lastError = error; }
    }
    return { error: lastError ? String(lastError?.message || lastError).slice(0, 140) : 'aucune page Wikipédia correspondante' };
  }

  /* ---------- météo, actualités, entités proches ---------- */
  async function fetchWeather(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { status: 'empty', reason: 'position absente' };
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m,precipitation&timezone=auto`;
    try {
      const data = await fetchJson(url, { timeoutMs: 9000, sourceId: 'weather' });
      const c = data?.current || {};
      const codes = { 0: 'ciel dégagé', 1: 'éclaircies', 2: 'partiellement nuageux', 3: 'couvert', 45: 'brouillard', 48: 'brouillard givrant', 51: 'bruine légère', 53: 'bruine', 55: 'bruine dense', 61: 'pluie faible', 63: 'pluie', 65: 'pluie forte', 71: 'neige faible', 73: 'neige', 75: 'neige forte', 80: 'averses faibles', 81: 'averses', 82: 'averses violentes', 95: 'orage', 96: 'orage avec grêle', 99: 'orage avec grêle forte' };
      const items = [];
      if (c.temperature_2m != null) items.push({ title: 'Température', detail: `${c.temperature_2m} °C` });
      if (c.weather_code != null) items.push({ title: 'Temps', detail: `${codes[c.weather_code] || 'code ' + c.weather_code}` });
      if (c.wind_speed_10m != null) items.push({ title: 'Vent', detail: `${c.wind_speed_10m} km/h` });
      if (c.precipitation != null) items.push({ title: 'Précipitations', detail: `${c.precipitation} mm` });
      return { status: items.length ? 'ok' : 'empty', items, sourceUrl: url, readAt: c.time || nowIso(), rawTime: c.time || null };
    } catch (error) {
      return { status: 'unavailable', reason: String(error?.message || error).slice(0, 140), sourceUrl: url, readAt: nowIso() };
    }
  }
  async function fetchNews(name) {
    if (!name) return { status: 'empty', articles: [], reason: 'nom absent' };
    const query = `"${String(name).replace(/"/g, '')}"`;
    const url = `${NEWS_ROUTE}?q=${encodeURIComponent(query)}&hl=${preferredLangs()[0] || 'fr'}`;
    try {
      const data = await fetchJson(url, { timeoutMs: 12000, sourceId: 'news' });
      const raw = (Array.isArray(data?.articles) ? data.articles : []).filter(a => a?.url && a?.title);
      const wanted = tokens(name);
      const articles = wanted.length ? raw.filter(a => wanted.some(token => norm(`${a.title} ${a.domain || ''} ${a.url || ''}`).includes(token))) : raw;
      const reason = raw.length && !articles.length ? `0 article correspondant aux mots-clés « ${wanted.join(', ')} » sur ${raw.length} article(s) lus` : (data?.reason || null);
      recordSource('news', { status: articles.length ? 'branché' : raw.length ? 'vide' : 'vide', url, count: articles.length, detail: `${data?.source || 'Google News RSS'} · ${articles.length}/${raw.length} article(s) retenus` });
      return { status: articles.length ? 'ok' : raw.length ? 'empty' : 'empty', articles, rawCount: raw.length, sourceLabel: data?.source || 'Google News RSS', sourceUrl: url, upstreamUrl: data?.url || null, readAt: nowIso(), reason };
    } catch (error) {
      recordSource('news', { status: 'indisponible', url, count: 0, detail: String(error?.message || error).slice(0, 120) });
      return { status: 'unavailable', articles: [], sourceLabel: 'Google News RSS', sourceUrl: url, readAt: nowIso(), reason: String(error?.message || error).slice(0, 140) };
    }
  }
  async function nearbyWikidata(lat, lon, excludeId) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const hits = await geosearchWikidata(lat, lon, 700, 30);
    const filtered = hits.filter(hit => hit.title !== excludeId).slice(0, 12);
    if (!filtered.length) return [];
    const light = await loadLightEntities(filtered.map(hit => hit.title));
    return filtered.map(hit => {
      const entity = light.get(hit.title);
      return { qid: hit.title, label: entityLabel(entity, hit.title), description: entityDescription(entity), lat: Number(hit.lat), lon: Number(hit.lon), distanceM: Number(hit.dist) || null };
    }).filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lon));
  }
  function loadedNearby(lat, lon, radiusM = 1500) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const live = root.ATLAS_LIVE;
    if (!live?.catalog || !live?.entry) return [];
    const out = [];
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    let scanned = 0;
    for (const desc of live.catalog()) {
      const entry = live.entry(desc.id);
      if (entry?.status !== 'chargée' || !Array.isArray(entry.records)) continue;
      for (const record of entry.records) {
        scanned += 1;
        const rlat = Number(record?.lat ?? record?.latitude), rlon = Number(record?.lon ?? record?.longitude ?? record?.lng);
        if (!Number.isFinite(rlat) || !Number.isFinite(rlon)) continue;
        const dx = (rlon - lon) * kx, dy = (rlat - lat) * ky;
        const distance = Math.hypot(dx, dy);
        if (distance > radiusM) continue;
        const name = record.label || record.name || record.toponyme || record.stopName || record.stop_name || record.title || record.id || 'Point';
        out.push({ name, lat: rlat, lon: rlon, distanceM: distance, source: entry.provider || entry.desc?.label || desc.label || desc.id, layerId: desc.id, layerName: entry.desc?.label || desc.label || desc.id, record, readAt: entry.readAt || desc.readAt || null });
      }
    }
    out.sort((a, b) => a.distanceM - b.distanceM);
    return { points: out.slice(0, 12), total: out.length, scanned };
  }

  /* ---------- contexte et nature de l'entité ---------- */
  function entityContext(p) {
    const attrs = p?.attributes || p?.properties || {};
    const lat = Number(p?.lat), lon = Number(p?.lon);
    const name = String(p?.name || p?.label || p?.id || 'Lieu').trim();
    const qid = p?.wikidataId || attrs.wikidataId || attrs.wikidata || null;
    const layerText = [p?.layerName, p?.layerId, p?.source, p?.provider?.name || p?.provider].filter(Boolean).join(' ');
    return { p, attrs, lat: Number.isFinite(lat) ? lat : NaN, lon: Number.isFinite(lon) ? lon : NaN, name, qid, layerText };
  }
  function stationEvidence(ctx, wd, wiki) {
    const attrs = ctx.attrs || {};
    const attrText = Object.values(attrs).filter(v => v != null && typeof v !== 'object').map(String).join(' ');
    const hay = norm(`${ctx.name} ${ctx.layerText} ${attrText} ${entityDescription(wd?.entity)} ${wiki?.description || ''} ${wiki?.extract || ''}`);
    const rail = /(gare|station|railway|ferroviaire|rail\b|train)/.test(hay);
    const otherMode = /(station de tram|station de metro|station de métro|arret de bus|arrêt de bus|bus stop|tram stop|metro station|subway station)/.test(hay);
    const codes = stationCodes(ctx);
    const explicit = /(gare|railway station|train station|gare ferroviaire)/.test(norm(`${ctx.name} ${ctx.layerText} ${entityDescription(wd?.entity)} ${wiki?.description || ''}`));
    return { active: (explicit || (rail && codes.length > 0)) && !otherMode, codes, hay };
  }

  /* ---------- fournisseur gare ---------- */
  async function operatorTerms(ctx, wd) {
    const operatorIds = claimEntityIds(wd?.entity, 'P137');
    const operatorMap = operatorIds.length ? await loadLightEntities(operatorIds) : new Map();
    const operators = operatorIds.map(id => ({ qid: id, label: entityLabel(operatorMap.get(id), id) }));
    const placeIds = [...claimEntityIds(wd?.entity, 'P131'), ...claimEntityIds(wd?.entity, 'P17')];
    const placeMap = placeIds.length ? await loadLightEntities(placeIds) : new Map();
    const places = placeIds.map(id => entityLabel(placeMap.get(id), '')).filter(Boolean);
    const terms = [ctx.name, ...operators.map(o => o.label), ...places, ...Object.values(ctx.attrs).filter(v => typeof v === 'string')];
    return { operators, places, terms };
  }
  function tripDelayText(delay) {
    if (delay == null || !Number.isFinite(delay)) return 'retard non publié';
    const minutes = Math.round(delay / 60);
    if (minutes > 0) return `retard ${minutes} min`;
    if (minutes < 0) return `avance ${Math.abs(minutes)} min`;
    return 'à l’heure';
  }
  function relationText(tripRel, stopRel) {
    if (tripRel === 3 || tripRel === 6) return 'annulé';
    if (stopRel === 1) return 'arrêt sauté';
    return null;
  }
  function matchStationFeed(feed, codes) {
    const wanted = codes.map(c => c.value).filter(Boolean);
    const items = [];
    let matchedStops = 0;
    for (const update of feed.tripUpdates || []) {
      for (const stop of update.stopTimeUpdates || []) {
        const id = String(stop.stopId || '');
        const code = stopCode(id);
        if (!wanted.some(value => value === code || id.endsWith('-' + value) || id.endsWith(':' + value))) continue;
        matchedStops += 1;
        const tripRel = update.trip?.scheduleRelationship;
        const rel = relationText(tripRel, stop.scheduleRelationship);
        for (const [kind, event] of [['arrivée', stop.arrival], ['départ', stop.departure]]) {
          if (!event) continue;
          const delay = event.delay != null ? event.delay : update.delay;
          items.push({
            kind,
            time: event.time != null ? event.time : null,
            delay: delay != null ? delay : null,
            delayText: rel || tripDelayText(delay),
            cancelled: rel === 'annulé' || rel === 'arrêt sauté',
            tripId: update.trip?.tripId || '',
            routeId: update.trip?.routeId || '',
            stopId: id,
            stopSequence: stop.stopSequence ?? null,
            relation: rel || '',
          });
        }
      }
    }
    items.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    return { items, matchedStops };
  }
  async function stationLive(ctx, wd, wiki, evidence) {
    const { operators, places, terms } = await operatorTerms(ctx, wd);
    let datasets;
    try { datasets = await transportDatasets(); }
    catch (error) {
      return { status: 'blocked', summary: `Découverte GTFS-RT impossible : ${String(error?.message || error).slice(0, 140)}`, items: [], blockers: [{ label: 'transport.data.gouv.fr', count: 0, detail: String(error?.message || error).slice(0, 140), sourceUrl: TRANSPORT_API }] };
    }
    const discovered = discoverGtfsFeeds(datasets, terms);
    if (!discovered.selected) {
      return {
        status: 'blocked',
        summary: `0 jeu GTFS-RT découvert pour cette gare sur ${nf.format(discovered.examinedDatasets)} jeux examinés (${nf.format(discovered.rtDatasets)} ressources GTFS-RT nationales).`,
        items: [],
        blockers: [{ label: 'Découverte GTFS-RT', count: 0, detail: `${discovered.examinedDatasets} jeux examinés · ${discovered.rtDatasets} ressources GTFS-RT · 0 correspondance pour ${terms.filter(Boolean).slice(0, 6).join(', ')}`, sourceUrl: TRANSPORT_API }],
        discovery: discovered,
        operators,
      };
    }
    const selected = discovered.selected;
    const resources = selected.resources || [];
    const byKind = { tripUpdates: [], positions: [], alerts: [] };
    for (const resource of resources) (byKind[resource.kind] || byKind.tripUpdates).push(resource);
    const feedResults = [];
    const blockers = [];
    let totalStopUpdates = 0, totalTrips = 0, totalMatches = 0;
    const liveItems = [];
    for (const resource of byKind.tripUpdates) {
      try {
        const bytes = await fetchBuffer(resource.url);
        const feed = decodeGtfsRt(bytes);
        const matched = matchStationFeed(feed, evidence.codes);
        totalStopUpdates += (feed.tripUpdates || []).reduce((sum, u) => sum + (u.stopTimeUpdates?.length || 0), 0);
        totalTrips += (feed.tripUpdates || []).length;
        totalMatches += matched.matchedStops;
        liveItems.push(...matched.items);
        feedResults.push({ url: resource.url, title: resource.title, bytes: bytes.length, trips: (feed.tripUpdates || []).length, stops: (feed.tripUpdates || []).reduce((sum, u) => sum + (u.stopTimeUpdates?.length || 0), 0), matched: matched.matchedStops, feedTimestamp: feed.header.timestamp });
        recordSource('gtfsrt', { status: 'branché', url: resource.url, count: (feed.tripUpdates || []).length, detail: `${resource.title || 'GTFS-RT'} · ${(feed.tripUpdates || []).length} courses · ${matched.matchedStops} arrêt(s) de la gare` });
      } catch (error) {
        blockers.push({ label: resource.title || 'GTFS-RT', count: 1, detail: `flux illisible : ${String(error?.message || error).slice(0, 120)}`, sourceUrl: resource.url });
      }
    }
    let trainPositions = [];
    let positionBlockers = [];
    if (!byKind.positions.length) {
      positionBlockers.push({ label: 'Positions de trains', count: 0, detail: `0 flux de positions sur ${resources.length} ressource(s) GTFS-RT du jeu « ${selected.dataset.title} » (${resources.map(r => r.kind).join(', ')}) ; le flux ne publie pas la position des trains`, sourceUrl: selected.dataset.pageUrl });
    } else {
      for (const resource of byKind.positions) {
        try {
          const bytes = await fetchBuffer(resource.url);
          const feed = decodeGtfsRt(bytes);
          const vehicles = (feed.vehicles || []).filter(v => v.position);
          trainPositions.push(...vehicles);
          recordSource('gtfsrt-positions', { status: 'branché', url: resource.url, count: vehicles.length, detail: `${vehicles.length} position(s) lue(s)` });
        } catch (error) {
          positionBlockers.push({ label: resource.title || 'positions', count: 1, detail: `flux illisible : ${String(error?.message || error).slice(0, 120)}`, sourceUrl: resource.url });
        }
      }
      if (!trainPositions.length) positionBlockers.push({ label: 'Positions de trains', count: 0, detail: 'flux de positions lu, aucune position de train publiée à cet instant', sourceUrl: byKind.positions[0].url });
    }
    if (trainPositions.length && Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)) {
      const near = trainPositions.filter(v => Math.hypot((v.position.lon - ctx.lon) * Math.cos(ctx.lat * Math.PI / 180), v.position.lat - ctx.lat) * 111.32 <= 80);
      const drawn = (near.length ? near : trainPositions).map(v => ({ lat: v.position.lat, lon: v.position.lon, label: `Train ${v.label || v.id || v.trip?.tripId || ''}`.trim() }));
      try { root.ATLAS_LIVE?.setExternal?.('place-sheet-trains', drawn, { color: 'rgba(255,176,86,.95)', label: 'Trains en direct (GTFS-RT)' }); } catch { /* dessin opportuniste */ }
    }
    let alerts = [];
    for (const resource of byKind.alerts) {
      try {
        const bytes = await fetchBuffer(resource.url);
        const feed = decodeGtfsRt(bytes);
        for (const alert of feed.alerts || []) {
          const concerns = (alert.stopIds || []).some(id => evidence.codes.some(c => String(id).includes(c.value))) || !(alert.stopIds || []).length;
          if (concerns) alerts.push({ header: alert.header || alert.description || 'Perturbation signalée', description: alert.description || '', url: alert.url || resource.url, readAt: feed.header.timestamp || null });
        }
        recordSource('gtfsrt-alerts', { status: 'branché', url: resource.url, count: (feed.alerts || []).length, detail: `${(feed.alerts || []).length} alerte(s)` });
      } catch (error) {
        blockers.push({ label: resource.title || 'alertes', count: 1, detail: `flux illisible : ${String(error?.message || error).slice(0, 120)}`, sourceUrl: resource.url });
      }
    }
    liveItems.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    if (!totalMatches && !blockers.length) {
      blockers.push({ label: 'Passages de la gare', count: 0, detail: `0 arrêt correspondant au code gare ${evidence.codes.map(c => c.value).join(', ') || '(absent)'} sur ${nf.format(totalStopUpdates)} arrêts et ${nf.format(totalTrips)} courses lus`, sourceUrl: feedResults[0]?.url || selected.dataset.pageUrl });
    }
    return {
      status: liveItems.length ? 'ok' : 'empty',
      selection: selected,
      discovered,
      operators,
      places,
      feedResults,
      items: liveItems,
      alerts,
      trainPositions,
      blockers: [...positionBlockers, ...blockers],
      summary: `${nf.format(liveItems.length)} passage(s) pour ${evidence.codes.map(c => `${c.field}=${c.value}`).join(', ') || 'cette gare'} sur ${nf.format(totalStopUpdates)} arrêts et ${nf.format(totalTrips)} courses lues dans ${byKind.tripUpdates.length} flux GTFS-RT de « ${selected.dataset.title} »${trainPositions.length ? ` · ${trainPositions.length} position(s) de train` : ''}`,
    };
  }

  /* ---------- rendu ---------- */
  function pill(status) {
    const cls = status === 'ok' || status === 'branché' ? 'ok' : status === 'empty' || status === 'vide' ? 'empty' : 'off';
    const label = ({ ok: 'lu', branché: 'branché', empty: 'vide', vide: 'vide', blocked: 'bloqué', unavailable: 'indisponible' })[status] || status;
    return `<span class="pl-pill pl-${cls}">${esc(label)}</span>`;
  }
  function blockerHtml(blocker) {
    return `<p class="pl-empty"><b>${esc(blocker.label || 'Blocage')}</b> · ${esc(blocker.count != null ? nf.format(blocker.count) : '—')} · ${esc(blocker.detail || '')}${blocker.sourceUrl ? ' · ' + link(blocker.sourceUrl, 'source') : ''}</p>`;
  }
  function sourceLine(url, label) {
    return url ? `<div class="pl-schema">${link(url, label || 'source')}</div>` : '';
  }
  function renderWeather(weather) {
    if (!weather) return '';
    if (weather.status === 'ok') {
      return `<section class="pl-section" data-ps-weather><h4>Météo maintenant</h4><ul class="pl-live-items">${weather.items.map(item => `<li><b>${esc(item.title)}</b> — ${esc(item.detail)}</li>`).join('')}</ul><div class="pl-muted">Lu ${esc(time(weather.readAt))}${weather.rawTime ? ' (relevé ' + esc(weather.rawTime) + ')' : ''} · ${link(weather.sourceUrl, 'Open-Meteo')}</div></section>`;
    }
    return `<section class="pl-section" data-ps-weather><h4>Météo maintenant</h4>${blockerHtml({ label: 'Open-Meteo', count: 0, detail: weather.reason || 'aucune mesure renvoyée', sourceUrl: weather.sourceUrl })}</section>`;
  }
  function renderStationLive(station) {
    if (!station) return '';
    const items = station.items || [];
    const rows = items.map(item => `<li>
      <div class="pl-match-head"><b>${esc(item.kind)} ${esc(clock(item.time))}</b>${pill(item.cancelled ? 'unavailable' : 'ok')}<span class="pl-date">${esc(item.delayText)}</span></div>
      <div class="pl-detail">Course ${esc(item.tripId || '—')}${item.routeId ? ' · ligne ' + esc(item.routeId) : ''} · arrêt ${esc(item.stopId)}${item.stopSequence != null ? ' · rang ' + esc(item.stopSequence) : ''}</div>
    </li>`).join('');
    const alerts = (station.alerts || []).map(alert => `<li><b>${esc(alert.header)}</b>${alert.description ? ' — ' + esc(alert.description) : ''}${alert.url ? ' ' + link(alert.url, 'alerte') : ''}</li>`).join('');
    return `<section class="pl-section" data-ps-station data-ps-station-status="${esc(station.status || '')}">
      <h4>Gare — départs, arrivées et trains en direct</h4>
      <p class="pl-muted">${esc(station.summary || '')}</p>
      ${station.selection ? `<div class="pl-schema">Jeu découvert : ${link(station.selection.dataset.pageUrl, station.selection.dataset.title)} · ${station.selection.resources.length} ressource(s) GTFS-RT (${station.selection.resources.map(r => r.kind).join(', ')})${station.selection.resources[0]?.url ? ' · ' + link(station.selection.resources[0].url, 'flux lu') : ''}</div>` : ''}
      ${rows ? `<ul class="pl-live-items pl-station-items">${rows}</ul>` : '<p class="pl-empty">0 départ ou arrivée correspondant dans les flux GTFS-RT lus.</p>'}
      ${(station.blockers || []).map(blockerHtml).join('')}
      ${alerts ? `<h4>Perturbations signalées</h4><ul class="pl-live-items">${alerts}</ul>` : ''}
    </section>`;
  }
  function renderGenericLive(ctx, wd, wiki, weather, news) {
    return `${renderWeather(weather)}
      <section class="pl-section"><h4>Flux temps réel spécialisé</h4>
      <p class="pl-empty"><b>Nature non spécialisée</b> · 0 flux temps réel spécialisé branché pour « ${esc(ctx.name)} » (le socle affiche la météo, les liens et les sources vérifiées).</p>
      <div class="pl-schema">Sources examinées : Wikidata ${wd?.entity ? '1 entité' : '0 entité'} · Wikipédia ${wiki?.extract ? '1 page' : '0 page'} · Open-Meteo ${weather?.status === 'ok' ? '1 relevé' : '0 relevé'} · Actualités ${news?.articles?.length || 0} article(s).</div></section>`;
  }
  async function renderIdentity(ctx, wd, wiki, extra) {
    const fields = [];
    const push = (label, value) => { if (inside(value)) fields.push(`<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`); };
    if (wd?.id) push('Wikidata', wd.id);
    if (wd?.entity) { push('Libellé Wikidata', entityLabel(wd.entity)); push('Description Wikidata', entityDescription(wd.entity)); }
    if (wiki?.description) push('Description Wikipédia', wiki.description);
    const qid = wd?.id;
    if (qid) for (const pid of ['P239', 'P240', 'P31', 'P137', 'P17', 'P131', 'P81']) {
      const ids = claimEntityIds(wd.entity, pid);
      const strings = claimStrings(wd.entity, pid);
      if (!ids.length && !strings.length) continue;
      const propLabel = await propertyLabel(pid);
      if (ids.length) {
        const map = await loadLightEntities(ids);
        const items = ids.slice(0, 12).map(id => {
          const label = entityLabel(map.get(id), id);
          const coord = claimCoord(map.get(id));
          return `<button type="button" class="pl-related-link" data-ps-open data-ps-qid="${esc(id)}" data-ps-name="${esc(label)}"${coord ? ` data-ps-lat="${coord.lat}" data-ps-lon="${coord.lon}"` : ''}>${esc(label)} <small>${esc(id)}</small></button>`;
        }).join(' ');
        fields.push(`<div><dt>${esc(propLabel)}</dt><dd class="pl-related-list">${items}${ids.length > 12 ? ` +${ids.length - 12}` : ''}</dd></div>`);
      }
      if (strings.length) push(propLabel, strings.join(', '));
    }
    if (extra?.station) {
      const codes = stationCodes(ctx);
      for (const c of codes) push(`Code gare (${c.field})`, c.value);
    }
    const html = fields.length ? `<section class="pl-section" data-ps-identity><h4>Identité enrichie</h4><dl>${fields.join('')}</dl><div class="pl-schema">Sources : ${qid ? link(`https://www.wikidata.org/wiki/${qid}`, 'Wikidata ' + qid) : 'aucune entité Wikidata'}${wiki?.url ? ' · ' + link(wiki.url, 'Wikipédia') : ''}</div></section>` : '<p class="pl-muted">Aucune identité enrichie trouvée dans Wikidata/Wikipédia ; les attributs de la source restent ci-dessous.</p>';
    return html;
  }
  async function renderHistory(ctx, wd, wiki, news) {
    const events = [];
    if (wd?.entity) {
      for (const pid of ['P571', 'P1619', 'P576', 'P793']) {
        const dates = claimTimes(wd.entity, pid);
        for (const date of dates) events.push({ date, label: await propertyLabel(pid), pid });
      }
    }
    const uniq = [];
    for (const e of events) if (!uniq.some(x => x.date === e.date && x.pid === e.pid)) uniq.push(e);
    uniq.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const parts = [];
    if (wiki?.extract) parts.push(`<p class="pl-detail">${esc(wiki.extract.slice(0, 900))}${wiki.extract.length > 900 ? '…' : ''}</p><div class="pl-schema">${link(wiki.url, 'Lire la page Wikipédia')} · lu ${esc(time(wiki.readAt || nowIso()))}</div>`);
    if (uniq.length) parts.push(`<ul class="pl-timeline">${uniq.map(e => `<li><span class="pl-date-badge">${esc(e.date)}</span><div><b>${esc(e.label)}</b><div class="pl-muted">Wikidata · ${link(`https://www.wikidata.org/wiki/${wd.id}`, wd.id)}</div></div></li>`).join('')}</ul>`);
    const worksRegex = /(travaux|r[ée]nov|am[ée]lior|r[ée]am[ée]nag|modernis|reconstruct|extension|agrandis|chantier|aiguillages|nouvelles voies|ouverture \u00e0 360)/i;
    const sentences = wiki?.extract ? wiki.extract.split(/(?<=[.!?])\s+/).filter(s => worksRegex.test(s)).slice(0, 4) : [];
    const workArticles = (news?.articles || []).filter(a => worksRegex.test(`${a.title || ''} ${a.domain || ''}`)).slice(0, 5);
    if (sentences.length || workArticles.length) {
      parts.push(`<section class="pl-section" data-ps-works><h4>Travaux et améliorations</h4><ul class="pl-live-items">${sentences.map(s => `<li>${esc(s)}</li>`).join('')}${workArticles.map(a => `<li><b>${esc(a.title)}</b> <span class="pl-muted">${a.publishedAt ? esc(time(a.publishedAt)) + ' · ' : ''}${esc(a.domain || '')}</span> ${link(a.url, 'article')}</li>`).join('')}</ul><div class="pl-schema">Extraits de la page Wikipédia lue${wiki?.url ? ' · ' + link(wiki.url, 'Wikipédia') : ''}${news?.sourceLabel ? ' · actualités ' + esc(news.sourceLabel) + ' ' + link(news.sourceUrl, 'relais') : ''}</div></section>`);
    } else {
      parts.push(`<p class="pl-empty" data-ps-works><b>Travaux et améliorations</b> · 0 mention dans la page Wikipédia lue et 0 article de travaux sur ${news?.articles?.length || 0} article(s)${wiki?.url ? ' · ' + link(wiki.url, 'page lue') : ''}${news?.sourceUrl ? ' · ' + link(news.sourceUrl, 'actualités lues') : ''}</p>`);
    }
    if (!parts.length) parts.push(blockerHtml({ label: 'Histoire', count: 0, detail: wiki?.error || (wd?.entity ? 'aucune date ou page Wikipédia trouvée pour cette entité' : 'aucune entité Wikidata et aucune page Wikipédia trouvées'), sourceUrl: wd?.id ? `https://www.wikidata.org/wiki/${wd.id}` : 'https://www.wikidata.org/' }));
    return parts.join('');
  }
  function renderNews(ctx, news) {
    if (news?.articles?.length) {
      return `<ul class="pl-live-items">${news.articles.slice(0, 10).map(article => `<li><b>${esc(article.title)}</b><div class="pl-detail">${article.publishedAt ? esc(time(article.publishedAt)) + ' · ' : ''}${article.domain ? esc(article.domain) + ' · ' : ''}${link(article.url, 'article')}</div></li>`).join('')}</ul><div class="pl-schema">${esc(news.sourceLabel)} · ${link(news.sourceUrl, 'appel relais')}${news.upstreamUrl ? ' · ' + link(news.upstreamUrl, 'flux RSS') : ''}${news.articles.length > 10 ? ` · ${news.articles.length - 10} autre(s) article(s) lus` : ''}</div>`;
    }
    return blockerHtml({ label: 'Actualités', count: news?.articles?.length || 0, detail: news?.reason || 'aucun article récent renvoyé', sourceUrl: news?.sourceUrl });
  }
  async function renderAround(ctx, wd, wiki, nearby, loaded, linkMap, labels) {
    const parts = [];
    const related = wd?.id
      ? relatedEntityLinks(wd, linkMap, labels)
      : '';
    if (related) parts.push(`<section class="pl-section"><h4>Entités liées (graphe du point)</h4>${related}</section>`);
    const nearbyRows = (nearby || []).map(item => `<li><button type="button" class="pl-related-link" data-ps-open data-ps-qid="${esc(item.qid)}" data-ps-name="${esc(item.label)}" data-ps-lat="${item.lat}" data-ps-lon="${item.lon}">${esc(item.label)}${item.description ? ' <small>' + esc(item.description) + '</small>' : ''}</button> <span class="pl-date">${item.distanceM != null ? Math.round(item.distanceM) + ' m' : ''}</span></li>`).join('');
    parts.push(`<section class="pl-section" data-ps-related><h4>Autour — entités proches cliquables</h4>${nearbyRows ? `<ul class="pl-live-items">${nearbyRows}</ul>` : '<p class="pl-muted">Aucune entité Wikidata proche trouvée dans un rayon de 700 m.</p>'}<div class="pl-schema">${nearby?.length || 0} entité(s) proche(s) lue(s) par géorecherche Wikidata · rayon 700 m · source ${link('https://www.wikidata.org/w/api.php?action=query&list=geosearch', 'Wikidata geosearch')}</div></section>`);
    const lp = loaded || { points: [], total: 0, scanned: 0 };
    if (lp.total) {
      parts.push(`<section class="pl-section"><h4>Points des couches chargées à moins de 1,5 km (${nf.format(lp.total)})</h4><ul class="pl-live-items">${lp.points.map(item => `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(item.name)}" data-ps-lat="${item.lat}" data-ps-lon="${item.lon}" data-ps-source="${esc(item.source)}" data-ps-layer="${esc(item.layerId)}" data-ps-layer-name="${esc(item.layerName)}">${esc(item.name)} <small>${esc(item.layerName)}</small></button> <span class="pl-date">${Math.round(item.distanceM)} m</span></li>`).join('')}</ul></section>`);
    } else {
      parts.push(`<section class="pl-section"><h4>Points des couches chargées</h4><p class="pl-muted">0 point chargé dans 1,5 km (${nf.format(lp.scanned)} enregistrement(s) parcourus dans les couches chargées).</p></section>`);
    }
    if (!related && !nearby?.length && !lp.total) parts.push(blockerHtml({ label: 'Autour', count: 0, detail: 'aucune entité liée ou proche trouvée', sourceUrl: 'https://www.wikidata.org/' }));
    return parts.join('');
  }
  function relatedEntityLinks(wd, map, labels) {
    const rows = [];
    for (const pid of ['P115', 'P466', 'P137', 'P81', 'P118', 'P131', 'P17', 'P84', 'P276', 'P793']) {
      const ids = claimEntityIds(wd.entity, pid);
      if (!ids.length) continue;
      const items = ids.slice(0, 12).map(id => {
        const related = map.get(id);
        const coord = claimCoord(related);
        const name = entityLabel(related, id);
        return `<button type="button" class="pl-related-link" data-ps-open data-ps-qid="${esc(id)}" data-ps-name="${esc(name)}"${coord ? ` data-ps-lat="${coord.lat}" data-ps-lon="${coord.lon}"` : ''}>${esc(name)} <small>${esc(id)}</small></button>`;
      }).join(' ');
      rows.push(`<div class="pl-related-row"><span class="pl-related-key" data-ps-prop="${esc(pid)}">${esc(labels?.get(pid) || pid)}</span><div class="pl-related-list">${items}</div></div>`);
    }
    return rows.length ? `<div class="pl-related-graph">${rows.join('')}</div>` : '';
  }
  function renderLinks(ctx, wd, wiki, station, extraLinks) {
    const links = [];
    const seen = new Set();
    const add = (url, label) => {
      const href = safeUrl(url);
      if (!href || seen.has(href)) return;
      seen.add(href);
      links.push(`<li>${link(href, label || href)}</li>`);
    };
    if (wd?.id) add(`https://www.wikidata.org/wiki/${wd.id}`, `Wikidata ${wd.id}`);
    if (wiki?.url) add(wiki.url, 'Wikipédia — ' + (wiki.title || ctx.name));
    const websites = wd?.entity ? [...claimStrings(wd.entity, 'P856'), ...claimStrings(wd.entity, 'P973')] : [];
    for (const website of websites) add(website, 'Site officiel');
    if (station?.ticketUrl) add(station.ticketUrl, station.ticketLabel || 'Billetterie — site officiel de l’opérateur');
    if (station?.selection?.dataset?.pageUrl) add(station.selection.dataset.pageUrl, 'transport.data.gouv.fr — jeu GTFS-RT découvert');
    if (station?.selection?.resources) for (const r of station.selection.resources) add(r.url, `Flux GTFS-RT — ${/^https?:/i.test(r.title || '') ? r.kind : (r.title || r.kind)}`);
    if (!links.length) links.push(blockerHtml({ label: 'Liens', count: 0, detail: 'aucun lien officiel trouvé dans Wikidata/Wikipédia', sourceUrl: 'https://www.wikidata.org/' }));
    const ticket = !station ? '' : station.ticketUrl
      ? `<div class="pl-ticket"><a class="pl-ticket-link" href="${esc(station.ticketUrl)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(station.ticketLabel || 'Billetterie — page officielle de l’opérateur')} ↗</a><p class="pl-muted">Lien sortant vers une page officielle (gare ou opérateur) lue dans Wikidata, sans lien direct de vente vérifié. ATLAS ne vend aucun billet et ne traite aucun paiement.</p></div>`
      : `<p class="pl-empty"><b>Billetterie</b> · 0 lien de vente trouvé dans Wikidata pour cette gare${station?.ticketBlocker ? ' — ' + esc(station.ticketBlocker) : ''}.</p>`;
    return `<ul class="pl-links">${links.join('')}</ul>${ticket}${extraLinks || ''}`;
  }

  /* placeholders pour les providers suivants (stade, aérien, routier, transit) */
  const providers = [];
  function registerProvider(provider) { if (provider?.id && !providers.some(p => p.id === provider.id)) providers.push(provider); }

  async function stationTicket(ctx, wd) {
    const websites = wd?.entity ? [...claimStrings(wd.entity, 'P856'), ...claimStrings(wd.entity, 'P973')] : [];
    const candidates = websites.map(url => ({ url, label: 'Billetterie — page officielle de la gare' }));
    const operatorIds = wd?.entity ? claimEntityIds(wd.entity, 'P137') : [];
    if (operatorIds.length) {
      const operatorMap = await loadLightEntities(operatorIds);
      for (const id of operatorIds) {
        const op = operatorMap.get(id);
        for (const url of (op ? [...claimStrings(op, 'P856'), ...claimStrings(op, 'P973')] : [])) candidates.push({ url, label: `Billetterie — site officiel ${entityLabel(op, id)}` });
      }
    }
    const good = candidates.filter(c => safeUrl(c.url));
    if (good.length) return { ticketUrl: safeUrl(good[0].url), ticketLabel: good[0].label, ticketBlocker: null };
    return { ticketUrl: null, ticketLabel: null, ticketBlocker: `0 page de vente parmi ${candidates.length} lien(s) candidat(s)` };
  }

  async function openRelated(options = {}) {
    const qid = options.qid || null;
    const lat = Number(options.lat), lon = Number(options.lon);
    const hasPosition = Number.isFinite(lat) && Number.isFinite(lon);
    const payload = {
      kind: 'live', nature: 'real',
      name: options.name || qid || 'Entité liée',
      id: qid ? 'wikidata:' + qid : 'related:' + (options.name || 'entité'),
      lat: hasPosition ? lat : null,
      lon: hasPosition ? lon : null,
      source: options.source || 'Wikidata',
      sourceUrl: qid ? `https://www.wikidata.org/wiki/${qid}` : null,
      readAt: nowIso(),
      attributes: { wikidataId: qid || undefined, ...(options.layer ? { layerId: options.layer } : {}), ...(options.attributes || {}) },
    };
    if (options.layerName) payload.layerName = options.layerName;
    if (!hasPosition) { delete payload.lat; delete payload.lon; }
    if (qid) payload.wikidataId = qid;
    if (typeof root.atlasInfoCard === 'function') root.atlasInfoCard(payload);
    if (hasPosition && typeof root.focus === 'function') {
      try { root.focus({ name: payload.name, lat, lon, kind: 'place' }, Math.max(Number(root.zoom) || 1, 5)); } catch { /* centrage opportuniste */ }
    }
    return payload;
  }

  async function attach(card, p, origin = {}) {
    if (!card || !p) return;
    const hostLive = card.querySelector?.('[data-ps-live]');
    if (hostLive && !p.wikidataId) hostLive.innerHTML = '<p class="pl-muted">Lecture des sources en direct (Wikidata, Wikipédia, météo, actualités, flux GTFS-RT)…</p>';
    const ctx = entityContext(p);
    if (!Number.isFinite(ctx.lat) && Number.isFinite(Number(origin.lat))) ctx.lat = Number(origin.lat);
    if (!Number.isFinite(ctx.lon) && Number.isFinite(Number(origin.lon))) ctx.lon = Number(origin.lon);
    if (p.attributes?.wikidataId && !ctx.qid) ctx.qid = p.attributes.wikidataId;
    if (!card.dataset) card.dataset = {};
    if (!card.dataset.psBound && typeof card.addEventListener === 'function') {
      card.dataset.psBound = '1';
      card.addEventListener('click', event => {
        const target = event.target.closest?.('[data-ps-open]');
        if (!target) return;
        event.preventDefault();
        openRelated({
          qid: target.dataset.psQid || null,
          name: target.dataset.psName || '',
          lat: target.dataset.psLat,
          lon: target.dataset.psLon,
          source: target.dataset.psSource || 'Wikidata',
          layer: target.dataset.psLayer || null,
          layerName: target.dataset.psLayerName || null,
        });
      });
    }
    const token = (card._psToken || 0) + 1;
    card._psToken = token;
    const [wdSettled, weatherSettled, newsSettled, nearbySettled] = await Promise.allSettled([
      resolveWikidata(ctx),
      fetchWeather(ctx.lat, ctx.lon),
      fetchNews(ctx.name),
      nearbyWikidata(ctx.lat, ctx.lon, ctx.qid),
    ]);
    const wd = wdSettled.status === 'fulfilled' ? wdSettled.value : { id: null, entity: null, error: String(wdSettled.reason?.message || wdSettled.reason) };
    const weather = weatherSettled.status === 'fulfilled' ? weatherSettled.value : { status: 'unavailable', reason: String(weatherSettled.reason?.message || weatherSettled.reason) };
    const news = newsSettled.status === 'fulfilled' ? newsSettled.value : { status: 'unavailable', articles: [], reason: String(newsSettled.reason?.message || newsSettled.reason), sourceUrl: NEWS_ROUTE };
    const rawNearby = nearbySettled.status === 'fulfilled' ? nearbySettled.value : [];
    const wikiSettled = await Promise.resolve(resolveWikipedia(ctx, wd)).then(value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }));
    const wiki = wikiSettled.status === 'fulfilled' ? wikiSettled.value : { error: String(wikiSettled.reason?.message || wikiSettled.reason) };
    if (token !== card._psToken) return;

    const nearby = rawNearby.filter(item => item.qid !== wd?.id && !(item.distanceM != null && item.distanceM < 60 && overlap(item.label, ctx.name) >= 0.5));
    const evidence = stationEvidence(ctx, wd, wiki);
    let station = null;
    const domainBlocks = [];
    if (evidence.active) {
      try { station = await stationLive(ctx, wd, wiki, evidence); }
      catch (error) { station = { status: 'blocked', summary: 'Flux gare indisponible', items: [], blockers: [{ label: 'Gare — flux', count: 0, detail: String(error?.message || error).slice(0, 160), sourceUrl: TRANSPORT_API }] }; }
      const ticket = await stationTicket(ctx, wd);
      station = { ...station, ...ticket };
    }
    for (const provider of providers) {
      if (typeof provider.matches === 'function' && !provider.matches({ ctx, wd, wiki, evidence })) continue;
      try { const result = await provider.load({ ctx, wd, wiki, weather, news, evidence, station }); if (result) { if (result.liveHtml) domainBlocks.push(result.liveHtml); Object.assign(ctx, result.context || {}); } }
      catch (error) { domainBlocks.push(blockerHtml({ label: provider.id, count: 0, detail: String(error?.message || error).slice(0, 160), sourceUrl: provider.url || '' })); }
    }
    if (token !== card._psToken) return;

    const linkIds = new Set();
    if (wd?.entity) {
      for (const pid of ['P115', 'P466', 'P137', 'P81', 'P118', 'P131', 'P17', 'P84', 'P276', 'P159']) for (const id of claimEntityIds(wd.entity, pid)) linkIds.add(id);
    }
    let linkMap = new Map();
    if (linkIds.size) { try { linkMap = await loadWikidataEntities([...linkIds]); } catch { linkMap = new Map(); } }
    if (token !== card._psToken) return;
    const loaded = loadedNearby(ctx.lat, ctx.lon, 1500);
    const labels = new Map();
    await Promise.all(['P115', 'P466', 'P137', 'P81', 'P118', 'P131', 'P17', 'P84', 'P276', 'P793'].map(async pid => {
      if (wd?.entity && claimEntityIds(wd.entity, pid).length) labels.set(pid, await propertyLabel(pid));
    }));
    if (token !== card._psToken) return;
    const aroundHost = card.querySelector?.('[data-ps-around]');
    if (aroundHost) aroundHost.innerHTML = await renderAround(ctx, wd, wiki, nearby, loaded, linkMap, labels);
    const liveHost = card.querySelector?.('[data-ps-live]');
    if (liveHost) {
      let html = '';
      if (station) html += renderStationLive(station);
      if (station || domainBlocks.length) html += renderWeather(weather);
      if (domainBlocks.length) html += domainBlocks.join('');
      if (!station && !domainBlocks.length) html += renderGenericLive(ctx, wd, wiki, weather, news);
      liveHost.innerHTML = html;
      liveHost.dataset.psLoaded = '1';
    }
    const identityHost = card.querySelector?.('[data-ps-identity]');
    if (identityHost) identityHost.innerHTML = await renderIdentity(ctx, wd, wiki, { station });
    if (token !== card._psToken) return;
    const historyHost = card.querySelector?.('[data-ps-history]');
    if (historyHost) historyHost.innerHTML = await renderHistory(ctx, wd, wiki, news);
    const newsHost = card.querySelector?.('[data-ps-news]');
    if (newsHost) newsHost.innerHTML = renderNews(ctx, news);
    const linksHost = card.querySelector?.('[data-ps-links]');
    if (linksHost) linksHost.innerHTML = renderLinks(ctx, wd, wiki, station);
    card._psContext = { ctx, wd, wiki, station, news, weather, nearby, loaded };
    return card._psContext;
  }

  root.ATLAS_PLACE_SHEET = {
    attach,
    openRelated,
    sources,
    recordSource,
    decodeGtfsRt,
    decodeTripUpdate,
    decodeAlert,
    stopCode,
    stationCodes,
    discoverGtfsFeeds,
    classifyResource,
    matchStationFeed,
    fetchWeather,
    fetchNews,
    providers: () => providers.slice(),
    registerProvider,
    __test: { protobufFields, tokens, overlap, entityContext, stationEvidence, stationTicket },
  };
})(typeof window !== 'undefined' ? window : globalThis);
