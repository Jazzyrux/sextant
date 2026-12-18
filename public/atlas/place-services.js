/* ATLAS — adaptateurs de services du lieu augmenté.
 *
 * Le noyau ne nomme aucun service. Ici sont enregistrés :
 * - pivots : géocodage inverse (geo.api.gouv.fr, Nominatim) ;
 * - géocodeurs directs : BAN, geo.api.gouv.fr, Nominatim ;
 * - recherche web : Wikipédia (recherche + lecture de page + coordonnées) ;
 * - analyse IA : routes du worker `/api/ai/status` et `/api/ai/insight` (alias `/api/ai`)
 *   (la clé reste côté serveur ; sans clé, status répond `no_key` en JSON et
 *   l'indisponibilité est rendue et dite) ;
 * - flux live : Open-Meteo (météo + altitude), Vigicrues (via le relais du
 *   worker), USGS (séismes), FIRMS (route existante `/api/firms`), AIS.
 */
(function (root) {
  'use strict';
  const place = root.ATLAS_PLACE;
  if (!place) return;

  const nowIso = () => new Date().toISOString();
  const lang = () => {
    const raw = (root.document?.documentElement?.lang || root.navigator?.language || 'fr').split('-')[0].toLowerCase();
    return /^[a-z]{2,3}$/.test(raw) ? raw : 'fr';
  };

  async function fetchJsonWith(url, options = {}, timeoutMs = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...options,
        headers: { Accept: 'application/json', ...(options.headers || {}) },
        signal: options.signal || controller.signal,
      });
      const contentType = response.headers.get('content-type') || '';
      const raw = await response.text();
      let data;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        throw Error(`réponse non JSON (HTTP ${response.status}, ${contentType || 'sans type'})`);
      }
      if (!response.ok) {
        const detail = data?.error || data?.reason || data?.message || `HTTP ${response.status}`;
        throw Error(typeof detail === 'string' ? detail.slice(0, 200) : `HTTP ${response.status}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function textValue(value) {
    return value == null ? '' : String(value).trim();
  }

  /* ---------- clés génériques lues dans les réponses de services ---------- */

  function nominatimKeys(data, serviceLabel, sourceUrl) {
    const keys = [];
    const address = data?.address && typeof data.address === 'object' ? data.address : {};
    const push = (type, value, label) => {
      const clean = textValue(value);
      if (clean) keys.push({ type, value: clean, label: label || clean, service: serviceLabel, sourceUrl });
    };
    const named = Object.entries(address);
    for (const [field, rawValue] of named) {
      if (Array.isArray(rawValue) || rawValue == null || typeof rawValue === 'object') continue;
      const value = textValue(rawValue);
      if (!value) continue;
      const lower = field.toLowerCase();
      const type = lower === 'postcode' ? 'postal-code'
        : lower === 'citycode' || lower === 'city_code' ? 'commune-code'
          : lower === 'country_code' ? 'country-code'
            : lower.includes('country') ? 'country-name'
              : lower === 'state' ? 'state-name'
                : lower === 'county' ? 'county-name'
                  : lower === 'city' || lower === 'town' || lower === 'village' || lower === 'municipality' ? 'place-name'
                    : `osm-${lower}`;
      push(type, value, `${field} ${value}`);
    }
    if (data?.display_name) push('place-name', data.display_name, data.display_name);
    if (data?.osm_type && data?.osm_id) push('osm-id', `${data.osm_type}/${data.osm_id}`, `${data.osm_type}/${data.osm_id}`);
    return keys;
  }

  function geoCommuneKeys(commune, serviceLabel, sourceUrl) {
    const keys = [];
    const push = (type, value, label) => {
      const clean = textValue(value);
      if (clean) keys.push({ type, value: clean, label: label || clean, service: serviceLabel, sourceUrl });
    };
    if (!commune || typeof commune !== 'object') return keys;
    push('commune-code', commune.code, `commune ${commune.nom || ''} · code ${commune.code || ''}`);
    push('place-name', commune.nom, `commune ${commune.nom || ''}`);
    for (const postal of commune.codesPostaux || []) push('postal-code', postal, `code postal ${postal}`);
    if (typeof commune.codePostal === 'string') push('postal-code', commune.codePostal, `code postal ${commune.codePostal}`);
    push('department-code', commune.codeDepartement, `département ${commune.departement?.nom || commune.codeDepartement || ''}`);
    push('department-name', commune.departement?.nom, `département ${commune.departement?.nom || ''}`);
    push('region-code', commune.codeRegion, `région ${commune.region?.nom || commune.codeRegion || ''}`);
    push('region-name', commune.region?.nom, `région ${commune.region?.nom || ''}`);
    return keys;
  }

  function geoCentre(commune) {
    const centre = commune?.centre;
    const coords = Array.isArray(centre) ? centre : centre?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const lon = Number(coords[0]), lat = Number(coords[1]);
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  }

  function queryOverlap(query, label) {
    const qTokens = String(query).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{3,}/g) || [];
    const lTokens = new Set(String(label || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{3,}/g) || []);
    if (!qTokens.length || !lTokens.size) return 0;
    return qTokens.filter(token => lTokens.has(token)).length / qTokens.length;
  }

  /* ---------- pivots (géocodage inverse) ---------- */

  place.addPivotService({
    id: 'geo-api-gouv',
    label: 'geo.api.gouv.fr (communes)',
    sourceUrl: 'https://geo.api.gouv.fr/communes',
    async reverse({ lat, lon, signal }) {
      const url = `https://geo.api.gouv.fr/communes?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&fields=nom,code,codeDepartement,codeRegion,codesPostaux,departement,region,centre&format=json`;
      const data = await fetchJsonWith(url, { signal });
      const readAt = nowIso();
      if (!Array.isArray(data) || !data.length) {
        return { status: 'empty', keys: [], extents: [], sourceUrl: url, readAt, reason: 'aucune commune renvoyée pour ce point (hors couverture du service)' };
      }
      const keys = geoCommuneKeys(data[0], 'geo.api.gouv.fr', url).map(key => ({ ...key, readAt }));
      return { status: 'ok', keys, extents: [], sourceUrl: url, readAt };
    },
  });

  place.addPivotService({
    id: 'nominatim-reverse',
    label: 'Nominatim (OpenStreetMap)',
    sourceUrl: 'https://nominatim.openstreetmap.org/reverse',
    async reverse({ lat, lon, signal }) {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1&accept-language=${lang()}`;
      const data = await fetchJsonWith(url, { signal });
      const readAt = nowIso();
      if (data?.error || !data?.address) {
        return { status: 'empty', keys: [], extents: [], sourceUrl: url, readAt, reason: data?.error || 'aucune adresse renvoyée pour ce point' };
      }
      const keys = nominatimKeys(data, 'Nominatim', url).map(key => ({ ...key, readAt }));
      return { status: 'ok', keys, extents: [], sourceUrl: url, readAt };
    },
  });

  /* ---------- géocodeurs directs (adresse ou nom) ---------- */

  place.addGeocoder({
    id: 'ban',
    label: 'BAN (api-adresse.data.gouv.fr)',
    url: 'https://api-adresse.data.gouv.fr/search/',
    async search(query, { signal } = {}) {
      const url = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(query)}&limit=5`;
      const data = await fetchJsonWith(url, { signal });
      const readAt = nowIso();
      const results = [];
      const addressLike = place.looksLikeAddress(query);
      for (const feature of data?.features || []) {
        const coords = feature?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const props = feature.properties || {};
        const keys = [];
        if (props.postcode) keys.push({ type: 'postal-code', value: String(props.postcode) });
        if (props.citycode) keys.push({ type: 'commune-code', value: String(props.citycode) });
        if (props.city) keys.push({ type: 'place-name', value: String(props.city) });
        results.push({
          lat: Number(coords[1]),
          lon: Number(coords[0]),
          label: props.label || query,
          title: props.label || query,
          keys,
          source: 'BAN',
          readAt,
          url,
          confidence: addressLike ? 0.86 : 0.48,
        });
      }
      return { status: results.length ? 'ok' : 'vide', results, url, readAt, reason: results.length ? null : 'adresse non trouvée par la BAN (hors couverture ou requête non adresse)' };
    },
  });

  place.addGeocoder({
    id: 'geo-api-gouv-search',
    label: 'geo.api.gouv.fr (communes par nom)',
    url: 'https://geo.api.gouv.fr/communes',
    async search(query, { signal } = {}) {
      const url = `https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(query)}&fields=nom,code,codeDepartement,codeRegion,codesPostaux,departement,region,centre,population&limit=5&format=json`;
      const data = await fetchJsonWith(url, { signal });
      const readAt = nowIso();
      const results = [];
      for (const commune of Array.isArray(data) ? data : []) {
        const point = geoCentre(commune);
        if (!point) continue;
        const overlap = queryOverlap(query, commune.nom);
        results.push({
          lat: point.lat,
          lon: point.lon,
          label: `${commune.nom} · ${commune.departement?.nom || ''} (${commune.code || ''})`,
          title: commune.nom,
          keys: geoCommuneKeys(commune, 'geo.api.gouv.fr', url),
          source: 'geo.api.gouv.fr',
          readAt,
          url,
          confidence: overlap >= 0.6 ? 0.82 : 0.68,
        });
      }
      return { status: results.length ? 'ok' : 'vide', results, url, readAt, reason: results.length ? null : 'aucune commune du service ne porte ce nom' };
    },
  });

  place.addGeocoder({
    id: 'nominatim-search',
    label: 'Nominatim (recherche)',
    url: 'https://nominatim.openstreetmap.org/search',
    async search(query, { signal } = {}) {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&limit=5&addressdetails=1&accept-language=${lang()}`;
      const data = await fetchJsonWith(url, { signal });
      const readAt = nowIso();
      const results = [];
      for (const item of Array.isArray(data) ? data : []) {
        const lat = Number(item.lat), lon = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const keys = nominatimKeys(item, 'Nominatim', url);
        const overlap = queryOverlap(query, item.name || item.display_name);
        results.push({
          lat,
          lon,
          label: item.display_name || query,
          title: item.name || query,
          keys,
          source: 'Nominatim',
          readAt,
          url,
          confidence: overlap >= 0.6 ? 0.76 : 0.62,
        });
      }
      return { status: results.length ? 'ok' : 'vide', results, url, readAt, reason: results.length ? null : 'aucun résultat Nominatim' };
    },
  });

  /* ---------- recherche web : pages Wikipédia lues, URL citée ---------- */

  function wikiLangList() {
    const primary = lang();
    return primary === 'en' ? ['en'] : [primary, 'en'];
  }

  async function wikipediaSearch(query, { signal } = {}) {
    const readAt = nowIso();
    let lastUrl = null;
    let lastReason = null;
    for (const code of wikiLangList()) {
      const apiUrl = `https://${code}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=5&prop=coordinates|extracts&exintro=1&explaintext=1&exchars=420&format=json&origin=*`;
      lastUrl = apiUrl;
      let data;
      try {
        data = await fetchJsonWith(apiUrl, { signal });
      } catch (error) {
        lastReason = String(error?.message || error).slice(0, 180);
        continue;
      }
      const pages = data?.query?.pages;
      const list = Array.isArray(pages) ? pages : pages && typeof pages === 'object' ? Object.values(pages) : [];
      const results = [];
      for (const page of list) {
        const coord = Array.isArray(page?.coordinates) ? page.coordinates[0] : null;
        if (!coord || !Number.isFinite(Number(coord.lat)) || !Number.isFinite(Number(coord.lon))) continue;
        const title = String(page.title || query);
        const overlap = queryOverlap(query, title);
        const normQuery = place.normalizeKey(query), normTitle = place.normalizeKey(title);
        const exact = normTitle && normTitle === normQuery;
        const strong = normTitle && (normQuery.includes(normTitle) || normTitle.includes(normQuery));
        results.push({
          lat: Number(coord.lat),
          lon: Number(coord.lon),
          label: title,
          title,
          extract: String(page.extract || '').replace(/\s+/g, ' ').slice(0, 420),
          url: `https://${code}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
          apiUrl,
          source: `Wikipédia (${code})`,
          readAt,
          rank: Number(page.index) || 99,
          confidence: exact ? 0.9 : strong ? 0.82 : overlap >= 0.6 ? 0.72 : 0.55,
        });
      }
      if (results.length) {
        results.sort((a, b) => (b.confidence - a.confidence) || (a.rank - b.rank));
        return { status: 'ok', results, url: apiUrl, readAt, reason: null };
      }
      lastReason = 'aucune page géolocalisée trouvée';
    }
    return { status: 'vide', results: [], url: lastUrl, readAt, reason: lastReason || 'aucune page Wikipédia géolocalisée' };
  }

  place.addNameWebSearch({
    id: 'wikipedia',
    label: 'Wikipédia (recherche et lecture de page)',
    url: 'https://www.wikipedia.org/',
    search: (query, options) => wikipediaSearch(query, options),
  });

  /* ---------- seconde source d'actualité : Google News RSS / GDELT + NASA EONET ---------- */

  function tokensOf(text) {
    return String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{3,}/g) || [];
  }

  async function locateNewsTitle(title, query, signal) {
    // Le géocodage BAN est tenté sur le titre ; on ne retient un point que si
    // le libellé partage assez de mots avec la requête et le titre lus.
    const reference = `${query} ${title}`;
    const searchUrl = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(title.slice(0, 180))}&limit=3`;
    let data;
    try {
      data = await fetchJsonWith(searchUrl, { signal }, 6000);
    } catch {
      return null;
    }
    for (const feature of data?.features || []) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const props = feature.properties || {};
      const label = String(props.label || props.name || title);
      const overlap = queryOverlap(reference, `${label} ${props.city || ''}`);
      if (overlap < 0.6) continue;
      return {
        lat: Number(coords[1]),
        lon: Number(coords[0]),
        label,
        keys: [
          ...(props.postcode ? [{ type: 'postal-code', value: String(props.postcode) }] : []),
          ...(props.citycode ? [{ type: 'commune-code', value: String(props.citycode) }] : []),
          ...(props.city ? [{ type: 'place-name', value: String(props.city) }] : []),
        ],
        geocoder: 'BAN',
        geocodeUrl: searchUrl,
        confidence: Math.round(Math.min(0.72, 0.56 + overlap * 0.2) * 100) / 100,
      };
    }
    return null;
  }

  async function newsActualitesSearch(query, { signal } = {}) {
    const readAt = nowIso();
    const relay = `/api/atlas/news?q=${encodeURIComponent(query)}&hl=${encodeURIComponent(lang())}`;
    let data;
    try {
      data = await fetchJsonWith(relay, { signal }, 9500);
    } catch (error) {
      return { status: 'indisponible', results: [], url: relay, readAt, reason: String(error?.message || error).slice(0, 160) };
    }
    const articles = Array.isArray(data?.articles) ? data.articles : [];
    const sources = articles
      .filter(article => article?.url)
      .slice(0, 8)
      .map(article => ({ title: article.title || null, url: article.url, domain: article.domain || null, publishedAt: article.publishedAt || null }));
    if (!articles.length) {
      return { status: 'vide', results: [], sources, url: data?.url || relay, readAt, reason: data?.reason || 'aucun article récent' };
    }
    const sourceLabel = data.source || 'actualités';
    const results = [];
    const seen = new Set();
    for (const article of articles.slice(0, 3)) {
      if (!article?.url) continue;
      const point = await locateNewsTitle(article.title, query, signal);
      if (!point) continue;
      const id = point.lat.toFixed(3) + ',' + point.lon.toFixed(3);
      if (seen.has(id)) continue;
      seen.add(id);
      results.push({
        lat: point.lat,
        lon: point.lon,
        label: article.title,
        title: article.title,
        extract: `${point.label} · ${sourceLabel}${article.domain ? ' · ' + article.domain : ''}${article.publishedAt ? ' · ' + article.publishedAt : ''}`,
        url: article.url,
        apiUrl: data.url || relay,
        keys: point.keys,
        source: `${sourceLabel} + ${point.geocoder}`,
        readAt,
        confidence: point.confidence,
      });
    }
    return {
      status: 'ok',
      results,
      sources,
      url: data.url || relay,
      readAt,
      reason: results.length ? null : `${articles.length} article(s) lu(s), lieu non localisé par géocodage du titre`,
      articles,
    };
  }

  place.addNameWebSearch({
    id: 'actualites',
    label: 'Actualités (Google News RSS, Bing News RSS, GDELT via relais)',
    url: '/api/atlas/news',
    search: (query, options) => newsActualitesSearch(query, options),
  });

  async function eonetSearch(query, { signal } = {}) {
    const readAt = nowIso();
    const apiUrl = 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=30';
    let data;
    try {
      data = await fetchJsonWith(apiUrl, { signal }, 8000);
    } catch (error) {
      return { status: 'indisponible', results: [], url: apiUrl, readAt, reason: String(error?.message || error).slice(0, 160) };
    }
    const events = Array.isArray(data?.events) ? data.events : [];
    const results = [];
    for (const event of events) {
      const title = String(event?.title || '').trim();
      if (!title) continue;
      const overlap = queryOverlap(query, title);
      if (overlap < 0.34) continue;
      const geometries = Array.isArray(event.geometry) ? event.geometry : [];
      const last = geometries[geometries.length - 1];
      const coords = last?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lon = Number(coords[0]), lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const category = event.categories?.[0]?.title || 'événement';
      const sourceUrl = event.sources?.find((entry) => entry?.url)?.url || null;
      const exact = overlap >= 0.999;
      const strong = overlap >= 0.6;
      results.push({
        lat, lon,
        label: title,
        title,
        extract: `${category} · ${last?.date || readAt} · événement ouvert NASA EONET${sourceUrl ? ' · source ' + sourceUrl : ''}`,
        url: sourceUrl,
        apiUrl,
        source: 'NASA EONET (événements récents)',
        readAt,
        confidence: exact ? 0.8 : strong ? 0.72 : 0.62,
        date: last?.date || readAt,
        overlap,
      });
    }
    results.sort((a, b) => (b.overlap - a.overlap) || String(b.date).localeCompare(String(a.date)));
    return {
      status: results.length ? 'ok' : 'vide',
      results: results.slice(0, 6),
      url: apiUrl,
      readAt,
      reason: results.length ? null : 'aucun événement récent NASA EONET ne porte ce nom',
    };
  }

  place.addNameWebSearch({
    id: 'eonet',
    label: 'Événements récents (NASA EONET, source citée)',
    url: 'https://eonet.gsfc.nasa.gov/',
    search: (query, options) => eonetSearch(query, options),
  });

  /* ---------- analyse par IA : routes existantes du dépôt ---------- */

  const AI_STATUS = '/api/ai/status';
  const AI_INSIGHT = '/api/ai/insight';

  async function aiStatus(signal) {
    const readAt = nowIso();
    let response;
    try {
      response = await fetch(AI_STATUS, { headers: { Accept: 'application/json' }, signal });
    } catch (error) {
      return {
        available: false,
        reason: `route ${AI_STATUS} injoignable (${String(error?.message || error).slice(0, 120)})`,
        endpoint: AI_STATUS, readAt,
      };
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('json')) {
      return {
        available: false,
        reason: `route ${AI_STATUS} non servie (HTTP ${response.status}, ${contentType || 'sans JSON'}) : aucune clé IA accessible depuis ce site`,
        endpoint: AI_STATUS, readAt,
      };
    }
    let data = null;
    try { data = await response.json(); } catch { /* corps illisible */ }
    if (!response.ok) {
      return { available: false, reason: `route ${AI_STATUS} en échec (HTTP ${response.status})`, endpoint: AI_STATUS, readAt };
    }
    if (!data?.configured) {
      const missing = Array.isArray(data?.missing) && data.missing.length ? ` — clés manquantes : ${data.missing.join(', ')}` : '';
      const state = data?.error === 'no_key' ? 'no_key' : (data?.note || 'fournisseur non configuré');
      return {
        available: false,
        reason: `aucune clé IA configurée côté serveur (${state})${missing}`,
        endpoint: AI_STATUS, readAt, model: data?.model || null,
      };
    }
    return {
      available: true,
      model: data?.model || 'inconnu',
      provider: data?.providerId || data?.provider || null,
      providerLabel: data?.label || null,
      mode: data?.mode || data?.state || (data?.keyless ? 'keyless' : data?.configured ? 'key' : null),
      state: data?.state || data?.mode || null,
      reachable: data?.reachable,
      note: data?.hint || null,
      endpoint: AI_INSIGHT, readAt,
    };
  }

  function parseAiProposals(text, fallbackSource) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const candidates = [raw];
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) candidates.unshift(fenced[1]);
    const braced = raw.match(/\{[\s\S]*\}/);
    if (braced) candidates.push(braced[0]);
    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate);
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.proposals) ? parsed.proposals : parsed?.lat != null ? [parsed] : [];
        if (list.length) {
          return list.map(item => ({
            name: item.name || item.label || item.title || null,
            lat: Number(item.lat ?? item.latitude),
            lon: Number(item.lon ?? item.longitude ?? item.lng),
            justification: item.justification || item.reason || item.why || '',
            confidence: item.confidence ?? item.confiance ?? 0.5,
            sourceUrl: item.sourceUrl || item.source || fallbackSource || null,
            keys: Array.isArray(item.keys) ? item.keys : [],
          }));
        }
      } catch { /* essaye la forme suivante */ }
    }
    const pair = raw.match(/(-?\d{1,2}\.\d{2,})\s*[,;]\s*(-?\d{1,3}\.\d{2,})/);
    if (pair) {
      const lat = Number(pair[1]), lon = Number(pair[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return [{ name: null, lat, lon, justification: raw.slice(0, 300), confidence: 0.45, sourceUrl: fallbackSource || null, keys: [] }];
      }
    }
    return [];
  }

  async function aiResolve(text, context = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 8000);
    const onAbort = () => controller.abort();
    if (context.signal) {
      if (context.signal.aborted) controller.abort();
      else context.signal.addEventListener('abort', onAbort, { once: true });
    }
    const signal = controller.signal;
    try {
      const status = await aiStatus(signal);
      if (!status.available) {
        return { available: false, reason: status.reason, endpoint: status.endpoint, readAt: status.readAt, proposals: [] };
      }
      const sourcesLues = (context.sourcesLues || []).filter(s => s && (s.url || s.title)).slice(0, 8);
      const candidats = (context.candidates || []).slice(0, 8);
      const contextForModel = {
        texte: String(text).slice(0, 300),
        typesAcceptes: ['commune', 'site', 'bâtiment', 'événement', 'pays'],
        clesDuPivot: (context.pivot?.keys || []).slice(0, 12).map(k => `${k.type}: ${k.value}`),
        candidats: candidats.map(c => ({ nom: c.label || c.name || null, lat: c.lat ?? null, lon: c.lon ?? null, source: c.source || null, url: c.url || null, confiance: c.confidence ?? null })),
        sourcesLues: sourcesLues.map(s => ({ titre: s.title || s.label || null, url: s.url || null, source: s.source || null })),
      };
      const prompt = [
        `Associe la requête « ${String(text).slice(0, 300)} » à un lieu ou une entité géographique.`,
        'Réponds uniquement par un JSON strict, sans texte autour :',
        '{"name":"nom du lieu ou de l’entité","type":"commune|site|bâtiment|événement|pays","lat":nombre ou null,"lon":nombre ou null,"justification":"justification courte","confidence":nombre de 0 à 100,"source":"source lue","sourceUrl":"URL d’une source lue ou null"}',
        'N’invente aucune coordonnée : mets lat et lon à null si tu ne les connais pas.',
        'Cite une source de sourcesLues si tu en utilises une ; ne fabrique aucune URL.',
      ].join('\n');
      const started = Date.now();
      let response;
      try {
        response = await fetch(AI_INSIGHT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ prompt, context: contextForModel }),
          signal,
        });
      } catch (error) {
        const reason = timedOut || error?.name === 'AbortError'
          ? 'analyse IA abandonnée après 8 s'
          : `route IA ${AI_INSIGHT} injoignable (${String(error?.message || error).slice(0, 120)})`;
        return { available: false, reason, endpoint: AI_INSIGHT, readAt: nowIso(), proposals: [], timedOut };
      }
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('json')) {
        return {
          available: false,
          reason: `route IA ${AI_INSIGHT} non servie (HTTP ${response.status}, ${contentType || 'sans JSON'})`,
          endpoint: AI_INSIGHT, readAt: nowIso(), proposals: [],
        };
      }
      let data = null;
      try { data = await response.json(); } catch { /* corps illisible */ }
      if (!data) {
        return { available: false, reason: `réponse IA ${AI_INSIGHT} illisible`, endpoint: AI_INSIGHT, readAt: nowIso(), proposals: [] };
      }
      if (!response.ok) {
        const reason = data?.error || `HTTP ${response.status}`;
        return {
          available: false,
          reason: `${reason}${data?.code ? ' (' + data.code + ')' : ''}`,
          endpoint: AI_INSIGHT, readAt: nowIso(), proposals: [], attempts: data?.attempts || null,
        };
      }
      const candidateUrl = (context.candidates || []).find(c => c?.url)?.url || null;
      const fallbackUrl = (sourcesLues.find(s => /^https?:\/\//i.test(String(s.url || '')))?.url) || candidateUrl;
      let analysis = null;
      if (data?.analysis && typeof data.analysis === 'object') {
        analysis = {
          name: data.analysis.name || null,
          type: data.analysis.type || null,
          lat: data.analysis.lat ?? null,
          lon: data.analysis.lon ?? null,
          justification: data.analysis.justification || null,
          confidence: Number(data.analysis.confidence),
          source: data.analysis.source || null,
          sourceUrl: data.analysis.sourceUrl || null,
        };
      }
      let proposals = [];
      if (analysis && Number.isFinite(Number(analysis.lat)) && Number.isFinite(Number(analysis.lon))) {
        const rawConf = Number(analysis.confidence);
        const confidence = Number.isFinite(rawConf) ? (rawConf > 1 ? rawConf / 100 : rawConf) : 0.5;
        proposals = [{
          name: analysis.name,
          type: analysis.type,
          lat: Number(analysis.lat), lon: Number(analysis.lon),
          justification: analysis.justification || '',
          confidence,
          source: analysis.source || null,
          sourceUrl: analysis.sourceUrl || fallbackUrl || null,
          keys: [],
        }];
      } else if (!analysis) {
        proposals = parseAiProposals(data?.text, fallbackUrl).map(p => ({
          ...p,
          confidence: Number(p.confidence) > 1 ? Number(p.confidence) / 100 : Number(p.confidence),
        }));
      }
      return {
        available: true,
        model: data?.model || status.model,
        provider: data?.providerId || data?.provider || status.provider || null,
        providerLabel: data?.label || status.providerLabel || null,
        mode: data?.mode || data?.state || status.mode || null,
        state: data?.state || data?.mode || status.state || null,
        endpoint: AI_INSIGHT,
        sourceUrl: analysis?.sourceUrl || fallbackUrl || null,
        readAt: nowIso(),
        ms: Date.now() - started,
        extraction: data?.extraction || null,
        analysis,
        proposals,
        rawText: analysis ? undefined : String(data?.text || '').slice(0, 600),
      };
    } finally {
      clearTimeout(timer);
      if (context.signal) context.signal.removeEventListener('abort', onAbort);
    }
  }

  place.addAiService({
    id: 'serveur-ai',
    label: 'analyse IA (route /api/ai du serveur)',
    endpoint: AI_INSIGHT,
    resolve: aiResolve,
  });

  /* ---------- flux live du point ---------- */

  const WEATHER_CODES = {
    0: 'ciel dégagé', 1: 'éclaircies', 2: 'partiellement nuageux', 3: 'couvert',
    45: 'brouillard', 48: 'brouillard givrant', 51: 'bruine légère', 53: 'bruine', 55: 'bruine dense',
    56: 'bruine verglaçante', 57: 'bruine verglaçante dense', 61: 'pluie faible', 63: 'pluie', 65: 'pluie forte',
    66: 'pluie verglaçante', 67: 'pluie verglaçante forte', 71: 'neige faible', 73: 'neige', 75: 'neige forte',
    77: 'grains de neige', 80: 'averses faibles', 81: 'averses', 82: 'averses violentes',
    85: 'averses de neige', 86: 'averses de neige fortes', 95: 'orage', 96: 'orage avec grêle', 99: 'orage avec grêle forte',
  };

  place.addFluxProvider({
    id: 'open-meteo',
    label: 'Météo et altitude (Open-Meteo)',
    sourceUrl: 'https://open-meteo.com/',
    async fetch({ lat, lon, signal }) {
      const readAt = nowIso();
      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m,precipitation&timezone=auto`;
      const elevationUrl = `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`;
      const [weather, elevation] = await Promise.all([
        fetchJsonWith(weatherUrl, { signal }),
        fetchJsonWith(elevationUrl, { signal }).catch(error => ({ _error: String(error?.message || error).slice(0, 120) })),
      ]);
      const current = weather?.current || {};
      const items = [];
      if (current.temperature_2m != null) items.push({ title: 'Température', detail: `${current.temperature_2m} °C` });
      if (current.weather_code != null) items.push({ title: 'Temps', detail: `${WEATHER_CODES[current.weather_code] || 'code'} (${current.weather_code})` });
      if (current.wind_speed_10m != null) items.push({ title: 'Vent', detail: `${current.wind_speed_10m} km/h` });
      if (current.precipitation != null) items.push({ title: 'Précipitations', detail: `${current.precipitation} mm` });
      const elevationM = Array.isArray(elevation?.elevation) ? elevation.elevation[0] : null;
      if (elevationM != null && Number.isFinite(Number(elevationM))) {
        items.push({ title: 'Altitude', detail: `${Math.round(Number(elevationM))} m` });
      } else if (elevation?._error) {
        items.push({ title: 'Altitude', detail: `indisponible (${elevation._error})` });
      }
      const summary = items.map(item => `${item.title} ${item.detail}`).join(' · ');
      return {
        status: items.length ? 'ok' : 'empty',
        readAt: current.time || readAt,
        sourceUrl: weatherUrl,
        coverage: { kind: 'world' },
        summary: `relevé à ${readAt} · ${summary || 'aucune mesure renvoyée'}`,
        items: items.map(item => ({ ...item, date: current.time || readAt, url: null })),
        reason: items.length ? null : 'aucune mesure météo renvoyée par Open-Meteo',
      };
    },
  });

  function geojsonRings(geometry) {
    if (!geometry || !geometry.coordinates) return null;
    const type = geometry.type;
    if (type === 'Polygon' || type === 'MultiPolygon') return place.shapeRings({ geometry });
    return null;
  }

  function lineDistanceKm(geometry, lat, lon) {
    const coords = geometry?.coordinates;
    const type = geometry?.type || '';
    const lines = type === 'LineString' ? [coords]
      : type === 'MultiLineString' ? (coords || [])
        : type === 'Polygon' ? (coords || [])
          : type === 'MultiPolygon' ? (coords || []).flat()
            : [];
    const kx = 111.32 * Math.cos(lat * Math.PI / 180), ky = 110.54;
    let best = Infinity;
    for (const line of lines) {
      for (let i = 1; i < line.length; i += 1) {
        const ax = (line[i - 1][0] - lon) * kx, ay = (line[i - 1][1] - lat) * ky;
        const bx = (line[i][0] - lon) * kx, by = (line[i][1] - lat) * ky;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < best) best = d;
      }
    }
    return Number.isFinite(best) ? best : null;
  }

  function geometryBBox(geometry) {
    const rings = place.shapeRings({ geometry });
    if (rings) {
      let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
      for (const ring of rings) for (const [lon, lat] of ring) {
        minLon = Math.min(minLon, lon); maxLon = Math.max(maxLon, lon);
        minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
      }
      return [minLon, minLat, maxLon, maxLat];
    }
    // Lignes ou points : parcours générique des coordonnées.
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    const walk = value => {
      if (!Array.isArray(value)) return;
      if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
        minLon = Math.min(minLon, value[0]); maxLon = Math.max(maxLon, value[0]);
        minLat = Math.min(minLat, value[1]); maxLat = Math.max(maxLat, value[1]);
        return;
      }
      for (const item of value) walk(item);
    };
    walk(geometry.coordinates);
    return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
  }

  place.addFluxProvider({
    id: 'vigicrues',
    label: 'Vigilance crues (Vigicrues, via relais)',
    sourceUrl: 'https://www.vigicrues.gouv.fr/',
    async fetch({ lat, lon, signal }) {
      const readAt = nowIso();
      const target = 'https://www.vigicrues.gouv.fr/services/InfoVigiCru.geojson';
      const relay = `/api/atlas/wfs?url=${encodeURIComponent(target)}`;
      let data;
      try {
        data = await fetchJsonWith(relay, { signal }, 12000);
      } catch (error) {
        return {
          status: 'unavailable', readAt, sourceUrl: relay, coverage: null,
          reason: `relais ${relay} en échec (${String(error?.message || error).slice(0, 140)})`,
          items: [],
        };
      }
      const features = Array.isArray(data?.features) ? data.features : [];
      if (!features.length) {
        return { status: 'empty', readAt, sourceUrl: relay, coverage: null, summary: 'aucun tronçon renvoyé par Vigicrues', items: [], reason: 'service vide' };
      }
      let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
      for (const feature of features) {
        const box = geometryBBox(feature.geometry);
        if (!box) continue;
        minLon = Math.min(minLon, box[0]); minLat = Math.min(minLat, box[1]);
        maxLon = Math.max(maxLon, box[2]); maxLat = Math.max(maxLat, box[3]);
      }
      let bbox = null;
      if (Array.isArray(data?.bbox) && data.bbox.length === 4 && data.bbox.every(Number.isFinite)) {
        bbox = data.bbox.map(Number);
      } else if (Number.isFinite(minLon)) {
        bbox = [minLon, minLat, maxLon, maxLat];
      }
      const coverage = bbox ? { kind: 'bbox', bbox, label: 'emprise déclarée du jeu Vigicrues' } : { kind: 'world' };
      if (bbox && (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3])) {
        return {
          status: 'outside', readAt, sourceUrl: relay, coverage,
          reason: `point hors de l’emprise déclarée ([${bbox[0].toFixed(2)}, ${bbox[1].toFixed(2)}] – [${bbox[2].toFixed(2)}, ${bbox[3].toFixed(2)}])`,
          items: [],
        };
      }
      const nearRadiusKm = 15;
      const near = [];
      features.forEach((feature, index) => {
        const rings = geojsonRings(feature.geometry);
        const inside = rings ? place.pointInRings(rings, lon, lat) : false;
        const type = feature.geometry?.type || '';
        const lineKm = /LineString/.test(type) ? lineDistanceKm(feature.geometry, lat, lon) : null;
        let distanceKm = inside ? 0 : lineKm;
        if (distanceKm == null) {
          const box = geometryBBox(feature.geometry);
          if (!box) return;
          const centerLon = (box[0] + box[2]) / 2, centerLat = (box[1] + box[3]) / 2;
          distanceKm = Math.hypot((centerLon - lon) * Math.cos(lat * Math.PI / 180), centerLat - lat) * 111.32;
        }
        if (!inside && distanceKm > nearRadiusKm) return;
        const props = feature.properties || {};
        const label = props.lbentcru || props.LbEntCru || props.nom || props.name || props.troncon || `tronçon ${index + 1}`;
        const level = props.NivInfViCr ?? props.niveau ?? props.level ?? props.NivViCr ?? null;
        near.push({
          title: String(label),
          detail: level != null ? `niveau ${level}` : 'tronçon surveillé',
          date: readAt,
          distanceKm: Math.round(distanceKm * 10) / 10,
          inside,
        });
      });
      near.sort((a, b) => Number(b.inside) - Number(a.inside) || a.distanceKm - b.distanceKm);
      const items = near.slice(0, 6).map(item => ({
        title: item.title,
        detail: `${item.detail}${item.inside ? ' · point dans le polygone du tronçon' : ' · tracé à ' + item.distanceKm + ' km'}`,
        date: item.date,
        url: target,
      }));
      if (!items.length) {
        return {
          status: 'empty', readAt, sourceUrl: relay, coverage,
          summary: `aucun tronçon Vigicrues à moins de ${nearRadiusKm} km du point (${features.length} tronçons lus)`,
          reason: `aucun tronçon dans l’emprise du point (rayon ${nearRadiusKm} km)`, items: [],
        };
      }
      if (near.length > items.length) items.push({ title: '…', detail: `${near.length - items.length} autre(s) tronçon(s) dans l’emprise (affichage limité à ${items.length})`, date: readAt, url: null });
      return {
        status: 'ok', readAt, sourceUrl: relay, coverage,
        summary: `${near.length} tronçon(s) à moins de ${nearRadiusKm} km du tracé sur ${features.length} lus`,
        items,
      };
    },
  });

  place.addFluxProvider({
    id: 'usgs-earthquakes',
    label: 'Séismes des dernières 24 h (USGS)',
    sourceUrl: 'https://earthquake.usgs.gov/',
    async fetch({ lat, lon, signal }) {
      const readAt = nowIso();
      const url = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
      let data;
      try {
        data = await fetchJsonWith(url, { signal }, 10000);
      } catch (error) {
        return { status: 'unavailable', readAt, sourceUrl: url, coverage: { kind: 'world' }, reason: String(error?.message || error).slice(0, 160), items: [] };
      }
      const radiusKm = Math.ceil(Math.PI * 6371); // aucun plafond applicatif : tout le globe
      const features = Array.isArray(data?.features) ? data.features : [];
      const near = [];
      for (const feature of features) {
        const coords = feature?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const evLon = Number(coords[0]), evLat = Number(coords[1]);
        if (!Number.isFinite(evLat) || !Number.isFinite(evLon)) continue;
        const q = Math.sin((evLat - lat) * Math.PI / 360) ** 2 +
          Math.cos(lat * Math.PI / 180) * Math.cos(evLat * Math.PI / 180) * Math.sin((evLon - lon) * Math.PI / 360) ** 2;
        const distanceKm = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, q)));
        if (distanceKm > radiusKm) continue;
        const props = feature.properties || {};
        near.push({
          title: `Séisme M ${props.mag != null ? props.mag : '?'} · ${props.place || 'lieu non nommé'}`,
          detail: `à ${Math.round(distanceKm)} km · ${props.mag != null ? 'magnitude ' + props.mag : 'magnitude inconnue'}${props.tsunami ? ' · alerte tsunami' : ''}`,
          date: props.time ? new Date(props.time).toISOString() : readAt,
          url: props.url || url,
          magnitude: Number(props.mag) || 0,
        });
      }
      near.sort((a, b) => b.magnitude - a.magnitude);
      const readFeedAt = data?.metadata?.generated ? new Date(data.metadata.generated).toISOString() : readAt;
      if (!near.length) {
        return {
          status: 'empty', readAt: readFeedAt, sourceUrl: url, coverage: { kind: 'world' },
          summary: `aucun séisme proche (${features.length} événements mondiaux sur 24 h lus)`,
          reason: 'aucun événement proche',
          items: [],
        };
      }
      const items = near.slice(0, 6).map(({ magnitude, ...rest }) => rest);
      if (near.length > items.length) items.push({ title: '…', detail: `${near.length - items.length} autre(s) séisme(s) plus lointain(s) (affichage limité à ${items.length})`, date: readFeedAt, url: url });
      return {
        status: 'ok', readAt: readFeedAt, sourceUrl: url, coverage: { kind: 'world' },
        summary: `${near.length} séisme(s) dans ${radiusKm} km · flux mondial ${features.length} événements sur 24 h`,
        items,
      };
    },
  });

  place.addFluxProvider({
    id: 'firms',
    label: 'Feux actifs (FIRMS, via le worker)',
    sourceUrl: 'https://firms.modaps.eosdis.nasa.gov/',
    async fetch({ lat, lon, signal }) {
      const readAt = nowIso();
      const radiusKm = 150;
      const route = `/api/firms?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&radius=${radiusKm}`;
      let response;
      try {
        response = await fetch(route, { headers: { Accept: 'application/json' }, signal });
      } catch (error) {
        return { status: 'unavailable', readAt, sourceUrl: '/api/firms', coverage: { kind: 'world' }, reason: `route /api/firms injoignable (${String(error?.message || error).slice(0, 120)})`, items: [] };
      }
      const contentType = response.headers.get('content-type') || '';
      let data = null;
      if (contentType.includes('json')) {
        try { data = await response.json(); } catch { /* corps illisible */ }
      }
      if (!response.ok || !data) {
        const missing = Array.isArray(data?.missing) && data.missing.length ? ` (poser ${data.missing.join(', ')})` : '';
        const reason = data?.error === 'no_key'
          ? `clé FIRMS absente côté serveur : ${data.error}${missing} — la route /api/firms est servie mais ne lit rien sans clé`
          : data?.error
            ? `route /api/firms : ${data.error}${data.reason ? ' — ' + data.reason : ''}`
            : contentType.includes('json')
              ? `route /api/firms en échec (HTTP ${response.status})`
              : `route /api/firms non servie (HTTP ${response.status}, ${contentType || 'sans JSON'})`;
        return {
          status: 'unavailable', readAt, sourceUrl: '/api/firms', coverage: { kind: 'world' },
          reason,
          items: [],
        };
      }
      const fires = Array.isArray(data.fires) ? data.fires : [];
      const radius = Number(data.radiusKm) || radiusKm;
      const coverage = data.bbox ? { kind: 'bbox', bbox: data.bbox, label: 'emprise interrogée autour du point' } : { kind: 'world' };
      const near = [];
      for (const fire of fires) {
        const fLat = Number(fire.latitude ?? fire.lat);
        const fLon = Number(fire.longitude ?? fire.lon);
        if (!Number.isFinite(fLat) || !Number.isFinite(fLon)) continue;
        const q = Math.sin((fLat - lat) * Math.PI / 360) ** 2 +
          Math.cos(lat * Math.PI / 180) * Math.cos(fLat * Math.PI / 180) * Math.sin((fLon - lon) * Math.PI / 360) ** 2;
        const distanceKm = Number.isFinite(Number(fire.distanceKm))
          ? Number(fire.distanceKm)
          : 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, q)));
        if (distanceKm > radius) continue;
        near.push({
          title: fire.satellite || fire.source || 'Feu actif',
          detail: `à ${Math.round(distanceKm * 10) / 10} km${fire.confidence ? ' · confiance ' + fire.confidence : ''}${fire.frp != null ? ' · FRP ' + fire.frp + ' MW' : ''}${fire.acq_date ? ' · ' + fire.acq_date + (fire.acq_time ? ' ' + fire.acq_time + ' UTC' : '') : ''}`,
          date: fire.acq_date || readAt,
          url: 'https://firms.modaps.eosdis.nasa.gov/',
          distanceKm,
        });
      }
      near.sort((a, b) => a.distanceKm - b.distanceKm);
      const fetchedAt = data.fetchedAt ? new Date(data.fetchedAt).toISOString() : readAt;
      const readCount = Number.isFinite(Number(data.readCount)) ? Number(data.readCount) : fires.length;
      if (!near.length) {
        return {
          status: 'empty', readAt: fetchedAt, sourceUrl: route, coverage,
          summary: `aucun feu actif dans ${radius} km (${readCount} détection(s) lue(s) dans l’emprise, sur 24 h)`,
          reason: `aucun foyer dans ${radius} km`,
          items: [],
        };
      }
      const items = near.slice(0, 6).map(({ distanceKm, ...rest }) => rest);
      if (near.length > items.length) items.push({ title: '…', detail: `${near.length - items.length} autre(s) foyer(s) dans ${radius} km (affichage limité à ${items.length})`, date: fetchedAt, url: null });
      return {
        status: 'ok', readAt: fetchedAt, sourceUrl: route, coverage,
        summary: `${near.length} feu(x) actif(s) dans ${radius} km (${readCount} détection(s) lue(s) dans l'emprise, sur 24 h)`,
        items,
      };
    },
  });

  place.addFluxProvider({
    id: 'ais',
    label: 'Navires AIS (temps réel, Digitraffic sans clé)',
    sourceUrl: 'https://www.digitraffic.fi/en/marine-traffic',
    async fetch({ lat, lon, signal }) {
      const readAt = nowIso();
      const bbox = [19, 58.8, 32, 66];
      const coverage = { kind: 'bbox', bbox, label: 'eaux finlandaises et Baltique (Digitraffic)' };
      if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) {
        return {
          status: 'outside', readAt, sourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/locations', coverage,
          reason: 'point hors de l’emprise Digitraffic (eaux finlandaises / Baltique) — le flux AIS mondial à clé (Open Waters) exige un relais serveur de streaming, non activé',
          items: [],
        };
      }
      const radiusKm = 50;
      const url = `https://meri.digitraffic.fi/api/ais/v1/locations?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&radius=${radiusKm}`;
      let data;
      try {
        data = await fetchJsonWith(url, { signal, headers: { 'Digitraffic-User': 'Sextant-Atlas/1.0' } }, 10000);
      } catch (error) {
        return {
          status: 'unavailable', readAt, sourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/locations', coverage,
          reason: `Digitraffic AIS en échec (${String(error?.message || error).slice(0, 140)})`,
          items: [],
        };
      }
      const features = Array.isArray(data?.features) ? data.features : [];
      const near = [];
      for (const feature of features) {
        const coords = feature?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const vLon = Number(coords[0]), vLat = Number(coords[1]);
        if (!Number.isFinite(vLat) || !Number.isFinite(vLon)) continue;
        const q = Math.sin((vLat - lat) * Math.PI / 360) ** 2 +
          Math.cos(lat * Math.PI / 180) * Math.cos(vLat * Math.PI / 180) * Math.sin((vLon - lon) * Math.PI / 360) ** 2;
        const distanceKm = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, q)));
        if (distanceKm > radiusKm) continue;
        const props = feature.properties || {};
        const mmsi = props.mmsi ?? feature.mmsi ?? null;
        const date = Number.isFinite(Number(props.timestampExternal))
          ? new Date(Number(props.timestampExternal)).toISOString() : readAt;
        near.push({
          title: mmsi != null ? `Navire MMSI ${mmsi}` : 'Navire AIS',
          detail: `${props.sog != null ? props.sog + ' nœuds' : 'vitesse inconnue'}${props.cog != null ? ' · cap ' + props.cog + '°' : ''} · à ${Math.round(distanceKm * 10) / 10} km${props.navStat != null ? ' · statut ' + props.navStat : ''}`,
          date, url, distanceKm,
        });
      }
      near.sort((a, b) => a.distanceKm - b.distanceKm);
      const readFeedAt = data?.dataUpdatedTime || readAt;
      if (!near.length) {
        return {
          status: 'empty', readAt: readFeedAt, sourceUrl: url, coverage,
          summary: `aucun navire AIS dans ${radiusKm} km (${features.length} navire(s) lu(s))`,
          reason: `aucun navire dans ${radiusKm} km`,
          items: [],
        };
      }
      const items = near.slice(0, 6).map(({ distanceKm, ...rest }) => rest);
      if (near.length > items.length) items.push({ title: '…', detail: `${near.length - items.length} autre(s) navire(s) dans ${radiusKm} km (affichage limité à ${items.length})`, date: readFeedAt, url });
      return {
        status: 'ok', readAt: readFeedAt, sourceUrl: url, coverage,
        summary: `${near.length} navire(s) AIS dans ${radiusKm} km sur ${features.length} lus`,
        items,
      };
    },
  });

  root.ATLAS_PLACE_SERVICES = {
    services: () => place.counts(),
  };
})(typeof window !== 'undefined' ? window : globalThis);
