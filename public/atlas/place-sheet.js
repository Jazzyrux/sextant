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
  const AIR_ROUTE = '/api/atlas/air';
  const ROADS_ROUTE = '/api/atlas/roads';
  const TAXIS_ROUTE = '/api/atlas/taxis';
  const GTFS_ROUTE = '/api/atlas/gtfs';
  const ADSB_RETRY_DELAYS_MS = [300, 700];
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
      const value = String(raw);
      if (value.startsWith('/api/atlas/') && typeof location !== 'undefined' && location?.origin && location.origin !== 'null') return new URL(value, location.origin).href;
      const url = new URL(value);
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
  registerSource({ id: 'gtfs-static', label: 'GTFS statique — arrêts localisés pour estimer la position des trains en circulation (URL découverte à l’exécution)', url: '', family: 'Transports' });
  registerSource({ id: 'gtfsrt-transit', label: 'GTFS-Realtime bus, tram et métro — passages, lignes, alertes et véhicules (URL découverte à l’exécution)', url: '', family: 'Transports urbains' });
  registerSource({ id: 'wikidata-sparql', label: 'Wikidata SPARQL — clubs dont le lieu est le stade (P115 inverse)', url: 'https://query.wikidata.org/sparql', family: 'Stade' });
  registerSource({ id: 'espn', label: 'ESPN — recherche d’équipes, calendriers, classements, résultats et scoreboards (sans clé)', url: 'https://site.web.api.espn.com', family: 'Stade' });
  registerSource({ id: 'aviationweather', label: 'Aviation Weather Center (NOAA/NWS) — stations et aéroports (stationinfo)', url: 'https://aviationweather.gov/api/data/stationinfo', family: 'Aérien' });
  registerSource({ id: 'adsb', label: 'ADS-B ouvert sans clé — aéronefs en direct (registre serveur, cache 45 s, quarantaine et reprise via relais du site)', url: AIR_ROUTE, family: 'Aérien' });
  registerSource({ id: 'flights', label: 'Horaires de vols — API publique du site aéroport avec repli OpenSky (via relais du site)', url: AIR_ROUTE, family: 'Aérien' });
  registerSource({ id: 'opensky', label: 'OpenSky Network — repli des vols par aéroport (via relais du site)', url: 'https://opensky-network.org/api/flights/departure', family: 'Aérien' });
  registerSource({ id: 'roads-discovery', label: 'transport.data.gouv.fr — découverte des jeux de trafic routier temps réel', url: TRANSPORT_API, family: 'Trafic routier' });
  registerSource({ id: 'roads-qtv', label: 'Bison Futé / Cerema — capteurs QTV-DIR (vitesses et débits DATEX II, via relais du site)', url: 'https://transport.data.gouv.fr/datasets/etat-de-circulation-en-temps-reel-sur-le-reseau-national-routier-non-concede', family: 'Trafic routier' });
  registerSource({ id: 'roads-events', label: 'Bison Futé / DIR — évènements routiers DATEX II (via relais du site)', url: 'https://transport.data.gouv.fr/datasets/evenements-routiers-sur-le-reseau-routier-national-non-concede', family: 'Trafic routier' });
  registerSource({ id: 'taxis-live', label: 'Taxis et VTC — stations de taxi et sources VTC ouvertes (data.gouv.fr, portails CKAN et Opendatasoft)', url: TAXIS_ROUTE, family: 'Transports' });
  registerSource({ id: 'waze', label: 'Waze for Cities Data Program — accès partenaire seulement (aucune API publique ouverte)', url: 'https://www.waze.com/wazeforcities/', family: 'Trafic routier' });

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
        if (!response.ok) {
          const error = new Error(`HTTP ${response.status}${data?.reason ? ' — ' + String(data.reason).slice(0, 100) : ''}`);
          error.status = response.status;
          error.data = data;
          throw error;
        }
        return data;
      } catch (error) {
        if (error?.name === 'AbortError' || /aborted|timeout/i.test(String(error?.message || ''))) {
          throw new Error(`délai dépassé après ${Math.round(timeoutMs / 1000)} s`);
        }
        throw error;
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
    const format = norm(resource?.format || '');
    if (/^(csv|json|geojson|zip|gbfs|xml|shp|gtfs|netex|siri|pdf|web)$/.test(format)) return false;
    const hay = norm(`${resource?.title || ''} ${resource?.url || ''}`);
    if (/^(gtfs[\s_-]*rt|gtfsrt|protobuf|protobuf-json|application\/x-protobuf)$/.test(format)) return true;
    return /gtfs[\s_-]*rt|gtfsrt|protobuf/.test(hay) && (!format || format === 'other');
  }
  function datasetKind(dataset, resources) {
    const resourceText = resources.map(r => `${r.title || ''} ${r.format || ''} ${r.url || ''}`).join(' ');
    const hay = norm(`${dataset.title || ''} ${dataset.publisher?.name || ''} ${resourceText}`);
    return {
      bike: /(^|[^a-z])(vls|velib|velo|velos|trottinette|gbfs|autopartage|car ?sharing|covoiturage|stationnement|bornes?)([^a-z]|$)/.test(hay)
        || resources.some(r => /(^|[^a-z])(gbfs|velib|vls)([^a-z]|$)/.test(norm(`${r.format || ''} ${r.title || ''} ${r.url || ''}`))),
      rail: /(^|[^a-z])(sncf|train|trains|tgv|ter|intercites|transilien|ferroviaire|ferroviaires|rail|railway|oce[a-z]*)([^a-z]|$)/.test(hay),
      urban: /(^|[^a-z])(urbain|urbaine|bus|tram|tramway|metro|metropolitain|tisseo|setram|bibus|ratp|idfm|tcl)([^a-z]|$)/.test(hay),
    };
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
  function discoverGtfsFeeds(datasets, terms, options = {}) {
    const termList = [...new Set((terms || []).flatMap(t => tokens(t)))];
    const operatorSet = new Set((options.operators || []).flatMap(t => tokens(t)));
    const placeSet = new Set((options.places || []).flatMap(t => tokens(t)));
    const profile = options.profile || null;
    const rtDatasets = [];
    let totalRtResources = 0;
    let excludedNonRt = 0;
    for (const dataset of datasets || []) {
      const allResources = [...(dataset.resources || []), ...(dataset.community_resources || [])];
      const resources = allResources.filter(isGtfsRt);
      if (!resources.length) continue;
      totalRtResources += resources.length;
      const kind = datasetKind(dataset, resources);
      if (profile === 'rail' && (!kind.rail || kind.bike)) { excludedNonRt += 1; continue; }
      if (profile === 'transit' && (kind.bike || (kind.rail && !kind.urban))) { excludedNonRt += 1; continue; }
      const hay = [
        dataset.title, dataset.publisher?.name,
        ...(dataset.covered_area || []).map(a => `${a.nom || ''} ${a.type || ''}`),
        ...resources.map(r => `${r.title || ''} ${r.format || ''}`),
      ].join(' ');
      const normHay = norm(hay);
      const publisherHay = norm(`${dataset.publisher?.name || ''} ${dataset.title || ''}`);
      const matched = termList.filter(term => normHay.includes(term));
      let score = matched.reduce((sum, term) => {
        const weight = operatorSet.has(term) ? 8 : placeSet.has(term) ? 4 : 2;
        const publisherBonus = operatorSet.has(term) && publisherHay.includes(term) ? 16 : 0;
        return sum + Math.max(2, term.length) * weight + publisherBonus;
      }, 0);
      if (!score && !(profile === 'rail' && kind.rail)) continue;
      if (profile === 'rail' && kind.rail) score += 6;
      if (profile === 'transit' && kind.urban) score += 2;
      const staticGtfs = allResources.find(r => norm(r.format || '') === 'gtfs' && r.url) || null;
      rtDatasets.push({
        dataset: { id: dataset.id, title: dataset.title, pageUrl: dataset.page_url, publisher: dataset.publisher?.name || '', updatedAt: dataset.updated_at || null },
        score,
        matched,
        kind,
        staticGtfs: staticGtfs ? { title: staticGtfs.title || 'GTFS', url: staticGtfs.url || staticGtfs.original_url || '' } : null,
        resources: resources.map(r => ({ title: r.title || '', format: r.format || '', url: r.url || r.original_url || '', updated: r.updated || null, kind: classifyResource(r) })),
      });
    }
    rtDatasets.sort((a, b) => b.score - a.score || b.resources.length - a.resources.length || String(b.dataset.updatedAt || '').localeCompare(String(a.dataset.updatedAt || '')));
    return {
      examinedDatasets: (datasets || []).length,
      rtDatasets: totalRtResources,
      matchingDatasets: rtDatasets.length,
      selected: rtDatasets[0] || null,
      ranked: rtDatasets.slice(0, 8),
      candidates: rtDatasets.slice(0, 8).map(entry => ({ title: entry.dataset.title, pageUrl: entry.dataset.pageUrl, score: entry.score, resources: entry.resources.length, matched: entry.matched })),
      excludedDatasets: excludedNonRt,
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
        const url = `${WIKIDATA_API}?action=wbgetentities&ids=${encodeURIComponent(chunk.join('|'))}&props=labels|descriptions|aliases|claims|sitelinks&languages=${preferredLangs().join('|')}&format=json&origin=*`;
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
              const url = `${WIKIDATA_API}?action=wbgetentities&ids=${encodeURIComponent(chunk.join('|'))}&props=labels|descriptions|aliases&languages=${preferredLangs().join('|')}&format=json&origin=*`;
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
  function entityAliases(entity, limit = 10) {
    if (!entity) return [];
    const seen = new Set();
    const out = [];
    const groups = { ...(entity.aliases || {}) };
    const languages = preferredLangs();
    for (const lang of languages) {
      for (const alias of groups[lang] || []) {
        const value = String(alias?.value || '').trim();
        const key = norm(value);
        if (!value || seen.has(key)) continue;
        seen.add(key);
        out.push(value);
        if (out.length >= limit) return out;
      }
    }
    return out;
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
  function pointDistanceM(lat1, lon1, lat2, lon2) {
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;
    const kx = 111320 * Math.cos(lat1 * Math.PI / 180), ky = 110540;
    return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * ky);
  }
  function labelStartsName(labelNorm, nameNorm) {
    if (!labelNorm || !nameNorm) return false;
    return labelNorm === nameNorm || labelNorm.startsWith(nameNorm + ' ') || labelNorm.startsWith(nameNorm + '-') || labelNorm.startsWith(nameNorm + '(');
  }
  async function resolveWikidata(ctx) {
    if (ctx.qid) {
      const map = await loadWikidataEntities([ctx.qid]);
      return { id: ctx.qid, entity: map.get(ctx.qid) || null, distanceM: 0, selectedBy: 'identifiant fourni' };
    }
    const nameNorm = norm(ctx.name);
    const hasPoint = Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon);
    const hits = hasPoint ? await geosearchWikidata(ctx.lat, ctx.lon, 3000, 50) : [];
    const hitById = new Map(hits.map(hit => [hit.title, hit]));
    const ids = hits.slice(0, 30).map(hit => hit.title);
    let entities = ids.length ? await loadLightEntities(ids) : new Map();
    const scoreCandidate = (id, hit) => {
      const entity = entities.get(id);
      if (!entity) return null;
      const label = entityLabel(entity);
      const description = entityDescription(entity);
      const labelNorm = norm(label);
      if (!labelNorm) return null;
      const exact = labelNorm === nameNorm;
      const starts = labelStartsName(labelNorm, nameNorm);
      const matchScore = overlap(ctx.name, label);
      const hint = domainHint(ctx, description);
      if (!exact && !starts && hint === 0) return null;
      if (!exact && !starts && matchScore < 0.5) return null;
      const coord = claimCoord(entity);
      let dist = hit && Number.isFinite(Number(hit.dist)) ? Number(hit.dist) : null;
      if (dist == null && coord && hasPoint) dist = pointDistanceM(ctx.lat, ctx.lon, coord.lat, coord.lon);
      if (hasPoint && hit == null && dist == null) return null;
      if (dist != null && dist > 60000) return null;
      const communeLike = /(commune|municipalite|ville|village|bourg)/.test(norm(description));
      let score = matchScore * 3 + (exact ? 12 : 0) + (starts ? 4 : 0) + hint;
      if (communeLike) score += 1.5;
      if (dist != null) score += Math.max(0, 4 - dist / 500);
      if (!coord && hit == null) score -= 0.5;
      return { id, score, matchScore, exact, starts, hint, label, dist, description };
    };
    let candidates = ids.map(id => scoreCandidate(id, hitById.get(id))).filter(Boolean);
    const strongNear = candidates.some(c => c.exact && (c.dist == null || c.dist <= 5000));
    if (!strongNear && ctx.name) {
      const searchIds = (await wbSearch(ctx.name)).filter(id => !entities.has(id));
      if (searchIds.length) {
        const extra = await loadWikidataEntities(searchIds);
        for (const [id, entity] of extra) entities.set(id, entity);
        for (const id of searchIds) if (entities.has(id)) ids.push(id);
        candidates = ids.map(id => scoreCandidate(id, hitById.get(id))).filter(Boolean);
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0] && candidates[0].score >= (candidates[0].exact ? 8 : 2) ? candidates[0] : null;
    if (!best) return { id: null, entity: null, distanceM: null, selectedBy: 'aucune correspondance' };
    const full = await loadWikidataEntities([best.id]);
    return {
      id: best.id,
      entity: full.get(best.id) || entities.get(best.id) || null,
      distanceM: best.dist != null ? Math.round(best.dist) : null,
      selectedBy: best.exact ? 'géorecherche + libellé exact' : 'géorecherche + libellé',
    };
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
    const nameNorm = norm(ctx.name);
    const hasPoint = Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon);
    const titleMatches = title => {
      const titleNorm = norm(title);
      if (!titleNorm || !nameNorm) return false;
      return titleNorm === nameNorm || titleNorm.startsWith(nameNorm + ' (') || titleNorm.startsWith(nameNorm + ' -') || titleNorm.startsWith(nameNorm + ' ') || titleNorm.startsWith(nameNorm + '-') || nameNorm.startsWith(titleNorm + ' (');
    };
    const summaryFor = async (lang, title) => {
      const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
      const data = await fetchJson(summaryUrl, { timeoutMs: 9000, sourceId: 'wikipedia' });
      if (!data?.extract) return null;
      const coords = data.coordinates && Number.isFinite(Number(data.coordinates.lat)) && Number.isFinite(Number(data.coordinates.lon))
        ? { lat: Number(data.coordinates.lat), lon: Number(data.coordinates.lon) } : null;
      const dist = coords && hasPoint ? pointDistanceM(ctx.lat, ctx.lon, coords.lat, coords.lon) : null;
      return {
        lang,
        title: data.title || title,
        extract: String(data.extract).replace(/\s+/g, ' ').trim(),
        url: data.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
        description: data.description || '',
        coordinates: coords,
        distanceM: dist != null ? Math.round(dist) : null,
        readAt: nowIso(),
      };
    };
    let lastError = null;
    for (const candidate of candidates.slice(0, 6)) {
      try {
        if (candidate.search) {
          const searchUrl = `https://${candidate.lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(ctx.name)}&srlimit=5&format=json&origin=*`;
          const data = await fetchJson(searchUrl, { timeoutMs: 9000, sourceId: 'wikipedia' });
          for (const hit of (data?.query?.search || []).slice(0, 5)) {
            if (!hit?.title) continue;
            const page = await summaryFor(candidate.lang, hit.title);
            if (!page) continue;
            const near = page.distanceM != null && page.distanceM <= 30000;
            if (!titleMatches(page.title) && !near) continue;
            if (page.distanceM != null && page.distanceM > 30000) continue;
            return page;
          }
          continue;
        }
        const page = await summaryFor(candidate.lang, candidate.title);
        if (!page) continue;
        if (page.distanceM != null && page.distanceM > 50000) continue;
        return page;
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
  /* ---------- actualités : contexte du lieu, preuve mesurée et désambiguïsation ---------- */
  function foldNewsText(value) {
    return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/Œ/g, 'OE').replace(/œ/g, 'oe').replace(/Æ/g, 'AE').replace(/æ/g, 'ae')
      .replace(/[’‘‛`´]/g, "'").replace(/[‐‑‒–—−]/g, '-').toLowerCase();
  }
  function foldNewsWithMap(value) {
    const original = String(value ?? '');
    let folded = '';
    const map = [];
    for (let i = 0; i < original.length; i += 1) {
      const piece = foldNewsText(original[i]);
      for (let k = 0; k < piece.length; k += 1) { folded += piece[k]; map.push(i); }
    }
    return { original, folded, map };
  }
  function escapeRegex(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function newsPhrasePattern(phrase) {
    const parts = foldNewsText(phrase).split(/[\s-]+/).filter(Boolean);
    return parts.length ? parts.map(escapeRegex).join('[-\\s]+') : '';
  }
  function newsPhraseRegex(phrase, global = false) {
    const pattern = newsPhrasePattern(phrase);
    if (!pattern) return null;
    return new RegExp(`(?<![\\p{L}\\p{N}-])${pattern}(?![\\p{L}\\p{N}-])`, global ? 'gu' : 'u');
  }
  function newsPhraseInFolded(folded, phrase) {
    const re = newsPhraseRegex(phrase);
    return re ? re.test(folded) : false;
  }
  function newsPhraseMatches(folded, phrase) {
    const re = newsPhraseRegex(phrase, true);
    if (!re) return [];
    const out = [];
    let match;
    while ((match = re.exec(folded))) {
      out.push({ index: match.index, length: match[0].length });
      if (!match[0].length) re.lastIndex += 1;
    }
    return out;
  }
  function newsTokenInFolded(folded, value) {
    const token = foldNewsText(value).trim();
    if (!token) return false;
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(token)}(?![\\p{L}\\p{N}])`, 'u').test(folded);
  }
  function emptyNewsContext(ctx = {}) {
    return {
      name: String(ctx.name || '').trim(),
      lat: Number(ctx.lat), lon: Number(ctx.lon),
      postcodes: [], insee: [], adminNames: [], adminCodes: [], neighbors: [], postalPeers: [],
      ambiguous: null, contextTerm: '',
    };
  }
  function addNewsValue(list, value) {
    const text = String(value ?? '').trim();
    if (!text) return;
    const key = foldNewsText(text);
    if (!list.some(item => foldNewsText(item) === key)) list.push(text);
  }
  function addNewsAttributes(context, attrs) {
    for (const [field, raw] of Object.entries(attrs || {})) {
      if (raw == null || typeof raw === 'object') continue;
      const key = foldNewsText(field);
      const value = String(raw).trim();
      if (!value) continue;
      if (/(^|_)(insee|code_insee|code_commune_insee|codecommune|commune_code|citycode|city_code)($|_)/.test(key)) addNewsValue(context.insee, value);
      else if (/postal|postcode|zip|(^|_)cp($|_)/.test(key)) addNewsValue(context.postcodes, value);
      else if (/(departement|department|region|state|county)/.test(key) && !/code/.test(key) && value.length >= 4) addNewsValue(context.adminNames, value);
    }
  }
  function addNewsKey(context, key) {
    const type = foldNewsText(key?.type || '');
    const value = String(key?.value ?? '').trim();
    if (!value) return;
    if (type.includes('postal')) addNewsValue(context.postcodes, value);
    else if (type.includes('commune-code') || type.includes('citycode') || type.includes('insee')) addNewsValue(context.insee, value);
    else if (/(department|region|state|county|province)/.test(type)) {
      if (type.includes('code')) addNewsValue(context.adminCodes, value);
      else if (type.includes('name')) addNewsValue(context.adminNames, value);
    }
  }
  function addNewsNeighbors(context, items, fallbackSource = '') {
    for (const item of items || []) {
      const label = String(item?.label || item?.name || item?.title || '').trim();
      if (!label) continue;
      const folded = foldNewsText(label);
      const compact = folded.replace(/[^a-z0-9]/g, '');
      if (compact.length < 4 || folded === foldNewsText(context.name)) continue;
      if (context.neighbors.some(entry => foldNewsText(entry.label) === folded)) continue;
      context.neighbors.push({ label, source: String(item.layerName || item.layerId || item.source || fallbackSource || '').trim() });
      if (context.neighbors.length >= 24) break;
    }
  }
  function newsAdminNameUsable(value) {
    return foldNewsText(value).replace(/[^a-z0-9]/g, '').length >= 4;
  }
  function newsParentheticalProof(content, context) {
    const folded = foldNewsText(content).trim();
    if (!folded) return null;
    for (const value of context.postcodes || []) {
      if (/^[0-9a-z]{3,}$/i.test(value) && newsTokenInFolded(folded, value)) return { type: 'postal', value, label: `code postal ${value}` };
    }
    for (const value of context.insee || []) {
      if (/^[0-9a-z]{4,}$/i.test(value) && newsTokenInFolded(folded, value)) return { type: 'insee', value, label: `code INSEE ${value}` };
    }
    for (const value of context.adminCodes || []) {
      if (/^[0-9a-z]{1,3}$/i.test(value) && newsTokenInFolded(folded, value)) return { type: 'admin-code', value, label: `contexte département/région ${value}` };
    }
    for (const value of context.adminNames || []) {
      if (newsAdminNameUsable(value) && newsPhraseInFolded(folded, value)) return { type: 'admin', value, label: `contexte ${value}` };
    }
    for (const entry of context.neighbors || []) {
      if (newsPhraseInFolded(folded, entry.label)) return { type: 'neighbor', value: entry.label, label: `toponyme voisin « ${entry.label} »${entry.source ? ' (' + entry.source + ')' : ''}` };
    }
    return null;
  }
  function newsCoordinatesInText(text) {
    const out = [];
    const re = /(?<![\d.])(-?\d{1,3}\.\d{2,})\s*(?:°\s*)?([NSEOW])?\s*[,;/\s]\s*(-?\d{1,3}\.\d{2,})\s*(?:°\s*)?([NSEOW])?/giu;
    let match;
    while ((match = re.exec(String(text || '')))) {
      const first = Number(match[1]), second = Number(match[3]);
      if (!Number.isFinite(first) || !Number.isFinite(second)) continue;
      const normH = value => (String(value || '').toUpperCase() === 'O' ? 'W' : String(value || '').toUpperCase());
      const h1 = normH(match[2]), h2 = normH(match[4]);
      const isLat = value => value === 'N' || value === 'S';
      const isLon = value => value === 'E' || value === 'W';
      const swap = isLon(h1) || isLat(h2);
      let lat = swap ? second : first;
      let lon = swap ? first : second;
      if (h1 === 'S' || h2 === 'S') lat = -Math.abs(lat);
      if (h1 === 'N' || h2 === 'N') lat = Math.abs(lat);
      if (h1 === 'W' || h2 === 'W') lon = -Math.abs(lon);
      if (h1 === 'E' || h2 === 'E') lon = Math.abs(lon);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      out.push({ lat, lon });
    }
    return out;
  }
  function newsArticleText(article) {
    return [article?.title, article?.description, article?.snippet, article?.summary, article?.content, article?.body, article?.text]
      .filter(value => typeof value === 'string' && value.trim()).join(' ');
  }
  function newsExactNameProof(text, context) {
    const { original, folded, map } = foldNewsWithMap(text);
    for (const match of newsPhraseMatches(folded, context.name)) {
      const startOrig = map[match.index];
      const endOrig = map[match.index + match.length - 1] + 1;
      const before = original.slice(0, startOrig).trimEnd();
      const previous = /([\p{L}\p{M}'’-]+)$/u.exec(before)?.[1] || '';
      if (previous && /^\p{Lu}/u.test(previous)) continue;
      let next = match.index + match.length;
      while (next < folded.length && /\s/.test(folded[next])) next += 1;
      let parenthetical = null;
      if (next < folded.length && /[\p{L}\p{N}]/u.test(folded[next])) continue;
      if (folded[next] === '(') {
        const close = folded.indexOf(')', next + 1);
        if (close > next + 1) {
          parenthetical = newsParentheticalProof(folded.slice(next + 1, close), context);
          const hasContextData = ['postcodes', 'insee', 'adminCodes', 'adminNames', 'neighbors'].some(key => (context[key] || []).length > 0);
          if (!parenthetical && hasContextData) continue;
        }
      }
      return { valid: true, start: startOrig, end: endOrig, parenthetical };
    }
    return { valid: false };
  }
  function newsArticleProofs(article, context) {
    const text = newsArticleText(article);
    if (!text || !context?.name) return [];
    const folded = foldNewsText(text);
    const proofs = [];
    const addProof = proof => {
      if (!proof) return;
      if (!proofs.some(item => item.type === proof.type && foldNewsText(item.value) === foldNewsText(proof.value))) proofs.push(proof);
    };
    const exact = newsExactNameProof(text, context);
    if (exact.valid) addProof({ type: 'name', value: context.name, label: `nom exact « ${context.name} »` });
    for (const value of context.postcodes || []) if (newsTokenInFolded(folded, value)) addProof({ type: 'postal', value, label: `code postal ${value}` });
    for (const value of context.insee || []) if (/^[0-9a-z]{4,}$/i.test(value) && newsTokenInFolded(folded, value)) addProof({ type: 'insee', value, label: `code INSEE ${value}` });
    for (const value of context.adminNames || []) if (newsAdminNameUsable(value) && newsPhraseInFolded(folded, value)) addProof({ type: 'admin', value, label: `contexte ${value}` });
    for (const entry of context.neighbors || []) if (newsPhraseInFolded(folded, entry.label)) addProof({ type: 'neighbor', value: entry.label, label: `toponyme voisin « ${entry.label} »${entry.source ? ' (' + entry.source + ')' : ''}` });
    for (const match of folded.matchAll(/\(([^)]*)\)/g)) addProof(newsParentheticalProof(match[1], context));
    if (Number.isFinite(context.lat) && Number.isFinite(context.lon)) {
      const near = newsCoordinatesInText(text).find(point => {
        const distance = pointDistanceM(context.lat, context.lon, point.lat, point.lon);
        return distance != null && distance <= 25000;
      });
      if (near) {
        const distance = pointDistanceM(context.lat, context.lon, near.lat, near.lon);
        const distanceText = distance >= 1000 ? (distance / 1000).toFixed(1) + ' km' : Math.round(distance) + ' m';
        addProof({ type: 'coords', value: `${near.lat},${near.lon}`, label: `coordonnées ${near.lat}, ${near.lon} (${distanceText})`, distanceM: Math.round(distance) });
      }
    }
    if (exact.parenthetical) addProof(exact.parenthetical);
    return proofs;
  }
  function newsNameInLongerToken(text, context) {
    const folded = foldNewsText(text);
    const pattern = newsPhrasePattern(context?.name || '');
    if (!pattern) return false;
    const re = new RegExp(pattern, 'gu');
    let match;
    while ((match = re.exec(folded))) {
      const before = folded[match.index - 1] || '';
      const after = folded[match.index + match[0].length] || '';
      if (/[\p{L}\p{N}-]/u.test(before) || /[\p{L}\p{N}-]/u.test(after)) return true;
    }
    return false;
  }
  function newsKeptProofs(article, context) {
    const text = newsArticleText(article);
    const folded = foldNewsText(text);
    const exact = newsExactNameProof(text, context);
    if (!exact.valid && newsNameInLongerToken(text, context)) return null;
    const proofs = newsArticleProofs(article, context);
    if (!proofs.length) return null;
    const hasName = exact.valid && proofs.some(proof => proof.type === 'name');
    const peerMentioned = !hasName && (context.postalPeers || []).some(name => newsPhraseInFolded(folded, name));
    const postalStrong = proofs.some(proof => proof.type === 'postal') && (!peerMentioned || hasName);
    const strong = postalStrong || proofs.some(proof => ['insee', 'neighbor', 'coords'].includes(proof.type));
    const localContext = strong || proofs.some(proof => ['admin', 'admin-code'].includes(proof.type));
    const kept = context.ambiguous === true ? (strong || (hasName && localContext)) : (hasName || strong);
    return kept ? proofs : null;
  }
  function newsPickContextTerm(context) {
    if (context.postcodes?.length) return context.postcodes[0];
    for (const name of context.adminNames || []) if (newsAdminNameUsable(name)) return name;
    if (context.insee?.length) return context.insee[0];
    for (const entry of context.neighbors || []) if (entry.label) return entry.label;
    return '';
  }
  async function countPlaceNameMatches(name) {
    if (!name) return null;
    try {
      const url = `https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(name)}&fields=nom,code&limit=20&format=json`;
      const data = await fetchJson(url, { timeoutMs: 4500 });
      if (Array.isArray(data) && data.length) return { ambiguous: data.length > 1, count: data.length, sourceUrl: url };
    } catch { /* couverture ou service indisponible : essai du géocodeur suivant */ }
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(name)}&format=jsonv2&limit=8&addressdetails=0`;
      const data = await fetchJson(url, { timeoutMs: 4500 });
      if (Array.isArray(data)) return { ambiguous: data.length > 1, count: data.length, sourceUrl: url };
    } catch { /* aucun géocodeur par nom disponible */ }
    return null;
  }
  async function fetchPostalPeers(postcode) {
    if (!/^[0-9]{5}$/.test(String(postcode || ''))) return [];
    try {
      const url = `https://geo.api.gouv.fr/communes?codePostal=${encodeURIComponent(postcode)}&fields=nom,code&limit=100&format=json`;
      const data = await fetchJson(url, { timeoutMs: 4500 });
      return Array.isArray(data) ? data.map(row => String(row?.nom || '').trim()).filter(Boolean) : [];
    } catch { return []; }
  }
  async function resolveNewsContext(ctx, layerNearby = [], loadedPoints = []) {
    const context = emptyNewsContext(ctx);
    addNewsAttributes(context, ctx.attrs);
    addNewsNeighbors(context, layerNearby);
    addNewsNeighbors(context, loadedPoints);
    const engine = root.ATLAS_PLACE;
    const pivotPromise = engine?.resolvePivot && Number.isFinite(context.lat) && Number.isFinite(context.lon)
      ? (async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 6000);
          try { return await engine.resolvePivot(context.lat, context.lon, { signal: controller.signal }); }
          catch { return null; }
          finally { clearTimeout(timer); }
        })()
      : Promise.resolve(null);
    const [pivot, ambiguity] = await Promise.all([pivotPromise, countPlaceNameMatches(context.name)]);
    for (const key of pivot?.keys || []) addNewsKey(context, key);
    context.ambiguous = ambiguity ? ambiguity.ambiguous : null;
    context.contextTerm = newsPickContextTerm(context);
    const postcode = (context.postcodes || []).find(code => /^[0-9]{5}$/.test(code));
    if (postcode) {
      const nameKey = foldNewsText(context.name);
      context.postalPeers = (await fetchPostalPeers(postcode)).filter(name => foldNewsText(name) !== nameKey);
    }
    return context;
  }
  function settleWithin(promise, ms) {
    return new Promise(resolve => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, ms);
      Promise.resolve(promise).then(value => {
        if (!done) { done = true; clearTimeout(timer); resolve(value); }
      }, () => {
        if (!done) { done = true; clearTimeout(timer); resolve(null); }
      });
    });
  }
  async function fetchNews(name, options = {}) {
    if (!name && !options.query) return { status: 'empty', articles: [], rawCount: 0, reason: 'nom absent' };
    const place = options.place && typeof options.place === 'object' ? options.place : null;
    let query = options.query || `"${String(name).replace(/"/g, '')}"`;
    if (place && !options.query && place.contextTerm && place.ambiguous !== false) {
      const term = String(place.contextTerm).trim();
      const namePart = `"${String(name).replace(/"/g, '')}"`;
      const termPart = /^[0-9a-z]{1,8}$/i.test(term) ? term : `"${term.replace(/"/g, '')}"`;
      query = `${namePart} ${termPart}`;
    }
    const url = `${NEWS_ROUTE}?q=${encodeURIComponent(query)}&hl=${preferredLangs()[0] || 'fr'}`;
    try {
      const data = await fetchJson(url, { timeoutMs: 12000, sourceId: 'news' });
      const raw = (Array.isArray(data?.articles) ? data.articles : []).filter(a => a?.url && a?.title);
      let articles = raw;
      let rejectedCount = 0;
      let beforeRecency = 0;
      if (place) {
        articles = [];
        for (const article of raw) {
          const proofs = newsKeptProofs(article, place);
          if (proofs) articles.push({ ...article, proofs });
        }
        rejectedCount = raw.length - articles.length;
      } else {
        const wanted = tokens(options.tokensFrom || name);
        const minHits = Math.max(1, Math.min(Number(options.minTokenHits) || 1, wanted.length));
        articles = wanted.length ? raw.filter(a => {
          const hay = norm(`${a.title} ${a.domain || ''} ${a.url || ''}`);
          return wanted.filter(token => hay.includes(token)).length >= minHits;
        }) : raw;
        if (options.mustTitle) articles = articles.filter(article => options.mustTitle.test(String(article.title || '')));
        beforeRecency = articles.length;
        if (options.maxAgeDays) {
          const cutoff = Date.now() - Number(options.maxAgeDays) * 86400000;
          articles = articles.filter(article => {
            const ts = Date.parse(article?.publishedAt || '');
            return Number.isFinite(ts) && ts >= cutoff;
          });
        }
        rejectedCount = raw.length - articles.length;
      }
      articles = [...articles].sort((a, b) => (Date.parse(b?.publishedAt || '') || 0) - (Date.parse(a?.publishedAt || '') || 0));
      let reason;
      if (place) {
        reason = articles.length ? null : (raw.length
          ? `aucun article pertinent trouvé pour ce lieu sur ${raw.length} article(s) lu(s)`
          : (data?.reason || `aucun article renvoyé pour « ${query} »`));
      } else {
        reason = beforeRecency && !articles.length
          ? `0 article récent (${options.maxAgeDays} derniers jours) sur ${beforeRecency} article(s) correspondant(s)${options.emptyLabel ? ' (' + options.emptyLabel + ')' : ''}`
          : (raw.length && !articles.length ? `0 article correspondant sur ${raw.length} article(s) lus${options.emptyLabel ? ' (' + options.emptyLabel + ')' : ''}` : (data?.reason || (options.label && !raw.length ? `0 article renvoyé par ${data?.source || 'le relais'} pour « ${query} »` : null)));
      }
      recordSource('news', { status: articles.length ? 'branché' : 'vide', url, count: articles.length, detail: `${data?.source || 'Google News RSS'} · ${options.label || 'actualités'} · ${articles.length}/${raw.length} article(s) retenus${rejectedCount ? ' · ' + rejectedCount + ' rejeté(s)' : ''}` });
      return {
        status: articles.length ? 'ok' : 'empty', articles, rawCount: raw.length, keptCount: articles.length, rejectedCount,
        query, proofMode: Boolean(place), sourceLabel: data?.source || 'Google News RSS', sourceUrl: url, upstreamUrl: data?.url || null, readAt: nowIso(), reason,
      };
    } catch (error) {
      recordSource('news', { status: 'indisponible', url, count: 0, detail: String(error?.message || error).slice(0, 120) });
      return { status: 'unavailable', articles: [], rawCount: 0, keptCount: 0, rejectedCount: 0, query, sourceLabel: 'Google News RSS', sourceUrl: url, readAt: nowIso(), reason: String(error?.message || error).slice(0, 140) };
    }
  }
  async function nearbyWikidata(lat, lon, excludeId) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const hits = await geosearchWikidata(lat, lon, 3000, 50);
    const filtered = hits.filter(hit => hit.title !== excludeId).slice(0, 16);
    if (!filtered.length) return [];
    const light = await loadLightEntities(filtered.map(hit => hit.title));
    return filtered.map(hit => {
      const entity = light.get(hit.title);
      return { qid: hit.title, label: entityLabel(entity, hit.title), description: entityDescription(entity), lat: Number(hit.lat), lon: Number(hit.lon), distanceM: Number(hit.dist) || null, source: 'Wikidata' };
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
  function parseCsvLine(line) {
    const cells = [];
    let value = '', quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { value += '"'; i += 1; }
        else if (ch === '"') quoted = false;
        else value += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(value); value = ''; }
      else value += ch;
    }
    cells.push(value);
    return cells;
  }
  function parseStopsCsv(text) {
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
    if (!lines.length) return new Map();
    const header = parseCsvLine(lines[0]).map(cell => norm(cell.trim()));
    const iId = header.indexOf('stop_id'), iName = header.indexOf('stop_name'), iLat = header.indexOf('stop_lat'), iLon = header.indexOf('stop_lon');
    const stops = new Map();
    if (iId < 0 || iLat < 0 || iLon < 0) return stops;
    for (const line of lines.slice(1)) {
      const cells = parseCsvLine(line);
      const id = String(cells[iId] || '').trim();
      const latRaw = String(cells[iLat] ?? '').trim(), lonRaw = String(cells[iLon] ?? '').trim();
      if (!latRaw || !lonRaw) continue;
      const lat = Number(latRaw), lon = Number(lonRaw);
      if (!id || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      stops.set(id, { lat, lon, name: iName >= 0 ? String(cells[iName] || '').trim() : '' });
    }
    return stops;
  }
  async function inflateRawBytes(data) {
    if (typeof DecompressionStream !== 'function') throw new Error('décompression deflate indisponible dans ce navigateur');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function extractZipEntry(bytes, wanted) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    const min = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= min; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('archive ZIP illisible : répertoire central absent');
    const entries = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    const decoder = new TextDecoder();
    for (let n = 0; n < entries; n += 1) {
      if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const nameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen)).replace(/\\/g, '/');
      offset += 46 + nameLen + extraLen + commentLen;
      if (!(name === wanted || name.endsWith('/' + wanted))) continue;
      if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('en-tête ZIP local illisible');
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + localNameLen + localExtraLen;
      const compressed = bytes.subarray(start, start + compressedSize);
      if (method === 0) return compressed;
      if (method === 8) return inflateRawBytes(compressed);
      throw new Error(`méthode ZIP ${method} non gérée pour ${wanted}`);
    }
    throw new Error(`${wanted} absent de l’archive ZIP`);
  }
  const gtfsStopsCache = new Map();
  async function parseGtfsStopsZip(bytes) {
    const stopsBytes = await extractZipEntry(bytes, 'stops.txt');
    return parseStopsCsv(new TextDecoder().decode(stopsBytes));
  }
  async function loadGtfsStops(resource) {
    if (!resource?.url) return { stops: new Map(), url: '', error: '0 ressource GTFS statique dans le jeu découvert' };
    if (gtfsStopsCache.has(resource.url)) return gtfsStopsCache.get(resource.url);
    const promise = (async () => {
      try {
        const bytes = await fetchBuffer(`${GTFS_ROUTE}?url=${encodeURIComponent(resource.url)}`, 30000);
        const stops = await parseGtfsStopsZip(bytes);
        if (!stops.size) throw new Error('0 arrêt localisé dans stops.txt');
        recordSource('gtfs-static', { status: 'branché', url: resource.url, count: stops.size, detail: `${resource.title || 'GTFS'} · ${stops.size} arrêt(s) localisé(s)` });
        return { stops, url: resource.url, error: null };
      } catch (error) {
        const reason = String(error?.message || error).slice(0, 160);
        recordSource('gtfs-static', { status: 'indisponible', url: resource.url, count: 0, detail: reason });
        return { stops: new Map(), url: resource.url, error: reason };
      }
    })();
    gtfsStopsCache.set(resource.url, promise);
    const result = await promise;
    if (result.error) gtfsStopsCache.delete(resource.url);
    return result;
  }
  function trainNumber(tripId) {
    const match = /^[A-Z]+(\d{2,6})/.exec(String(tripId || ''));
    return match ? match[1] : '';
  }
  function estimateTrainPositions(feeds, stops, nowSec) {
    const out = [];
    const seen = new Set();
    for (const feed of feeds || []) {
      for (const update of feed.tripUpdates || []) {
        const tripId = update.trip?.tripId || '';
        if (tripId && seen.has(tripId)) continue;
        const seq = [];
        for (const st of update.stopTimeUpdates || []) {
          const stopId = String(st.stopId || '');
          const coord = stops.get(stopId) || null;
          const arr = st.arrival?.time ?? st.departure?.time ?? null;
          const dep = st.departure?.time ?? st.arrival?.time ?? null;
          if (arr == null || dep == null) continue;
          seq.push({ stopId, coord, arr: Number(arr), dep: Number(dep), delay: st.arrival?.delay ?? st.departure?.delay ?? update.delay ?? null });
        }
        if (seq.length < 2) continue;
        let point = null, prevStop = null, nextStop = null;
        for (let i = 0; i < seq.length; i += 1) {
          const stop = seq[i];
          if (nowSec >= stop.arr && nowSec <= stop.dep && stop.coord) {
            point = { lat: stop.coord.lat, lon: stop.coord.lon };
            prevStop = stop; nextStop = stop;
            break;
          }
          if (i < seq.length - 1) {
            const next = seq[i + 1];
            if (nowSec >= stop.dep && nowSec <= next.arr && stop.coord && next.coord && next.arr > stop.dep) {
              const fraction = (nowSec - stop.dep) / (next.arr - stop.dep);
              point = {
                lat: stop.coord.lat + (next.coord.lat - stop.coord.lat) * fraction,
                lon: stop.coord.lon + (next.coord.lon - stop.coord.lon) * fraction,
              };
              prevStop = stop; nextStop = next;
              break;
            }
          }
        }
        if (!point) continue;
        if (tripId) seen.add(tripId);
        const stopText = seq.map(item => item.stopId).join(' ');
        const mode = /OCETGV|OUIGO/.test(stopText) ? 'TGV' : /OCETrain TER|OCECar TER/.test(stopText) ? 'TER' : /OCEINTERCITES|OCELyria/.test(stopText) ? 'Intercités' : 'Train';
        const number = trainNumber(tripId);
        const destination = nextStop?.coord?.name || '';
        const delay = prevStop?.delay ?? null;
        out.push({
          lat: point.lat, lon: point.lon, tripId, mode, delay,
          delayText: delay != null && delay > 0 ? tripDelayText(delay) : '',
          label: `${mode} ${number || tripId.slice(0, 20)}${destination ? ' → ' + destination : ''}`.trim(),
          from: prevStop?.coord?.name || '', to: destination, atStop: prevStop === nextStop,
        });
      }
    }
    return out;
  }

  async function stationLive(ctx, wd, wiki, evidence) {
    const { operators, places, terms } = await operatorTerms(ctx, wd);
    let datasets;
    try { datasets = await transportDatasets(); }
    catch (error) {
      return { status: 'blocked', summary: `Découverte GTFS-RT impossible : ${String(error?.message || error).slice(0, 140)}`, items: [], blockers: [{ label: 'transport.data.gouv.fr', count: 0, detail: String(error?.message || error).slice(0, 140), sourceUrl: TRANSPORT_API }] };
    }
    const discovered = discoverGtfsFeeds(datasets, terms, { profile: 'rail', operators: operators.map(o => o.label), places });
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
    const feeds = [];
    const blockers = [];
    let totalStopUpdates = 0, totalTrips = 0, totalMatches = 0;
    const liveItems = [];
    for (const resource of byKind.tripUpdates) {
      try {
        const bytes = await fetchBuffer(resource.url);
        const feed = decodeGtfsRt(bytes);
        feeds.push(feed);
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
    const positionBlockers = [];
    if (byKind.positions.length) {
      for (const resource of byKind.positions) {
        try {
          const bytes = await fetchBuffer(resource.url);
          const feed = decodeGtfsRt(bytes);
          const vehicles = (feed.vehicles || []).filter(v => v.position);
          trainPositions.push(...vehicles);
          recordSource('gtfsrt-positions', { status: 'branché', url: resource.url, count: vehicles.length, detail: `${vehicles.length} position(s) lue(s) dans ${(feed.vehicles || []).length} entité(s) VehiclePosition` });
        } catch (error) {
          positionBlockers.push({ label: resource.title || 'positions', count: 1, detail: `flux illisible : ${String(error?.message || error).slice(0, 120)}`, sourceUrl: resource.url });
        }
      }
    }
    let estimated = { stops: 0, trains: [], near: [], error: '0 ressource GTFS statique dans le jeu découvert' };
    if (!trainPositions.length && selected.staticGtfs?.url) {
      const loaded = await loadGtfsStops(selected.staticGtfs);
      if (loaded.error) estimated = { stops: 0, trains: [], near: [], error: loaded.error };
      else {
        const trains = estimateTrainPositions(feeds, loaded.stops, Math.floor(Date.now() / 1000));
        const near = Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon) ? trains.filter(train => distanceKm(ctx.lat, ctx.lon, train.lat, train.lon) <= 80) : [];
        estimated = { stops: loaded.stops.size, trains, near, error: null };
      }
    } else if (!trainPositions.length && !selected.staticGtfs?.url) {
      estimated.error = '0 ressource GTFS statique dans le jeu découvert (positions estimées impossibles)';
    }
    if (!byKind.positions.length) {
      positionBlockers.push({
        label: 'Positions GPS de trains (VehiclePosition)', count: 0,
        detail: `0 flux de positions sur ${resources.length} ressource(s) GTFS-RT du jeu « ${selected.dataset.title} » (${resources.map(r => r.kind).join(', ') || 'aucune'}) · 0 entité VehiclePosition publiée${estimated.trains.length ? ` · ${nf.format(estimated.trains.length)} train(s) en circulation estimé(s) entre arrêts (${nf.format(estimated.stops)} arrêt(s) GTFS statique + horaires et retards GTFS-RT)` : ` · 0 train estimé (${estimated.error || 'aucun train actif à cet instant'})`}`,
        sourceUrl: selected.dataset.pageUrl,
      });
    } else if (!trainPositions.length) {
      positionBlockers.push({ label: 'Positions GPS de trains (VehiclePosition)', count: 0, detail: `flux de positions lu, 0 position publiée à cet instant${estimated.trains.length ? ` · ${nf.format(estimated.trains.length)} train(s) estimé(s) entre arrêts` : ''}`, sourceUrl: byKind.positions[0].url });
    }
    let drawnTrains = [], trainDrawnNear = 0, trainList = [];
    if (trainPositions.length) {
      const near = Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon) ? trainPositions.filter(v => distanceKm(ctx.lat, ctx.lon, v.position.lat, v.position.lon) <= 80) : [];
      const chosen = near.length ? near : trainPositions;
      trainDrawnNear = near.length;
      trainList = chosen.map(v => ({ label: `Train ${v.label || v.id || v.trip?.tripId || ''}`.trim(), from: '', to: '', delayText: '' }));
      drawnTrains = chosen.map((v, i) => ({ lat: v.position.lat, lon: v.position.lon, label: trainList[i].label }));
    } else if (estimated.trains.length) {
      const chosen = estimated.near.length ? estimated.near : estimated.trains;
      trainDrawnNear = estimated.near.length;
      trainList = chosen.map(train => ({ label: train.label, from: train.from, to: train.to, delayText: train.delayText, atStop: train.atStop }));
      drawnTrains = chosen.map(train => ({ lat: train.lat, lon: train.lon, label: train.label }));
    }
    if (drawnTrains.length) {
      try { root.ATLAS_LIVE?.setExternal?.('place-sheet-trains', drawnTrains, { color: 'rgba(255,176,86,.95)', label: trainPositions.length ? `Trains en direct (GTFS-RT GPS, ${drawnTrains.length})` : `Trains en circulation estimés (GTFS-RT + GTFS, ${drawnTrains.length})` }); } catch { /* dessin opportuniste */ }
    }
    const trainsInfo = {
      count: trainPositions.length || estimated.trains.length,
      drawn: drawnTrains.length,
      near: trainDrawnNear,
      stops: estimated.stops,
      source: trainPositions.length ? 'VehiclePosition GTFS-RT' : 'estimation entre arrêts (GTFS statique + horaires et retards GTFS-RT)',
      error: trainPositions.length ? null : (estimated.error || null),
      list: trainList,
    };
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
      trains: trainsInfo,
      blockers: [...positionBlockers, ...blockers],
      summary: `${nf.format(liveItems.length)} passage(s) pour ${evidence.codes.map(c => `${c.field}=${c.value}`).join(', ') || 'cette gare'} sur ${nf.format(totalStopUpdates)} arrêts et ${nf.format(totalTrips)} courses lues dans ${byKind.tripUpdates.length} flux GTFS-RT de « ${selected.dataset.title} »${trainPositions.length ? ` · ${drawnTrains.length} train(s) GPS dessiné(s)` : estimated.trains.length ? ` · ${nf.format(estimated.trains.length)} train(s) en circulation estimé(s), ${drawnTrains.length} dessiné(s)` : ` · 0 train en circulation estimé (${estimated.error || 'aucun train actif'})`}`,
    };
  }

  /* ---------- fournisseur stade (clubs P466/P115, ESPN calendrier, classement, résultats, actus) ---------- */
  const ESPN = 'https://site.web.api.espn.com';
  const STADE_FENETRE_JOURS = 30;
  const STADE_FENETRE_PASSEE_JOURS = 35;
  function stadiumEvidence(ctx, wd, wiki) {
    const head = norm(`${ctx.name} ${ctx.layerText} ${wiki?.description || ''}`);
    const desc = norm(`${entityDescription(wd?.entity)} ${wiki?.description || ''}`);
    const venue = /(stade|stadium|arena|salle omnisports|palais des sports|parc des sports|complexe sportif|complexo desportivo|complexo esportivo|estadio|estádio|estádio|sports complex|sports centre|sports center|gymnase|gymnasium|velodrome|hippodrome|circuit|tremplin|saut a ski|ski jump|patinoire|ice rink|terrain de sport|sports venue|sports facility)/.test(`${head} ${desc}`);
    const occupied = !!(wd?.entity && (claimEntityIds(wd.entity, 'P466').length || claimEntityIds(wd.entity, 'P115').length));
    const clubLike = /(club de|club sportif|equipe de|equipe nationale|franchise|organisation|entreprise|societe|parti politique)/.test(desc);
    return { active: (venue || occupied) && !clubLike, venue, clubLike, occupied };
  }
  function isClubEntity(description, label) {
    const d = norm(description || '');
    const h = norm(`${description || ''} ${label || ''}`);
    return /(club|equipe|team|franchise|selection|sportif|sportive)/.test(h)
      && !/(competition|championnat|coupe|tournoi|evenement|edition|saison|match)/.test(d)
      && !/(ancien|ancienne|disparu|disparue|dissoute|dissous|militaire)/.test(`${d} ${norm(label || '')}`);
  }
  function isCurrentClubEntity(entity, description, label) {
    if (!isClubEntity(description, label)) return false;
    if (claimTimes(entity, 'P576').length) return false;
    return true;
  }
  async function wikidataReverseVenue(qid) {
    const query = `SELECT ?club ?clubLabel WHERE { ?club wdt:P115 wd:${qid} . SERVICE wikibase:label { bd:serviceParam wikibase:language "${preferredLangs().join(',')}". } }`;
    const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}&format=json`;
    const data = await fetchJson(url, { timeoutMs: 12000, sourceId: 'wikidata-sparql' });
    const rows = data?.results?.bindings || [];
    recordSource('wikidata-sparql', { url, count: rows.length, detail: `${rows.length} lien(s) P115 inverse lus pour ${qid}` });
    return rows.map(row => /\/entity\/(Q\d+)$/.exec(row?.club?.value || '')?.[1]).filter(Boolean);
  }
  async function resolveStadiumClubs(wd) {
    const direct466 = wd?.entity ? claimEntityIds(wd.entity, 'P466') : [];
    const direct115 = wd?.entity ? claimEntityIds(wd.entity, 'P115') : [];
    let reverse = [], reverseError = null;
    if (wd?.id) {
      try { reverse = await wikidataReverseVenue(wd.id); }
      catch (error) { reverseError = String(error?.message || error).slice(0, 140); }
    }
    const direct = [...new Set([...direct466, ...direct115])];
    const ids = [...new Set([...direct, ...reverse])];
    const map = ids.length ? await loadWikidataEntities(ids) : new Map();
    const clubs = [];
    for (const id of ids) {
      const entity = map.get(id);
      const label = entityLabel(entity, id);
      const description = entityDescription(entity);
      const isDirect = direct.includes(id);
      if (!isDirect && !isCurrentClubEntity(entity, description, label)) continue;
      const coord = claimCoord(entity);
      clubs.push({
        qid: id, label, description, aliases: entityAliases(entity),
        lat: coord ? coord.lat : null, lon: coord ? coord.lon : null,
        via: [
          ...(direct466.includes(id) ? ['P466'] : []),
          ...(direct115.includes(id) ? ['P115'] : []),
          ...(reverse.includes(id) ? ['P115 inverse'] : []),
        ],
        direct: isDirect,
      });
    }
    return { clubs, direct466, direct115, reverse, reverseError };
  }
  function teamQueries(label, aliases = []) {
    const out = [];
    const add = value => {
      const clean = String(value || '').replace(/\s+/g, ' ').trim();
      if (!clean || !tokens(clean).length) return;
      if (!out.some(existing => norm(existing) === norm(clean))) out.push(clean);
    };
    add(label);
    for (const alias of aliases || []) add(alias);
    add(String(label || '').replace(/\b(fc|cf|sc|ac|as|us|sco|sv|bk|if|fk|ca|cd|club|football club|soccer club)\b\.?/gi, ' '));
    const core = String(label || '')
      .replace(/\b(fc|cf|sc|ac|as|us|club)\b\.?/gi, ' ')
      .replace(/[()]/g, ' ')
      .replace(/(?<![\p{L}\p{N}])(équipe|equipe|nationale|national|sélection|selection|masculin|masculine|féminin|feminine|féminine|football|rugby|à|xv|soccer|basket-ball|basketball|basket|handball|hockey|baseball|volley-ball|volleyball|volley|tennis|de|du|des|la|le|les)(?![\p{L}\p{N}])/giu, ' ');
    add(core);
    const placeCore = String(label || '')
      .replace(/\b(fc|cf|sc|ac|as|us|aj|sm|rc|ogc|es|cs|club|football club|soccer club|olympique|football|soccer|association|sporting|racing|stade|union|athletic|athlétique|athletique)\b\.?/gi, ' ')
      .replace(/(?<![\p{L}\p{N}])(équipe|equipe|de|du|des|la|le|les)(?![\p{L}\p{N}])/giu, ' ');
    add(placeCore);
    return out.slice(0, 10);
  }
  function normalizeEspnTeam(team) {
    const id = (String(team?.uid || '').match(/~t:(\d+)/) || [])[1] || String(team?.id || '');
    return {
      id,
      uid: team?.uid || '',
      name: team?.displayName || team?.name || team?.shortDisplayName || '',
      abbreviation: team?.abbreviation || '',
      subtitle: team?.subtitle || '',
      sport: String(team?.sport || '').toLowerCase(),
      league: team?.defaultLeagueSlug || team?.league?.slug || '',
      link: team?.link?.web || (team?.links || [])[0]?.href || '',
    };
  }
  function chooseEspnTeam(teams, label, description, aliases = []) {
    const names = [label, ...(aliases || [])].filter(Boolean);
    const hay = norm(`${label} ${description || ''} ${names.join(' ')}`);
    const wantRugby = /rugby/.test(hay);
    const wantSoccer = /(football|soccer)/.test(hay) && !wantRugby;
    const wantWomen = /(feminin|feminine|women|femmes)/.test(hay) && !/(masculin|masculine|men's)/.test(hay);
    const scored = [];
    for (const team of teams || []) {
      const uid = String(team?.uid || '');
      if (!/~t:\d+/.test(uid)) continue;
      const name = team.displayName || team.name || '';
      const sport = String(team.sport || '').toLowerCase();
      const sub = norm(`${team.subtitle || ''} ${name}`);
      const bestOverlap = names.reduce((max, value) => Math.max(max, overlap(value, name)), 0);
      const exact = names.some(value => norm(value) === norm(name));
      let score = bestOverlap * 3 + (exact ? 3 : 0);
      if (wantRugby && sport === 'rugby') score += 5;
      else if (wantSoccer && sport === 'soccer') score += 5;
      if (wantWomen) {
        if (/women|feminin|feminine|\bw\b/.test(sub)) score += 2; else score -= 2;
      } else {
        if (/women|feminin|feminine|\.w\./.test(`${sub} ${team.defaultLeagueSlug || ''}`)) score -= 3;
        if (/men's|masculin|masculine/.test(norm(team.subtitle || ''))) score += 1;
      }
      if (/\b(u\d+|youth)\b/i.test(name) && !/u\d+/i.test(label)) score -= 2;
      if (score > 0) scored.push({ team, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored[0]?.team || null;
  }
  async function searchEspnTeam(club) {
    const queries = teamQueries(club.label, club.aliases || []);
    const aliases = [...(club.aliases || []), ...queries];
    let lastUrl = '';
    for (const query of queries) {
      const url = `${ESPN}/apis/search/v2?query=${encodeURIComponent(query)}&limit=20`;
      lastUrl = url;
      try {
        const data = await fetchJson(url, { timeoutMs: 10000, cache: true, sourceId: 'espn' });
        const teams = (data?.results || []).filter(group => group?.type === 'team').flatMap(group => group.contents || []);
        const picked = chooseEspnTeam(teams, club.label, club.description, aliases);
        if (picked) {
          const team = normalizeEspnTeam(picked);
          recordSource('espn', { url, count: teams.length, detail: `${club.label} → ${team.name} (${team.sport}/${team.league}, équipe ${team.id})` });
          return { team, teams, queries, url, queryUsed: query };
        }
        recordSource('espn', { url, count: teams.length, detail: `${club.label} · requête « ${query} » · ${teams.length} équipe(s), aucune retenue` });
      } catch (error) {
        recordSource('espn', { status: 'indisponible', url, count: 0, detail: String(error?.message || error).slice(0, 120) });
      }
    }
    return { team: null, teams: [], queries, url: lastUrl, queryUsed: null };
  }
  function parseEspnEvent(raw, teamId) {
    const comp = raw?.competitions?.[0] || {};
    const type = comp.status?.type || raw?.status?.type || {};
    const date = comp.date || raw?.date || null;
    const when = Date.parse(date || '');
    const competitors = (comp.competitors || []).map(competitor => {
      const team = competitor?.team;
      const name = team && typeof team === 'object' ? (team.displayName || team.name || team.shortDisplayName || '') : String(team || '');
      const id = team && typeof team === 'object' ? String(team.id || '') : String(competitor?.id || '');
      const score = competitor?.score?.displayValue ?? (competitor?.score?.value != null ? String(competitor.score.value) : (typeof competitor?.score === 'string' ? competitor.score : ''));
      return { id, name, homeAway: competitor?.homeAway || '', score, winner: competitor?.winner === true };
    });
    let mine = competitors.find(item => teamId != null && item.id === String(teamId)) || null;
    const opponent = competitors.find(item => item !== mine) || competitors[0] || null;
    let state = type.state || (type.completed ? 'post' : 'pre');
    if (!['pre', 'in', 'post'].includes(state)) state = type.completed ? 'post' : 'pre';
    const links = raw?.links || [];
    const url = links.find(link => /summary|recap|game|playbyplay/.test((link?.rel || []).join(' ')))?.href || raw?.link?.web || '';
    return {
      id: String(raw?.id || ''), date, when, state,
      status: type.description || type.detail || '', detail: type.shortDetail || type.detail || '',
      name: raw?.name || raw?.shortName || '', shortName: raw?.shortName || '',
      note: comp.notes?.[0]?.headline || '',
      venue: typeof comp.venue === 'string' ? comp.venue : (comp.venue?.fullName || comp.venue?.name || ''),
      competitors, mine, opp: opponent,
      home: mine?.homeAway === 'home',
      teamScore: mine?.score ?? '', oppScore: opponent?.score ?? '',
      url,
    };
  }
  function isoEspnDay(ms) { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }
  function utcToday() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
  function espnScheduleUrl(team) { return `${ESPN}/apis/site/v2/sports/${team.sport}/${team.league}/teams/${team.id}/schedule`; }
  function espnScoreboardUrl(team, day) { return `${ESPN}/apis/site/v2/sports/${team.sport}/${team.league}/scoreboard?dates=${day}`; }
  async function fetchEspnSchedule(team) {
    const url = espnScheduleUrl(team);
    try {
      const data = await fetchJson(url, { timeoutMs: 12000, cache: true, sourceId: 'espn' });
      const events = (data?.events || []).map(event => parseEspnEvent(event, team.id)).filter(event => Number.isFinite(event.when));
      recordSource('espn', { url, count: events.length, detail: `${team.name} · ${events.length} événement(s) de calendrier lus` });
      return { ok: true, events, url };
    } catch (error) { return { ok: false, events: [], url, error: String(error?.message || error).slice(0, 140) }; }
  }
  async function scanEspnScoreboard(team, { startMs, days, direction, want }) {
    const step = 86400000;
    let scanned = 0;
    let checked = 0;
    let lastUrl = '';
    const baseDate = startMs != null ? startMs : utcToday();
    for (let base = 0; base <= days; base += 7) {
      const offsets = [];
      for (let i = base; i < base + 7 && i <= days; i += 1) offsets.push(i);
      if (!offsets.length) break;
      const reads = await Promise.all(offsets.map(async offset => {
        const dayMs = direction === 'past' ? baseDate - offset * step : baseDate + offset * step;
        const url = espnScoreboardUrl(team, isoEspnDay(dayMs));
        lastUrl = url;
        try {
          const data = await fetchJson(url, { timeoutMs: 10000, cache: true, sourceId: 'espn' });
          checked += 1;
          return (data?.events || []).map(event => parseEspnEvent(event, team.id)).filter(event => event.mine && Number.isFinite(event.when));
        } catch { return []; }
      }));
      scanned += offsets.length;
      const events = reads.flat();
      const selected = events.filter(event => want(event)).sort((a, b) => direction === 'past' ? b.when - a.when : a.when - b.when);
      if (selected.length) return { events: selected, scanned, checked, url: lastUrl, exhausted: false };
    }
    return { events: [], scanned, checked, url: lastUrl || espnScoreboardUrl(team, isoEspnDay(utcToday())), exhausted: true };
  }
  async function findUpcomingMatch(team) {
    const now = Date.now();
    const result = await scanEspnScoreboard(team, {
      days: STADE_FENETRE_JOURS, direction: 'future',
      want: event => event.state === 'in' || (event.state === 'pre' && event.when >= now - 6 * 3600000),
    });
    return { event: result.events[0] || null, scanned: result.scanned, url: result.url, windowDays: STADE_FENETRE_JOURS };
  }
  async function findPastResultsFallback(team) {
    const result = await scanEspnScoreboard(team, {
      days: STADE_FENETRE_PASSEE_JOURS, direction: 'past',
      want: event => event.state === 'post',
    });
    return { events: result.events, scanned: result.scanned, url: result.url, windowDays: STADE_FENETRE_PASSEE_JOURS, fallback: true };
  }
  async function fetchEspnStandings(team) {
    const url = `${ESPN}/apis/v2/sports/${team.sport}/${team.league}/standings`;
    try {
      const data = await fetchJson(url, { timeoutMs: 12000, cache: true, sourceId: 'espn' });
      const groups = [];
      let totalEntries = 0, totalRead = 0;
      for (const child of data?.children || []) {
        const standings = child?.standings;
        const entries = standings?.entries || [];
        totalEntries += entries.length;
        if (!entries.length) continue;
        const index = entries.findIndex(entry => String(entry?.team?.id || '') === String(team.id));
        if (index >= 0) {
          const entry = entries[index];
          const stats = Object.fromEntries((entry.stats || []).map(stat => [stat.name, stat]));
          groups.push({ group: child.name || standings.name || '', entry, stats, rank: index + 1, entries: entries.length, link: standings.links?.[0]?.href || '' });
          totalRead += entries.length;
        }
      }
      recordSource('espn', { url, count: totalRead || totalEntries, detail: `${team.name} · ${groups.length ? 'classement trouvé (' + groups[0].entries + ' entrées)' : '0 entrée pour cette équipe sur ' + totalEntries + ' lues'}` });
      return { ok: true, found: Boolean(groups.length), ...(groups[0] || {}), groups, totalEntries, url };
    } catch (error) { return { ok: false, found: false, url, error: String(error?.message || error).slice(0, 140) }; }
  }
  async function fetchTrainingNews(club, extras = []) {
    const clean = String(club.label || '').replace(/(?<![\p{L}\p{N}])(équipe|equipe)\s+(?:de\s+|du\s+|des\s+|d['’])?/giu, ' ').replace(/\b(fc|cf|sc|ac|as|us|club)\b\.?/gi, ' ').replace(/\s+/g, ' ').trim() || club.label;
    const tokenText = [club.label, ...extras].join(' ');
    return fetchNews(club.label, {
      query: `"${String(clean).replace(/"/g, '')}" entraînement`,
      tokensFrom: tokenText,
      mustTitle: /entra[iî]n|training|s[ée]ance/i,
      minTokenHits: 2,
      maxAgeDays: 7,
      label: 'entraînement',
      emptyLabel: 'entraînement',
    });
  }
  async function loadClubSportsData(club) {
    const data = { club, team: null, search: null, news: null, training: null, schedule: null, standings: null, upcoming: null, results: null, blockers: [] };
    const [newsR, searchR] = await Promise.allSettled([fetchNews(club.label), searchEspnTeam(club)]);
    data.news = newsR.status === 'fulfilled' ? newsR.value : { status: 'unavailable', articles: [], rawCount: 0, reason: String(newsR.reason?.message || newsR.reason), sourceUrl: NEWS_ROUTE };
    data.search = searchR.status === 'fulfilled' ? searchR.value : { team: null, teams: [], queries: teamQueries(club.label, club.aliases || []), url: `${ESPN}/apis/search/v2?query=${encodeURIComponent(club.label)}`, queryUsed: null };
    if (!data.news.articles.length) data.blockers.push({ label: `Actualités — ${club.label}`, count: data.news.articles?.length || 0, detail: data.news.reason || `0 article sur ${data.news.rawCount || 0} lu(s)`, sourceUrl: data.news.sourceUrl });
    if (!data.search.team) {
      try { data.training = await fetchTrainingNews(club); }
      catch (error) { data.training = { status: 'unavailable', articles: [], rawCount: 0, reason: String(error?.message || error), sourceUrl: NEWS_ROUTE }; }
      if (!data.training.articles.length) data.blockers.push({ label: `Entraînement — ${club.label}`, count: 0, detail: `0 séance publiée dans les sources ouvertes sur les 7 derniers jours (${data.training.rawCount || 0} article(s) lus pour « ${club.label} entraînement ») ; le calendrier ESPN ne publie pas les séances`, sourceUrl: data.training.sourceUrl });
      data.blockers.push({ label: `ESPN — équipe ${club.label}`, count: 0, detail: `0 équipe retenue sur ${data.search.queries.length} requête(s) (${data.search.queries.join(' ; ') || club.label}) ; aucune donnée de match inventée`, sourceUrl: data.search.url });
      return data;
    }
    data.team = data.search.team;
    const [scheduleR, standingsR, trainingR] = await Promise.allSettled([fetchEspnSchedule(data.team), fetchEspnStandings(data.team), fetchTrainingNews(club, [data.team.name, data.team.abbreviation])]);
    data.schedule = scheduleR.status === 'fulfilled' ? scheduleR.value : { ok: false, events: [], url: espnScheduleUrl(data.team), error: String(scheduleR.reason?.message || scheduleR.reason) };
    data.standings = standingsR.status === 'fulfilled' ? standingsR.value : { ok: false, found: false, url: `${ESPN}/apis/v2/sports/${data.team.sport}/${data.team.league}/standings`, error: String(standingsR.reason?.message || standingsR.reason) };
    data.training = trainingR.status === 'fulfilled' ? trainingR.value : { status: 'unavailable', articles: [], rawCount: 0, reason: String(trainingR.reason?.message || trainingR.reason), sourceUrl: NEWS_ROUTE };
    if (!data.training.articles.length) data.blockers.push({ label: `Entraînement — ${club.label}`, count: 0, detail: `0 séance publiée dans les sources ouvertes sur les 7 derniers jours (${data.training.rawCount || 0} article(s) lus pour « ${club.label} entraînement ») ; le calendrier ESPN ne publie pas les séances`, sourceUrl: data.training.sourceUrl });
    const scheduleEvents = data.schedule.ok ? data.schedule.events : [];
    const live = scheduleEvents.find(event => event.state === 'in');
    const scheduledFuture = scheduleEvents.filter(event => event.state === 'pre' && event.when >= Date.now() - 6 * 3600000).sort((a, b) => a.when - b.when)[0];
    if (live) data.upcoming = { event: live, scanned: 0, url: data.schedule.url, windowDays: 0, fromSchedule: true };
    else if (scheduledFuture) data.upcoming = { event: scheduledFuture, scanned: 0, url: data.schedule.url, windowDays: 0, fromSchedule: true };
    else data.upcoming = await findUpcomingMatch(data.team);
    const past = scheduleEvents.filter(event => event.state === 'post').sort((a, b) => b.when - a.when);
    if (past.length) data.results = { events: past, scanned: scheduleEvents.length, total: past.length, url: data.schedule.url, fallback: false };
    else data.results = await findPastResultsFallback(data.team);
    if (!data.upcoming.event) data.blockers.push({ label: `Match à venir — ${club.label}`, count: 0, detail: `0 match trouvé sur ${data.upcoming.scanned} date(s) scannée(s) (aujourd’hui + ${data.upcoming.windowDays} jours)${data.schedule.ok && data.schedule.events.length ? ` (${data.schedule.events.length} événement(s) lus au calendrier ESPN)` : ''}`, sourceUrl: data.upcoming.url });
    if (!data.results.events.length) data.blockers.push({ label: `Derniers résultats — ${club.label}`, count: 0, detail: `0 résultat sur ${data.results.scanned} date(s) scannée(s)${data.schedule.ok ? '' : ' — calendrier ESPN en erreur : ' + (data.schedule.error || 'inconnue')}`, sourceUrl: data.results.url });
    if (!data.standings.found) data.blockers.push({ label: `Classement — ${club.label}`, count: data.standings.totalEntries || 0, detail: data.standings.ok ? `0 entrée pour l’équipe ${data.team.id} sur ${data.standings.totalEntries || 0} entrée(s) lue(s)` : `classement illisible : ${data.standings.error || 'erreur'}`, sourceUrl: data.standings.url });
    return data;
  }
  async function loadStadiumLive({ ctx, wd, wiki, evidence }) {
    if (!wd?.id) {
      return { liveHtml: `<section class="pl-section" data-ps-stadium><h4>Stade — club, matchs, classement, résultats</h4>${blockerHtml({ label: 'Stade — Wikidata', count: 0, detail: 'aucune entité Wikidata résolue pour ce stade : 0 club P466/P115 lu', sourceUrl: 'https://www.wikidata.org/' })}</section>` };
    }
    const resolution = await resolveStadiumClubs(wd);
    const clubData = await Promise.all(resolution.clubs.map(loadClubSportsData));
    return { liveHtml: renderStadiumLive(ctx, wd, wiki, resolution, clubData), context: { stadiumClubs: resolution.clubs } };
  }
  function espnStat(stats, name) { return stats?.[name]?.displayValue ?? (stats?.[name]?.value != null ? String(stats[name].value) : ''); }
  function eventTitle(event) {
    if (!event) return '';
    return event.shortName || event.name || `${event.mine?.name || ''} — ${event.opp?.name || ''}`;
  }
  function renderEventLine(event, club) {
    const score = (event.state === 'post' || event.state === 'in') && event.teamScore !== '' && event.oppScore !== '' ? ` ${event.teamScore}–${event.oppScore}` : '';
    const place = event.home ? 'domicile' : 'extérieur';
    const status = event.detail || event.status || '';
    const badge = event.state === 'in' ? '<span class="pl-pill pl-ok">en cours</span>' : event.state === 'post' ? '<span class="pl-pill pl-ok">terminé</span>' : '<span class="pl-pill pl-empty">programmé</span>';
    return `<li>
      <div class="pl-match-head"><b>${esc(event.opp?.name || eventTitle(event))}</b>${score ? `<span class="pl-score">${esc(score.trim())}</span>` : ''}${badge}<span class="pl-date">${esc(time(event.date))}</span></div>
      <div class="pl-detail">${esc(eventTitle(event))}${status ? ' · ' + esc(status) : ''} · ${esc(place)}${event.venue ? ' · ' + esc(event.venue) : ''}${event.note ? ' · ' + esc(event.note) : ''}${event.url ? ' · ' + link(event.url, 'fiche ESPN') : ''}</div>
    </li>`;
  }
  function renderClubBlock(data) {
    const { club, team, search, news, training, schedule, standings, upcoming, results, blockers } = data;
    const coord = club.lat != null && club.lon != null ? ` data-ps-lat="${club.lat}" data-ps-lon="${club.lon}"` : '';
    const via = club.via.map(v => v === 'P466' ? 'P466 occupant' : v === 'P115' ? 'P115 terrain d’accueil' : 'P115 inverse (club → stade)').join(' · ');
    const parts = [];
    const teamLine = team
      ? `<div class="pl-schema">Équipe ESPN : ${team.link ? link(team.link, team.name) : esc(team.name)} · ${esc(team.sport)} / ${esc(team.league)} · équipe ${esc(team.id)} · ${link(search.url, 'recherche ESPN')}${search.queryUsed ? ' · requête « ' + esc(search.queryUsed) + ' »' : ''}</div>`
      : `<div class="pl-schema">ESPN : ${link(search.url, 'recherche lue')} · ${search.queries.length} requête(s) (${esc(search.queries.join(' ; '))})</div>`;
    parts.push(`<div class="pl-club"><h5>Club résident — ${esc(club.label)}</h5>
      <div><button type="button" class="pl-related-link pl-club-link" data-ps-open data-ps-qid="${esc(club.qid)}" data-ps-name="${esc(club.label)}"${coord}>Ouvrir la fiche de ${esc(club.label)} <small>${esc(club.qid)}</small></button></div>
      <div class="pl-detail">${esc(club.description || 'description Wikidata absente')} · ${link(`https://www.wikidata.org/wiki/${club.qid}`, 'Wikidata ' + club.qid)} · ${esc(via)}</div>${teamLine}</div>`);
    if (team) {
      const live = upcoming?.event?.state === 'in' ? upcoming.event : null;
      const next = !live && upcoming?.event ? upcoming.event : null;
      if (live) parts.push(`<section data-ps-match-live><h4>Match en cours</h4><ul class="pl-live-items">${renderEventLine(live, club)}</ul><div class="pl-schema">${link(upcoming.url, 'source ESPN lue')}</div></section>`);
      else if (next) parts.push(`<section data-ps-match-next><h4>Prochain match</h4><ul class="pl-live-items">${renderEventLine(next, club)}</ul><div class="pl-schema">${upcoming.fromSchedule ? 'Calendrier ESPN' : `${upcoming.scanned} date(s) scannée(s) sur ${upcoming.windowDays} jours`} · ${link(upcoming.url, 'source ESPN lue')}</div></section>`);
      else parts.push(`<section data-ps-match-next><h4>Prochain match</h4><p class="pl-empty"><b>Match à venir</b> · 0 · 0 match trouvé sur ${upcoming?.scanned ?? 0} date(s) scannée(s) (aujourd’hui + ${upcoming?.windowDays ?? STADE_FENETRE_JOURS} jours) · ${upcoming?.url ? link(upcoming.url, 'scoreboard ESPN lu') : ''}</p></section>`);
      const trainingHtml = training?.articles?.length
        ? `<ul class="pl-live-items">${training.articles.slice(0, 5).map(article => `<li><b>${esc(article.title)}</b> <span class="pl-muted">${article.publishedAt ? esc(time(article.publishedAt)) + ' · ' : ''}${esc(article.domain || '')}</span> ${link(article.url, 'article')}</li>`).join('')}</ul><div class="pl-schema">${training.articles.length} article(s) d’entraînement sur ${training.rawCount || 0} lu(s) · ${link(training.sourceUrl, 'relais actualités')}</div>`
        : `<p class="pl-empty"><b>Entraînement</b> · 0 · 0 séance publiée dans les sources ouvertes sur les 7 derniers jours (${training?.rawCount || 0} article(s) lus pour « ${esc(club.label)} entraînement ») ; le calendrier ESPN ne publie pas les séances · ${training?.sourceUrl ? link(training.sourceUrl, 'relais actualités lu') : ''}</p>`;
      parts.push(`<section data-ps-training><h4>Entraînement en cours ou à venir</h4>${trainingHtml}</section>`);
      if (standings?.found) {
        const stats = standings.stats || {};
        const fields = [
          ['Rang', stats.rank?.displayValue || String(standings.rank)],
          ['Points', espnStat(stats, 'points')], ['Matchs joués', espnStat(stats, 'gamesPlayed')],
          ['Victoires', espnStat(stats, 'wins')], ['Nuls', espnStat(stats, 'ties') || espnStat(stats, 'draws')], ['Défaites', espnStat(stats, 'losses')],
          ['Différence', espnStat(stats, 'pointDifferential')],
        ].filter(([, value]) => value !== '' && value != null);
        parts.push(`<section data-ps-standings><h4>Classement — ${esc(team.name)}</h4><dl>${fields.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl><div class="pl-schema">${esc(standings.group || team.league)} · ${esc(standings.entries)} entrée(s) lues${standings.link ? ' · ' + link(standings.link, 'classement ESPN') : ''} · ${link(standings.url, 'source lue')}</div></section>`);
      } else {
        parts.push(`<p class="pl-empty" data-ps-standings><b>Classement</b> · ${standings?.totalEntries || 0} · ${standings?.ok ? `0 entrée pour l’équipe ${esc(team.id)} sur ${standings.totalEntries || 0} lue(s)` : 'classement ESPN illisible : ' + esc(standings?.error || 'erreur')} · ${standings?.url ? link(standings.url, 'source lue') : ''}</p>`);
      }
      const resultEvents = results?.events || [];
      if (resultEvents.length) {
        const shown = resultEvents.slice(0, 5);
        parts.push(`<section data-ps-results><h4>Derniers résultats — ${esc(team.name)}</h4><ul class="pl-live-items">${shown.map(event => renderEventLine(event, club)).join('')}</ul><div class="pl-schema">${shown.length} dernier(s) sur ${resultEvents.length} résultat(s) ${results.fallback ? `trouvé(s) en ${results.scanned} date(s) scannée(s)` : `lu(s) au calendrier (${results.scanned || schedule?.events?.length || 0} événement(s))`} · ${link(results.url, 'source ESPN lue')}</div></section>`);
      } else {
        parts.push(`<p class="pl-empty" data-ps-results><b>Derniers résultats</b> · 0 · 0 résultat sur ${results?.scanned ?? 0} date(s) scannée(s)${schedule?.ok ? '' : ' — calendrier ESPN en erreur : ' + esc(schedule?.error || 'inconnue')} · ${results?.url ? link(results.url, 'source lue') : ''}</p>`);
      }
    }
    if (!team && blockers?.length) parts.push(`<div class="pl-blockers">${blockers.map(blockerHtml).join('')}</div>`);
    if (news?.articles?.length) {
      parts.push(`<section data-ps-club-news><h4>Actualités du club — ${esc(club.label)}</h4><ul class="pl-live-items">${news.articles.slice(0, 5).map(article => `<li><b>${esc(article.title)}</b><div class="pl-detail">${article.publishedAt ? esc(time(article.publishedAt)) + ' · ' : ''}${esc(article.domain || '')} · ${link(article.url, 'article')}</div></li>`).join('')}</ul><div class="pl-schema">${news.articles.length} article(s) sur ${news.rawCount || 0} lu(s) · ${esc(news.sourceLabel || 'Google News RSS')} · ${link(news.sourceUrl, 'relais lu')}</div></section>`);
    } else {
      parts.push(`<p class="pl-empty" data-ps-club-news><b>Actualités du club — ${esc(club.label)}</b> · 0 · ${esc(news?.reason || 'aucun article renvoyé')} · ${news?.sourceUrl ? link(news.sourceUrl, 'relais lu') : ''}</p>`);
    }
    return `<article class="pl-club-card" data-ps-club="${esc(club.qid)}">${parts.join('')}</article>`;
  }
  function renderStadiumLive(ctx, wd, wiki, resolution, clubData) {
    const reverseLine = resolution.reverseError
      ? blockerHtml({ label: 'Wikidata P115 inverse', count: resolution.reverse?.length || 0, detail: resolution.reverseError, sourceUrl: 'https://query.wikidata.org/sparql' })
      : `<div class="pl-schema">Clubs : ${resolution.direct466.length} P466 direct(s) · ${resolution.direct115.length} P115 direct(s) · ${resolution.reverse.length} P115 inverse(s) lus par ${link('https://query.wikidata.org/sparql', 'SPARQL Wikidata')}${resolution.reverseError ? ' · erreur : ' + esc(resolution.reverseError) : ''}</div>`;
    const blocks = clubData.length
      ? clubData.map(renderClubBlock).join('')
      : blockerHtml({ label: 'Club résident', count: 0, detail: '0 club trouvé dans P466/P115 sur Wikidata pour ce stade', sourceUrl: `https://www.wikidata.org/wiki/${wd.id}` });
    return `<section class="pl-section" data-ps-stadium data-ps-stadium-status="${clubData.length ? 'ok' : 'empty'}">
      <h4>Stade — club résident, match, entraînement, classement, résultats</h4>
      <p class="pl-muted">${esc(ctx.name)} · ${clubData.length} club${clubData.length > 1 ? 's' : ''} résident${clubData.length > 1 ? 's' : ''} ou lié${clubData.length > 1 ? 's' : ''} par P466/P115 (${link(`https://www.wikidata.org/wiki/${wd.id}`, 'Wikidata ' + wd.id)}).</p>
      ${reverseLine}
      ${blocks}
    </section>`;
  }

  /* ---------- fournisseur aérien (aéroports, départs/arrivées, avions et hélicoptères) ---------- */
  const roadTextCache = new Map();
  const OPENSKY_CATEGORIES = {
    0: 'catégorie non publiée', 1: 'sans ADS-B', 2: 'léger', 3: 'petit', 4: 'large',
    5: 'gros porteur à forte turbulence', 6: 'gros porteur', 7: 'haute performance',
    8: 'hélicoptère (rotorcraft)', 9: 'planeur', 10: 'plus léger que l’air', 11: 'parachutiste',
    12: 'ultraléger', 13: 'réservé', 14: 'drone', 15: 'spatial', 20: 'véhicule d’urgence au sol',
  };
  const AIRPORT_TERM = /(aeroport|airport|aerodrome|airfield|heliport|helipad|arpt|base aerienne|air base|airbase)/;
  function distanceKm(lat1, lon1, lat2, lon2) {
    const q = Math.sin((lat2 - lat1) * Math.PI / 360) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin((lon2 - lon1) * Math.PI / 360) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, q)));
  }
  function attrsData(attributes) {
    const clean = {};
    for (const [key, value] of Object.entries(attributes || {})) {
      if (value == null || typeof value === 'object') continue;
      clean[key] = value;
    }
    return Object.keys(clean).length ? ` data-ps-attrs="${esc(encodeURIComponent(JSON.stringify(clean)))}"` : '';
  }
  function airportCodes(ctx, wd) {
    const out = { icao: [], iata: [] };
    const add = (list, value) => { if (value && !list.includes(value)) list.push(value); };
    for (const [field, value] of Object.entries(ctx.attrs || {})) {
      if (value == null || typeof value === 'object') continue;
      const key = norm(field);
      const text = String(value).trim().toUpperCase();
      if (/^(icao|oaci|code_icao|code_oaci|icao_code|icao_id)$/.test(key) && /^[A-Z0-9]{4}$/.test(text)) add(out.icao, text);
      if (/^(iata|code_iata|iata_code|iata_id)$/.test(key) && /^[A-Z0-9]{3}$/.test(text)) add(out.iata, text);
    }
    if (wd?.entity) {
      for (const value of claimStrings(wd.entity, 'P239')) if (/^[A-Za-z0-9]{4}$/.test(value)) add(out.icao, value.toUpperCase());
      for (const value of claimStrings(wd.entity, 'P238')) if (/^[A-Za-z0-9]{3}$/.test(value)) add(out.iata, value.toUpperCase());
    }
    return out;
  }
  function airportEvidence(ctx, wd, wiki) {
    const codes = airportCodes(ctx, wd);
    const attrText = Object.values(ctx.attrs || {}).filter(v => typeof v === 'string').join(' ');
    const hay = norm(`${ctx.name} ${ctx.layerText} ${attrText} ${entityDescription(wd?.entity)} ${wiki?.description || ''}`);
    const term = AIRPORT_TERM.test(hay);
    const sourceAviation = /(stationinfo|aviationweather|aviation weather center)/.test(norm(ctx.layerText));
    const conflicting = /(compagnie aerienne|airline|aeronef|aircraft|gare\b|stade\b|stadium\b)/.test(norm(`${ctx.name} ${entityDescription(wd?.entity)}`));
    const active = !conflicting && (term || (codes.icao.length > 0 && sourceAviation));
    return { active, term, codes, sourceAviation };
  }
  function parseStationInfo(rows) {
    if (!Array.isArray(rows)) return [];
    const out = [];
    for (const row of rows) {
      const rawIcao = String(row?.icaoId || row?.id || '').trim().toUpperCase();
      const rawIata = String(row?.iataId || '').trim().toUpperCase();
      const icao = /^[A-Z0-9]{4}$/.test(rawIcao) ? rawIcao : '';
      const iata = /^[A-Z0-9]{3}$/.test(rawIata) ? rawIata : '';
      if (row?.lat == null || row?.lon == null) continue;
      const lat = Number(row.lat), lon = Number(row.lon);
      const name = String(row?.site || row?.name || icao || 'Station aviation').replace(/\s+/g, ' ').trim();
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      if (!icao && !iata) continue;
      out.push({ icao, iata, name, lat, lon, country: String(row?.country || '').slice(0, 4), siteType: Array.isArray(row?.siteType) ? row.siteType : [] });
    }
    return out;
  }
  async function fetchNearbyAirports(lat, lon, radiusKm = 25) {
    const url = `${AIR_ROUTE}?kind=stations&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radiusKm=${radiusKm}`;
    try {
      const rows = await fetchJson(url, { timeoutMs: 12000, sourceId: 'aviationweather' });
      const stations = parseStationInfo(rows);
      const items = stations.map(station => ({ ...station, distanceKm: distanceKm(lat, lon, station.lat, station.lon) }))
        .filter(station => station.distanceKm <= radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      recordSource('aviationweather', { status: items.length ? 'branché' : 'vide', url, count: items.length, detail: `${stationSuffix(items.length)} dans ${radiusKm} km sur ${nf.format(stations.length)} station(s) lue(s)` });
      return { items, read: stations.length, radiusKm, url, error: null };
    } catch (error) {
      const reason = String(error?.message || error).slice(0, 140);
      recordSource('aviationweather', { status: 'indisponible', url, count: 0, detail: reason });
      return { items: [], read: 0, radiusKm, url, error: reason };
    }
  }
  function stationSuffix(count) { return `${count} station(s) aviation`; }
  function parseOpenskyState(row) {
    if (!Array.isArray(row) || row.length < 15) return null;
    const lat = Number(row[6]), lon = Number(row[5]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const num = value => (value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
    const category = row[17] != null && Number.isInteger(Number(row[17])) ? Number(row[17]) : null;
    return {
      icao24: String(row[0] || '').trim(), callsign: String(row[1] || '').trim(), country: String(row[2] || '').trim(),
      positionTime: num(row[3]), lastContact: num(row[4]), lon, lat,
      altitudeM: num(row[7]), onGround: row[8] === true, velocityMs: num(row[9]), heading: num(row[10]),
      verticalRate: num(row[11]), geoAltitudeM: num(row[13]), squawk: row[14] != null ? String(row[14]) : '',
      source: num(row[16]), category, categoryLabel: category == null ? 'catégorie non publiée' : (OPENSKY_CATEGORIES[category] || `catégorie ${category}`),
      helicopter: category === 8,
    };
  }
  function parseOpenskyFlight(raw) {
    if (!raw || typeof raw !== 'object' || !raw.icao24) return null;
    const firstSeen = Number(raw.firstSeen), lastSeen = Number(raw.lastSeen);
    if (!Number.isFinite(firstSeen) || !Number.isFinite(lastSeen)) return null;
    return {
      icao24: String(raw.icao24).trim(), callsign: String(raw.callsign || '').trim() || 'sans indicatif',
      firstSeen, lastSeen,
      departure: raw.estDepartureAirport ? String(raw.estDepartureAirport).toUpperCase() : '',
      arrival: raw.estArrivalAirport ? String(raw.estArrivalAirport).toUpperCase() : '',
      departureCandidates: Number(raw.departureAirportCandidatesCount) || 0,
      arrivalCandidates: Number(raw.arrivalAirportCandidatesCount) || 0,
    };
  }
  function parseAdsbAircraft(row) {
    if (!row || typeof row !== 'object') return null;
    const icao24 = String(row.icao24 || '').trim().toLowerCase();
    const lat = Number(row.lat), lon = Number(row.lon);
    if (!/^[0-9a-z~]{6,10}$/.test(icao24) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const num = value => (value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
    const category = row.category != null && row.category !== '' && Number.isInteger(Number(row.category)) ? Number(row.category) : null;
    return {
      icao24, callsign: String(row.callsign || '').trim(), country: String(row.country || '').trim(),
      positionTime: num(row.positionTime), lastContact: num(row.lastContact), lon, lat,
      altitudeM: num(row.altitudeM), onGround: row.onGround === true, velocityMs: num(row.velocityMs), heading: num(row.heading),
      verticalRate: num(row.verticalRate), geoAltitudeM: num(row.geoAltitudeM), squawk: row.squawk != null ? String(row.squawk) : '',
      registration: String(row.registration || '').trim(), aircraftType: String(row.type || '').trim(),
      source: 'adsb', category, categoryLabel: category == null ? 'catégorie non publiée' : (OPENSKY_CATEGORIES[category] || `catégorie ${category}`),
      helicopter: category === 8 || row.helicopter === true,
    };
  }
  function parseScheduleItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const callsign = String(raw.callsign || '').trim();
    const time = Number(raw.time), firstSeen = Number(raw.firstSeen), lastSeen = Number(raw.lastSeen), endTime = Number(raw.endTime);
    if (!callsign || (!Number.isFinite(time) && !Number.isFinite(firstSeen))) return null;
    const numOrNull = value => (value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
    return {
      id: String(raw.id || '').trim(), icao24: String(raw.icao24 || '').trim(), callsign,
      flightNumber: String(raw.flightNumber || '').trim(),
      scheduledTime: String(raw.scheduledTime || '').trim(), time: Number.isFinite(time) ? time : firstSeen,
      endTime: Number.isFinite(endTime) ? endTime : null,
      firstSeen: Number.isFinite(firstSeen) ? firstSeen : (Number.isFinite(time) ? time : null),
      lastSeen: Number.isFinite(lastSeen) ? lastSeen : (Number.isFinite(endTime) ? endTime : (Number.isFinite(time) ? time : null)),
      delayMinutes: numOrNull(raw.delayMinutes), status: String(raw.status || '').trim(),
      terminal: String(raw.terminal || '').trim(), gate: String(raw.gate || '').trim(),
      departure: String(raw.departure || '').trim(), arrival: String(raw.arrival || '').trim(),
      city: String(raw.city || '').trim(), airline: String(raw.airline || '').trim(),
      airportCode: String(raw.airportCode || '').trim(),
      departureCandidates: Number(raw.departureCandidates) || 0, arrivalCandidates: Number(raw.arrivalCandidates) || 0,
      source: String(raw.source || '').trim() || null, scheduled: String(raw.scheduled || '').trim(),
    };
  }
  function parseScheduleResponse(data) {
    if (!data || data.ok !== true || !Array.isArray(data.items)) throw new Error('réponse horaires illisible');
    const items = data.items.map(parseScheduleItem).filter(Boolean);
    return {
      ok: true, items, read: Number.isFinite(Number(data.read)) ? Number(data.read) : items.length,
      provider: data.provider && typeof data.provider === 'object' ? data.provider : null,
      attempts: Array.isArray(data.attempts) ? data.attempts : [], windowHours: Number(data.windowHours) || 6,
    };
  }
  function flightScheduleUrl(op, icao, begin, end, site = '') {
    return `${AIR_ROUTE}?kind=flights&op=${op}&airport=${encodeURIComponent(icao)}&begin=${begin}&end=${end}${site ? `&site=${encodeURIComponent(site)}` : ''}`;
  }
  async function fetchFlightSchedule(op, icao, begin, end, site = '') {
    const url = flightScheduleUrl(op, icao, begin, end, site);
    const data = await fetchJson(url, { timeoutMs: 12000, sourceId: 'flights' });
    const parsed = parseScheduleResponse(data);
    parsed.url = url;
    const provider = parsed.provider || { id: 'opensky', name: 'OpenSky Network', url: 'https://opensky-network.org/' };
    parsed.provider = provider;
    parsed.items.sort((a, b) => (op === 'arrival' ? b.time - a.time : a.time - b.time));
    recordSource('flights', { status: parsed.items.length ? 'branché' : 'vide', url, count: parsed.items.length, detail: `${provider.name} · ${op === 'arrival' ? 'arrivées' : 'départs'} ${icao} · ${parsed.items.length} vol(s) normalisé(s) sur ${parsed.read} ligne(s) lue(s)` });
    if (provider.id === 'opensky') recordSource('opensky', { status: parsed.items.length ? 'branché' : 'vide', url, count: parsed.items.length, detail: `repli OpenSky · ${op === 'arrival' ? 'arrivées' : 'départs'} ${icao} · ${parsed.items.length} vol(s)` });
    return parsed;
  }
  const localAdsbCache = new Map();
  const ADSB_LOCAL_KEY = 'atlas-place-adsb-cache-v1';
  const ADSB_LOCAL_MAX = 20;
  function sleepMs(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
  function adsbAgeText(seconds) {
    if (seconds == null || !Number.isFinite(Number(seconds))) return 'âge inconnu';
    const s = Math.max(0, Math.round(Number(seconds)));
    if (s < 60) return `il y a ${s} s`;
    const m = Math.round(s / 60);
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    return `il y a ${h} h`;
  }
  function adsbStorageKey(lat, lon, radiusKm) {
    return `${Number(lat).toFixed(2)}|${Number(lon).toFixed(2)}|${Math.round(Number(radiusKm))}`;
  }
  function readAdsbLocal(lat, lon, radiusKm) {
    const key = adsbStorageKey(lat, lon, radiusKm);
    if (localAdsbCache.has(key)) return localAdsbCache.get(key);
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(ADSB_LOCAL_KEY);
        const map = raw ? JSON.parse(raw) : null;
        if (map && map[key]) { localAdsbCache.set(key, map[key]); return map[key]; }
      }
    } catch { /* stockage local indisponible */ }
    return null;
  }
  function writeAdsbLocal(lat, lon, radiusKm, data) {
    const key = adsbStorageKey(lat, lon, radiusKm);
    localAdsbCache.set(key, data);
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(ADSB_LOCAL_KEY);
      let map = {};
      try { map = raw ? JSON.parse(raw) || {} : {}; } catch { map = {}; }
      map[key] = data;
      const entries = Object.entries(map).sort((a, b) => String(b[1]?.fetchedAt || '').localeCompare(String(a[1]?.fetchedAt || '')));
      const kept = Object.fromEntries(entries.slice(0, ADSB_LOCAL_MAX));
      localStorage.setItem(ADSB_LOCAL_KEY, JSON.stringify(kept));
    } catch { /* stockage local plein ou indisponible */ }
  }
  async function fetchAdsbRaw(url) {
    let lastError = null;
    for (let attempt = 0; attempt <= ADSB_RETRY_DELAYS_MS.length; attempt += 1) {
      try { return await fetchJson(url, { timeoutMs: 12000, sourceId: 'adsb' }); }
      catch (error) {
        lastError = error;
        const status = Number(error?.status);
        const attempts = Array.isArray(error?.data?.attempts) ? error.data.attempts : [];
        const quotaOrRefused = status === 429 || status === 403 || attempts.some(entry => entry?.status === 429 || entry?.status === 403);
        if (!quotaOrRefused || attempt >= ADSB_RETRY_DELAYS_MS.length) break;
        await sleepMs(ADSB_RETRY_DELAYS_MS[attempt]);
      }
    }
    throw lastError || new Error('réponse ADS-B illisible');
  }
  async function fetchAdsbStates(lat, lon, radiusKm = 40) {
    const url = `${AIR_ROUTE}?kind=adsb&op=states&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radiusKm=${radiusKm}`;
    let data = null;
    try {
      data = await fetchAdsbRaw(url);
    } catch (error) {
      const stored = readAdsbLocal(lat, lon, radiusKm);
      if (stored && Array.isArray(stored.aircraft)) {
        const baseAt = Date.parse(stored.fetchedAt || stored.lastSuccessAt || '') || Date.now();
        data = {
          ...stored, ok: true, cached: true, stale: true, localCache: true,
          ageSeconds: Math.max(0, Math.floor((Date.now() - baseAt) / 1000)),
          attempts: Array.isArray(error?.data?.attempts) ? error.data.attempts : [],
          sources: Array.isArray(error?.data?.sources) ? error.data.sources : (stored.sources || []),
          failureReason: String(error?.message || error).slice(0, 180),
        };
      } else {
        const wrapped = new Error(String(error?.message || error));
        wrapped.status = error?.status;
        wrapped.data = error?.data;
        throw wrapped;
      }
    }
    if (!data?.ok || !Array.isArray(data.aircraft)) throw new Error('réponse ADS-B illisible');
    const readAtIso = data.lastSuccessAt || data.fetchedAt || nowIso();
    const baseMs = Date.parse(readAtIso);
    const computedAge = Number.isFinite(baseMs) ? Math.max(0, Math.floor((Date.now() - baseMs) / 1000)) : Math.max(0, Number(data.ageSeconds) || 0);
    const ageSeconds = computedAge;
    const states = data.aircraft.map(parseAdsbAircraft).filter(Boolean)
      .map(state => ({ ...state, distanceKm: distanceKm(lat, lon, state.lat, state.lon) }))
      .filter(state => state.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);
    const helicopters = states.filter(state => state.helicopter).length;
    const categoryPublished = states.filter(state => state.category != null && state.category !== 0).length;
    const provider = data.provider && typeof data.provider === 'object' ? data.provider : { id: 'adsb', name: 'ADS-B ouvert', url: '' };
    const rawRead = Number.isFinite(Number(data.rawRead)) ? Number(data.rawRead) : data.aircraft.length;
    const stale = data.stale === true || data.localCache === true;
    const cached = data.cached === true || stale;
    const label = `${states.length} aéronef(s) dans ${radiusKm} km sur ${rawRead} état(s) lus · positions ${adsbAgeText(ageSeconds)} · source ${provider.name || 'ADS-B ouvert'}${stale ? ' · dernière position connue' : cached ? ' · cache' : ''}`;
    recordSource('adsb', { status: states.length ? 'branché' : 'vide', url, count: states.length, detail: `${label} · ${helicopters} hélicoptère(s) · ${categoryPublished} catégorie(s) publiée(s)` });
    writeAdsbLocal(lat, lon, radiusKm, {
      ok: true, provider: data.provider || null, time: data.time ?? null,
      fetchedAt: data.fetchedAt || readAtIso, lastSuccessAt: readAtIso,
      radiusKm, radiusNm: data.radiusNm ?? null, rawRead, count: states.length,
      aircraft: data.aircraft, attempts: Array.isArray(data.attempts) ? data.attempts : [],
      sources: Array.isArray(data.sources) ? data.sources : [],
    });
    return {
      ok: true, states, rawRead, helicopters, categoryPublished, radiusKm, radiusNm: data.radiusNm ?? null, url, provider,
      attempts: Array.isArray(data.attempts) ? data.attempts : [],
      sources: Array.isArray(data.sources) ? data.sources : [],
      readAt: data.fetchedAt || readAtIso, fetchedAt: data.fetchedAt || readAtIso, lastSuccessAt: readAtIso,
      ageSeconds, cached, stale, localCache: data.localCache === true, deduped: data.deduped === true,
      failureReason: data.failureReason || null,
    };
  }
  async function loadAdsbLayer(lat, lon, radiusKm = 40) {
    const url = `${AIR_ROUTE}?kind=adsb&op=states&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radiusKm=${radiusKm}`;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { ok: false, states: [], error: 'position absente', radiusKm, url, rawRead: 0, categoryPublished: 0, helicopters: 0, provider: null, attempts: [], sources: [], ageSeconds: null, lastSuccessAt: null, stale: false, cached: false };
    }
    try { return await fetchAdsbStates(lat, lon, radiusKm); }
    catch (error) {
      const reason = String(error?.message || error).slice(0, 180);
      recordSource('adsb', { status: 'indisponible', url, count: 0, detail: reason });
      const info = error?.data && typeof error.data === 'object' ? error.data : {};
      return {
        ok: false, states: [], error: reason, radiusKm, url, rawRead: 0, categoryPublished: 0, helicopters: 0, provider: null,
        attempts: Array.isArray(info.attempts) ? info.attempts : [],
        sources: Array.isArray(info.sources) ? info.sources : [],
        lastSuccessAt: info.lastSuccessAt || null, ageSeconds: null, stale: false, cached: false,
      };
    }
  }
  function drawAircraftExternal(aircraft) {
    if (!aircraft?.ok) return 0;
    const inFlight = (aircraft.states || []).filter(state => !state.onGround);
    if (!inFlight.length) return 0;
    const points = inFlight.map(state => ({ lat: state.lat, lon: state.lon, label: `${state.callsign || 'sans indicatif'} (${state.icao24})` }));
    const providerName = aircraft.provider?.name || 'ADS-B ouvert';
    const cacheNote = aircraft.stale ? `, ${adsbAgeText(aircraft.ageSeconds)}` : '';
    try {
      root.ATLAS_LIVE?.setExternal?.('place-sheet-aircraft', points, {
        color: 'rgba(255,214,102,.95)',
        label: `Aéronefs en vol (${providerName}${cacheNote}, ${points.length})`,
      });
    } catch { /* dessin opportuniste */ }
    return points.length;
  }
  function adsbAttemptsText(attempts) {
    return (attempts || []).map(entry => `${entry.name || entry.id || 'candidat'}${entry.ok ? ' OK' : entry.skipped ? ' quarantaine' : ' KO'}${entry.status != null ? ` HTTP ${entry.status}` : ''}${entry.ms != null && !entry.skipped ? ` ${Math.round(Number(entry.ms))} ms` : ''}${entry.error ? ` (${entry.error})` : ''}`).join(' → ');
  }
  function adsbSourcesHtml(aircraft) {
    const sources = Array.isArray(aircraft?.sources) ? aircraft.sources : [];
    let items = sources.map(source => {
      const status = source.lastStatus != null ? `HTTP ${source.lastStatus}` : (source.quarantined ? 'en quarantaine' : 'non appelée');
      const last = source.lastSuccessAt ? time(source.lastSuccessAt) : 'aucun succès';
      const quarantine = source.quarantined && source.quarantinedUntil ? ` · quarantaine jusqu’à ${time(source.quarantinedUntil)}` : '';
      return `<li data-ps-adsb-source="${esc(source.id || '')}"><b>${esc(source.name || source.id || 'source')}</b> — ${esc(status)}${source.lastError ? ` (${esc(source.lastError)})` : ''} · dernier succès : ${esc(last)}${esc(quarantine)}</li>`;
    });
    if (!items.length && Array.isArray(aircraft?.attempts)) {
      items = aircraft.attempts.map(entry => {
        const status = entry.status != null ? `HTTP ${entry.status}` : 'sans code';
        return `<li data-ps-adsb-source="${esc(entry.id || '')}"><b>${esc(entry.name || entry.id || 'source')}</b> — ${esc(status)}${entry.error ? ` (${esc(entry.error)})` : ''} · dernier succès : aucun succès</li>`;
      });
    }
    return items.length ? `<ul class="pl-live-items" data-ps-adsb-sources>${items.join('')}</ul>` : '';
  }
  function renderAircraftSection(ctx, aircraft, drawnAircraft = 0) {
    if (!aircraft) return '';
    const states = Array.isArray(aircraft.states) ? aircraft.states : [];
    const ageText = aircraft.ageSeconds != null && Number.isFinite(Number(aircraft.ageSeconds)) ? adsbAgeText(aircraft.ageSeconds) : 'âge inconnu';
    const provider = aircraft.provider || { name: 'ADS-B ouvert', url: '' };
    const sourceName = provider.name || 'ADS-B ouvert';
    const attempts = adsbAttemptsText(aircraft.attempts);
    const staleNote = aircraft.localCache ? ' · cache local du navigateur' : aircraft.stale ? ' · dernière position connue conservée' : aircraft.cached ? ' · cache serveur' : '';
    const showDiagnostic = !aircraft.ok || states.length === 0 || aircraft.stale || aircraft.cached || aircraft.localCache;
    const sourcesHtml = showDiagnostic ? adsbSourcesHtml(aircraft) : '';
    const provLink = provider.url ? link(provider.url, provider.name || sourceName) : esc(sourceName);
    const attemptsLine = attempts ? ` · candidats essayés : ${esc(attempts)}` : '';
    const diagnosticTitle = !aircraft.ok ? 'Diagnostic ADS-B — aucune source ne répond' : 'Sources ADS-B du registre';
    const diagnosticHtml = showDiagnostic ? `<div class="pl-schema" data-ps-adsb-diagnostic><b>${diagnosticTitle}</b>${aircraft.failureReason ? ` · relais : ${esc(aircraft.failureReason)}` : ''}${aircraft.lastSuccessAt ? ` · dernier succès global : ${esc(time(aircraft.lastSuccessAt))}` : ''}</div>${sourcesHtml}` : '';
    if (aircraft.ok && states.length) {
      const inFlight = states.filter(state => !state.onGround).length;
      const summary = `${states.length} aéronef(s) dans ${aircraft.radiusKm} km sur ${aircraft.rawRead} état(s) lus · ${inFlight} en vol · ${states.filter(state => state.onGround).length} au sol · ${drawnAircraft} avion(s) en vol dessiné(s) · ${aircraft.categoryPublished} catégorie(s) ADS-B publiée(s) · ${aircraft.helicopters} hélicoptère(s) (catégorie 8) · positions ${ageText} · source retenue : ${sourceName}${staleNote}`;
      const rows = states.map(state => {
        const name = `${state.callsign || 'sans indicatif'} (${state.icao24})`;
        const alt = state.altitudeM != null ? `${Math.round(state.altitudeM)} m` : 'altitude non publiée';
        const speed = state.velocityMs != null ? `${Math.round(state.velocityMs * 3.6)} km/h` : 'vitesse non publiée';
        const heading = state.heading != null ? ` · cap ${Math.round(state.heading)}°` : '';
        const attr = attrsData({ icao24: state.icao24, callsign: state.callsign, category: state.category, categoryLabel: state.categoryLabel, altitudeM: state.altitudeM, velocityMs: state.velocityMs, heading: state.heading, onGround: state.onGround, country: state.country });
        return `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(name)}" data-ps-lat="${state.lat}" data-ps-lon="${state.lon}" data-ps-source="${esc(sourceName)}"${attr}>${esc(name)}</button> <span class="pl-date">${state.distanceKm.toFixed(1)} km</span><div class="pl-detail">${esc(state.categoryLabel)} · ${esc(state.onGround ? 'au sol' : 'en vol')} · ${esc(alt)} · ${esc(speed)}${esc(heading)}${state.country ? ' · ' + esc(state.country) : ''}</div></li>`;
      }).join('');
      return `<section data-ps-aircraft data-ps-adsb-age="${esc(aircraft.ageSeconds ?? '')}" data-ps-adsb-source="${esc(sourceName)}"><h4>Aéronefs en direct — ${esc(ctx.name)}</h4><p class="pl-detail" data-ps-adsb-count="${states.length}">${esc(summary)}</p><ul class="pl-live-items">${rows}</ul><div class="pl-schema">Lu ${esc(time(aircraft.readAt))} · positions ${esc(ageText)} · ${link(aircraft.url, 'relais du site')} · ${provLink}${attemptsLine}</div>${diagnosticHtml}</section>`;
    }
    const emptyText = aircraft.ok
      ? `0 aéronef dans ${aircraft.radiusKm} km sur ${aircraft.rawRead} état(s) lus · positions ${ageText} · source retenue : ${sourceName}${staleNote}`
      : `0 aéronef · positions ${ageText} · source retenue : aucune · ${aircraft.error || 'relais ADS-B indisponible'}`;
    return `<section data-ps-aircraft data-ps-adsb-empty data-ps-adsb-age="${esc(aircraft.ageSeconds ?? '')}"><h4>Aéronefs en direct — ${esc(ctx.name)}</h4><p class="pl-detail" data-ps-adsb-count="0">${esc(emptyText)}</p><div class="pl-schema">${link(aircraft.url, 'relais du site')}${attemptsLine}</div>${diagnosticHtml}</section>`;
  }
  function renderAirportLive(ctx, data) {
    const parts = [];
    const codesText = [data.icao ? `OACI ${data.icao}` : '', data.iata ? `IATA ${data.iata}` : ''].filter(Boolean).join(' · ') || 'code OACI absent';
    parts.push(`<p class="pl-muted">${esc(ctx.name)} · ${esc(codesText)} · vols sur 6 h autour de maintenant, ${data.aircraft?.radiusKm || 40} km pour les aéronefs.</p>`);
    if (data.note) parts.push(`<p class="pl-detail">${esc(data.note)}</p>`);
    for (const [key, title, label] of [['departures', 'Départs', 'départ'], ['arrivals', 'Arrivées', 'arrivée']]) {
      const section = data[key];
      if (!section?.ok) continue;
      if (!section.items.length) continue;
      const rows = section.items.map(flight => {
        const scheduled = Boolean(flight.scheduledTime && flight.source === 'lyon-aeroports');
        const detail = [];
        if (scheduled) {
          if (flight.airline) detail.push(flight.airline);
          detail.push(`${key === 'departures' ? '→' : '←'} ${flight.city || (key === 'departures' ? flight.arrival : flight.departure) || 'lieu inconnu'}`);
          if (flight.terminal) detail.push(`terminal ${flight.terminal}`);
          if (flight.gate) detail.push(`porte ${flight.gate}`);
          if (flight.status) detail.push(flight.status);
          if (flight.delayMinutes != null && flight.delayMinutes > 0) detail.push(`retard ${flight.delayMinutes} min`);
          detail.push(`vol ${label}`);
          return `<li><b>${esc(flight.callsign)}</b> <span class="pl-date">${esc(flight.scheduledTime)} heure locale</span><div class="pl-detail">${esc(detail.join(' · '))}</div></li>`;
        }
        detail.push(flight.icao24 || '', `${flight.departure || 'origine inconnue'} → ${flight.arrival || 'destination inconnue'}`);
        if (flight.departureCandidates > 1 || flight.arrivalCandidates > 1) detail.push(`estimation d’aéroport ambiguë (${flight.departureCandidates || 0} départ / ${flight.arrivalCandidates || 0} arrivée candidat(s))`);
        detail.push(`vol ${label}`);
        return `<li><b>${esc(flight.callsign)}</b> <span class="pl-date">${esc(clock(flight.firstSeen))} → ${esc(clock(flight.lastSeen))}</span><div class="pl-detail">${esc(detail.filter(Boolean).join(' · '))}</div></li>`;
      }).join('');
      const provider = section.provider || { id: 'opensky', name: 'OpenSky Network', url: 'https://opensky-network.org/' };
      const provLink = provider.url ? link(provider.url, `${provider.name}${provider.id === 'lyon-aeroports' ? ' — temps réel' : ' — vols'}`) : esc(provider.name);
      const attempts = (section.attempts || []).map(entry => `${entry.name || entry.id || 'candidat'}${entry.ok ? ' OK' : ' KO'}${entry.status != null ? ` HTTP ${entry.status}` : ''}${entry.ms != null ? ` ${Math.round(Number(entry.ms))} ms` : ''}${entry.error ? ` (${entry.error})` : ''}`).join(', ');
      const fallbackNote = section.provider?.id === 'opensky' ? ' · repli OpenSky après site indisponible' : '';
      parts.push(`<section data-ps-air-flights="${key}"><h4>${title} — ${esc(data.icao)} sur 6 h (${section.items.length})</h4><ul class="pl-live-items">${rows}</ul><div class="pl-schema">${section.items.length} vol(s) ${label}(s) dans la fenêtre sur ${section.read ?? section.items.length} lu(s) · ${link(section.url, 'relais du site')} · ${provLink}${esc(fallbackNote)}${attempts ? ` · candidats : ${esc(attempts)}` : ''}</div></section>`);
    }
    const aircraft = data.aircraft;
    parts.push(renderAircraftSection(ctx, aircraft, data.drawnAircraft ?? 0));
    return `<section class="pl-section" data-ps-airport data-ps-airport-status="${data.icao || aircraft?.ok ? 'ok' : 'empty'}">
      <h4>Aéroport — départs, arrivées, avions et hélicoptères en direct</h4>
      ${parts.join('')}
      ${(data.blockers || []).map(blockerHtml).join('')}
    </section>`;
  }
  async function loadAirportLive({ ctx, wd, wiki }) {
    const evidence = airportEvidence(ctx, wd, wiki);
    let icao = evidence.codes.icao[0] || '';
    let iata = evidence.codes.iata[0] || '';
    const blockers = [];
    let stationNote = '';
    if (!icao && Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)) {
      const nearby = await fetchNearbyAirports(ctx.lat, ctx.lon, 20);
      const match = (iata ? nearby.items.find(item => item.iata === iata) : null) || nearby.items[0] || null;
      if (match?.icao) {
        icao = match.icao;
        if (!iata && match.iata) iata = match.iata;
        stationNote = `code OACI ${icao} repris de stationinfo (${match.name}, ${match.distanceKm.toFixed(1)} km)`;
      } else if (nearby.error) {
        blockers.push({ label: 'Code OACI — stationinfo', count: 0, detail: `0 code OACI dans les attributs ou Wikidata P239 ; stationinfo en échec : ${nearby.error}`, sourceUrl: nearby.url });
      } else {
        blockers.push({ label: 'Code OACI — stationinfo', count: 0, detail: `0 code OACI dans les attributs ou Wikidata P239 ; ${nearby.read} station(s) lue(s) dans 20 km, aucune ne porte de code OACI`, sourceUrl: nearby.url });
      }
    }
    if (!icao) {
      for (const label of ['Départs', 'Arrivées']) blockers.push({ label: `${label} — ${ctx.name}`, count: 0, detail: '0 code OACI trouvé (attributs, Wikidata P239 ou stationinfo) ; aucun vol interrogé, aucune donnée inventée', sourceUrl: wd?.id ? `https://www.wikidata.org/wiki/${wd.id}` : AIR_ROUTE });
    }
    const site = claimStrings(wd?.entity, 'P856').map(safeUrl).find(Boolean) || '';
    const now = Math.floor(Date.now() / 1000), begin = now - 2 * 3600, end = now + 4 * 3600;
    const flightsPromise = icao
      ? Promise.allSettled([fetchFlightSchedule('departure', icao, begin, end, site), fetchFlightSchedule('arrival', icao, begin, end, site)])
      : Promise.resolve([null, null]);
    const [flights, aircraft] = await Promise.all([flightsPromise, loadAdsbLayer(ctx.lat, ctx.lon, 40)]);
    const data = { icao, iata, note: stationNote, blockers, aircraft };
    for (const [index, key] of [[0, 'departures'], [1, 'arrivals']]) {
      const label = key === 'departures' ? 'Départs' : 'Arrivées';
      const settlement = flights[index];
      if (!icao || !settlement) continue;
      if (settlement.status === 'fulfilled') {
        const value = settlement.value;
        if (value.provider?.id === 'lyon-aeroports') {
          value.items = value.items.filter(item => !item.scheduledTime || (item.time >= now - 2 * 3600 && item.time <= now + 4 * 3600));
        }
        data[key] = value;
        if (!value.items.length) blockers.push({ label: `${label} (6 h) — ${icao}`, count: 0, detail: `0 vol ${key === 'departures' ? 'au départ' : 'à l’arrivée'} de ${icao} dans la fenêtre de 6 h (${value.read ?? 0} ligne(s) lue(s), ${value.items.length} retenue(s))`, sourceUrl: value.url });
      } else {
        const reason = String(settlement.reason?.message || settlement.reason).slice(0, 180);
        recordSource('flights', { status: 'indisponible', url: flightScheduleUrl(key === 'departures' ? 'departure' : 'arrival', icao, begin, end, site), count: 0, detail: `${label} ${icao} : ${reason}` });
        blockers.push({ label: `${label} (6 h) — ${icao}`, count: 0, detail: `flux horaires en échec : ${reason}`, sourceUrl: flightScheduleUrl(key === 'departures' ? 'departure' : 'arrival', icao, begin, end, site) });
      }
    }
    let drawnCount = 0;
    if (aircraft.ok) {
      drawnCount = drawAircraftExternal(aircraft);
      if (!aircraft.states.length) blockers.push({ label: `Avions et hélicoptères — ${ctx.name}`, count: 0, detail: `0 aéronef dans ${aircraft.radiusKm} km sur ${aircraft.rawRead} état(s) ADS-B lus · positions ${adsbAgeText(aircraft.ageSeconds)}`, sourceUrl: aircraft.url });
      else {
        if (!drawnCount) blockers.push({ label: `Avions en vol — ${ctx.name}`, count: 0, detail: `0 aéronef en vol sur ${aircraft.states.length} aéronef(s) lu(s) dans ${aircraft.radiusKm} km (${aircraft.states.filter(s => s.onGround).length} au sol)`, sourceUrl: aircraft.url });
        if (aircraft.categoryPublished === 0) blockers.push({ label: `Hélicoptères — ${ctx.name}`, count: 0, detail: `0 catégorie ADS-B publiée sur ${aircraft.rawRead} état(s) lus : distinction avion/hélicoptère impossible`, sourceUrl: aircraft.url });
        else if (aircraft.helicopters === 0) blockers.push({ label: `Hélicoptères — ${ctx.name}`, count: 0, detail: `0 hélicoptère (catégorie ADS-B 8) sur ${aircraft.states.length} aéronef(s) lu(s) dans ${aircraft.radiusKm} km (${aircraft.categoryPublished} catégorie(s) publiée(s))`, sourceUrl: aircraft.url });
      }
    } else {
      blockers.push({ label: `Avions et hélicoptères — ${ctx.name}`, count: 0, detail: `états ADS-B illisibles : ${aircraft.error}`, sourceUrl: aircraft.url });
    }
    data.drawnAircraft = drawnCount;
    return { liveHtml: renderAirportLive(ctx, data), context: { airport: { icao, iata, name: ctx.name, drawnAircraft: drawnCount } } };
  }

  /* ---------- fournisseur trafic routier (Bison Futé / Cerema, capteurs publics, taxi et Waze) ---------- */
  function lambert93ToWgs84(X, Y) {
    const a = 6378137, e = 0.08181919104281579;
    const lon0 = 3 * Math.PI / 180, lat0 = 46.5 * Math.PI / 180, lat1 = 49 * Math.PI / 180, lat2 = 44 * Math.PI / 180;
    const x0 = 700000, y0 = 6600000;
    const m = phi => Math.cos(phi) / Math.sqrt(1 - e * e * Math.sin(phi) ** 2);
    const t = phi => Math.tan(Math.PI / 4 - phi / 2) / Math.pow((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi)), e / 2);
    const m1 = m(lat1), m2 = m(lat2), t1 = t(lat1), t2 = t(lat2), t0 = t(lat0);
    const n = (Math.log(m1) - Math.log(m2)) / (Math.log(t1) - Math.log(t2));
    const F = m1 / (n * Math.pow(t1, n));
    const rho0 = a * F * Math.pow(t0, n);
    const dx = X - x0, dy = rho0 - (Y - y0);
    const rho = Math.hypot(dx, dy), theta = Math.atan2(dx, dy);
    const tt = Math.pow(rho / (a * F), 1 / n);
    let phi = Math.PI / 2 - 2 * Math.atan(tt);
    for (let i = 0; i < 8; i += 1) {
      const es = Math.sin(phi);
      phi = Math.PI / 2 - 2 * Math.atan(tt * Math.pow((1 - e * es) / (1 + e * es), e / 2));
    }
    const lon = lon0 + theta / n;
    return { lat: phi * 180 / Math.PI, lon: lon * 180 / Math.PI };
  }
  function isRoadDataset(dataset) {
    const hay = norm(`${dataset?.title || ''} ${dataset?.slug || ''} ${String(dataset?.description || '').slice(0, 600)}`);
    return /(circulation|trafic|traffic|routier|road|bison|cerema)/.test(hay)
      && /(temps reel|realtime|real time|datex|cerema|bison|evenements?[- ]routiers?)/.test(hay)
      && !/(gtfs|scolaire|interurbain|reglementation|stationnement|recharge|covoiturage|zfe|faibles emissions)/.test(hay);
  }
  function classifyRoadResource(resource) {
    const format = norm(resource?.format || '');
    const hay = norm(`${resource?.title || ''} ${resource?.url || ''}`);
    if (format === 'csv' || /referentiel|comptage/.test(hay)) return 'reference';
    if (format === 'xml' || /\.xml\b/.test(hay)) {
      if (/evenement|agreg|situation|content\.xml/.test(hay)) return 'events';
      if (/vitesse|debit|circulation|trafic|qtv|mesure/.test(hay)) return 'measures';
    }
    return null;
  }
  function discoverRoadFeeds(datasets) {
    const roles = { measures: null, events: null, reference: null };
    const matched = [];
    for (const dataset of datasets || []) {
      if (!isRoadDataset(dataset)) continue;
      const resources = [...(dataset.resources || []), ...(dataset.community_resources || [])];
      const meta = { id: dataset.id, title: dataset.title, pageUrl: dataset.page_url || '', slug: dataset.slug || '' };
      matched.push(meta);
      for (const resource of resources) {
        const role = classifyRoadResource(resource);
        if (!role) continue;
        const hay = norm(`${resource.title || ''} ${resource.url || ''}`);
        let score = 1;
        if (role === 'events') score += /agreg|ensemble/.test(hay) ? 3 : 0;
        if (role === 'measures') score += /vitesse|debit|qtv/.test(hay) ? 3 : 0;
        if (role === 'reference') score += /referentiel|station/.test(hay) ? 2 : 0;
        if (!roles[role] || score > roles[role].score) {
          roles[role] = { score, dataset: meta, resource: { id: resource.id, title: resource.title || '', format: resource.format || '', url: resource.url || resource.original_url || '' }, datasetTitle: meta.title, pageUrl: meta.pageUrl };
        }
      }
    }
    return { examinedDatasets: (datasets || []).length, roadDatasets: matched.length, datasets: matched, roles };
  }
  async function fetchRoadResource(resource) {
    const key = resource.url;
    if (roadTextCache.has(key)) return roadTextCache.get(key);
    const promise = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const response = await fetch(`${ROADS_ROUTE}?url=${encodeURIComponent(key)}`, {
          signal: controller.signal,
          headers: { Accept: 'application/xml, text/xml, text/csv, text/plain, */*' },
          cache: 'no-store',
        });
        const text = await response.text();
        if (!response.ok) {
          let reason = text.slice(0, 120);
          try { const data = JSON.parse(text); reason = data.reason || data.error || reason; } catch { /* texte brut */ }
          throw new Error(`HTTP ${response.status} — ${String(reason).slice(0, 120)}`);
        }
        return { text, contentType: response.headers.get('content-type') || '' };
      } finally { clearTimeout(timer); }
    })();
    roadTextCache.set(key, promise);
    try { return await promise; }
    catch (error) { roadTextCache.delete(key); throw error; }
  }
  function parseRoadReference(csv) {
    const lines = String(csv || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
    const byCode = new Map();
    if (!lines.length) return { rows: 0, withCoords: 0, failures: 0, byCode, error: 'référentiel vide' };
    const header = lines[0].split(';').map(cell => norm(cell.trim()));
    const rawX = header.indexOf('x_deb'), rawY = header.indexOf('y_deb'), rawCode = header.indexOf('code_pme');
    if (rawCode < 0 || rawX < 0 || rawY < 0) return { rows: 0, withCoords: 0, failures: 0, byCode, error: 'colonnes code_pme,x_deb,y_deb absentes' };
    // Le référentiel Cerema peut avoir une colonne d'en-tête sans valeur dans les
    // lignes (ex. code_insee_commune) : tester la décalage qui convertit le plus
    // de coordonnées Lambert-93 valides dans l'emprise métropolitaine.
    const sample = lines.slice(1, 80).map(line => line.split(';'));
    const rowWidth = sample[0]?.length || 0;
    let missingBefore = header.length;
    if (rowWidth && rowWidth !== header.length) {
      const rawSource = header.indexOf('source');
      for (let k = 0; k <= header.length; k += 1) {
        const mapped = header.map((_, raw) => raw < k ? raw : raw - 1);
        const distinct = new Set(mapped.filter(i => i >= 0 && i < rowWidth)).size;
        if (distinct !== rowWidth) continue;
        if (mapped[rawCode] !== rawCode || (rawSource >= 0 && mapped[rawSource] >= rawCode + 1 ? false : mapped[rawSource] < 0)) continue;
        if (rawSource >= 0 && mapped[rawSource] !== rawSource) continue;
        const ix = mapped[rawX], iy = mapped[rawY];
        if (ix < 0 || iy < 0) continue;
        let valid = 0;
        for (const parts of sample) {
          const X = Number(parts[ix]), Y = Number(parts[iy]);
          if (!Number.isFinite(X) || !Number.isFinite(Y) || X <= 0 || Y <= 0) continue;
          const ll = lambert93ToWgs84(X, Y);
          if (ll.lat >= 41 && ll.lat <= 52 && ll.lon >= -6 && ll.lon <= 10) valid += 1;
        }
        if (valid > 0) { missingBefore = k; break; }
      }
    }
    const index = name => {
      const raw = header.indexOf(name);
      if (raw < 0) return -1;
      return raw < missingBefore ? raw : raw - 1;
    };
    const iCode = index('code_pme'), iAxe = index('axe'), iSource = index('source'), iTraficolor = index('code_traficolor'), iX = index('x_deb'), iY = index('y_deb');
    if (iCode < 0 || iX < 0 || iY < 0) return { rows: 0, withCoords: 0, failures: 0, byCode, error: 'colonnes code_pme,x_deb,y_deb absentes' };
    let rows = 0, withCoords = 0, failures = 0;
    for (const line of lines.slice(1)) {
      const parts = line.split(';');
      const code = String(parts[iCode] || '').trim();
      if (!code) continue;
      rows += 1;
      const X = Number(parts[iX]), Y = Number(parts[iY]);
      if (!Number.isFinite(X) || !Number.isFinite(Y) || X <= 0 || Y <= 0) continue;
      const ll = lambert93ToWgs84(X, Y);
      if (!Number.isFinite(ll.lat) || !Number.isFinite(ll.lon) || ll.lat < 41 || ll.lat > 52 || ll.lon < -6 || ll.lon > 10) { failures += 1; continue; }
      withCoords += 1;
      byCode.set(code.toUpperCase(), { codePme: code, axe: String(parts[iAxe] || '').trim(), source: String(parts[iSource] || '').trim(), traficolor: iTraficolor >= 0 ? String(parts[iTraficolor] || '').trim() : '', lat: ll.lat, lon: ll.lon, lambertX: X, lambertY: Y });
    }
    return { rows, withCoords, failures, byCode, error: null };
  }
  function parseQtvXml(xml, refMap) {
    const blocks = [...String(xml || '').matchAll(/<(?:[A-Za-z0-9]+:)?siteMeasurements\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?siteMeasurements>/g)];
    let withRef = 0, withPosition = 0, withValue = 0;
    const rows = [];
    for (const match of blocks) {
      const block = match[1];
      const id = /<(?:[A-Za-z0-9]+:)?measurementSiteReference\b[^>]*\bid="([^"]+)"/.exec(block)?.[1] || '';
      const measuredAt = /<(?:[A-Za-z0-9]+:)?measurementTimeDefault>([^<]+)</.exec(block)?.[1] || '';
      const speedRaw = /<(?:[A-Za-z0-9]+:)?speed>([^<]+)</.exec(block)?.[1];
      const flowRaw = /<(?:[A-Za-z0-9]+:)?vehicleFlowRate>([^<]+)</.exec(block)?.[1];
      const ref = refMap?.get(String(id || '').toUpperCase()) || null;
      if (ref) withRef += 1;
      if (ref && Number.isFinite(ref.lat) && Number.isFinite(ref.lon)) withPosition += 1;
      const speed = Number(speedRaw), flow = Number(flowRaw);
      const speedKmh = speedRaw != null && Number.isFinite(speed) ? speed : null;
      const flowVehH = flowRaw != null && Number.isFinite(flow) ? flow : null;
      if (speedKmh != null || flowVehH != null) withValue += 1;
      rows.push({
        codePme: id, measuredAt, speedKmh, flowVehH,
        lat: ref?.lat ?? null, lon: ref?.lon ?? null, axe: ref?.axe || '', source: ref?.source || '', traficolor: ref?.traficolor || '',
      });
    }
    return { read: blocks.length, withRef, withPosition, withValue, rows };
  }
  const ROAD_EVENT_TYPES = {
    RoadOrCarriagewayOrLaneManagement: 'Gestion de voie / circulation', MaintenanceWorks: 'Travaux d’entretien',
    ConstructionWorks: 'Travaux', Accident: 'Accident', WeatherRelatedRoadConditions: 'Conditions météo',
    EnvironmentalObstruction: 'Obstacle environnemental', GeneralObstruction: 'Obstacle',
    VehicleObstruction: 'Véhicule à l’arrêt / obstacle', AnimalPresenceObstruction: 'Animaux sur la route',
    InfrastructureDamageObstruction: 'Dommage d’infrastructure', ReroutingManagement: 'Déviation',
    SpeedManagement: 'Limitation de vitesse', GeneralNetworkManagement: 'Gestion du réseau',
    GeneralInstructionOrMessageToRoadUsers: 'Information aux usagers', RoadsideServiceDisruption: 'Aire de service perturbée',
  };
  function decodeXmlText(value) {
    return String(value || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  }
  function parseRoadEventsXml(xml) {
    const situations = [...String(xml || '').matchAll(/<(?:[A-Za-z0-9]+:)?situation\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?situation>/g)];
    const now = Date.now();
    const rows = [];
    for (const match of situations) {
      const block = match[1];
      const point = /<(?:[A-Za-z0-9]+:)?pointCoordinates>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?pointCoordinates>/.exec(block);
      if (!point) continue;
      const lat = Number(/<(?:[A-Za-z0-9]+:)?latitude>([^<]+)</.exec(point[1])?.[1]);
      const lon = Number(/<(?:[A-Za-z0-9]+:)?longitude>([^<]+)</.exec(point[1])?.[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const recordType = /<(?:[A-Za-z0-9]+:)?situationRecord\b[^>]*xsi:type="(?:[A-Za-z0-9]+:)?([^"]+)"/.exec(block)?.[1] || '';
      const typeLabel = ROAD_EVENT_TYPES[recordType] || recordType || 'Évènement routier';
      const start = /<(?:[A-Za-z0-9]+:)?overallStartTime>([^<]+)</.exec(block)?.[1] || '';
      const end = [...block.matchAll(/<(?:[A-Za-z0-9]+:)?overallEndTime>([^<]+)</g)].map(m => m[1]).filter(Boolean).sort().pop() || '';
      const startMs = Date.parse(start), endMs = Date.parse(end);
      const active = (!Number.isFinite(startMs) || startMs <= now) && (!Number.isFinite(endMs) || endMs >= now);
      let road = '';
      const roadNameMatch = /<(?:[A-Za-z0-9]+:)?roadName>[\s\S]*?<(?:[A-Za-z0-9]+:)?value[^>]*>([^<]+)</.exec(block);
      if (roadNameMatch) road = decodeXmlText(roadNameMatch[1]);
      if (!road) {
        const roadNumber = /<(?:[A-Za-z0-9]+:)?roadNumber>([^<]+)</.exec(block)?.[1];
        if (roadNumber) road = decodeXmlText(roadNumber).replace(/^([A-Z])(\d+)$/, (m, letter, digits) => letter + String(Number(digits)));
      }
      let description = '';
      const commentBlock = /<(?:[A-Za-z0-9]+:)?generalPublicComment>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?generalPublicComment>/.exec(block);
      if (commentBlock) {
        const valueMatch = /<(?:[A-Za-z0-9]+:)?value[^>]*>([^<]+)</.exec(commentBlock[1]);
        if (valueMatch) description = decodeXmlText(valueMatch[1]);
      }
      if (!description) {
        const valueMatch = /<(?:[A-Za-z0-9]+:)?value[^>]*>([^<]+)</.exec(block);
        if (valueMatch) description = decodeXmlText(valueMatch[1]);
      }
      const versionTime = /<(?:[A-Za-z0-9]+:)?situationVersionTime>([^<]+)</.exec(block)?.[1] || '';
      const recordId = /<(?:[A-Za-z0-9]+:)?situationRecord\b[^>]*\bid="([^"]+)"/.exec(block)?.[1] || '';
      rows.push({ id: recordId, recordType, typeLabel, road, description: description.slice(0, 220), lat, lon, start, end, active, time: versionTime || start });
    }
    return { read: situations.length, parsed: rows.length, active: rows.filter(row => row.active).length, rows };
  }
  function epochSeconds(value) {
    if (value == null || value === '') return null;
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric > 1e12 ? Math.floor(numeric / 1000) : numeric;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
  }
  function discoverWaze(datasets) {
    const waze = [];
    for (const dataset of datasets || []) {
      const hay = norm(`${dataset?.title || ''} ${dataset?.slug || ''} ${String(dataset?.description || '').slice(0, 400)}`);
      if (/(^|[^a-z])waze([^a-z]|$)/.test(hay)) waze.push(dataset);
    }
    const realtimeCount = list => list.flatMap(dataset => [...(dataset.resources || []), ...(dataset.community_resources || [])].filter(resource => /(realtime|temps reel|temps-reel|gtfs.?rt)/.test(norm(`${resource?.title || ''} ${resource?.format || ''} ${resource?.url || ''}`)))).length;
    return { examined: (datasets || []).length, wazeDatasets: waze.length, wazeRealtime: realtimeCount(waze) };
  }
  function renderRoadLive(ctx, data) {
    const blockers = data.blockers || [];
    const sensors = data.sensors || [], events = data.events || [];
    const sensorRows = sensors.map(sensor => {
      const name = `Capteur routier ${sensor.axe || sensor.codePme}`;
      const attr = attrsData({ codePme: sensor.codePme, axe: sensor.axe, road: sensor.axe, flowVehH: sensor.flowVehH, speedKmh: sensor.speedKmh, traficolor: sensor.traficolor });
      return `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(name)}" data-ps-lat="${sensor.lat}" data-ps-lon="${sensor.lon}" data-ps-source="Bison Futé / Cerema — QTV-DIR"${attr}>${esc(sensor.axe || sensor.codePme)}</button> <span class="pl-date">${sensor.distanceKm.toFixed(1)} km</span><div class="pl-detail">Vitesse moyenne ${sensor.speedKmh != null ? esc(sensor.speedKmh) + ' km/h' : 'non publiée'} · débit ${sensor.flowVehH != null ? esc(sensor.flowVehH) + ' véh/h' : 'non publié'}${sensor.measuredAt ? ' · mesure ' + esc(time(sensor.measuredAt)) : ''} · ${esc(sensor.codePme)}</div></li>`;
    }).join('');
    const eventRows = events.map(event => {
      const title = `${event.typeLabel}${event.road ? ' — ' + event.road : ''}`;
      const attr = attrsData({ eventId: event.id, recordType: event.recordType, road: event.road, description: event.description });
      return `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(title)}" data-ps-lat="${event.lat}" data-ps-lon="${event.lon}" data-ps-source="Bison Futé / DIR — évènements routiers"${attr}>${esc(title)}</button> <span class="pl-date">${event.distanceKm.toFixed(1)} km</span><div class="pl-detail">${esc(event.description || 'description non publiée')}${event.time ? ' · ' + esc(time(event.time)) : ''}</div></li>`;
    }).join('');
    return `<section class="pl-section" data-ps-road data-ps-road-status="${sensors.length || events.length ? 'ok' : 'empty'}">
      <h4>Trafic routier — Bison Futé / Cerema</h4>
      <p class="pl-muted">${esc(ctx.name)} · ${sensors.length} capteur(s) et ${events.length} évènement(s) actif(s) dans 30 km · réseau routier national non concédé publié en DATEX II (France).</p>
      ${data.discoveryLine ? `<div class="pl-schema">${data.discoveryLine}</div>` : ''}
      ${sensorRows ? `<section data-ps-road-sensors><h4>Capteurs de trafic (30 km)</h4><ul class="pl-live-items">${sensorRows}</ul><div class="pl-schema">${data.qtvDetail || ''}</div></section>` : ''}
      ${eventRows ? `<section data-ps-road-events><h4>Évènements routiers actifs (30 km)</h4><ul class="pl-live-items">${eventRows}</ul><div class="pl-schema">${data.eventsDetail || ''}</div></section>` : ''}
      ${blockers.map(blockerHtml).join('')}
    </section>`;
  }
  async function loadRoadLive({ ctx }) {
    const blockers = [];
    let wazeInfo = null, roadDiscovery = null;
    let datasets = [];
    try {
      datasets = await transportDatasets();
    } catch (error) {
      const reason = String(error?.message || error).slice(0, 140);
      blockers.push({ label: 'Découverte du trafic routier', count: 0, detail: `transport.data.gouv.fr illisible : ${reason}`, sourceUrl: TRANSPORT_API });
    }
    if (datasets.length) {
      roadDiscovery = discoverRoadFeeds(datasets);
      wazeInfo = discoverWaze(datasets);
      recordSource('roads-discovery', { status: roadDiscovery.roadDatasets ? 'branché' : 'vide', url: TRANSPORT_API, count: roadDiscovery.roadDatasets, detail: `${nf.format(roadDiscovery.examinedDatasets)} jeux examinés · ${roadDiscovery.roadDatasets} jeu(x) routier(s) ouvert(s)` });
    }
    const roles = roadDiscovery?.roles || { measures: null, events: null, reference: null };
    let sensors = [], events = [];
    let qtvDetail = '', eventsDetail = '';
    const [refR, qtvR, eventsR] = await Promise.allSettled([
      roles.reference ? fetchRoadResource(roles.reference.resource) : Promise.reject(new Error('0 ressource référentiel découverte')),
      roles.measures ? fetchRoadResource(roles.measures.resource) : Promise.reject(new Error('0 ressource QTV découverte')),
      roles.events ? fetchRoadResource(roles.events.resource) : Promise.reject(new Error('0 ressource évènements découverte')),
    ]);
    let reference = null;
    if (refR.status === 'fulfilled') {
      reference = parseRoadReference(refR.value.text);
      recordSource('roads-qtv', { status: reference.withCoords ? 'branché' : 'vide', url: roles.reference.resource.url, count: reference.withCoords, detail: `référentiel ${roles.reference.datasetTitle} · ${nf.format(reference.rows)} ligne(s) · ${nf.format(reference.withCoords)} capteur(s) localisé(s)${reference.failures ? ' · ' + nf.format(reference.failures) + ' hors emprise' : ''}${reference.error ? ' · ' + reference.error : ''}` });
      if (reference.error) blockers.push({ label: 'Référentiel des capteurs QTV', count: 0, detail: reference.error, sourceUrl: roles.reference.resource.url });
    } else {
      blockers.push({ label: 'Référentiel des capteurs QTV', count: 0, detail: String(refR.reason?.message || refR.reason).slice(0, 140), sourceUrl: roles.reference?.resource?.url || TRANSPORT_API });
    }
    if (qtvR.status === 'fulfilled') {
      const parsed = parseQtvXml(qtvR.value.text, reference?.byCode);
      sensors = parsed.rows.filter(row => Number.isFinite(row.lat) && Number.isFinite(row.lon))
        .map(row => ({ ...row, distanceKm: distanceKm(ctx.lat, ctx.lon, row.lat, row.lon) }))
        .filter(row => row.distanceKm <= 30)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      qtvDetail = `${nf.format(parsed.read)} site(s) mesuré(s) lu(s) · ${nf.format(parsed.withRef)} rattaché(s) au référentiel · ${nf.format(parsed.withPosition)} localisé(s) · ${nf.format(parsed.withValue)} avec valeur · ${link(roles.measures.pageUrl, 'jeu Bison Futé / Cerema')} · ${link(roles.measures.resource.url, 'fichier DATEX II lu')}`;
      recordSource('roads-qtv', { status: sensors.length ? 'branché' : 'vide', url: roles.measures.resource.url, count: sensors.length, detail: `${nf.format(parsed.read)} site(s) lus · ${nf.format(parsed.withPosition)} localisé(s) · ${sensors.length} dans 30 km · jeu « ${roles.measures.datasetTitle} »` });
      if (!sensors.length) blockers.push({ label: 'Capteurs routiers (30 km)', count: 0, detail: `${nf.format(parsed.read)} site(s) lus · ${nf.format(parsed.withPosition)} localisé(s) · 0 dans 30 km autour du point (couverture : réseau routier national non concédé France)`, sourceUrl: roles.measures.resource.url });
    } else {
      blockers.push({ label: 'Capteurs routiers — Bison Futé / Cerema', count: 0, detail: String(qtvR.reason?.message || qtvR.reason).slice(0, 140), sourceUrl: roles.measures?.resource?.url || TRANSPORT_API });
    }
    if (eventsR.status === 'fulfilled') {
      const parsed = parseRoadEventsXml(eventsR.value.text);
      events = parsed.rows.filter(row => row.active && Number.isFinite(row.lat) && Number.isFinite(row.lon))
        .map(row => ({ ...row, distanceKm: distanceKm(ctx.lat, ctx.lon, row.lat, row.lon) }))
        .filter(row => row.distanceKm <= 30)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      eventsDetail = `${nf.format(parsed.read)} situation(s) lue(s) · ${nf.format(parsed.active)} active(s) · ${nf.format(parsed.parsed)} localisée(s) · ${link(roles.events.pageUrl, 'jeu évènements DIR')} · ${link(roles.events.resource.url, 'fichier DATEX II lu')}`;
      recordSource('roads-events', { status: events.length ? 'branché' : 'vide', url: roles.events.resource.url, count: events.length, detail: `${nf.format(parsed.read)} situation(s) lues · ${nf.format(parsed.active)} active(s) · ${events.length} dans 30 km · jeu « ${roles.events.datasetTitle} »` });
      if (!events.length) blockers.push({ label: 'Évènements routiers actifs (30 km)', count: parsed.active, detail: `${nf.format(parsed.read)} situation(s) lue(s) · ${nf.format(parsed.active)} active(s) · ${nf.format(parsed.parsed)} localisée(s) · 0 dans 30 km autour du point`, sourceUrl: roles.events.resource.url });
    } else {
      blockers.push({ label: 'Évènements routiers — Bison Futé / DIR', count: 0, detail: String(eventsR.reason?.message || eventsR.reason).slice(0, 140), sourceUrl: roles.events?.resource?.url || TRANSPORT_API });
    }
    if (!datasets.length) blockers.push({ label: 'Trafic routier — Bison Futé / Cerema', count: 0, detail: '0 jeu de trafic routier temps réel examiné : transport.data.gouv.fr indisponible', sourceUrl: TRANSPORT_API });
    else if (!roles.measures && !roles.events && !roles.reference) blockers.push({ label: 'Trafic routier — Bison Futé / Cerema', count: 0, detail: `0 ressource routière temps réel découverte sur ${nf.format(roadDiscovery.examinedDatasets)} jeux examinés (${roadDiscovery.roadDatasets} jeux routiers)`, sourceUrl: TRANSPORT_API });
    const wazeStats = wazeInfo || { examined: 0, wazeDatasets: 0, wazeRealtime: 0 };
    const wazeUrl = 'https://www.waze.com/wazeforcities/';
    const wazeDetail = `0 donnée Waze ouverte : accès réservé aux partenaires du programme Waze for Cities Data Program (collectivités et exploitants routiers, flux GeoRSS toutes les 2 min via le Partner Hub)${wazeStats.examined ? ` · ${wazeStats.wazeDatasets} jeu(x) Waze sur ${nf.format(wazeStats.examined)} jeux examinés` : ''} · aucune donnée Waze simulée`;
    blockers.push({ label: 'Waze — trafic temps réel', count: 0, detail: wazeDetail, sourceUrl: wazeUrl });
    recordSource('waze', { status: 'bloqué', url: wazeUrl, count: 0, detail: wazeDetail });
    const discoveryLine = roadDiscovery ? `Découverte : ${nf.format(roadDiscovery.examinedDatasets)} jeux examinés · ${roadDiscovery.roadDatasets} jeu(x) routier(s) ouvert(s) · ${roles.measures ? 'QTV : ' + esc(roles.measures.datasetTitle) : 'QTV absent'} · ${roles.events ? 'évènements : ' + esc(roles.events.datasetTitle) : 'évènements absents'} · ${link(TRANSPORT_API, 'catalogue transport.data.gouv.fr')}` : '';
    return { liveHtml: renderRoadLive(ctx, { sensors, events, blockers, qtvDetail, eventsDetail, discoveryLine }), context: { road: { sensors: sensors.length, events: events.length } } };
  }

  /* ---------- fournisseur bus / tram / métro (arrêt GTFS-RT découvert dynamiquement) ---------- */
  function transitModes(hay) {
    const modes = [];
    if (/(^|[^a-z])(metro|subway|underground|metropolitain|u-bahn)([^a-z]|$)/.test(hay)) modes.push('métro');
    if (/(^|[^a-z])(tram|tramway|light rail)([^a-z]|$)/.test(hay)) modes.push('tram');
    if (/(^|[^a-z])(bus|autobus|bus stop|bhns|coach|gare routiere|arret de bus)([^a-z]|$)/.test(hay)) modes.push('bus');
    return modes;
  }
  function transitCodes(ctx) {
    const out = [];
    const seen = new Set();
    const add = (field, value) => {
      const text = String(value ?? '').trim();
      if (!text || text.length > 90 || /^https?:/i.test(text)) return;
      const key = text.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ field: field || 'stop_id', value: text });
    };
    for (const [field, value] of Object.entries(ctx.attrs || {})) {
      if (value == null || typeof value === 'object' || typeof value === 'boolean') continue;
      const key = norm(field);
      if (!/(stop|arret|quai|platform|identifiant|code|^id$|^ref$)/.test(key)) continue;
      if (/(insee|postal|siren|siret|wikidata|osm|lat|lon|geom|surface|population|date|name|nom|label|commune|city|reseau|network|mode|ligne|line|couleur|color|url|type|source)/.test(key)) continue;
      add(field, value);
    }
    for (const c of ctx.stopCodes || []) add(c.field || 'stop_id', c.value);
    return out;
  }
  function transitEvidence(ctx, wd, wiki) {
    const attrs = ctx.attrs || {};
    const attrText = Object.values(attrs).filter(v => v != null && typeof v !== 'object').map(String).join(' ');
    const hay = norm(`${ctx.name} ${ctx.layerText} ${attrText} ${entityDescription(wd?.entity)} ${wiki?.description || ''} ${wiki?.extract || ''}`);
    const modes = transitModes(hay);
    const codes = transitCodes(ctx);
    const explicitStop = /(^|[^a-z])(arret|arrets|stop|quai|platform|gare routiere)([^a-z]|$)/.test(hay)
      || /(station de (bus|tram|metro)|bus stop|tram stop|metro station|subway station)/.test(hay);
    const layerTransit = /(arret|arrets|transport|mobilite|bus|tram|metro|gtfs|setram|tisseo|bibus|ratp|idfm)/.test(norm(ctx.layerText));
    const head = norm(`${ctx.name} ${entityDescription(wd?.entity)}`);
    const conflict = /(gare|railway station|train station|gare ferroviaire)/.test(head)
      && !/(gare routiere|station de (bus|tram|metro)|(^|[^a-z])(bus|tram|metro)([^a-z]|$))/.test(norm(`${ctx.name} ${ctx.layerText}`));
    const active = !conflict && (modes.length > 0 || (explicitStop && (layerTransit || codes.length > 0)));
    return { active, modes, codes, hay, explicitStop, layerTransit, conflict };
  }
  function transitStopMatches(stopId, codes) {
    const raw = String(stopId || '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    for (const entry of codes || []) {
      const value = String(entry?.value ?? entry ?? '').trim();
      if (!value) continue;
      const needle = value.toLowerCase();
      if (lower === needle) return entry;
      if (lower.split(/[:/]/).filter(Boolean).includes(needle)) return entry;
      if (lower.endsWith(':' + needle) || lower.endsWith('-' + needle) || lower.endsWith('/' + needle) || lower.endsWith('_' + needle)) return entry;
    }
    return null;
  }
  function matchTransitFeed(feed, codes) {
    const items = [];
    const lines = new Set();
    let matchedStops = 0;
    for (const update of feed.tripUpdates || []) {
      for (const stop of update.stopTimeUpdates || []) {
        const id = String(stop.stopId || '');
        const codeMatch = transitStopMatches(id, codes);
        if (!codeMatch) continue;
        matchedStops += 1;
        const routeId = update.trip?.routeId || '';
        if (routeId) lines.add(String(routeId));
        const rel = relationText(update.trip?.scheduleRelationship, stop.scheduleRelationship);
        let count = 0;
        for (const [kind, event] of [['arrivée', stop.arrival], ['départ', stop.departure]]) {
          if (!event) continue;
          count += 1;
          const delay = event.delay != null ? event.delay : update.delay;
          items.push({
            kind,
            time: event.time != null ? event.time : null,
            delay: delay != null ? delay : null,
            delayText: rel || tripDelayText(delay),
            cancelled: rel === 'annulé' || rel === 'arrêt sauté',
            tripId: update.trip?.tripId || '',
            routeId,
            directionId: update.trip?.directionId ?? null,
            stopId: id,
            stopSequence: stop.stopSequence ?? null,
            relation: rel || '',
            matchedField: codeMatch.field || '',
            matchedCode: codeMatch.value || '',
          });
        }
        if (!count && rel) {
          items.push({ kind: 'passage', time: null, delay: null, delayText: rel, cancelled: true, tripId: update.trip?.tripId || '', routeId, directionId: update.trip?.directionId ?? null, stopId: id, stopSequence: stop.stopSequence ?? null, relation: rel, matchedField: codeMatch.field || '', matchedCode: codeMatch.value || '' });
        }
      }
    }
    items.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    return { items, matchedStops, lines: [...lines] };
  }
  function renderTransitLive(ctx, data) {
    const items = data.items || [];
    const alerts = data.alerts || [];
    const vehicles = data.vehicles || [];
    const modes = data.modes || [];
    const codes = data.codes || [];
    const rows = items.map(item => {
      const lineName = `Ligne ${item.routeId || 'inconnue'} — ${ctx.name}`;
      const attr = attrsData({ routeId: item.routeId, tripId: item.tripId, stopId: item.stopId, directionId: item.directionId, source: 'GTFS-RT arrêt' });
      return `<li>
        <div class="pl-match-head"><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(lineName)}" data-ps-lat="${ctx.lat}" data-ps-lon="${ctx.lon}" data-ps-source="GTFS-RT — arrêt"${attr}>Ligne ${esc(item.routeId || '—')}</button><b>${esc(item.kind)} ${esc(clock(item.time))}</b>${pill(item.cancelled ? 'unavailable' : 'ok')}<span class="pl-date">${esc(item.delayText)}</span></div>
        <div class="pl-detail">Course ${esc(item.tripId || '—')}${item.directionId != null ? ' · direction ' + esc(item.directionId) : ''} · arrêt ${esc(item.stopId)}${item.stopSequence != null ? ' · rang ' + esc(item.stopSequence) : ''}</div>
      </li>`;
    }).join('');
    const alertRows = alerts.map(alert => `<li><b>${esc(alert.header || 'Perturbation signalée')}</b>${alert.description ? ' — ' + esc(alert.description) : ''}${alert.url ? ' ' + link(alert.url, 'alerte') : ''}${alert.routeIds?.length ? ' <span class="pl-date">lignes ' + esc(alert.routeIds.join(', ')) + '</span>' : ''}</li>`).join('');
    const vehicleRows = vehicles.map(vehicle => {
      const name = `Véhicule ${vehicle.label || vehicle.id || vehicle.tripId || 'transport'} (${vehicle.routeId || 'ligne inconnue'})`;
      const attr = attrsData({ vehicleId: vehicle.id, label: vehicle.label, routeId: vehicle.routeId, tripId: vehicle.tripId, bearing: vehicle.bearing, speed: vehicle.speed, timestamp: vehicle.timestamp, source: 'GTFS-RT positions' });
      return `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(name)}" data-ps-lat="${vehicle.lat}" data-ps-lon="${vehicle.lon}" data-ps-source="GTFS-RT — positions"${attr}>${esc(name)}</button> <span class="pl-date">${vehicle.distanceKm.toFixed(1)} km</span><div class="pl-detail">position ${vehicle.lat.toFixed(4)}, ${vehicle.lon.toFixed(4)}${vehicle.bearing != null ? ' · cap ' + esc(Math.round(vehicle.bearing)) + '°' : ''}${vehicle.timestamp ? ' · ' + esc(time(vehicle.timestamp)) : ''}</div></li>`;
    }).join('');
    const selection = data.selection;
    return `<section class="pl-section" data-ps-transit data-ps-transit-status="${esc(data.status || '')}">
      <h4>Arrêt bus, tram, métro — passages en direct</h4>
      <p class="pl-muted">${esc(ctx.name)} · ${modes.length ? 'mode ' + esc(modes.join(', ')) : 'mode non précisé'} · ${esc(codes.map(c => `${c.field}=${c.value}`).join(', ') || 'code d’arrêt absent')} · ${esc(data.summary || '')}</p>
      ${selection ? `<div class="pl-schema">Jeu découvert : ${link(selection.dataset?.pageUrl || selection.pageUrl, selection.dataset?.title || selection.title || 'transport.data.gouv.fr')} · ${esc(String((selection.resources || data.resources || []).length))} ressource(s) GTFS-RT (${esc((selection.resources || data.resources || []).map(r => r.kind).join(', '))})${(selection.resources || data.resources || [])[0]?.url ? ' · ' + link((selection.resources || data.resources || [])[0].url, 'flux lu') : ''}</div>` : ''}
      ${data.discoveryLine ? `<div class="pl-schema">${data.discoveryLine}</div>` : ''}
      ${rows ? `<section data-ps-transit-passages><h4>Passages (${items.length})</h4><ul class="pl-live-items pl-station-items">${rows}</ul></section>` : '<p class="pl-empty">0 passage correspondant dans les flux GTFS-RT lus.</p>'}
      <section data-ps-transit-alerts><h4>Perturbations signalées (${alerts.length})</h4>${alertRows ? `<ul class="pl-live-items">${alertRows}</ul>` : '<p class="pl-muted">0 perturbation publiée pour cet arrêt ou ses lignes dans les flux lus.</p>'}</section>
      ${vehicleRows ? `<section data-ps-transit-vehicles><h4>Véhicules proches (${vehicles.length})</h4><ul class="pl-live-items">${vehicleRows}</ul></section>` : ''}
      ${(data.blockers || []).map(blockerHtml).join('')}
    </section>`;
  }
  async function loadTransitLive({ ctx, wd, wiki, evidence: stationEv }) {
    const evidence = transitEvidence(ctx, wd, wiki);
    const codes = evidence.codes;
    const blockers = [];
    let datasets = [];
    try { datasets = await transportDatasets(); }
    catch (error) {
      const reason = String(error?.message || error).slice(0, 140);
      blockers.push({ label: 'Découverte GTFS-RT transport urbain', count: 0, detail: `transport.data.gouv.fr illisible : ${reason}`, sourceUrl: TRANSPORT_API });
    }
    const { operators, places, terms } = await operatorTerms(ctx, wd);
    const locality = Object.entries(ctx.attrs || {}).filter(([key, value]) => value != null && typeof value !== 'object'
      && !/(stop|arret|code|id|ref|lat|lon|geom|insee|postal|wikidata|osm)/.test(norm(key))).map(([, value]) => String(value));
    const searchTerms = [...terms, ...locality, wiki?.description || '', ...(evidence.modes || [])];
    const discovered = discoverGtfsFeeds(datasets, searchTerms, { profile: 'transit', operators: operators.map(o => o.label), places });
    const discoveryLine = discovered.examinedDatasets
      ? `Découverte : ${nf.format(discovered.examinedDatasets)} jeux examinés · ${nf.format(discovered.rtDatasets)} ressource(s) GTFS-RT · ${discovered.matchingDatasets} jeu(x) candidat(s) pour « ${esc(searchTerms.filter(Boolean).slice(0, 6).join(' '))} » · ${link(TRANSPORT_API, 'catalogue transport.data.gouv.fr')}`
      : '';
    if (!codes.length) {
      blockers.push({ label: 'Code d’arrêt', count: 0, detail: `0 identifiant d’arrêt dans les attributs (stop_id, code_arret, quai…) ; ${discovered.examinedDatasets} jeu(x) examinés, ${discovered.matchingDatasets} candidat(s) ; aucun passage inventé`, sourceUrl: discovered.selected?.dataset?.pageUrl || TRANSPORT_API });
      return { liveHtml: renderTransitLive(ctx, { modes: evidence.modes, codes, items: [], alerts: [], vehicles: [], selection: discovered.selected, discoveryLine, blockers, status: 'blocked', summary: '0 passage — code d’arrêt absent' }), context: { transit: { modes: evidence.modes, codes: [], status: 'blocked' } } };
    }
    const attempts = [];
    let chosen = null, chosenKind = null, liveItems = [], alerts = [], vehicles = [], stats = null;
    for (const entry of (discovered.ranked || []).slice(0, 5)) {
      const hay = norm(`${entry.dataset.title} ${entry.dataset.publisher} ${entry.resources.map(r => `${r.title} ${r.url}`).join(' ')}`);
      const railOnly = /(^|[^a-z])(sncf|tgv|ter|intercites|train|ferroviaire)([^a-z]|$)/.test(hay) && !/(^|[^a-z])(urbain|bus|tram|metro|arrets|mobilite|setram|tisseo|bibus)([^a-z]|$)/.test(hay);
      if (railOnly) { attempts.push({ title: entry.dataset.title, matched: 0, skipped: 'transport ferroviaire national' }); continue; }
      const byKind = { tripUpdates: [], positions: [], alerts: [] };
      for (const resource of entry.resources) (byKind[resource.kind] || byKind.tripUpdates).push(resource);
      if (!byKind.tripUpdates.length) { attempts.push({ title: entry.dataset.title, matched: 0, skipped: '0 ressource TripUpdate' }); continue; }
      let entryItems = [], entryStops = 0, entryStopUpdates = 0, entryTrips = 0, entryLines = [], entryError = null, feeds = 0;
      for (const resource of byKind.tripUpdates.slice(0, 3)) {
        try {
          const bytes = await fetchBuffer(resource.url);
          const feed = decodeGtfsRt(bytes);
          const matched = matchTransitFeed(feed, codes);
          const stopUpdates = (feed.tripUpdates || []).reduce((sum, u) => sum + (u.stopTimeUpdates?.length || 0), 0);
          entryStopUpdates += stopUpdates; entryTrips += (feed.tripUpdates || []).length; entryStops += matched.matchedStops; feeds += 1;
          entryItems.push(...matched.items);
          for (const line of matched.lines) if (!entryLines.includes(line)) entryLines.push(line);
          recordSource('gtfsrt-transit', { status: matched.stopsMatched || matched.matchedStops ? 'branché' : 'vide', url: resource.url, count: matched.matchedStops, detail: `${entry.dataset.title} · ${resource.title || 'GTFS-RT'} · ${(feed.tripUpdates || []).length} courses · ${matched.matchedStops} arrêt(s) correspondant(s)` });
        } catch (error) { entryError = String(error?.message || error).slice(0, 120); }
      }
      attempts.push({ title: entry.dataset.title, matched: entryStops, stopUpdates: entryStopUpdates, trips: entryTrips, error: entryError });
      if (entryItems.length) {
        chosen = entry; chosenKind = byKind; liveItems = entryItems; stats = { stopUpdates: entryStopUpdates, trips: entryTrips, feeds, lines: entryLines, matchedStops: entryStops, resources: entry.resources };
        break;
      }
    }
    if (!chosen) {
      const read = attempts.reduce((sum, a) => sum + (a.stopUpdates || 0), 0), trips = attempts.reduce((sum, a) => sum + (a.trips || 0), 0);
      blockers.push({ label: 'Passages de l’arrêt', count: 0, detail: `0 arrêt correspondant à ${codes.map(c => `${c.field}=${c.value}`).join(', ')} sur ${nf.format(read)} arrêt(s) et ${nf.format(trips)} course(s) lus dans ${attempts.length} jeu(x) candidat(s) examiné(s)${attempts[0]?.error ? ' · dernière erreur : ' + attempts[0].error : ''}`, sourceUrl: discovered.selected?.dataset?.pageUrl || TRANSPORT_API });
      return { liveHtml: renderTransitLive(ctx, { modes: evidence.modes, codes, items: [], alerts: [], vehicles: [], selection: discovered.selected, discoveryLine, blockers, status: 'empty', summary: `0 passage — ${read ? nf.format(read) + ' arrêt(s) lus sans correspondance' : 'aucun flux candidat lisible'}` }), context: { transit: { modes: evidence.modes, codes, status: 'empty' } } };
    }
    const lines = new Set((stats?.lines || []).map(String));
    const now = Math.floor(Date.now() / 1000);
    for (const resource of (chosenKind?.alerts || []).slice(0, 2)) {
      try {
        const feed = decodeGtfsRt(await fetchBuffer(resource.url));
        for (const alert of feed.alerts || []) {
          const periodOk = !(alert.activePeriods || []).length || alert.activePeriods.some(p => (!p.start || p.start <= now) && (!p.end || p.end >= now));
          if (!periodOk) continue;
          const stopHit = (alert.stopIds || []).some(id => transitStopMatches(id, codes));
          const routeHit = (alert.routeIds || []).some(id => lines.has(String(id)));
          const broad = !(alert.stopIds || []).length && !(alert.routeIds || []).length;
          if (stopHit || routeHit || broad) alerts.push({ header: alert.header || alert.description || 'Perturbation signalée', description: alert.description || '', url: alert.url || '', routeIds: alert.routeIds || [], stopIds: alert.stopIds || [], effect: alert.effect ?? null, cause: alert.cause ?? null, readAt: feed.header.timestamp || null });
        }
        recordSource('gtfsrt-transit', { status: 'branché', url: resource.url, count: (feed.alerts || []).length, detail: `${chosen.dataset.title} · ${(feed.alerts || []).length} alerte(s) · ${alerts.length} retenue(s) pour l’arrêt` });
      } catch (error) { blockers.push({ label: resource.title || 'alertes', count: 1, detail: `flux illisible : ${String(error?.message || error).slice(0, 120)}`, sourceUrl: resource.url }); }
    }
    if (Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)) {
      for (const resource of (chosenKind?.positions || []).slice(0, 2)) {
        try {
          const feed = decodeGtfsRt(await fetchBuffer(resource.url));
          for (const vehicle of feed.vehicles || []) {
            if (!vehicle.position) continue;
            const d = distanceKm(ctx.lat, ctx.lon, vehicle.position.lat, vehicle.position.lon);
            if (d > 5) continue;
            vehicles.push({ id: vehicle.id || '', label: vehicle.label || '', tripId: vehicle.trip?.tripId || '', routeId: vehicle.trip?.routeId || '', lat: vehicle.position.lat, lon: vehicle.position.lon, bearing: vehicle.position.bearing ?? null, speed: vehicle.position.speed ?? null, timestamp: vehicle.timestamp || null, distanceKm: d });
          }
          recordSource('gtfsrt-transit', { status: 'branché', url: resource.url, count: (feed.vehicles || []).length, detail: `${chosen.dataset.title} · ${(feed.vehicles || []).length} position(s) lue(s) · ${vehicles.length} dans 5 km` });
        } catch (error) { blockers.push({ label: resource.title || 'positions', count: 1, detail: `flux illisible : ${String(error?.message || error).slice(0, 120)}`, sourceUrl: resource.url }); }
      }
      vehicles.sort((a, b) => a.distanceKm - b.distanceKm);
      if (vehicles.length) {
        try { root.ATLAS_LIVE?.setExternal?.('place-sheet-transit', vehicles.map(v => ({ lat: v.lat, lon: v.lon, label: `Véhicule ${v.label || v.id || ''} ${v.routeId || ''}`.trim() })), { color: 'rgba(129,230,191,.95)', label: 'Véhicules transport en direct (GTFS-RT)' }); } catch { /* dessin opportuniste */ }
      }
    }
    if (!liveItems.length && !blockers.length) blockers.push({ label: 'Passages de l’arrêt', count: 0, detail: '0 passage temps réel publié pour cet arrêt dans le flux lu', sourceUrl: chosen.dataset.pageUrl });
    const summary = `${nf.format(liveItems.length)} passage(s) pour ${codes.map(c => `${c.field}=${c.value}`).join(', ')} sur ${nf.format(stats.stopUpdates)} arrêt(s) et ${nf.format(stats.trips)} course(s) lues dans ${stats.feeds} flux GTFS-RT de « ${chosen.dataset.title} » · ${stats.matchedStops} arrêt(s) correspondant(s) · ${stats.lines.length} ligne(s)`;
    return {
      liveHtml: renderTransitLive(ctx, { modes: evidence.modes, codes, items: liveItems, alerts, vehicles, selection: chosen, resources: stats.resources, discoveryLine, blockers, status: 'ok', summary }),
      context: { transit: { modes: evidence.modes, codes, status: 'ok', selection: chosen.dataset, lines: stats.lines, items: liveItems.length, alerts: alerts.length, vehicles: vehicles.length } },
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
  function renderStationLive(station, ctx = {}) {
    if (!station) return '';
    const items = station.items || [];
    const rows = items.map(item => `<li>
      <div class="pl-match-head"><b>${esc(item.kind)} ${esc(clock(item.time))}</b>${pill(item.cancelled ? 'unavailable' : 'ok')}<span class="pl-date">${esc(item.delayText)}</span></div>
      <div class="pl-detail">Course ${esc(item.tripId || '—')}${item.routeId ? ' · ligne ' + esc(item.routeId) : ''} · arrêt ${esc(item.stopId)}${item.stopSequence != null ? ' · rang ' + esc(item.stopSequence) : ''}</div>
    </li>`).join('');
    const alerts = (station.alerts || []).map(alert => `<li><b>${esc(alert.header)}</b>${alert.description ? ' — ' + esc(alert.description) : ''}${alert.url ? ' ' + link(alert.url, 'alerte') : ''}</li>`).join('');
    const trains = station.trains || null;
    const trainRows = trains?.list?.length ? trains.list.map(train => `<li><b>${esc(train.label)}</b>${train.delayText ? ' <span class="pl-date">' + esc(train.delayText) + '</span>' : ''}<div class="pl-detail">${esc(train.atStop ? 'à quai' : 'en circulation')}${train.from ? ' · ' + esc(train.from) : ''}${train.to && train.to !== train.from ? ' → ' + esc(train.to) : ''}</div></li>`).join('') : '';
    const trainsHtml = trains ? `<section data-ps-station-trains><h4>Trains en circulation (${nf.format(trains.drawn)} dessiné${trains.drawn > 1 ? 's' : ''})</h4><p class="pl-detail">${nf.format(trains.count)} train(s) en circulation${trains.source ? ' · ' + esc(trains.source) : ''}${trains.stops ? ' · ' + nf.format(trains.stops) + ' arrêt(s) localisé(s)' : ''}${trains.near ? ' · ' + nf.format(trains.near) + ' dans 80 km' : ''}${trains.error ? ' · ' + esc(trains.error) : ''}</p>${trainRows ? `<ul class="pl-live-items">${trainRows}</ul>` : ''}</section>` : '';
    return `<section class="pl-section" data-ps-station data-ps-station-status="${esc(station.status || '')}">
      <h4>Gare — départs, arrivées et trains en direct</h4>
      <p class="pl-muted">${esc(station.summary || '')}</p>
      ${station.selection ? `<div class="pl-schema">Jeu découvert : ${link(station.selection.dataset.pageUrl, station.selection.dataset.title)} · ${station.selection.resources.length} ressource(s) GTFS-RT (${station.selection.resources.map(r => r.kind).join(', ')})${station.selection.resources[0]?.url ? ' · ' + link(station.selection.resources[0].url, 'flux lu') : ''}</div>` : ''}
      ${rows ? `<ul class="pl-live-items pl-station-items">${rows}</ul>` : '<p class="pl-empty">0 départ ou arrivée correspondant dans les flux GTFS-RT lus.</p>'}
      ${trainsHtml}
      ${renderAircraftSection({ name: ctx.name || 'Gare' }, station.aircraft, station.drawnAircraft ?? 0)}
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
    if (qid) for (const pid of ['P238', 'P239', 'P240', 'P31', 'P137', 'P17', 'P131', 'P81', 'P466', 'P115']) {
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
    if (extra?.airport) {
      if (extra.airport.icao) push('Code OACI (source aéroport)', extra.airport.icao);
      if (extra.airport.iata) push('Code IATA (source aéroport)', extra.airport.iata);
    }
    if (extra?.transit) {
      if (extra.transit.modes?.length) push('Mode de transport', extra.transit.modes.join(', '));
      for (const c of extra.transit.codes || []) push(`Code arrêt (${c.field})`, c.value);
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
      const items = news.articles.slice(0, 10).map(article => {
        const proofText = (article.proofs || []).map(proof => proof.label || proof.value).filter(Boolean).join(' + ');
        const sourceText = article.domain ? esc(article.domain) : (article.source ? esc(article.source) : '');
        return `<li data-ps-news-item><b>${esc(article.title)}</b><div class="pl-detail">${article.publishedAt ? esc(time(article.publishedAt)) + ' · ' : ''}${link(article.url, 'article')}${sourceText ? ' · source ' + sourceText : ''}</div><div class="pl-detail" data-ps-news-proof>Preuve : ${esc(proofText || 'nom exact du lieu')}</div></li>`;
      }).join('');
      const counts = `${news.articles.length} pertinent(s) sur ${news.rawCount ?? news.articles.length} lu(s)${news.rejectedCount ? ` · ${news.rejectedCount} rejeté(s)` : ''}`;
      return `<ul class="pl-live-items">${items}</ul><div class="pl-schema">${esc(news.sourceLabel)} · ${counts}${news.query ? ' · requête « ' + esc(news.query) + ' »' : ''} · ${link(news.sourceUrl, 'appel relais')}${news.upstreamUrl ? ' · ' + link(news.upstreamUrl, 'flux RSS') : ''}${news.articles.length > 10 ? ` · ${news.articles.length - 10} autre(s) article(s) pertinents lus` : ''}</div>`;
    }
    if (news?.status === 'unavailable') return blockerHtml({ label: 'Actualités', count: 0, detail: news.reason || 'relais indisponible', sourceUrl: news.sourceUrl });
    const at = time(news?.readAt || nowIso());
    const read = `${nf.format(news?.rawCount || 0)} article(s) lu(s), ${nf.format(news?.rejectedCount || 0)} rejeté(s)`;
    return `<p class="pl-empty" data-ps-news-empty><b>Actualités</b> · aucun article pertinent trouvé pour ce lieu (recherche du ${esc(at)}) · ${esc(read)}${news?.query ? ' · requête « ' + esc(news.query) + ' »' : ''}${news?.reason ? ' — ' + esc(news.reason) : ''}${news?.sourceUrl ? ' · ' + link(news.sourceUrl, 'appel relais') : ''}</p>`;
  }
  function nearbyButtonHtml(item) {
    const dist = item.distanceM != null ? (item.distanceM >= 1000 ? (item.distanceM / 1000).toFixed(1) + ' km' : Math.round(item.distanceM) + ' m') : '';
    const layerAttrs = item.layerId ? ` data-ps-layer="${esc(item.layerId)}" data-ps-layer-name="${esc(item.layerName || '')}"` : '';
    const attrs = item.attributes ? attrsData(item.attributes) : '';
    const detail = item.description || (item.layerId ? item.layerName : '');
    return `<button type="button" class="pl-related-link" data-ps-open data-ps-qid="${esc(item.qid || '')}" data-ps-name="${esc(item.label)}" data-ps-lat="${item.lat}" data-ps-lon="${item.lon}" data-ps-source="${esc(item.source || 'Wikidata')}"${layerAttrs}${attrs}>${esc(item.label)}${detail ? ' <small>' + esc(detail) + '</small>' : ''}</button> <span class="pl-date">${dist}</span>`;
  }
  async function renderAround(ctx, wd, wiki, nearby, loaded, linkMap, labels, airports) {
    const parts = [];
    const related = wd?.id
      ? relatedEntityLinks(wd, linkMap, labels)
      : '';
    if (related) parts.push(`<section class="pl-section"><h4>Entités liées (graphe du point)</h4>${related}</section>`);
    const nearbyRows = (nearby || []).map(item => `<li>${nearbyButtonHtml(item)}</li>`).join('');
    const ap = airports || { items: [], read: 0, error: null, url: '' };
    const airportLine = ap.error
      ? `Aéroports proches : 0 listé — stationinfo en échec (${esc(ap.error)}) · ${link(ap.url || 'https://aviationweather.gov/api/data/stationinfo', 'stationinfo NOAA/NWS')}`
      : `Aéroports proches : ${ap.items?.length || 0} station(s) dans ${ap.radiusKm || 25} km sur ${nf.format(ap.read || 0)} lue(s) par stationinfo · ${link(ap.url || 'https://aviationweather.gov/api/data/stationinfo', 'Aviation Weather Center NOAA/NWS')}`;
    parts.push(`<section class="pl-section" data-ps-related><h4>Autour — lieux proches cliquables</h4>${nearbyRows ? `<ul class="pl-live-items">${nearbyRows}</ul>` : '<p class="pl-muted">Aucun lieu proche trouvé dans un rayon de 3 km (Wikidata), 1,5 km (couches déclarées) ou 25 km (aéroports).</p>'}<div class="pl-schema">${nearby?.length || 0} lieu(x) proche(s) cliquable(s) · Wikidata 3 km + couches déclarées 1,5 km · ${link('https://www.wikidata.org/w/api.php?action=query&list=geosearch', 'Wikidata geosearch')}</div><div class="pl-schema">${airportLine}</div></section>`);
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
  function renderLinks(ctx, wd, wiki, station, extraLinks, nearby) {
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
    const ticketNote = station?.ticketKind === 'sncf-connect'
      ? 'Page de vente SNCF Connect de cette gare précise (recherche de billets pour la gare). ATLAS ne vend aucun billet et ne traite aucun paiement.'
      : 'Lien sortant vers la page officielle de cette gare ou de son opérateur. ATLAS ne vend aucun billet et ne traite aucun paiement.';
    const ticket = !station ? '' : station.ticketUrl
      ? `<div class="pl-ticket"><a class="pl-ticket-link" href="${esc(station.ticketUrl)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(station.ticketLabel || 'Billetterie — page officielle de l’opérateur')} ↗</a><p class="pl-muted">${esc(ticketNote)}</p></div>`
      : `<p class="pl-empty"><b>Billetterie</b> · 0 lien de vente trouvé dans Wikidata pour cette gare${station?.ticketBlocker ? ' — ' + esc(station.ticketBlocker) : ''}.</p>`;
    const nearbyItems = (nearby || []).slice(0, 12);
    const nearbySection = `<section class="pl-section" data-ps-links-nearby><h4>Lieux proches cliquables (${nearbyItems.length})</h4>${nearbyItems.length ? `<ul class="pl-live-items">${nearbyItems.map(item => `<li>${nearbyButtonHtml(item)}</li>`).join('')}</ul>` : '<p class="pl-muted">Aucun lieu proche cliquable dans 3 km (Wikidata) ou 1,5 km (couches déclarées).</p>'}<div class="pl-schema">Chaque bouton ouvre la fiche du lieu cliqué (Wikidata, couches déclarées ou aéroports).</div></section>`;
    return `<ul class="pl-links">${links.join('')}</ul>${nearbySection}${ticket}${extraLinks || ''}`;
  }

  /* ---------- fournisseur taxis et VTC (sources ouvertes découvertes) ---------- */
  async function fetchTaxisLive(lat, lon, radiusKm = 30) {
    const url = `${TAXIS_ROUTE}?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radiusKm=${radiusKm}`;
    const data = await fetchJson(url, { timeoutMs: 12000, sourceId: 'taxis-live' });
    if (!data?.ok || !data.taxis || !data.vtc) throw new Error('réponse taxis illisible');
    return { ...data, url };
  }
  function renderTaxisLive(ctx, data) {
    const radiusKm = data.radiusKm || 30;
    const taxis = data.taxis || { points: [], sources: [], total: 0 };
    const vtc = data.vtc || { points: [], sources: [], total: 0, examinedDatasets: 71 };
    const taxiPoints = taxis.points || [];
    const vtcPoints = vtc.points || [];
    const errors = data.errors || [];
    const blockers = data.blockers || [];
    const taxiSourceList = (taxis.sources || []).slice().sort((a, b) => (b.inZone || 0) - (a.inZone || 0) || String(a.name).localeCompare(String(b.name)));
    const sourceRows = taxiSourceList.map(source => {
      const refs = [
        source.pageUrl ? link(source.pageUrl, 'jeu') : '',
        source.resourceUrl ? link(source.resourceUrl, 'ressource lue') : '',
        source.licenseUrl ? link(source.licenseUrl, 'licence') : (source.license ? esc(source.license) : ''),
      ].filter(Boolean).join(' · ');
      const evidence = (source.evidence || []).slice(0, 2).map(item => `${esc(item.field)} : ${esc(item.value)}`).join(' · ');
      const derived = source.derivedCount ? ` · ${nf.format(source.derivedCount)} point(s) dérivé(s) — ${esc(source.derivedMethod || 'géométrie publiée')}` : '';
      return `<li><b>${esc(source.name)}</b> <span class="pl-date">${nf.format(source.inZone ?? 0)}/${nf.format(source.pointsCount ?? 0)} dans ${radiusKm} km</span><div class="pl-detail">${esc(source.organization || source.portal?.label || '')} · ${nf.format(source.pointsCount || 0)} point(s) au catalogue${source.derivedCount ? ` · ${nf.format(source.derivedCount)} dérivé(s)` : ''}${source.capacityCount ? ` · capacité publiée ${nf.format(source.capacityCount)}` : ''}${derived}${evidence ? ` · classement : ${evidence}` : ''}${refs ? ` · ${refs}` : ''}</div></li>`;
    }).join('');
    const taxiList = taxiPoints.slice(0, 20).map(point => {
      const title = `Station de taxi — ${point.name || point.id}`;
      const attr = attrsData({ taxiStationId: point.id, sourceId: point.sourceId, source: point.sourceName, capacity: point.capacity, derived: point.derived, derivedMethod: point.derivedMethod, portal: point.portal });
      const detail = [
        point.distanceKm != null ? `${Number(point.distanceKm).toFixed(2)} km` : '',
        point.address || '',
        point.capacity != null ? `${point.capacity} place(s)` : '',
        `source ${point.sourceName || point.sourceId || ''}`,
        point.derived ? `point dérivé (${point.derivedMethod || 'géométrie publiée'})` : '',
      ].filter(Boolean).join(' · ');
      return `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(title)}" data-ps-lat="${esc(point.lat)}" data-ps-lon="${esc(point.lon)}" data-ps-source="Sources ouvertes — taxis"${attr}>${esc(point.name || point.id)}</button> <span class="pl-date">${point.distanceKm != null ? esc(Number(point.distanceKm).toFixed(2) + ' km') : ''}</span><div class="pl-detail">${esc(detail)}</div></li>`;
    }).join('');
    const truncated = taxiPoints.length > 20 ? `<p class="pl-muted">${nf.format(taxiPoints.length - 20)} autre(s) station(s) dans ${radiusKm} km, toutes posées sur la carte par la couche Taxis.</p>` : '';
    const vtcSourceRows = (vtc.sources || []).map(source => `<li><b>${esc(source.name)}</b> <span class="pl-date">${nf.format(source.inZone ?? 0)}/${nf.format(source.pointsCount ?? 0)}</span></li>`).join('');
    const vtcList = vtcPoints.slice(0, 20).map(point => {
      const title = `VTC — ${point.name || point.id}`;
      const attr = attrsData({ vtcId: point.id, source: point.sourceName, derived: point.derived, derivedMethod: point.derivedMethod });
      const detail = [point.distanceKm != null ? `${Number(point.distanceKm).toFixed(2)} km` : '', point.address || '', `source ${point.sourceName || point.sourceId || ''}`, point.derived ? `point dérivé (${point.derivedMethod || 'géométrie publiée'})` : ''].filter(Boolean).join(' · ');
      return `<li><button type="button" class="pl-related-link" data-ps-open data-ps-name="${esc(title)}" data-ps-lat="${esc(point.lat)}" data-ps-lon="${esc(point.lon)}" data-ps-source="Sources ouvertes — VTC"${attr}>${esc(point.name || point.id)}</button> <span class="pl-date">${point.distanceKm != null ? esc(Number(point.distanceKm).toFixed(2) + ' km') : ''}</span><div class="pl-detail">${esc(detail)}</div></li>`;
    }).join('');
    const taxiBlockers = blockers.filter(blocker => blocker.kind === 'taxis' || blocker.kind === 'errors').map(blockerHtml).join('');
    const vtcBlockers = blockers.filter(blocker => blocker.kind === 'vtc').map(blockerHtml).join('');
    const vtcTotal = vtc.total ?? vtcPoints.length;
    const vtcExamined = vtc.examinedDatasets ?? 71;
    const vtcBlock = vtcBlockers || (vtcTotal ? `<ul class="pl-live-items">${vtcList}</ul>` : blockerHtml({ label: 'VTC — sources ouvertes', count: 0, detail: `0 source ouverte, 0 point, ${nf.format(vtcExamined)} jeux examinés`, sourceUrl: TAXIS_ROUTE }));
    const derivedNote = (data.totals?.derived || 0) ? ` · ${nf.format(data.totals.derived)} point(s) dérivé(s) dans la zone (méthode indiquée par source)` : '';
    const errorLine = errors.length ? `<p class="pl-detail">${nf.format(errors.length)} source(s) en erreur : ${errors.map(error => `${esc(error.name)} (${esc(error.reason)})`).join(' ; ')}</p>` : '';
    return `<section class="pl-section" data-ps-taxis data-ps-taxis-status="${taxiPoints.length ? 'ok' : 'empty'}">
      <h4>Taxis — stations ouvertes (${radiusKm} km)</h4>
      <p class="pl-muted">${esc(ctx.name)} · ${nf.format(taxis.total ?? taxiPoints.length)} station(s) dans ${radiusKm} km · ${nf.format(taxiSourceList.length)} source(s) ouverte(s) · ${nf.format(data.totals?.taxis?.catalogPoints ?? taxis.catalogPoints ?? 0)} point(s) au catalogue${derivedNote}</p>
      ${taxiList ? `<ul class="pl-live-items">${taxiList}</ul>${truncated}` : ''}
      ${taxiBlockers}
      ${sourceRows ? `<section data-ps-taxi-sources><h4>Détail des sources (${nf.format(taxiSourceList.length)})</h4><ul class="pl-live-items">${sourceRows}</ul></section>` : ''}
      ${errorLine}
    </section>
    <section class="pl-section" data-ps-vtc data-ps-vtc-status="${vtcTotal ? 'ok' : 'empty'}">
      <h4>VTC — sources ouvertes (${radiusKm} km)</h4>
      <p class="pl-muted">${esc(ctx.name)} · ${nf.format(vtcTotal)} point(s) VTC dans ${radiusKm} km · ${nf.format((vtc.sources || []).length)} source(s) ouverte(s) · ${nf.format(vtcExamined)} jeux examinés</p>
      ${vtcSourceRows ? `<ul class="pl-live-items">${vtcSourceRows}</ul>` : ''}
      ${vtcBlock}
      <p class="pl-detail">Aucun véhicule simulé : seules les positions publiées par une source ouverte sont dessinées.</p>
    </section>`;
  }
  async function loadTaxisLive({ ctx }) {
    const radiusKm = 30;
    if (!Number.isFinite(ctx.lat) || !Number.isFinite(ctx.lon)) {
      const detail = `0 station dans ${radiusKm} km : position du lieu absente`;
      recordSource('taxis-live', { status: 'vide', url: TAXIS_ROUTE, count: 0, detail });
      return {
        liveHtml: `<section class="pl-section" data-ps-taxis data-ps-taxis-status="empty"><h4>Taxis — stations ouvertes (${radiusKm} km)</h4>${blockerHtml({ label: 'Taxis — stations ouvertes', count: 0, detail, sourceUrl: TAXIS_ROUTE })}</section><section class="pl-section" data-ps-vtc data-ps-vtc-status="empty"><h4>VTC — sources ouvertes (${radiusKm} km)</h4>${blockerHtml({ label: 'VTC — sources ouvertes', count: 0, detail: '0 source ouverte, 0 point, 71 jeux examinés', sourceUrl: TAXIS_ROUTE })}<p class="pl-detail">Aucun véhicule simulé : seules les positions publiées par une source ouverte sont dessinées.</p></section>`,
        context: { taxis: { total: 0, vtc: 0 } },
      };
    }
    try {
      const data = await fetchTaxisLive(ctx.lat, ctx.lon, radiusKm);
      const taxiPoints = data.taxis?.points || [];
      const vtcPoints = data.vtc?.points || [];
      const drawnPoints = taxiPoints.filter(point => Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lon))).map(point => ({ lat: Number(point.lat), lon: Number(point.lon), ...(point.name ? { name: point.name } : {}) }));
      try {
        root.ATLAS_LIVE?.setExternal?.('place-sheet-taxis', drawnPoints, drawnPoints.length ? { color: '#ff9f1c', label: `Stations de taxi à proximité (${nf.format(drawnPoints.length)})` } : {});
      } catch { /* dessin opportuniste */ }
      const taxiTotal = data.taxis?.total ?? taxiPoints.length;
      const vtcTotal = data.vtc?.total ?? vtcPoints.length;
      const vtcExamined = data.vtc?.examinedDatasets ?? 71;
      const errorCount = data.errors?.length ?? 0;
      const detail = `${taxiTotal} station(s) de taxi dans ${radiusKm} km · ${vtcTotal} point(s) VTC · ${vtcExamined} jeux VTC examinés · ${errorCount} source(s) en erreur`;
      recordSource('taxis-live', { status: taxiTotal ? 'branché' : 'vide', url: data.url || TAXIS_ROUTE, count: taxiTotal, detail });
      return { liveHtml: renderTaxisLive(ctx, data), context: { taxis: { total: taxiTotal, vtc: vtcTotal } } };
    } catch (error) {
      const reason = String(error?.message || error).slice(0, 180);
      const url = `${TAXIS_ROUTE}?lat=${encodeURIComponent(ctx.lat)}&lon=${encodeURIComponent(ctx.lon)}&radiusKm=${radiusKm}`;
      recordSource('taxis-live', { status: 'indisponible', url, count: 0, detail: reason });
      return {
        liveHtml: `<section class="pl-section" data-ps-taxis data-ps-taxis-status="empty"><h4>Taxis — stations ouvertes (${radiusKm} km)</h4>${blockerHtml({ label: 'Taxis — stations ouvertes', count: 0, detail: `flux en échec : ${reason}`, sourceUrl: url })}</section><section class="pl-section" data-ps-vtc data-ps-vtc-status="empty"><h4>VTC — sources ouvertes (${radiusKm} km)</h4>${blockerHtml({ label: 'VTC — sources ouvertes', count: 0, detail: '0 source ouverte, 0 point, 71 jeux examinés', sourceUrl: url })}<p class="pl-detail">Aucun véhicule simulé : seules les positions publiées par une source ouverte sont dessinées.</p></section>`,
        context: { taxis: { total: 0, vtc: 0 } },
      };
    }
  }

  /* placeholders pour les providers suivants (stade, aérien, routier, transit) */
  const providers = [];
  function registerProvider(provider) { if (provider?.id && !providers.some(p => p.id === provider.id)) providers.push(provider); }
  registerProvider({
    id: 'stadium',
    url: 'https://www.wikidata.org/',
    matches: ({ ctx, wd, wiki, evidence }) => !evidence?.active && stadiumEvidence(ctx, wd, wiki).active,
    load: async args => loadStadiumLive(args),
  });
  registerProvider({
    id: 'airport',
    url: 'https://opensky-network.org/',
    matches: ({ ctx, wd, wiki, evidence }) => !evidence?.active && airportEvidence(ctx, wd, wiki).active,
    load: async args => loadAirportLive(args),
  });
  registerProvider({
    id: 'road',
    url: TRANSPORT_API,
    matches: ({ ctx }) => Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon),
    load: async args => loadRoadLive(args),
  });
  registerProvider({
    id: 'taxis-live',
    url: TAXIS_ROUTE,
    load: async args => loadTaxisLive(args),
  });
  registerProvider({
    id: 'transit',
    url: TRANSPORT_API,
    matches: ({ ctx, wd, wiki, evidence }) => !evidence?.active && transitEvidence(ctx, wd, wiki).active,
    load: async args => loadTransitLive(args),
  });

  function stationSlug(value) {
    return norm(value)
      .replace(/^gare\s+(?:de\s+|d['’]\s*)?/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }
  function stationCitySlugs(ctx, wd, cityLabels) {
    const out = [];
    const add = text => {
      let cleaned = norm(text).replace(/^\d+(?:er|e|eme)?\s+arrondissement\s+(?:de\s+|d['’]\s*)?/, '').replace(/^.*\barrondissement\s+of\s+/, '');
      cleaned = stationSlug(cleaned);
      if (cleaned && cleaned.length >= 3 && !/^\d+$/.test(cleaned) && !out.includes(cleaned)) out.push(cleaned);
    };
    (cityLabels || []).forEach(add);
    if (!out.length) {
      for (const name of stationNameCandidates(ctx, wd)) {
        const first = stationSlug(name).split('-')[0];
        if (first && first.length >= 3 && !out.includes(first)) out.push(first);
      }
    }
    return out;
  }
  function stationNameCandidates(ctx, wd) {
    const list = [ctx?.name, entityLabel(wd?.entity), wd?.entity?.labels?.en?.value, wd?.entity?.sitelinks?.frwiki?.title];
    for (const alias of entityAliases(wd?.entity, 12)) list.push(typeof alias === 'string' ? alias : (alias?.value || ''));
    return [...new Set(list.map(value => String(value || '').trim()).filter(Boolean))];
  }
  function sncfConnectStationUrl(ctx, wd, cityLabels = []) {
    const cities = stationCitySlugs(ctx, wd, cityLabels);
    const slugs = [...new Set(stationNameCandidates(ctx, wd).map(stationSlug).filter(slug => slug.length >= 4))];
    for (const city of cities) {
      const options = [];
      for (const raw of slugs) {
        if (!(raw === city || raw.startsWith(city + '-'))) continue;
        let slug = raw;
        if (slug.endsWith('-ville') && slug.slice(0, -6) === city) slug = city;
        if (slug === city && ctx?.name && stationSlug(ctx.name) !== city && !/ville/.test(norm(ctx.name))) continue;
        if (!options.includes(slug)) options.push(slug);
      }
      if (!options.length) continue;
      options.sort((a, b) => b.length - a.length);
      const slug = options[0];
      const url = slug === city ? `https://www.sncf-connect.com/gares/${city}` : `https://www.sncf-connect.com/gares/${city}/${slug}`;
      return { url, city, slug };
    }
    return null;
  }
  function isSpecificStationPage(url) {
    try {
      const parsed = new URL(String(url));
      if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('sncf.com') && !parsed.hostname.endsWith('sncf-connect.com')) return false;
      const path = parsed.pathname.replace(/\/+$/, '');
      return /\/gares?(?:-services)?\/[^/]+/.test(path);
    } catch { return false; }
  }
  async function stationTicket(ctx, wd) {
    const websites = wd?.entity ? [...claimStrings(wd.entity, 'P856'), ...claimStrings(wd.entity, 'P973')] : [];
    const operatorIds = wd?.entity ? claimEntityIds(wd.entity, 'P137') : [];
    const cityIds = wd?.entity ? claimEntityIds(wd.entity, 'P131') : [];
    const lookupIds = [...new Set([...operatorIds, ...cityIds])];
    const map = lookupIds.length ? await loadLightEntities(lookupIds) : new Map();
    const operatorLabels = operatorIds.map(id => entityLabel(map.get(id), id)).filter(Boolean);
    const cityLabels = cityIds.map(id => entityLabel(map.get(id), '')).filter(Boolean);
    const operatorSites = operatorIds.flatMap(id => {
      const op = map.get(id);
      return op ? [...claimStrings(op, 'P856'), ...claimStrings(op, 'P973')] : [];
    });
    const stationName = entityLabel(wd?.entity, ctx?.name || 'gare');
    const sncfOperator = operatorLabels.some(label => /\bsncf\b/.test(norm(label)))
      || [...websites, ...operatorSites].some(url => /(^|\/\/|\.)sncf(?:-connect)?\.com/i.test(String(url)))
      || /\bsncf\b/.test(norm(`${ctx?.name || ''} ${stationName}`));
    if (sncfOperator) {
      const sale = sncfConnectStationUrl(ctx, wd, cityLabels);
      if (sale) return { ticketUrl: sale.url, ticketLabel: `Billetterie SNCF Connect — ${stationName}`, ticketKind: 'sncf-connect', ticketCity: sale.city, ticketSlug: sale.slug, ticketBlocker: null };
    }
    const specific = [];
    for (const website of websites) {
      const href = safeUrl(website);
      if (href && isSpecificStationPage(href)) specific.push({ url: href, label: `Page officielle de la gare — ${stationName}`, kind: 'station-page' });
    }
    for (const id of operatorIds) {
      const op = map.get(id);
      for (const url of (op ? [...claimStrings(op, 'P856'), ...claimStrings(op, 'P973')] : [])) {
        const href = safeUrl(url);
        if (href && isSpecificStationPage(href)) specific.push({ url: href, label: `Billetterie — site officiel ${entityLabel(op, id)}`, kind: 'operator-station-page' });
      }
    }
    if (specific.length) return { ...specific[0], ticketBlocker: null };
    const count = websites.length + operatorSites.length;
    return {
      ticketUrl: null, ticketLabel: null, ticketBlocker: `${count} lien(s) candidat(s) (site de la gare et opérateurs) mais aucun ne pointe vers la page de cette gare précise pour SNCF Connect`,
    };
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
    if (hostLive && !p.wikidataId) hostLive.innerHTML = '<p class="pl-muted pl-loading" role="status">Lecture des sources en direct (Wikidata, Wikipédia, météo, actualités, flux GTFS-RT)…</p>';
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
        let attributes = {};
        if (target.dataset.psAttrs) {
          try { attributes = JSON.parse(decodeURIComponent(target.dataset.psAttrs)) || {}; } catch { attributes = {}; }
        }
        openRelated({
          qid: target.dataset.psQid || null,
          name: target.dataset.psName || '',
          lat: target.dataset.psLat,
          lon: target.dataset.psLon,
          source: target.dataset.psSource || 'Wikidata',
          layer: target.dataset.psLayer || null,
          layerName: target.dataset.psLayerName || null,
          attributes,
        });
      });
    }
    const token = (card._psToken || 0) + 1;
    card._psToken = token;
    const plReadyPromise = card._plReady && typeof card._plReady.then === 'function'
      ? new Promise(resolve => {
          const timer = setTimeout(() => resolve(null), 18000);
          Promise.resolve(card._plReady).then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(null); });
        })
      : Promise.resolve(null);
    const airportsPromise = Number.isFinite(ctx.lat) && Number.isFinite(ctx.lon)
      ? fetchNearbyAirports(ctx.lat, ctx.lon, 25)
      : Promise.resolve({ items: [], read: 0, radiusKm: 25, url: '', error: 'position absente' });
    const placeNewsPromise = (async () => {
      const early = await settleWithin(plReadyPromise, 1200);
      const earlyNearby = Array.isArray(early?.nearbyPlaces) ? early.nearbyPlaces : (Array.isArray(card._plNearbyPlaces) ? card._plNearbyPlaces : []);
      const loadedSnapshot = loadedNearby(ctx.lat, ctx.lon, 1500);
      const loadedPoints = Array.isArray(loadedSnapshot?.points) ? loadedSnapshot.points : [];
      const placeContext = await resolveNewsContext(ctx, earlyNearby, loadedPoints);
      return fetchNews(ctx.name, { place: placeContext });
    })();
    const [wdSettled, weatherSettled, newsSettled, nearbySettled, airportsSettled] = await Promise.allSettled([
      resolveWikidata(ctx),
      fetchWeather(ctx.lat, ctx.lon),
      placeNewsPromise,
      nearbyWikidata(ctx.lat, ctx.lon, ctx.qid),
      airportsPromise,
    ]);
    const wd = wdSettled.status === 'fulfilled' ? wdSettled.value : { id: null, entity: null, error: String(wdSettled.reason?.message || wdSettled.reason) };
    const weather = weatherSettled.status === 'fulfilled' ? weatherSettled.value : { status: 'unavailable', reason: String(weatherSettled.reason?.message || weatherSettled.reason) };
    const news = newsSettled.status === 'fulfilled' ? newsSettled.value : { status: 'unavailable', articles: [], reason: String(newsSettled.reason?.message || newsSettled.reason), sourceUrl: NEWS_ROUTE };
    const rawNearby = nearbySettled.status === 'fulfilled' ? nearbySettled.value : [];
    const airports = airportsSettled.status === 'fulfilled' ? airportsSettled.value : { items: [], read: 0, radiusKm: 25, url: '', error: String(airportsSettled.reason?.message || airportsSettled.reason).slice(0, 140) };
    const wikiSettled = await Promise.resolve(resolveWikipedia(ctx, wd)).then(value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason }));
    const wiki = wikiSettled.status === 'fulfilled' ? wikiSettled.value : { error: String(wikiSettled.reason?.message || wikiSettled.reason) };
    if (token !== card._psToken) return;

    const airportNearby = (airports.items || []).filter(item => {
      if (ctx.attrs?.icao && item.icao === String(ctx.attrs.icao).toUpperCase()) return false;
      if (item.distanceKm < 1.5 && overlap(item.name, ctx.name) >= 0.35) return false;
      return true;
    }).map(item => ({
      qid: null, label: `${item.name}${item.icao ? ' (' + item.icao + (item.iata ? '/' + item.iata : '') + ')' : item.iata ? ' (' + item.iata + ')' : ''}`,
      description: 'Aéroport / station aviation', lat: item.lat, lon: item.lon, distanceM: Math.round(item.distanceKm * 1000),
      source: 'Aviation Weather Center — stationinfo', attributes: { ...(item.icao ? { icao: item.icao } : {}), ...(item.iata ? { iata: item.iata } : {}) },
    }));
    const plReady = await plReadyPromise;
    if (token !== card._psToken) return;
    const layerNearby = Array.isArray(plReady?.nearbyPlaces) ? plReady.nearbyPlaces : (Array.isArray(card._plNearbyPlaces) ? card._plNearbyPlaces : []);
    const nearby = [];
    const seenNearby = new Set();
    const addNearby = item => {
      if (!item) return;
      const lat = Number(item.lat), lon = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const labelKey = norm(item.label);
      if (item.distanceM != null && item.distanceM < 60 && overlap(item.label, ctx.name) >= 0.5) return;
      const key = item.qid ? 'q:' + item.qid : 'p:' + labelKey + '|' + lat.toFixed(4) + '|' + lon.toFixed(4);
      if (seenNearby.has(key)) return;
      if (nearby.some(x => norm(x.label) === labelKey && pointDistanceM(Number(x.lat), Number(x.lon), lat, lon) <= 40)) return;
      seenNearby.add(key);
      nearby.push({ ...item, lat, lon });
    };
    for (const item of rawNearby) if (item.qid !== wd?.id) addNearby(item);
    for (const item of airportNearby) addNearby(item);
    for (const item of layerNearby) addNearby(item);
    nearby.sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
    const evidence = stationEvidence(ctx, wd, wiki);
    let station = null;
    const domainBlocks = [];
    if (evidence.active) {
      const [stationSettled, ticketSettled, aircraftSettled] = await Promise.allSettled([
        stationLive(ctx, wd, wiki, evidence),
        stationTicket(ctx, wd),
        loadAdsbLayer(ctx.lat, ctx.lon, 20),
      ]);
      station = stationSettled.status === 'fulfilled'
        ? stationSettled.value
        : { status: 'blocked', summary: 'Flux gare indisponible', items: [], blockers: [{ label: 'Gare — flux', count: 0, detail: String(stationSettled.reason?.message || stationSettled.reason).slice(0, 160), sourceUrl: TRANSPORT_API }] };
      const ticket = ticketSettled.status === 'fulfilled'
        ? ticketSettled.value
        : { ticketUrl: null, ticketLabel: null, ticketBlocker: `billet indisponible : ${String(ticketSettled.reason?.message || ticketSettled.reason).slice(0, 120)}` };
      const aircraft = aircraftSettled.status === 'fulfilled'
        ? aircraftSettled.value
        : { ok: false, states: [], error: String(aircraftSettled.reason?.message || aircraftSettled.reason).slice(0, 180), radiusKm: 20, url: `${AIR_ROUTE}?kind=adsb&op=states`, rawRead: 0, categoryPublished: 0, helicopters: 0, provider: null, attempts: [], sources: [], ageSeconds: null, lastSuccessAt: null };
      station = { ...station, ...ticket, aircraft };
      station.drawnAircraft = drawAircraftExternal(aircraft);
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
    if (aroundHost) aroundHost.innerHTML = await renderAround(ctx, wd, wiki, nearby, loaded, linkMap, labels, airports);
    const liveHost = card.querySelector?.('[data-ps-live]');
    if (liveHost) {
      let html = '';
      if (station) html += renderStationLive(station, ctx);
      if (domainBlocks.length) html += domainBlocks.join('');
      if (station || domainBlocks.length) html += renderWeather(weather);
      if (!station && !domainBlocks.length) html += renderGenericLive(ctx, wd, wiki, weather, news);
      liveHost.innerHTML = html;
      liveHost.dataset.psLoaded = '1';
    }
    const identityHost = card.querySelector?.('[data-ps-identity]');
    if (identityHost) identityHost.innerHTML = await renderIdentity(ctx, wd, wiki, { station, airport: ctx.airport, transit: ctx.transit });
    if (token !== card._psToken) return;
    const historyHost = card.querySelector?.('[data-ps-history]');
    if (historyHost) historyHost.innerHTML = await renderHistory(ctx, wd, wiki, news);
    const newsHost = card.querySelector?.('[data-ps-news]');
    if (newsHost) newsHost.innerHTML = renderNews(ctx, news);
    const linksHost = card.querySelector?.('[data-ps-links]');
    if (linksHost) linksHost.innerHTML = renderLinks(ctx, wd, wiki, station, '', nearby);
    card._psContext = { ctx, wd, wiki, station, news, weather, nearby, loaded, airports };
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
    resolveNewsContext,
    countPlaceNameMatches,
    providers: () => providers.slice(),
    registerProvider,
    __test: { protobufFields, tokens, overlap, entityContext, stationEvidence, stationTicket, sncfConnectStationUrl, stationSlug, stadiumEvidence, teamQueries, chooseEspnTeam, parseEspnEvent, resolveStadiumClubs, fetchEspnStandings, lambert93ToWgs84, airportEvidence, airportCodes, parseStationInfo, parseOpenskyState, parseOpenskyFlight, parseAdsbAircraft, fetchAdsbStates, loadAdsbLayer, adsbAgeText, renderAircraftSection, renderStationLive, parseScheduleItem, parseScheduleResponse, discoverRoadFeeds, parseRoadReference, parseQtvXml, parseRoadEventsXml, discoverWaze, renderRoadLive, renderTaxisLive, renderAirportLive, transitEvidence, transitCodes, transitModes, transitStopMatches, matchTransitFeed, renderTransitLive, claimEntityIds, claimValues, claimTimes, entityLabel, entityDescription, entityAliases, parseCsvLine, parseStopsCsv, parseGtfsStopsZip, trainNumber, estimateTrainPositions, datasetKind, isGtfsRt, renderNews, newsArticleProofs, newsKeptProofs, newsExactNameProof, newsCoordinatesInText, newsArticleText, foldNewsText, newsNameInLongerToken },
  };
})(typeof window !== 'undefined' ? window : globalThis);
