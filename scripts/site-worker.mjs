/**
 * Le Worker du site publié.
 *
 * Il sert `dist/` tel quel, et ajoute une seule route : le relais des morceaux
 * cadastraux, `/api/cadastre/asset?url=…`.
 *
 * GitHub ne donne aucun en-tête CORS à ses assets de Release : la carte en
 * ligne ne peut pas les lire en direct. Le Worker lit la même URL côté serveur,
 * refuse tout ce qui n'est pas `github.com/Jazzyrux/sextant/releases/download/`
 * et renvoie les octets du morceau avec `application/json`.
 */
const ROUTE = '/api/cadastre/asset';
// Le catalogue CKAN est publié de la même façon : des morceaux en Release,
// lus par le même relais, sous une route propre.
const ROUTE_CATALOGUE = '/api/catalogue/asset';
// Les services WFS et les archives Atom des PPRN / PLU n'envoient aucun en-tête
// CORS : même relais côté serveur, limité aux hôtes publics de ces services.
const ROUTE_WFS = '/api/atlas/wfs';
const HOTES_WFS = new Set([
  'ogc.geo-ide.developpement-durable.gouv.fr',
  'datacarto.open-datara.fr',
  'atom.geo-ide.developpement-durable.gouv.fr',
  'data.grandlyon.com',
  'ministere-culture.s3.sbg.io.cloud.ovh.net',
  'api.oura3.cityway.fr',
  'www.pigma.org',
  'tsi.grandest2.cityway.fr',
  'mobi-iti-pdl.okina.fr',
  'www.korrigo.bzh',
  'fr.ftp.opendatasoft.com',
  'static.data.gouv.fr',
  'eu.ftp.opendatasoft.com',
  'www.vigicrues.gouv.fr',
]);
const HOTE = 'github.com';
const CHEMIN = /^\/Jazzyrux\/sextant\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.json$/;

/** L'URL de Release acceptée, ou `null`. */
export function releaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== HOTE) return null;
  if (!CHEMIN.test(url.pathname)) return null;
  if (url.search || url.hash) return null;
  return url;
}

/** L'URL WFS, Atom ou GeoJSON publique acceptée, ou `null`. */
export function donneesUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!HOTES_WFS.has(url.hostname)) return null;
  if (url.hostname === 'data.grandlyon.com' && !/^\/geoserver\//.test(url.pathname)) return null;
  if (url.hostname === 'atom.geo-ide.developpement-durable.gouv.fr' && !/^\/atomArchive\/GetResource$/.test(url.pathname))
    return null;
  if (url.hostname === 'datacarto.open-datara.fr' && !/^\/(?:wfs(?:\/[0-9a-f-]{36})?|cgi-bin\/mapservwfs)$/.test(url.pathname))
    return null;
  if (url.hostname === 'ogc.geo-ide.developpement-durable.gouv.fr' && !/^\/wxs$/.test(url.pathname)) return null;
  if (url.hostname === 'ministere-culture.s3.sbg.io.cloud.ovh.net' && !/^\/POP\/merimee\.csv$/.test(url.pathname))
    return null;
  if (url.hostname === 'api.oura3.cityway.fr' && !/^\/dataflow\/offre-tc\/download$/.test(url.pathname)) return null;
  if (url.hostname === 'www.pigma.org' && url.pathname !== '/public/opendata/nouvelle_aquitaine_mobilites/publication/naq-aggregated-gtfs.zip')
    return null;
  if (url.hostname === 'tsi.grandest2.cityway.fr' && url.pathname !== '/ftp/opendata/REGION_GRANDEST.gtfs.zip') return null;
  if (url.hostname === 'mobi-iti-pdl.okina.fr' && url.pathname !== '/static/mobiiti_technique/gtfs_global.zip') return null;
  if (url.hostname === 'www.korrigo.bzh' && url.pathname !== '/ftp/OPENDATA/KORRIGOBRET.gtfs.zip') return null;
  if (url.hostname === 'fr.ftp.opendatasoft.com' && url.pathname !== '/centrevaldeloire/OKINAGTFS/GTFS_AGREGE/JVMALIN.zip')
    return null;
  if (url.hostname === 'static.data.gouv.fr' && !/^\/resources\/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands\/.*\.zip$/.test(url.pathname))
    return null;
  if (url.hostname === 'eu.ftp.opendatasoft.com' && url.pathname !== '/stif/GTFS/IDFM-gtfs.zip') return null;
  if (url.hostname === 'www.vigicrues.gouv.fr' && !/^\/services\/InfoVigiCru\.geojson$/.test(url.pathname))
    return null;
  return url;
}

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

async function relay(request, url) {
  const cible = releaseUrl(url.searchParams.get('url'));
  if (!cible) return json(400, { ok: false, reason: 'URL de Release refusée' });
  let erreur = null;
  const amont = await fetch(cible, {
    headers: { Accept: 'application/octet-stream' },
    redirect: 'follow',
  }).catch((error) => {
    erreur = String(error?.message || error);
    return null;
  });
  if (!amont?.ok || !amont.body)
    return json(502, {
      ok: false,
      reason: 'Release illisible',
      status: amont?.status ?? null,
      erreur,
    });
  const entetes = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  const taille = amont.headers.get('Content-Length');
  if (taille) entetes.set('Content-Length', taille);
  return new Response(request.method === 'HEAD' ? null : amont.body, { status: 200, headers: entetes });
}

async function relaisDonnees(request, url) {
  const cible = donneesUrl(url.searchParams.get('url'));
  if (!cible) return json(400, { ok: false, reason: 'URL de données refusée' });
  let erreur = null;
  const entetesAmont = { Accept: 'application/gml+xml, application/json, application/zip, */*' };
  const range = request.headers.get('Range');
  if (range) entetesAmont.Range = range;
  const amont = await fetch(cible, {
    headers: entetesAmont,
    redirect: 'follow',
  }).catch((error) => {
    erreur = String(error?.message || error);
    return null;
  });
  if (!amont?.ok || !amont.body)
    return json(502, {
      ok: false,
      reason: 'Source de données illisible',
      status: amont?.status ?? null,
      erreur,
    });
  const entetes = new Headers({
    'Content-Type': amont.headers.get('Content-Type') || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  const taille = amont.headers.get('Content-Length');
  if (taille) entetes.set('Content-Length', taille);
  const contentRange = amont.headers.get('Content-Range');
  if (contentRange) entetes.set('Content-Range', contentRange);
  const acceptRanges = amont.headers.get('Accept-Ranges');
  if (acceptRanges) entetes.set('Accept-Ranges', acceptRanges);
  return new Response(request.method === 'HEAD' ? null : amont.body, { status: amont.status, headers: entetes });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (['/api/atlas/plans','/api/atlas/shards','/api/atlas/market','/api/atlas/collab','/api/atlas/missions','/api/atlas/studies','/api/starnet/mandate'].includes(url.pathname)) {
      if (!env.ATLAS_SERVICE?.fetch) return json(503,{error:'Service ATLAS non relié. Brouillon local conservé.'});
      const headers = new Headers();
      for(const key of ['authorization','content-type']) if(request.headers.has(key))headers.set(key,request.headers.get(key));
      return env.ATLAS_SERVICE.fetch(new Request(request,{headers,redirect:'manual'}));
    }
    if (url.pathname === "/api/atlas/inventory") return request.method === "GET" ? inventory(request,env) : json(405,{ok:false});
    if (url.pathname === ROUTE || url.pathname === ROUTE_CATALOGUE) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return json(405, { ok: false, reason: 'GET ou HEAD seulement' });
      return relay(request, url);
    }
    if (url.pathname === ROUTE_WFS) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return json(405, { ok: false, reason: 'GET ou HEAD seulement' });
      return relaisDonnees(request, url);
    }
    if (url.pathname === '/api/firms' || url.pathname === '/api/firms/status') {
      if (request.method !== 'GET') return json(405, { ok: false, reason: 'GET seulement' });
      return url.pathname === '/api/firms/status' ? firmsStatus(env) : firmsAuPoint(env, url);
    }
    if (url.pathname === '/api/ai' || url.pathname.startsWith('/api/ai/')) {
      return aiRoute(request, env, url);
    }
    if (url.pathname === '/api/atlas/news') {
      if (request.method !== 'GET') return json(405, { ok: false, reason: 'GET seulement' });
      return newsSearch(env, url);
    }
    return env.ASSETS.fetch(request);
  },
};

// Audit borné des index et de quatre en-têtes de fichiers au maximum.
async function inventory(request, env) {
  const read = async path => {
    const res = await env.ASSETS.fetch(new Request(new URL(path,request.url)));
    if (!res.ok) throw Error(String(res.status));
    return res.json();
  };
  const [layers,sources] = await Promise.allSettled([
    read('/data/layers/index.json'), read('/data/live-sources/index.json')
  ]);
  const list = layers.value?.layers;
  const live = sources.value;
  const ids = new Set(), groups=Object.create(null), paths=[], names=new Set();
  let dated=0,duplicates=0,invalid=0, licensed=0;
  for(const row of Array.isArray(list)?list:[]){
    if(typeof row?.id!=='string'||!/^[a-zA-Z0-9._-]+$/.test(row.id)){invalid++;continue}
    if(ids.has(row.id)){duplicates++;continue}
    ids.add(row.id);
    if(row.readAt && Number.isFinite(+new Date(row.readAt))) dated++;
    if(row.license)licensed++;
    const unit=String(row.unit||'inconnue');
    groups[unit]=(groups[unit]||0)+1;
    paths.push('/data/layers/'+row.id+(row.parts>1?'.part-01':'')+'.json');
  }
  const chunks=Array.isArray(live?.shards)?live.shards:[];
  let declared=0;
  for(const c of chunks){
    if(!/^live-sources\/[a-zA-Z0-9_-]+$/.test(c?.nom)||!Number.isSafeInteger(c.entrees)||c.entrees<0)continue;
    names.add(c.nom);declared+=c.entrees;
  }
  const reports=ids.size?{count:ids.size,dated,duplicates,invalid,licensed,groups,at:layers.value.writtenAt}:null;
  const feeds=chunks.length?{count:live.count,parts:chunks.length,at:live.auditDate,
    consistent:names.size===chunks.length&&declared===live.count}:null;
  const toCheck=new Set();
  for(const files of [paths,Array.from(names,n=>'/data/'+n+'.json')]){
    if(files.length){toCheck.add(files[0]);toCheck.add(files.at(-1))}
  }
  const checks=await Promise.all([...toCheck].map(async path=>{
    try{
      const res=await env.ASSETS.fetch(new Request(new URL(path,request.url),{method:'HEAD'}));
      return res.ok && /json/i.test(res.headers.get('content-type')||'');
    }catch{return false}
  }));
  const sample={tested:checks.length,ok:checks.filter(Boolean).length};
  const consistent=Boolean(reports&&feeds?.consistent&&!duplicates&&!invalid&&dated===ids.size);
  // Aucun certificat de disponibilité globale sur un simple échantillon.
  const complete=consistent&&sample.ok===sample.tested&&sample.tested===paths.length+names.size&&!list.some(row=>row?.parts>1);
  return json(reports||feeds?200:503,{version:1,reports,feeds,consistent,sample,complete});
}

/* ---------- FIRMS : feux actifs au point et dans le rayon demandé ---------- */

const FIRMS_SOURCES = ['VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT', 'MODIS_NRT'];
const FIRMS_TTL_MS = 5 * 60_000;
const FIRMS_MAX_RADIUS_KM = 500;
const firmsCache = new Map();

const firmsKey = (env) => String(env?.NASA_FIRMS_MAP_KEY || env?.FIRMS_MAP_KEY || '').trim();

function firmsStatus(env) {
  const own = String(env?.NASA_FIRMS_MAP_KEY || '').trim();
  const fallback = String(env?.FIRMS_MAP_KEY || '').trim();
  return json(200, {
    hasKey: Boolean(own || fallback),
    keyName: own ? 'NASA_FIRMS_MAP_KEY' : fallback ? 'FIRMS_MAP_KEY' : null,
    missing: own || fallback ? [] : ['NASA_FIRMS_MAP_KEY'],
    sources: FIRMS_SOURCES,
    ttlMs: FIRMS_TTL_MS,
  });
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const q = Math.sin((lat2 - lat1) * Math.PI / 360) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin((lon2 - lon1) * Math.PI / 360) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, q)));
}

function firmsBbox(lat, lon, radiusKm) {
  const dLat = radiusKm / 110.574;
  const cos = Math.max(0.2, Math.cos(lat * Math.PI / 180));
  const dLon = radiusKm / (111.32 * cos);
  return [Math.max(-180, lon - dLon), Math.max(-85, lat - dLat), Math.min(180, lon + dLon), Math.min(85, lat + dLat)]
    .map((value) => Number(value.toFixed(3)));
}

function firmsAcquisitionMs(acqDate, acqTime) {
  if (typeof acqDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(acqDate)) return NaN;
  const timeText = String(acqTime ?? '').trim();
  if (!/^\d{1,4}$/.test(timeText)) return NaN;
  const hhmm = timeText.padStart(4, '0');
  const year = Number(acqDate.slice(0, 4));
  const month = Number(acqDate.slice(5, 7));
  const day = Number(acqDate.slice(8, 10));
  const hours = Number(hhmm.slice(0, 2));
  const minutes = Number(hhmm.slice(2, 4));
  if (month < 1 || month > 12 || day < 1 || day > 31 || hours > 23 || minutes > 59) return NaN;
  return Date.UTC(year, month - 1, day, hours, minutes);
}

function parseFirmsCsv(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trimStart();
  if (!trimmed || trimmed[0] === '<') return null;
  const lines = text.split('\n');
  let headerIndex = 0;
  while (headerIndex < lines.length && !lines[headerIndex].trim()) headerIndex += 1;
  if (headerIndex >= lines.length) return null;
  const header = lines[headerIndex].trim().toLowerCase().split(',').map((field) => field.trim());
  const required = ['latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'frp'];
  if (!required.every((field) => header.includes(field))) return null;
  const col = new Map(header.map((name, index) => [name, index]));
  const cell = (parts, index) => (index === undefined || parts[index] === undefined ? '' : parts[index].trim());
  const numberOrZero = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  };
  const records = [];
  for (let index = headerIndex + 1; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < header.length) continue;
    const latText = cell(parts, col.get('latitude'));
    const lonText = cell(parts, col.get('longitude'));
    const lat = Number(latText);
    const lon = Number(lonText);
    if (!latText || !lonText || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    records.push({
      latitude: lat,
      longitude: lon,
      acq_date: cell(parts, col.get('acq_date')),
      acq_time: cell(parts, col.get('acq_time')),
      satellite: cell(parts, col.get('satellite')),
      instrument: cell(parts, col.get('instrument')),
      confidence: cell(parts, col.get('confidence')),
      frp: numberOrZero(cell(parts, col.get('frp'))),
      brightness: numberOrZero(cell(parts, col.get('bright_ti4') ?? col.get('brightness'))),
      daynight: cell(parts, col.get('daynight')),
    });
  }
  return records;
}

async function firmsFetchRows(key, bbox) {
  const cacheKey = bbox.join(',');
  const cached = firmsCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.at < FIRMS_TTL_MS) return cached;
  const sources = [];
  const rows = [];
  for (const source of FIRMS_SOURCES) {
    const area = `${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]}`;
    const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key)}/${source}/${area}/2`;
    try {
      const response = await fetch(url, { headers: { Accept: 'text/csv, */*' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) {
        await response.body?.cancel?.().catch?.(() => {});
        throw new Error(`HTTP ${response.status}`);
      }
      const records = parseFirmsCsv(await response.text());
      if (records === null) throw new Error('réponse non CSV');
      for (const record of records) rows.push({ ...record, source });
      sources.push({ source, ok: true, count: records.length });
    } catch (error) {
      const name = String(error?.name || '');
      const reason = name === 'TimeoutError' ? 'délai dépassé' : (/^HTTP \d+$/.test(String(error?.message || '')) ? String(error.message) : 'source injoignable');
      sources.push({ source, ok: false, count: 0, reason });
    }
  }
  if (!sources.some((entry) => entry.ok)) {
    const failure = { ok: false, sources, at: now };
    return failure;
  }
  const entry = { ok: true, at: now, rows, sources };
  if (firmsCache.size > 30) firmsCache.clear();
  firmsCache.set(cacheKey, entry);
  return entry;
}

async function firmsAuPoint(env, url) {
  const readAt = new Date().toISOString();
  const hasLat = url.searchParams.has('lat'), hasLon = url.searchParams.has('lon');
  const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
  const radiusRaw = url.searchParams.get('radius');
  const radiusKm = radiusRaw == null || radiusRaw === '' ? 150 : Number(radiusRaw);
  if (!hasLat || !hasLon || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return json(400, { error: 'point_invalide', reason: 'lat et lon sont requis (degrés décimaux)' });
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > FIRMS_MAX_RADIUS_KM)
    return json(400, { error: 'rayon_invalide', reason: `rayon en km attendu entre 1 et ${FIRMS_MAX_RADIUS_KM}` });
  const key = firmsKey(env);
  if (!key) {
    return json(503, {
      error: 'no_key', key: 'NASA_FIRMS_MAP_KEY', missing: ['NASA_FIRMS_MAP_KEY'],
      reason: 'clé NASA_FIRMS_MAP_KEY absente de l’environnement du worker',
      readAt, fetchedAt: null, count: 0, readCount: 0, fires: [], sources: [],
    });
  }
  const bbox = firmsBbox(lat, lon, radiusKm);
  const result = await firmsFetchRows(key, bbox);
  if (!result.ok) {
    return json(502, {
      error: 'firms_unreachable', reason: 'aucune source FIRMS n’a répondu',
      readAt, fetchedAt: null, count: 0, readCount: 0, fires: [], sources: result.sources, radiusKm, center: { lat, lon }, bbox,
    });
  }
  const now = Date.now();
  const oldest = now - 24 * 3600_000, newest = now + 2 * 3600_000;
  const inWindow = [];
  for (const row of result.rows) {
    const ms = firmsAcquisitionMs(row.acq_date, row.acq_time);
    if (!Number.isFinite(ms) || ms < oldest || ms > newest) continue;
    inWindow.push(row);
  }
  const near = [];
  for (const row of inWindow) {
    const distanceKm = haversineKm(lat, lon, row.latitude, row.longitude);
    if (distanceKm > radiusKm) continue;
    near.push({ ...row, distanceKm: Math.round(distanceKm * 10) / 10 });
  }
  near.sort((a, b) => a.distanceKm - b.distanceKm);
  const limit = 200;
  return json(200, {
    fetchedAt: result.at,
    readAt: new Date().toISOString(),
    stale: false,
    ttlMs: FIRMS_TTL_MS,
    radiusKm,
    center: { lat, lon },
    bbox,
    count: near.length,
    readCount: inWindow.length,
    truncated: near.length > limit,
    sources: result.sources,
    fires: near.slice(0, limit),
  });
}

/* ---------- IA : statut JSON et relais du fournisseur choisi ---------- */

const AI_PROVIDERS = [
  { id: 'freebuff', label: 'Freebuff', envKey: 'FREEBUFF_API_KEY', baseUrl: 'https://freebuff.com/api/v1/paid', model: 'deepseek-v4.1-flash', modelEnv: 'FREEBUFF_MODEL' },
  { id: 'nvidia', label: 'NVIDIA NIM', envKey: 'NVIDIA_API_KEY', baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'deepseek-ai/deepseek-v4.1-flash' },
  { id: 'orcarouter', label: 'OrcaRouter', envKey: 'ORCAROUTER_API_KEY', baseUrl: 'https://api.orcarouter.ai/v1', model: 'deepseek/deepseek-v4.1-flash-free' },
  { id: 'openrouter', label: 'OpenRouter', envKey: 'OPENROUTER_API_KEY', baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-chat' },
  { id: 'deepseek', label: 'DeepSeek', envKey: 'DEEPSEEK_API_KEY', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
];
const AI_KEYS = AI_PROVIDERS.map((provider) => provider.envKey);
const AI_SYSTEM_PROMPT = [
  'Tu es l’analyste d’une plateforme de géomarketing B2B.',
  'Tu réponds en français, en 6 phrases maximum, à partir du contexte JSON fourni.',
  'Règles absolues :',
  '- N’invente aucun chiffre, aucune entreprise, aucune ville absente du contexte.',
  '- Quand une donnée manque, dis-le et nomme la dimension manquante.',
  '- Distingue toujours le rapporté (reported) de l’estimé (estimated).',
  '- Termine par une recommandation actionnable en une phrase.',
].join('\n');

function aiConfig(env) {
  for (const provider of AI_PROVIDERS) {
    const key = String(env?.[provider.envKey] || '').trim();
    if (!key) continue;
    const model = String(env?.[provider.modelEnv] || '').trim() || provider.model;
    return {
      id: provider.id, providerId: provider.id, label: provider.label,
      envKey: provider.envKey, baseUrl: provider.baseUrl.replace(/\/$/, ''),
      model, models: [model], key, configured: true, missing: [],
    };
  }
  return {
    id: 'none', providerId: 'none', label: 'DeepSeek V4.1 Flash (cloud)', envKey: null,
    baseUrl: null, model: AI_PROVIDERS[2].model, models: [], key: null,
    configured: false, missing: AI_KEYS,
  };
}

function aiSafeError(value, key) {
  let text = String(value?.message || value || '');
  if (key) text = text.split(key).join('[clé]');
  return text.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>').replace(/\s+/g, ' ').slice(0, 200);
}

async function aiProbe(config) {
  if (!config.configured) return { reachable: false, models: [], error: null };
  try {
    const response = await fetch(`${config.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${config.key}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      await response.body?.cancel?.().catch?.(() => {});
      return { reachable: false, models: [], error: `HTTP ${response.status}` };
    }
    const payload = await response.json().catch(() => ({}));
    const models = Array.isArray(payload?.data) ? payload.data.map((entry) => entry?.id).filter(Boolean) : [];
    return { reachable: true, models, error: models.length ? null : 'aucun modèle annoncé' };
  } catch (error) {
    return { reachable: false, models: [], error: aiSafeError(error, config.key) };
  }
}

async function aiStatusJson(env) {
  const config = aiConfig(env);
  const probe = await aiProbe(config);
  const modelAvailable = probe.reachable ? (probe.models.length ? probe.models.includes(config.model) : null) : false;
  let hint = null;
  if (config.configured && probe && !probe.reachable) hint = `Aucune réponse de ${config.baseUrl} (${probe.error}) — vérifiez la clé et le modèle ${config.model}`;
  else if (config.configured && probe.models.length && !probe.models.includes(config.model)) hint = `Le fournisseur répond mais ne sert pas ${config.model} — modèles annoncés : ${probe.models.slice(0, 8).join(', ')}`;
  return {
    ...(config.configured ? {} : { error: 'no_key' }),
    configured: config.configured,
    baseUrl: config.baseUrl,
    provider: config.configured ? 'remote' : 'none',
    providerId: config.providerId,
    label: config.label,
    free: false,
    model: config.model,
    models: [...new Set([config.model, ...(probe.models || [])])],
    modelAvailable,
    reachable: probe.reachable,
    hint,
    providerError: probe.error || null,
    missing: config.configured ? [] : config.missing,
    note: null,
  };
}

async function aiRoute(request, env, url) {
  const sub = url.pathname === '/api/ai' ? '/' : url.pathname.slice('/api/ai'.length).replace(/\/+$/, '') || '/';
  const method = request.method;
  if (sub === '/status') {
    if (method !== 'GET') return json(405, { error: 'GET seulement', code: 'METHOD_NOT_ALLOWED' });
    return json(200, await aiStatusJson(env));
  }
  if (sub === '/' || sub === '/insight') {
    if (method === 'GET' && sub === '/') return json(200, await aiStatusJson(env));
    if (method !== 'POST') return json(405, { error: 'GET ou POST seulement', code: 'METHOD_NOT_ALLOWED' });
    return aiInsight(request, env);
  }
  return json(404, { error: 'route IA inconnue', code: 'NOT_FOUND' });
}

async function aiInsight(request, env) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin)
    return json(403, { error: 'Origine refusée', code: 'ORIGIN_DENIED' });
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 32 * 1024) return json(413, { error: 'Corps trop grand', code: 'BODY_TOO_LARGE' });
    body = JSON.parse(raw || '{}');
  } catch {
    return json(400, { error: 'Corps JSON invalide', code: 'INVALID_JSON' });
  }
  const prompt = String(body?.prompt || '').slice(0, 2000).trim();
  if (!prompt) return json(400, { error: 'Un prompt est requis', code: 'PROMPT_REQUIRED' });
  let context;
  try {
    context = JSON.stringify(body?.context ?? {}).slice(0, 12_000);
  } catch {
    return json(400, { error: 'Contexte non sérialisable', code: 'INVALID_CONTEXT' });
  }
  const config = aiConfig(env);
  if (!config.configured) {
    return json(409, {
      error: `Aucune clé cloud : renseigne ${AI_KEYS.join(' ou ')} (modèle attendu : ${config.model})`,
      code: 'NEEDS_CONFIG', missing: config.missing, note: null,
    });
  }
  const model = String(body?.model || config.model).trim() || config.model;
  const started = Date.now();
  let upstream;
  let payload;
  try {
    upstream = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 700,
        messages: [
          { role: 'system', content: AI_SYSTEM_PROMPT },
          { role: 'user', content: `Contexte JSON:\n${context}\n\nQuestion : ${prompt}` },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    payload = await upstream.json().catch(() => ({}));
  } catch (error) {
    return json(502, { error: `Fournisseur injoignable : ${aiSafeError(error, config.key)}`, code: 'PROVIDER_UNREACHABLE' });
  }
  if (!upstream.ok) {
    return json(502, {
      error: aiSafeError(payload?.error?.message || `Fournisseur HTTP ${upstream.status}`, config.key),
      code: 'PROVIDER_ERROR',
    });
  }
  const text = String(payload?.choices?.[0]?.message?.content || '');
  if (!text.trim()) return json(502, { error: 'Réponse vide du fournisseur', code: 'PROVIDER_EMPTY' });
  return json(200, {
    text,
    model,
    provider: config.id,
    providerId: config.id,
    free: false,
    ms: Date.now() - started,
    usage: payload?.usage || null,
  });
}

/* ---------- Actualités : Google News RSS puis GDELT DOC 2.0, sans clé ---------- */

function newsDecode(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseNewsRss(xml) {
  const items = [];
  for (const match of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const tag = (name) => newsDecode(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i').exec(block)?.[1] || '');
    const title = tag('title').slice(0, 220);
    const url = tag('link');
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const rawDate = tag('pubDate');
    const parsed = Date.parse(rawDate);
    const source = tag('source');
    let domain = source;
    if (!domain) { try { domain = new URL(url).hostname.replace(/^www\./, ''); } catch { domain = ''; } }
    items.push({ title, url, domain: domain.slice(0, 80), publishedAt: Number.isFinite(parsed) ? new Date(parsed).toISOString() : null });
    if (items.length >= 8) break;
  }
  return items;
}

function parseGdeltArticles(payload) {
  const list = Array.isArray(payload?.articles) ? payload.articles : [];
  const items = [];
  for (const article of list) {
    const title = String(article?.title || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    const url = String(article?.url || '').trim();
    if (!title || !/^https?:\/\//i.test(url)) continue;
    const raw = String(article?.seendate || '');
    const match = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z?$/.exec(raw);
    items.push({
      title, url,
      domain: String(article?.domain || '').slice(0, 80),
      publishedAt: match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +match[6])).toISOString() : null,
      language: article?.language || null,
    });
    if (items.length >= 8) break;
  }
  return items;
}

async function newsSearch(env, url) {
  const query = String(url.searchParams.get('q') || '').trim().slice(0, 200);
  const readAt = new Date().toISOString();
  if (!query) return json(400, { ok: false, error: 'query_required', reason: 'paramètre q requis', readAt, articles: [] });
  const langRaw = String(url.searchParams.get('hl') || 'fr').toLowerCase();
  const lang = /^[a-z]{2}$/.test(langRaw) ? langRaw : 'fr';
  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${lang}&gl=FR&ceid=FR:${lang}`;
  const bingUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&setlang=${lang}`;
  const gdeltUrl = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=artlist&format=json&maxrecords=8&timespan=7d&sort=hybridrel`;
  const rssHeaders = { Accept: 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'Mozilla/5.0 (compatible; SextantAtlas/1.0)' };
  const runRss = async (source, target) => {
    try {
      const response = await fetch(target, { headers: rssHeaders, redirect: 'follow', signal: AbortSignal.timeout(6000) });
      if (!response.ok) {
        await response.body?.cancel?.().catch?.(() => {});
        return { source, ok: false, reason: `HTTP ${response.status}`, articles: [], url: target };
      }
      const articles = parseNewsRss(await response.text());
      return { source, ok: true, count: articles.length, articles, url: target };
    } catch (error) {
      return { source, ok: false, reason: String(error?.name || 'erreur').slice(0, 60), articles: [], url: target };
    }
  };
  const runGdelt = async () => {
    try {
      const response = await fetch(gdeltUrl, { headers: { Accept: 'application/json' }, redirect: 'follow', signal: AbortSignal.timeout(6000) });
      const type = response.headers.get('content-type') || '';
      const text = await response.text();
      if (!response.ok || !type.includes('json')) {
        return { source: 'GDELT DOC 2.0', ok: false, reason: type.includes('json') ? `HTTP ${response.status}` : `réponse non JSON (HTTP ${response.status})`, articles: [], url: gdeltUrl };
      }
      let payload = null;
      try { payload = JSON.parse(text); } catch { /* réponse illisible */ }
      const articles = parseGdeltArticles(payload);
      return { source: 'GDELT DOC 2.0', ok: Boolean(payload), count: articles.length, articles, url: gdeltUrl };
    } catch (error) {
      return { source: 'GDELT DOC 2.0', ok: false, reason: String(error?.name || 'erreur').slice(0, 60), articles: [], url: gdeltUrl };
    }
  };
  const sources = await Promise.all([
    runRss('Google News RSS', rssUrl),
    runRss('Bing News RSS', bingUrl),
    runGdelt(),
  ]);
  const tried = sources.map((entry) => entry.ok ? { source: entry.source, ok: true, count: entry.count } : { source: entry.source, ok: false, reason: entry.reason });
  const withArticles = sources.find((entry) => entry.articles.length);
  if (withArticles) return json(200, { ok: true, query, source: withArticles.source, readAt, url: withArticles.url, articles: withArticles.articles, tried });
  const okSources = sources.filter((entry) => entry.ok);
  if (okSources.length) return json(200, { ok: true, query, source: okSources.map((entry) => entry.source).join(' / '), readAt, url: okSources[0].url, articles: [], tried });
  return json(502, { ok: false, error: 'news_unavailable', query, readAt, articles: [], tried, reason: 'Google News RSS, Bing News RSS et GDELT DOC 2.0 n’ont pas répondu' });
}
