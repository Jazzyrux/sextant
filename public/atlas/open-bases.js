/* ATLAS — bases ouvertes, lues en entier et posées dans la liste unique.
 *
 * Quatre bases publiques, quatre lecteurs, aucun échantillon : la lecture va
 * jusqu'au dernier objet annoncé par la base, et le dessin projette tous les
 * sommets. Une donnée linéaire est une polyligne complète ; un point garde son
 * point dérivé quand la base ne publie qu'un centroïde.
 *
 * Le panneau « Couches réelles » de `live-layers.js` lit ce module : chaque
 * base est une ligne de la même liste, avec la même case et le même rendu.
 * Le catalogue local (`/data/layers/index.json`) n'est pas touché.
 */
(function () {
  'use strict';

  const CARTO_PAGE = 4000;

  /* ---------- outils de lecture ---------- */

  async function readJson(url, options = {}) {
    const res = await fetch(url, {
      cache: 'no-cache',
      headers: { accept: 'application/json' },
      ...options,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  }

  /** Les lignes d'une géométrie GeoJSON : tous les anneaux, tous les sommets. */
  function pathsOf(geometry) {
    const finite = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
    const clean = (line) => (Array.isArray(line) ? line.filter(finite) : []);
    const keep = (line) => line.length > 1;
    if (!geometry) return [];
    switch (geometry.type) {
      case 'LineString':
        return [clean(geometry.coordinates)].filter(keep);
      case 'MultiLineString':
        return (geometry.coordinates || []).map(clean).filter(keep);
      case 'Polygon':
        return (geometry.coordinates || []).map(clean).filter(keep);
      case 'MultiPolygon':
        return (geometry.coordinates || []).flat().map(clean).filter(keep);
      case 'GeometryCollection':
        return (geometry.geometries || []).flatMap(pathsOf);
      default:
        return [];
    }
  }

  /* ---------- lecteurs ---------- */

  /**
   * CARTO SQL API v2 : PostgreSQL/PostGIS public, sans clé. La page suivante
   * reprend au dernier `cartodb_id` reçu, jusqu'à ce que la base rende moins
   * que la page demandée. 25 413 lignes lues, 1 396 480 sommets.
   */
  async function readCartoRailways() {
    const endpoint = 'https://public.carto.com/api/v2/sql';
    const select =
      'SELECT cartodb_id, ST_AsGeoJSON(the_geom, 5) AS g, rwdb_rr_id, mult_track, electric, featurecla, continent, part FROM ne_10m_railroads_public';
    const records = [];
    let last = -1;
    for (let page = 0; page < 40; page += 1) {
      const query = `${select} WHERE cartodb_id > ${last} ORDER BY cartodb_id ASC LIMIT ${CARTO_PAGE}`;
      const payload = await readJson(`${endpoint}?q=${encodeURIComponent(query)}&format=json`, { cache: 'force-cache' });
      const rows = Array.isArray(payload && payload.rows) ? payload.rows : [];
      for (const row of rows) {
        last = Number(row.cartodb_id);
        let geometry = null;
        try {
          geometry = typeof row.g === 'string' ? JSON.parse(row.g) : row.g;
        } catch (error) {
          geometry = null;
        }
        const parts = pathsOf(geometry);
        if (!parts.length) continue;
        records.push({ parts, label: `Voie ferrée ${row.cartodb_id} · ${row.continent || ''}`.trim() });
      }
      if (rows.length < CARTO_PAGE) break;
    }
    return { kind: 'lines', records, count: records.length };
  }

  /**
   * Eurostat GISCO : un fichier GeoJSON par niveau NUTS, chacun lu entier. Les
   * quatre niveaux réunis font 1 798 régions et 52 495 sommets.
   */
  const NUTS_LEVELS = [
    'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_0.geojson',
    'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_1.geojson',
    'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_2.geojson',
    'https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_3.geojson',
  ];

  async function readGiscoNuts() {
    const records = [];
    for (const url of NUTS_LEVELS) {
      const payload = await readJson(url, { cache: 'force-cache' });
      for (const feature of (payload && payload.features) || []) {
        const parts = pathsOf(feature.geometry);
        if (!parts.length) continue;
        const props = feature.properties || {};
        records.push({
          parts,
          label: `${props.NAME_LATN || props.NUTS_NAME || props.NUTS_ID || 'NUTS'} · ${props.LEVL_CODE ?? ''}`,
          nuts: props.NUTS_ID || '',
        });
      }
    }
    return { kind: 'polygons', records, count: records.length };
  }

  /**
   * Wikidata Query Service : une requête sans LIMIT rend tous les objets qui
   * publient des coordonnées. 1 060 centrales, une par identifiant.
   */
  const SPARQL =
    'https://query.wikidata.org/sparql?format=json&query=' +
    encodeURIComponent(
      'SELECT ?item ?itemLabel ?coord ?pays ?paysLabel ?source ?sourceLabel WHERE { ' +
        '?item wdt:P31 wd:Q159719; wdt:P625 ?coord. ' +
        'OPTIONAL { ?item wdt:P17 ?pays. } OPTIONAL { ?item wdt:P618 ?source. } ' +
        'SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". } }',
    );

  async function readWikidataPlants() {
    const payload = await readJson(SPARQL, {
      cache: 'force-cache',
      headers: { accept: 'application/sparql-results+json' },
    });
    const bindings = (payload && payload.results && payload.results.bindings) || [];
    const byItem = new Map();
    for (const row of bindings) {
      const coord = String((row.coord && row.coord.value) || '');
      const match = /^Point\(([-0-9.eE+]+) ([-0-9.eE+]+)\)$/.exec(coord);
      if (!match) continue;
      const lon = Number(match[1]);
      const lat = Number(match[2]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const id = String((row.item && row.item.value) || '');
      if (!id || byItem.has(id)) continue;
      byItem.set(id, {
        lat,
        lon,
        count: 0,
        label: String((row.itemLabel && row.itemLabel.value) || id),
        pays: String((row.paysLabel && row.paysLabel.value) || ''),
        source: String((row.sourceLabel && row.sourceLabel.value) || ''),
      });
    }
    const records = [...byItem.values()];
    return { kind: 'points', records, count: records.length, derived: { method: 'coordonnée publiée (P625)', placed: records.length, total: bindings.length } };
  }

  /**
   * Banque mondiale : l'indicateur entier, toutes les pages, tous les pays et
   * toutes les années (17 556 valeurs). La dernière valeur non nulle porte le
   * point, et la latitude vient de la fiche pays publiée par la Banque.
   */
  const WB_INDICATOR = 'https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL';

  async function readWorldBankPopulation() {
    const countries = await readJson('https://api.worldbank.org/v2/country?format=json&per_page=400', { cache: 'force-cache' });
    const places = new Map();
    for (const row of (countries && countries[1]) || []) {
      const lat = Number(row.latitude);
      const lon = Number(row.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
      places.set(String(row.id), { lat, lon, name: row.name, region: (row.region && row.region.value) || '' });
    }
    const rows = [];
    let pages = 1;
    for (let page = 1; page <= pages && page < 40; page += 1) {
      const payload = await readJson(`${WB_INDICATOR}?format=json&per_page=20000&page=${page}`, { cache: 'force-cache' });
      pages = Number(payload && payload[0] && payload[0].pages) || 1;
      for (const row of (payload && payload[1]) || []) rows.push(row);
    }
    const latest = new Map();
    for (const row of rows) {
      const value = Number(row && row.value);
      if (!Number.isFinite(value)) continue;
      const code = String((row.countryiso3code || (row.country && row.country.id) || ''));
      const year = Number(row.date);
      const kept = latest.get(code);
      if (!kept || year > kept.year) latest.set(code, { year, value });
    }
    const records = [];
    for (const [code, reading] of latest) {
      const place = places.get(code);
      if (!place) continue;
      records.push({
        lat: place.lat,
        lon: place.lon,
        count: reading.value,
        label: place.name,
        iso3: code,
        year: reading.year,
        value: reading.value,
        region: place.region,
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: { method: 'point du pays publié par la Banque mondiale', placed: records.length, total: rows.length, note: `${records.length} pays · ${rows.length} valeurs pays-année lues` },
    };
  }

  /* ---------- catalogue : une base, une ligne de la liste ---------- */

  const BASES = [
    {
      id: 'ouvert-postgis-railways',
      label: 'Réseau ferré mondial · PostgreSQL/PostGIS public',
      unit: 'lignes',
      source: 'CARTO SQL API v2 sur PostgreSQL/PostGIS — SELECT public, sans clé',
      license: 'Domaine public (Natural Earth 1:10m via CARTO public)',
      count: 25413,
      bytes: 29931154,
      readAt: '2026-12-15T00:00:00Z',
      read: readCartoRailways,
    },
    {
      id: 'ouvert-gisco-nuts',
      label: 'Régions NUTS 2024 · Eurostat GISCO',
      unit: 'régions',
      source: 'Eurostat GISCO, quatre niveaux NUTS en GeoJSON EPSG:4326',
      license: '© Union européenne — Eurostat/GISCO, réutilisation libre avec attribution',
      count: 1798,
      bytes: 2960803,
      readAt: '2026-12-15T00:00:00Z',
      read: readGiscoNuts,
    },
    {
      id: 'ouvert-wikidata-centrales',
      label: 'Centrales électriques · Wikidata SPARQL',
      unit: 'centrales',
      source: 'Wikidata Query Service, requête sans LIMIT (P31 Q159719 + P625)',
      license: 'CC0 1.0 (Wikidata)',
      count: 1060,
      bytes: 0,
      readAt: '2026-12-15T00:00:00Z',
      read: readWikidataPlants,
    },
    {
      id: 'ouvert-banque-mondiale-population',
      label: 'Population par pays · Banque mondiale',
      unit: 'pays',
      source: 'API WDI de la Banque mondiale, SP.POP.TOTL, toutes pages',
      license: 'CC BY 4.0 (Banque mondiale, World Development Indicators)',
      count: 211,
      bytes: 3528198,
      readAt: '2026-12-15T00:00:00Z',
      read: readWorldBankPopulation,
    },
  ];

  const byId = new Map(BASES.map((base) => [base.id, base]));

  const catalog = () =>
    BASES.map((base) => ({
      id: base.id,
      label: base.label,
      unit: base.unit,
      count: base.count,
      bytes: base.bytes,
      readAt: base.readAt,
      source: base.source,
      license: base.license,
    }));

  async function read(id) {
    const base = byId.get(id);
    if (!base) throw new Error(`Base inconnue : ${id}`);
    const snapshot = await base.read();
    return {
      ...snapshot,
      desc: { id, label: base.label, unit: base.unit, source: base.source, license: base.license },
    };
  }

  window.ATLAS_OPEN_BASES = {
    catalog,
    has: (id) => byId.has(id),
    read,
    ids: () => [...byId.keys()],
    /** Couleur de rendu par base ouverte ; le défaut suit la palette ATLAS. */
    color: (id) =>
      id === 'ouvert-postgis-railways'
        ? 'rgba(234,200,132,.72)'
        : id === 'ouvert-gisco-nuts'
          ? 'rgba(126,224,200,.42)'
          : null,
  };
})();
