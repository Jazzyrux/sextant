/* ATLAS — index déclaré des couches interrogeables au point.
 *
 * Chaque entrée déclare son emprise, ses types de clés, sa géométrie et un
 * lecteur limité au point. Le moteur du lieu parcourt cet index, compare les
 * types de clés et les emprises, puis joint les enregistrements par clé,
 * appartenance à la géométrie ou proximité déclarée. Aucun nom de couche
 * n'est écrit dans le moteur.
 */
(function (root) {
  'use strict';

  const place = root.ATLAS_PLACE;
  if (!place) return;

  const nowIso = () => new Date().toISOString();
  const cache = new Map();
  const METRO = [-5.6, 41.0, 10.0, 51.6];
  const WORLD = null;
  const R_EARTH = 6371008.8;

  function cached(key, loader) {
    if (!cache.has(key)) {
      const promise = Promise.resolve().then(loader);
      cache.set(key, promise);
      promise.catch(() => { if (cache.get(key) === promise) cache.delete(key); });
    }
    return cache.get(key);
  }

  async function fetchJson(url, options = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const external = options.signal || null;
    const onAbort = () => controller.abort();
    if (external) {
      if (external.aborted) controller.abort();
      else external.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        cache: options.cache || 'no-cache',
        headers: { Accept: 'application/json', ...(options.headers || {}) },
      });
      const raw = await response.text();
      let data;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        throw new Error(`réponse non JSON (HTTP ${response.status})`);
      }
      if (!response.ok) {
        const detail = data?.error?.message || data?.message || data?.reason || `HTTP ${response.status}`;
        throw new Error(typeof detail === 'string' ? detail.slice(0, 180) : `HTTP ${response.status}`);
      }
      return data;
    } finally {
      clearTimeout(timer);
      if (external) external.removeEventListener('abort', onAbort);
    }
  }

  function localJson(path) {
    return cached('json:' + path, async () => {
      const response = await fetch('/atlas/referentiels/' + path, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status} sur /atlas/referentiels/${path}`);
      return response.json();
    });
  }

  function haversineM(lat1, lon1, lat2, lon2) {
    const p1 = (lat1 * Math.PI) / 180, p2 = (lat2 * Math.PI) / 180;
    const dp = p2 - p1, dl = ((lon2 - lon1) * Math.PI) / 180;
    const q = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R_EARTH * Math.asin(Math.sqrt(Math.min(1, q)));
  }

  function pivotKeyValue(pivot, type) {
    const wanted = String(type || '').toLowerCase();
    const found = (pivot?.keys || []).find(key => String(key?.type || '').toLowerCase() === wanted);
    return found ? String(found.value ?? '').trim() : '';
  }

  function pointInShape(record, lat, lon) {
    const rings = typeof place.shapeRings === 'function' ? place.shapeRings(record) : null;
    return Boolean(rings && typeof place.pointInRings === 'function' && place.pointInRings(rings, lon, lat));
  }

  function geopfWfs(typeName, lat, lon, padLat, padLon, count, signal) {
    const params = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: typeName,
      COUNT: String(count),
      OUTPUTFORMAT: 'application/json',
      SRSNAME: 'EPSG:4326',
      BBOX: `${lat - padLat},${lon - padLon},${lat + padLat},${lon + padLon},urn:ogc:def:crs:EPSG::4326`,
    });
    return fetchJson('https://data.geopf.fr/wfs/ows?' + params.toString(), { signal }).then(data =>
      Array.isArray(data?.features) ? data.features : []
    );
  }

  function georisquesWfs(typeName, lat, lon, pad, count, signal) {
    const params = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: typeName,
      outputFormat: 'geojson',
      srsName: 'EPSG:4326',
      count: String(count),
      bbox: `${lat - pad},${lon - pad},${lat + pad},${lon + pad},EPSG:4326`,
    });
    return fetchJson('https://www.georisques.gouv.fr/services?' + params.toString(), { signal }).then(data =>
      Array.isArray(data?.features) ? data.features : []
    );
  }

  /* ---------- administration : commune, département, région ---------- */

  async function readAdmin(level, { lat, lon, pivot, signal }) {
    void lat; void lon;
    const config = {
      commune: {
        codeType: 'commune-code',
        codeField: 'codeInsee',
        fields: 'nom,code,population,codeDepartement,codeRegion,departement,region,codesPostaux,centre',
        url: code => `https://geo.api.gouv.fr/communes?code=${encodeURIComponent(code)}&fields=nom,code,population,codeDepartement,codeRegion,departement,region,codesPostaux,centre&format=json`,
        map: data => {
          const c = Array.isArray(data) ? data[0] : data;
          if (!c || !c.code) return null;
          return {
            codeInsee: c.code,
            nom: c.nom,
            population: c.population ?? null,
            departement: c.departement?.nom || c.codeDepartement || '',
            codeDepartement: c.codeDepartement || '',
            region: c.region?.nom || '',
            codeRegion: c.codeRegion || '',
            codesPostaux: (c.codesPostaux || []).join(', '),
            label: `Commune · ${c.nom} (${c.code})`,
          };
        },
      },
      departement: {
        codeType: 'department-code',
        codeField: 'codeDepartement',
        url: code => `https://geo.api.gouv.fr/departements/${encodeURIComponent(code)}?fields=nom,code,codeRegion,region,chefLieu,population`,
        map: data => {
          if (!data || !data.code) return null;
          return {
            codeDepartement: data.code,
            nom: data.nom,
            codeRegion: data.codeRegion || '',
            region: data.region?.nom || '',
            chefLieu: data.chefLieu || '',
            population: data.population ?? null,
            label: `Département · ${data.nom} (${data.code})`,
          };
        },
      },
      region: {
        codeType: 'region-code',
        codeField: 'codeRegion',
        url: code => `https://geo.api.gouv.fr/regions/${encodeURIComponent(code)}?fields=nom,code,chefLieu,population`,
        map: data => {
          if (!data || !data.code) return null;
          return {
            codeRegion: data.code,
            nom: data.nom,
            chefLieu: data.chefLieu || '',
            population: data.population ?? null,
            label: `Région · ${data.nom} (${data.code})`,
          };
        },
      },
    }[level];
    const code = pivotKeyValue(pivot, config.codeType);
    const base = {
      readAt: nowIso(),
      provider: 'geo.api.gouv.fr — découpage administratif (INSEE / IGN / DGCL)',
      license: 'Licence Ouverte 2.0 — Etalab',
      sourceUrl: 'https://geo.api.gouv.fr/',
    };
    if (!code) return { ...base, records: [], note: `aucune clé ${config.codeType} dans le pivot` };
    const url = config.url(code);
    const data = await fetchJson(url, { signal }, 9000);
    const record = config.map(data);
    return { ...base, sourceUrl: url, records: record ? [record] : [] };
  }

  /* ---------- IRIS et indicateurs INSEE ---------- */

  async function readIrisBase({ lat, lon, pivot }) {
    const [manifest, ranges] = await Promise.all([
      localJson('iris/index.json'),
      localJson('iris/ranges.json'),
    ]);
    const dept = pivotKeyValue(pivot, 'department-code');
    let parts = Array.isArray(ranges) ? ranges : [];
    if (dept) {
      const len = Math.min(3, dept.length);
      const matching = parts.filter(part => {
        const first = String(part.first || '');
        const last = String(part.last || '');
        return first.startsWith(dept) || last.startsWith(dept) ||
          (first.slice(0, len) <= dept && last.slice(0, len) >= dept);
      });
      if (matching.length) parts = matching;
    }
    const payloads = await Promise.all(parts.map(part => localJson(part.file)));
    const hits = [];
    for (const payload of payloads) {
      for (const feature of payload.features || []) {
        if (pointInShape(feature, lat, lon)) hits.push(feature);
      }
    }
    return {
      manifest,
      hits,
      provider: manifest.provider || 'INSEE (RP 2022, FiLoSoFi 2021) et IGN/INSEE (CONTOURS-IRIS 2024)',
      license: manifest.license || 'Licence Ouverte 2.0 — INSEE / IGN',
      sourceUrl: manifest.sourceUrl || 'https://www.insee.fr/fr/statistiques/8647014',
      writtenAt: manifest.writtenAt || null,
    };
  }

  const pct = value => (Number.isFinite(Number(value)) ? `${Math.round(Number(value) * 1000) / 10} %` : null);

  async function readIris(kind, query) {
    const base = await readIrisBase(query);
    const records = [];
    for (const f of base.hits) {
      const common = {
        parts: f.p,
        code: f.i,
        label: f.l,
        type: f.t,
        commune: f.m,
        departement: f.d,
        population: f.n,
      };
      if (kind === 'population') {
        records.push({
          ...common,
          part_65_plus: pct(f.a),
          part_75_plus: pct(f.b),
          menages: f.h ?? null,
          familles: f.f ?? null,
        });
      } else if (kind === 'profils') {
        const s = Array.isArray(f.s) ? f.s : [];
        records.push({
          ...common,
          part_65_plus: pct(f.a),
          part_75_plus: pct(f.b),
          menages: f.h ?? null,
          familles: f.f ?? null,
          part_agriculteurs: pct(s[0]),
          part_artisans_comm: pct(s[1]),
          part_cadres: pct(s[2]),
          part_prof_interm: pct(s[3]),
          part_employes: pct(s[4]),
          part_ouvriers: pct(s[5]),
          part_retraites: pct(s[6]),
          part_autres: pct(s[7]),
        });
      } else {
        if (!(Number.isFinite(Number(f.r)) || Number.isFinite(Number(f.z)))) continue;
        records.push({
          ...common,
          revenu_median: f.r ?? null,
          premier_quartile: f.q ?? null,
          troisieme_quartile: f.Q ?? null,
          taux_pauvrete: f.z ?? null,
          millesime: 'FiLoSoFi 2021',
        });
      }
    }
    return {
      records,
      readAt: nowIso(),
      provider: base.provider,
      license: base.license,
      sourceUrl: base.sourceUrl,
      ...(base.writtenAt ? { note: `données arrêtées au ${base.writtenAt}` } : {}),
    };
  }

  /* ---------- patrimoine culturel (référentiels locaux) ---------- */

  async function readCulture(key, radiusM, { lat, lon }) {
    const manifest = await localJson('culture/index.json');
    const def = manifest.layers?.[key];
    if (!def) return { records: [], readAt: nowIso() };
    const payloads = await Promise.all((def.parts || []).map(part => localJson(part.file)));
    const records = [];
    for (const payload of payloads) {
      for (const point of payload.points || []) {
        const plat = Number(point[0]), plon = Number(point[1]);
        if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
        const distance = haversineM(lat, lon, plat, plon);
        if (distance > radiusM) continue;
        records.push({
          lat: plat, lon: plon,
          label: point[2] || def.label || key,
          categorie: def.label || '',
          distance_m: Math.round(distance),
        });
      }
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: manifest.provider || 'Ministère de la Culture — base POP / data.gouv.fr',
      license: manifest.license || 'Licence Ouverte 2.0 — ministère de la Culture',
      sourceUrl: def.datasetUrl || manifest.sourceUrl || 'https://www.data.gouv.fr/fr/datasets/?q=base%20POP',
    };
  }

  /* ---------- espaces naturels (référentiels locaux) ---------- */

  async function readProtectedArea(file, { lat, lon }) {
    const data = await localJson(file);
    const records = [];
    for (const feature of data.features || []) {
      if (!pointInShape(feature, lat, lon)) continue;
      records.push({
        parts: feature.parts,
        label: feature.label,
        code: feature.code || '',
        surface_ha: feature.surface ?? null,
      });
    }
    return {
      records,
      readAt: nowIso(),
      provider: data.provider || 'INPN / OFB — référentiel local',
      license: data.license || 'Licence Ouverte 2.0 — INPN / OFB',
      sourceUrl: data.sourceUrl || 'https://inpn.mnhn.fr/',
    };
  }

  /* ---------- équipements et santé (points locaux) ---------- */

  async function readLocalPoints(file, radiusM, { lat, lon }) {
    const data = await localJson(file);
    const records = [];
    for (const p of data.points || []) {
      const plat = Number(p.lat), plon = Number(p.lon);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > radiusM) continue;
      const record = { ...p, lat: plat, lon: plon, distance_m: Math.round(distance) };
      if (typeof record.label !== 'string' || !record.label.trim()) record.label = p.nom || p.name || 'Équipement';
      records.push(record);
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: data.provider || 'Référentiel local ATLAS',
      license: data.license || null,
      sourceUrl: data.sourceUrl || null,
    };
  }

  async function readSports({ lat, lon, signal }) {
    const where = `within_distance(equip_coordonnees, geom'POINT(${lon} ${lat})', 600m)`;
    const url = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/data-es-recensement-des-equipements-sportifs-et-lieux-de-pratique-complet/records?' +
      new URLSearchParams({ where, limit: '100' }).toString();
    const data = await fetchJson(url, { signal });
    const records = [];
    for (const row of data?.results || []) {
      const point = row.equip_coordonnees || {};
      const plat = Number(point.lat), plon = Number(point.lon);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > 600) continue;
      const name = row.equip_nom || row.inst_nom || 'Équipement sportif';
      const type = row.equip_type_name ? ` · ${row.equip_type_name}` : '';
      const commune = row.new_name || row.lib_bdv ? ` · ${row.new_name || row.lib_bdv}` : '';
      records.push({
        lat: plat, lon: plon,
        label: `${name}${type}${commune}`,
        type: row.equip_type_name || '',
        installation: row.inst_nom || '',
        commune: row.new_name || row.lib_bdv || '',
        adresse: row.inst_adresse || '',
        date_maj: row.equip_maj_date || '',
        distance_m: Math.round(distance),
      });
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: 'Ministère des Sports — recensement des équipements sportifs (RES), data.education.gouv.fr',
      license: 'Licence Ouverte 2.0 — data.education.gouv.fr',
      sourceUrl: 'https://data.education.gouv.fr/explore/dataset/data-es-recensement-des-equipements-sportifs-et-lieux-de-pratique-complet/',
    };
  }

  /* ---------- transports : gares WFS, arrêts GTFS, arrêts OSM ---------- */

  async function readGares({ lat, lon, signal }) {
    const features = await geopfWfs(
      'UTILIYANDGOVERNMENTALSERVICES.IGN.POI.GARES:gares',
      lat, lon, 0.022, 0.03, 100, signal
    );
    const records = [];
    for (const feature of features) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const plon = Number(coords[0]), plat = Number(coords[1]);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > 2000) continue;
      const p = feature.properties || {};
      const name = p.toponyme || 'Gare';
      records.push({
        lat: plat, lon: plon,
        label: `${name}${p.nature && p.nature !== name ? ' · ' + p.nature : ''}`,
        identifiant: p.identifiant_gestionnaire || '',
        commune: p.acheminement || '',
        distance_m: Math.round(distance),
      });
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: 'IGN / SNCF — WFS Géoplateforme, gares de voyageurs',
      license: 'Licence Ouverte 2.0 — IGN / SNCF',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/gares-de-voyageurs/',
    };
  }

  async function readGtfs(id, meta, { lat, lon, pivot }) {
    const baseMeta = {
      readAt: nowIso(),
      provider: 'GTFS agrégé régional — data.gouv.fr / opérateurs de transport',
      license: meta.license || 'Licence Ouverte 2.0 — data.gouv.fr',
      sourceUrl: meta.sourceUrl || 'https://transport.data.gouv.fr/',
    };
    const regionCode = pivotKeyValue(pivot, 'region-code');
    if (meta.regionCode && regionCode && regionCode !== meta.regionCode) {
      return { ...baseMeta, records: [], note: 'hors de la région déclarée par la couche' };
    }
    await root.ATLAS_LOAD_OPEN_BASES?.();
    const api = root.ATLAS_OPEN_BASES;
    if (!api || typeof api.read !== 'function' || (typeof api.has === 'function' && !api.has(id))) {
      throw new Error('agrégat GTFS non chargé dans ATLAS_OPEN_BASES');
    }
    const base = await cached('gtfs:' + id, () => api.read(id));
    const records = [];
    for (const row of base.records || []) {
      const plat = Number(row.lat), plon = Number(row.lon);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > 500) continue;
      records.push({
        lat: plat, lon: plon,
        label: row.label || row.stopName || row.stop_name || 'Arrêt',
        stop_id: row.stopId || row.stop_id || '',
        reseau: row.reseau || '',
        region: row.region || meta.regionLabel || '',
        distance_m: Math.round(distance),
      });
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      ...baseMeta,
      license: base.desc?.license || baseMeta.license,
      records,
    };
  }

  async function readBusStops({ lat, lon, signal }) {
    const query = `[out:json][timeout:10];node["highway"="bus_stop"](around:500,${lat},${lon});out center 50;`;
    const encoded = encodeURIComponent(query);
    const mirrors = [
      'https://overpass.openstreetmap.fr/api/interpreter?data=',
      'https://overpass.osm.ch/api/interpreter?data=',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter?data=',
    ];
    let data = null, lastError = null;
    for (const mirror of mirrors) {
      try {
        data = await fetchJson(mirror + encoded, { signal }, 8000);
        if (data && Array.isArray(data.elements)) break;
        data = null;
      } catch (error) {
        lastError = error;
      }
    }
    if (!data) throw lastError || new Error('aucun miroir Overpass n’a répondu en JSON');
    const records = [];
    for (const element of data?.elements || []) {
      const plat = Number(element.lat), plon = Number(element.lon);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > 500) continue;
      const tags = element.tags || {};
      records.push({
        lat: plat, lon: plon,
        label: tags.name || 'Arrêt de bus',
        reseau: tags.operator || tags.network || '',
        lignes: tags.route_ref || '',
        osm: `node/${element.id}`,
        distance_m: Math.round(distance),
      });
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: 'OpenStreetMap — arrêts de transport public (Overpass)',
      license: 'ODbL 1.0 — OpenStreetMap',
      sourceUrl: 'https://www.openstreetmap.org/',
    };
  }

  /* ---------- adresses, cadastre, urbanisme, risques ---------- */

  async function readBan({ lat, lon, signal }) {
    const url = 'https://api-adresse.data.gouv.fr/reverse/?' +
      new URLSearchParams({ lat: String(lat), lon: String(lon), limit: '3' }).toString();
    const data = await fetchJson(url, { signal }, 9000);
    const records = [];
    for (const feature of data?.features || []) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const plon = Number(coords[0]), plat = Number(coords[1]);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > 150) continue;
      const p = feature.properties || {};
      records.push({
        lat: plat, lon: plon,
        label: p.label || p.name || 'Adresse',
        type: p.type || '',
        numero: p.housenumber || '',
        rue: p.street || '',
        codePostal: p.postcode || '',
        codeInsee: p.citycode || '',
        commune: p.city || '',
        distance_m: Math.round(distance),
      });
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: 'BAN — api-adresse.data.gouv.fr (IGN / DINUM)',
      license: 'Licence Ouverte 2.0 — IGN / Etalab',
      sourceUrl: 'https://api-adresse.data.gouv.fr/',
    };
  }

  async function readCadastre({ lat, lon, signal }) {
    const features = await geopfWfs(
      'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle',
      lat, lon, 0.0008, 0.0012, 100, signal
    );
    const records = [];
    for (const feature of features) {
      if (!pointInShape(feature, lat, lon)) continue;
      const p = feature.properties || {};
      records.push({
        geometry: feature.geometry,
        label: `Parcelle ${[p.section, p.numero].filter(Boolean).join(' ')}${p.nom_com ? ' · ' + p.nom_com : ''}`.trim(),
        idu: p.idu || '',
        section: p.section || '',
        numero: p.numero || '',
        contenance_m2: p.contenance ?? null,
        commune: p.nom_com || '',
        codeInsee: p.code_insee || '',
      });
    }
    return {
      records,
      readAt: nowIso(),
      provider: 'IGN — Parcellaire Express (WFS Géoplateforme)',
      license: 'Licence Ouverte 2.0 — IGN',
      sourceUrl: 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&REQUEST=GetCapabilities&TYPENAMES=CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle',
    };
  }

  async function readPlu({ lat, lon, signal }) {
    const features = await geopfWfs('wfs_du:zone_urba', lat, lon, 0.0015, 0.002, 80, signal);
    const records = [];
    for (const feature of features) {
      if (!pointInShape(feature, lat, lon)) continue;
      const p = feature.properties || {};
      const name = p.libelle || p.lib_idzone || p.typezone || 'Zone PLU';
      const long = p.libelong ? String(p.libelong).slice(0, 140) : '';
      records.push({
        geometry: feature.geometry,
        label: `Zone ${name}${long ? ' — ' + long : ''}`,
        libelle: p.libelle || '',
        libelong: p.libelong || '',
        typezone: p.typezone || '',
        partition: p.partition || '',
        document: p.idurba || p.gpu_doc_id || '',
        date_validation: p.datvalid || '',
        date_maj: p.gpu_timestamp || '',
        statut: p.gpu_status || '',
        nom_fichier: p.nomfic || '',
      });
    }
    return {
      records,
      readAt: nowIso(),
      provider: 'Géoportail de l’urbanisme — IGN / DGALN (WFS data.geopf.fr), zonage réglementaire',
      license: 'Licence Ouverte 2.0 — IGN / DGALN',
      sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    };
  }

  const PPRN_WFS_LAYERS = [
    'ms:PPRN_COMMUNE_RISQINOND_APPROUV',
    'ms:PPRN_COMMUNE_MVT_APPROUV',
    'ms:PPRN_COMMUNE_FEU_APPROUV',
    'ms:PPRN_COMMUNE_AVALANCHE_APPROUV',
    'ms:PPRN_COMMUNE_SUBMAR_APPROUV',
    'ms:PPRN_COMMUNE_SEISME_APPROUV',
    'ms:PPRN_COMMUNE_ATMOS_APPROUV',
    'ms:PPRT_COMMUNE_RISQIND_APPROUV',
    'ms:PPRM_COMMUNE_RISQMIN_APPROUV',
  ];

  async function readPprn({ lat, lon, signal }) {
    const settled = await Promise.allSettled(
      PPRN_WFS_LAYERS.map(typeName => georisquesWfs(typeName, lat, lon, 0.0015, 40, signal))
    );
    const records = [];
    const seen = new Set();
    const errors = [];
    for (const result of settled) {
      if (result.status === 'rejected') {
        errors.push(String(result.reason?.message || result.reason).slice(0, 90));
        continue;
      }
      for (const feature of result.value || []) {
        if (!pointInShape(feature, lat, lon)) continue;
        const p = feature.properties || {};
        const key = [p.cod_nat, p.num_risque, p.lib_pprn, p.lib_alea].join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        records.push({
          geometry: feature.geometry,
          label: `${p.lib_pprn || 'PPRN'} · ${p.lib_risque || ''}${p.lib_alea ? ' — ' + p.lib_alea : ''}`,
          pprn: p.lib_pprn || '',
          risque: p.lib_risque || '',
          alea: p.lib_alea || '',
          bassin: p.lib_bassin_risques || '',
          code_national: p.cod_nat || '',
          codeInsee: p.cod_commune || '',
          date_approbation: p.dat_approbation || '',
          date_modification: p.dat_modification || '',
          date_prescription: p.dat_prescription || '',
        });
      }
    }
    if (!records.length && errors.length === PPRN_WFS_LAYERS.length) {
      throw new Error('WFS Géorisques indisponible : ' + errors[0]);
    }
    return {
      records,
      readAt: nowIso(),
      provider: 'Géorisques / DGPR — WFS zonages réglementaires PPRN approuvés',
      license: 'Licence Ouverte 2.0 — Géorisques / ministère de la Transition écologique',
      sourceUrl: 'https://www.georisques.gouv.fr/services?service=WFS',
    };
  }

  async function readSitesClasses({ lat, lon, signal }) {
    const features = await geopfWfs('patrinat_sc:sc', lat, lon, 0.003, 0.004, 40, signal);
    const records = [];
    for (const feature of features) {
      if (!pointInShape(feature, lat, lon)) continue;
      const p = feature.properties || {};
      records.push({
        geometry: feature.geometry,
        label: p.nom_site || 'Site classé',
        code: p.id_mnhn || '',
        surface_ha: p.surf_off ?? p.area_sig ?? null,
        operateur: p.gest_site || '',
        date_creation: p.date_crea || p.acte_deb || '',
        fiche: p.url_fiche || '',
      });
    }
    return {
      records,
      readAt: nowIso(),
      provider: 'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme, sites classés loi 1930',
      license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=sites%20class%C3%A9s',
    };
  }

  /* ---------- Géorisques : sites et sols pollués, SIS ---------- */

  async function arcgisPointQuery(service, layer, lat, lon, options, signal) {
    const base = `https://services.arcgis.com/d3voDfTFbHOCRwVR/ArcGIS/rest/services/${encodeURIComponent(service)}/FeatureServer/${layer}/query`;
    const params = new URLSearchParams({
      where: '1=1',
      geometry: `${lon},${lat}`,
      geometryType: 'esriGeometryPoint',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields: '*',
      returnGeometry: 'true',
      outSR: '4326',
      f: 'geojson',
      resultRecordCount: String(options.limit || 50),
    });
    if (options.distanceM > 0) {
      params.set('distance', String(options.distanceM));
      params.set('units', 'esriSRUnit_Meter');
    }
    const data = await fetchJson(base + '?' + params.toString(), { signal });
    return Array.isArray(data?.features) ? data.features : [];
  }

  async function readPollutedSites({ lat, lon, signal }) {
    const features = await arcgisPointQuery(
      'Géorisques___sites_et_sols__potentiellement__pollués__2025', 6, lat, lon, { distanceM: 1000, limit: 60 }, signal
    );
    const records = [];
    for (const feature of features) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const plon = Number(coords[0]), plat = Number(coords[1]);
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) continue;
      const distance = haversineM(lat, lon, plat, plon);
      if (distance > 1000) continue;
      const p = feature.properties || {};
      const name = p.Nom_instruction || p.Nom_établissement || p['Nom_établissement'] || 'Site et sol potentiellement pollué';
      records.push({
        lat: plat, lon: plon,
        label: name,
        code_metier: p['Code_métier'] || '',
        statut: p.Statut_instruction || '',
        date_debut: p.Date_début || '',
        date_fin: p['Date_fin'] || '',
        code_insee: p.Code_INSEE || '',
        commune: p.Nom_commune || '',
        code_icpe: p.Code_ICPE || '',
        distance_m: Math.round(distance),
      });
    }
    records.sort((a, b) => a.distance_m - b.distance_m);
    return {
      records,
      readAt: nowIso(),
      provider: 'Géorisques — sites et sols potentiellement pollués 2025 (FeatureServer ArcGIS, couche 6)',
      license: 'Licence Ouverte 2.0 — Géorisques / ministère de la Transition écologique',
      sourceUrl: 'https://www.georisques.gouv.fr/cartes-interactives/fond/SSP',
    };
  }

  async function readSis({ lat, lon, signal }) {
    const features = await arcgisPointQuery(
      'Géorisques___SIS__2025', 8, lat, lon, { distanceM: 400, limit: 30 }, signal
    );
    const records = [];
    for (const feature of features) {
      if (!pointInShape(feature, lat, lon)) continue;
      const p = feature.properties || {};
      records.push({
        geometry: feature.geometry,
        label: p.nom_usuel || p.nom_commun || 'Secteur d’information sur les sols (SIS)',
        code_metier: p.code_metie || '',
        adresse: p.adresse || '',
        code_postal: p.code_posta || '',
        code_insee: p.code_insee || '',
        commune: p.nom_commun || '',
      });
    }
    return {
      records,
      readAt: nowIso(),
      provider: 'Géorisques — Secteurs d’information sur les sols 2025 (FeatureServer ArcGIS, couche 8)',
      license: 'Licence Ouverte 2.0 — Géorisques / ministère de la Transition écologique',
      sourceUrl: 'https://www.georisques.gouv.fr/cartes-interactives/fond/SIS',
    };
  }

  /* ---------- réseaux de chaleur (API France Chaleur Urbaine, via relais) ---------- */

  async function readHeatNetwork({ lat, lon, signal }) {
    const input = encodeURIComponent(JSON.stringify({ lat, lon }));
    const target = `https://france-chaleur-urbaine.beta.gouv.fr/api/trpc/reseaux.eligibilityStatus?input=${input}`;
    const url = `/api/atlas/wfs?url=${encodeURIComponent(target)}`;
    const data = await fetchJson(url, { signal }, 12000);
    const answer = Array.isArray(data) ? data[0]?.result?.data : data?.result?.data;
    const base = {
      readAt: nowIso(),
      provider: 'France Chaleur Urbaine — API réseaux de chaleur et de froid',
      license: 'Licence Ouverte 2.0 — France Chaleur Urbaine (ministère de la Transition écologique)',
      sourceUrl: 'https://france-chaleur-urbaine.beta.gouv.fr/',
    };
    if (!answer || !answer.name) {
      return { ...base, records: [], note: 'aucun réseau de chaleur renseigné pour ce point' };
    }
    const distance = Number(answer.distance);
    const distanceText = Number.isFinite(distance) ? ` · ${Math.round(distance)} m` : '';
    return {
      ...base,
      records: [{
        lat, lon,
        label: `${answer.name}${answer.gestionnaire ? ' · ' + answer.gestionnaire : ''}${distanceText}`,
        id_reseau: answer.id || answer.name,
        gestionnaire: answer.gestionnaire || '',
        taux_enr: answer.tauxENRR ?? null,
        contenu_co2: answer.co2 ?? null,
        distance_m: Number.isFinite(distance) ? Math.round(distance) : null,
        eligible: Boolean(answer.isEligible),
        classe: Boolean(answer.isClasse),
        dans_pdp: Boolean(answer.inPDP),
        a_pdp: Boolean(answer.hasPDP),
      }],
    };
  }

  /* ---------- index déclaré ---------- */

  const pointSchema = proximityM => ({
    keys: [],
    spatial: { kind: 'point', latField: 'lat', lonField: 'lon' },
    proximityM,
  });
  const shapeSchema = () => ({
    keys: [],
    spatial: { kind: 'shape' },
    proximityM: 1,
  });
  const adminSchema = type => ({ keys: [{ field: type.field, type: type.type }] });

  const GTFS_REGIONS = [
    ['auvergne-rhone-alpes', 'Auvergne-Rhône-Alpes', [1.8, 44.0, 7.3, 46.9], '84'],
    ['bretagne', 'Bretagne', [-5.3, 47.1, -0.9, 49.0], '53'],
    ['centre-val-de-loire', 'Centre-Val de Loire', [-0.2, 46.2, 3.3, 49.0], '24'],
    ['grand-est', 'Grand Est', [3.2, 47.3, 8.4, 50.3], '44'],
    ['ile-de-france', 'Île-de-France', [1.3, 48.0, 3.7, 49.3], '11'],
    ['normandie', 'Normandie', [-2.2, 48.0, 2.0, 50.2], '28'],
    ['nouvelle-aquitaine', 'Nouvelle-Aquitaine', [-1.9, 42.6, 2.7, 47.3], '75'],
    ['pays-de-la-loire', 'Pays de la Loire', [-2.7, 46.1, 1.0, 48.7], '52'],
  ];

  const layers = [
    {
      id: 'ouv-decl-admin-commune',
      label: 'Commune — découpage administratif',
      provider: 'geo.api.gouv.fr — IGN / DGCL (INSEE)',
      license: 'Licence Ouverte 2.0 — Etalab',
      sourceUrl: 'https://geo.api.gouv.fr/communes',
      bbox: WORLD,
      schema: adminSchema({ field: 'codeInsee', type: 'commune-code' }),
      read: query => readAdmin('commune', query),
    },
    {
      id: 'ouv-decl-admin-departement',
      label: 'Département — découpage administratif',
      provider: 'geo.api.gouv.fr — IGN / DGCL (INSEE)',
      license: 'Licence Ouverte 2.0 — Etalab',
      sourceUrl: 'https://geo.api.gouv.fr/departements',
      bbox: WORLD,
      schema: adminSchema({ field: 'codeDepartement', type: 'department-code' }),
      read: query => readAdmin('departement', query),
    },
    {
      id: 'ouv-decl-admin-region',
      label: 'Région — découpage administratif',
      provider: 'geo.api.gouv.fr — IGN / DGCL (INSEE)',
      license: 'Licence Ouverte 2.0 — Etalab',
      sourceUrl: 'https://geo.api.gouv.fr/regions',
      bbox: WORLD,
      schema: adminSchema({ field: 'codeRegion', type: 'region-code' }),
      read: query => readAdmin('region', query),
    },
    {
      id: 'ouv-decl-iris-population',
      label: 'IRIS — population et ménages (INSEE RP 2022)',
      provider: 'INSEE (RP 2022) et IGN/INSEE (CONTOURS-IRIS 2024)',
      license: 'Licence Ouverte 2.0 — INSEE / IGN',
      sourceUrl: 'https://www.insee.fr/fr/statistiques/8647014',
      bbox: WORLD,
      schema: shapeSchema(),
      read: query => readIris('population', query),
    },
    {
      id: 'ouv-decl-iris-profils',
      label: 'IRIS — âge, ménages et catégories socioprofessionnelles (INSEE RP 2022)',
      provider: 'INSEE (RP 2022) et IGN/INSEE (CONTOURS-IRIS 2024)',
      license: 'Licence Ouverte 2.0 — INSEE / IGN',
      sourceUrl: 'https://www.insee.fr/fr/statistiques/8647008',
      bbox: WORLD,
      schema: shapeSchema(),
      read: query => readIris('profils', query),
    },
    {
      id: 'ouv-decl-iris-revenus',
      label: 'IRIS — revenus, quartiles et pauvreté (INSEE FiLoSoFi 2021)',
      provider: 'INSEE (FiLoSoFi 2021) et IGN/INSEE (CONTOURS-IRIS 2024)',
      license: 'Licence Ouverte 2.0 — INSEE / IGN',
      sourceUrl: 'https://www.insee.fr/fr/statistiques/8229323',
      bbox: WORLD,
      schema: shapeSchema(),
      read: query => readIris('revenus', query),
    },
    {
      id: 'ouv-decl-plu-zonage',
      label: 'PLU — zonage réglementaire (Géoportail de l’urbanisme)',
      provider: 'Géoportail de l’urbanisme — IGN / DGALN (WFS data.geopf.fr)',
      license: 'Licence Ouverte 2.0 — IGN / DGALN',
      sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
      bbox: METRO,
      schema: shapeSchema(),
      read: readPlu,
    },
    {
      id: 'ouv-decl-pprn-zonage',
      label: 'PPRN — zonages réglementaires approuvés (Géorisques WFS)',
      provider: 'Géorisques / DGPR — WFS zonages PPRN approuvés',
      license: 'Licence Ouverte 2.0 — Géorisques / ministère de la Transition écologique',
      sourceUrl: 'https://www.georisques.gouv.fr/services?service=WFS',
      bbox: METRO,
      schema: shapeSchema(),
      read: readPprn,
    },
    {
      id: 'ouv-decl-monuments-historiques',
      label: 'Monuments historiques — immeubles protégés (Mérimée)',
      provider: 'Ministère de la Culture — base POP / Mérimée',
      license: 'Licence Ouverte 2.0 — ministère de la Culture',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=monuments%20historiques',
      bbox: METRO,
      schema: pointSchema(300),
      read: query => readCulture('merimee', 300, query),
    },
    {
      id: 'ouv-decl-musees-france',
      label: 'Musées de France (Muséofile)',
      provider: 'Ministère de la Culture — base POP / Muséofile',
      license: 'Licence Ouverte 2.0 — ministère de la Culture',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=museofile',
      bbox: METRO,
      schema: pointSchema(500),
      read: query => readCulture('museofile', 500, query),
    },
    {
      id: 'ouv-decl-jardins-remarquables',
      label: 'Jardins remarquables',
      provider: 'Ministère de la Culture — base POP / jardins remarquables',
      license: 'Licence Ouverte 2.0 — ministère de la Culture',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=jardins%20remarquables',
      bbox: METRO,
      schema: pointSchema(500),
      read: query => readCulture('jardins', 500, query),
    },
    {
      id: 'ouv-decl-sites-classes',
      label: 'Sites classés — loi de 1930 (INPN / PatriNat)',
      provider: 'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme',
      license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=sites%20class%C3%A9s',
      bbox: METRO,
      schema: shapeSchema(),
      read: readSitesClasses,
    },
    {
      id: 'ouv-decl-znieff1',
      label: 'ZNIEFF de type I (INPN)',
      provider: 'INPN / OFB — zones naturelles d’intérêt écologique, faunistique et floristique',
      license: 'Licence Ouverte 2.0 — INPN / OFB',
      sourceUrl: 'https://inpn.mnhn.fr/',
      bbox: METRO,
      schema: shapeSchema(),
      read: query => readProtectedArea('znieff1.json', query),
    },
    {
      id: 'ouv-decl-znieff2',
      label: 'ZNIEFF de type II (INPN)',
      provider: 'INPN / OFB — zones naturelles d’intérêt écologique, faunistique et floristique',
      license: 'Licence Ouverte 2.0 — INPN / OFB',
      sourceUrl: 'https://inpn.mnhn.fr/',
      bbox: METRO,
      schema: shapeSchema(),
      read: query => readProtectedArea('znieff2.json', query),
    },
    {
      id: 'ouv-decl-natura2000-sic',
      label: 'Natura 2000 — sites d’importance communautaire (SIC)',
      provider: 'INPN / OFB — Natura 2000',
      license: 'Licence Ouverte 2.0 — INPN / OFB',
      sourceUrl: 'https://inpn.mnhn.fr/',
      bbox: METRO,
      schema: shapeSchema(),
      read: query => readProtectedArea('natura2000-sic.json', query),
    },
    {
      id: 'ouv-decl-natura2000-zps',
      label: 'Natura 2000 — zones de protection spéciale (ZPS)',
      provider: 'INPN / OFB — Natura 2000',
      license: 'Licence Ouverte 2.0 — INPN / OFB',
      sourceUrl: 'https://inpn.mnhn.fr/',
      bbox: METRO,
      schema: shapeSchema(),
      read: query => readProtectedArea('natura2000-zps.json', query),
    },
    {
      id: 'ouv-decl-sites-sols-pollues',
      label: 'Sites et sols potentiellement pollués (Géorisques)',
      provider: 'Géorisques — sites et sols potentiellement pollués 2025 (FeatureServer ArcGIS, couche 6)',
      license: 'Licence Ouverte 2.0 — Géorisques / ministère de la Transition écologique',
      sourceUrl: 'https://www.georisques.gouv.fr/cartes-interactives/fond/SSP',
      bbox: METRO,
      schema: pointSchema(1000),
      read: readPollutedSites,
    },
    {
      id: 'ouv-decl-sis',
      label: 'Secteurs d’information sur les sols — SIS (Géorisques)',
      provider: 'Géorisques — SIS 2025 (FeatureServer ArcGIS, couche 8)',
      license: 'Licence Ouverte 2.0 — Géorisques / ministère de la Transition écologique',
      sourceUrl: 'https://www.georisques.gouv.fr/cartes-interactives/fond/SIS',
      bbox: METRO,
      schema: shapeSchema(),
      read: readSis,
    },
    {
      id: 'ouv-decl-reseaux-chaleur',
      label: 'Réseaux de chaleur (France Chaleur Urbaine)',
      provider: 'France Chaleur Urbaine — API réseaux de chaleur et de froid',
      license: 'Licence Ouverte 2.0 — France Chaleur Urbaine (ministère de la Transition écologique)',
      sourceUrl: 'https://france-chaleur-urbaine.beta.gouv.fr/',
      bbox: METRO,
      schema: pointSchema(5000),
      read: readHeatNetwork,
    },
    {
      id: 'ouv-decl-centres-sante',
      label: 'Centres de santé et professionnels (Annuaire santé Ameli)',
      provider: 'Annuaire santé Ameli — Assurance Maladie (CNAM)',
      license: 'Mention obligatoire L.1461-2 CSP — Annuaire santé Ameli',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=annuaire%20sante%20ameli',
      bbox: METRO,
      schema: pointSchema(1000),
      read: query => readLocalPoints('centres-sante.json', 1000, query),
    },
    {
      id: 'ouv-decl-pharmacies',
      label: 'Pharmacies (MagOSM / OpenStreetMap)',
      provider: 'MagOSM / Magellium — OpenStreetMap (pharmacies)',
      license: 'ODbL 1.0 — OpenStreetMap, diffusé par MagOSM',
      sourceUrl: 'https://magosm.magellium.com/',
      bbox: METRO,
      schema: pointSchema(800),
      read: query => readLocalPoints('pharmacies.json', 800, query),
    },
    {
      id: 'ouv-decl-equipements-sportifs',
      label: 'Équipements sportifs (recensement RES)',
      provider: 'Ministère des Sports — recensement des équipements sportifs (RES), data.education.gouv.fr',
      license: 'Licence Ouverte 2.0 — data.education.gouv.fr',
      sourceUrl: 'https://data.education.gouv.fr/explore/dataset/data-es-recensement-des-equipements-sportifs-et-lieux-de-pratique-complet/',
      bbox: METRO,
      schema: pointSchema(600),
      read: readSports,
    },
    {
      id: 'ouv-decl-gares',
      label: 'Gares de voyageurs (IGN / SNCF, WFS Géoplateforme)',
      provider: 'IGN / SNCF — WFS Géoplateforme, gares de voyageurs',
      license: 'Licence Ouverte 2.0 — IGN / SNCF',
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/gares-de-voyageurs/',
      bbox: METRO,
      schema: pointSchema(2000),
      read: readGares,
    },
    ...GTFS_REGIONS.map(([slug, regionLabel, bbox, regionCode]) => ({
      id: `ouv-decl-gtfs-${slug}`,
      label: `Arrêts de transport collectif — ${regionLabel} (GTFS agrégé)`,
      provider: 'GTFS agrégé régional — data.gouv.fr / opérateurs de transport',
      license: 'Licence Ouverte 2.0 / ODbL — data.gouv.fr',
      sourceUrl: 'https://transport.data.gouv.fr/',
      bbox,
      schema: pointSchema(500),
      read: query => readGtfs(`ouv-fr-arrets-transport-${slug}`, { regionLabel, regionCode, sourceUrl: 'https://transport.data.gouv.fr/' }, query),
    })),
    {
      id: 'ouv-decl-arrets-bus-osm',
      label: 'Arrêts de bus (OpenStreetMap / Overpass)',
      provider: 'OpenStreetMap — arrêts de transport public (Overpass)',
      license: 'ODbL 1.0 — OpenStreetMap',
      sourceUrl: 'https://www.openstreetmap.org/',
      bbox: METRO,
      schema: pointSchema(500),
      read: readBusStops,
    },
    {
      id: 'ouv-decl-adresses-ban',
      label: 'Adresses à proximité (BAN)',
      provider: 'BAN — api-adresse.data.gouv.fr (IGN / DINUM)',
      license: 'Licence Ouverte 2.0 — IGN / Etalab',
      sourceUrl: 'https://api-adresse.data.gouv.fr/',
      bbox: WORLD,
      schema: pointSchema(150),
      read: readBan,
    },
    {
      id: 'ouv-decl-cadastre-parcelle',
      label: 'Parcelle cadastrale (Parcellaire Express, IGN)',
      provider: 'IGN — Parcellaire Express (WFS Géoplateforme)',
      license: 'Licence Ouverte 2.0 — IGN',
      sourceUrl: 'https://data.geopf.fr/wfs/ows?SERVICE=WFS&REQUEST=GetCapabilities&TYPENAMES=CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle',
      bbox: METRO,
      schema: shapeSchema(),
      read: readCadastre,
    },
  ];

  root.ATLAS_PLACE_LAYERS = {
    writtenAt: '2026-12-16',
    version: 1,
    layers,
  };
})(typeof window !== 'undefined' ? window : globalThis);
