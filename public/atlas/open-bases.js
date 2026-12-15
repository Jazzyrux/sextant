/* ATLAS — bases ouvertes, lues en entier et posées dans la liste unique.
 *
 * Bases publiques, un lecteur par base, aucun échantillon : la lecture va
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

  /* ---------- lecteurs ajoutés : France d'abord, puis le monde ---------- */

  const WFS = 'https://data.geopf.fr/wfs/ows';

  /**
   * WFS de la Géoplateforme (IGN), lu page par page jusqu'au dernier objet
   * annoncé par `numberMatched`. Une géométrie linéaire rend ses polylignes
   * complètes, une géométrie surfacique ses anneaux, un point ses coordonnées.
   */
  async function readWfsFeatures(typeName, options = {}) {
    const page = options.page || 2000;
    const records = [];
    let matched = 0;
    for (let start = 0; start < 200000; start += page) {
      const url =
        `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(typeName)}` +
        `&COUNT=${page}&STARTINDEX=${start}&SRSNAME=CRS:84&OUTPUTFORMAT=application/json`;
      const payload = await readJson(url, { cache: 'force-cache' });
      const features = (payload && payload.features) || [];
      matched = Number(payload && (payload.numberMatched ?? payload.totalFeatures)) || matched;
      for (const feature of features) {
        if (options.points) {
          const coords = feature.geometry && feature.geometry.type === 'Point' ? feature.geometry.coordinates : null;
          if (!coords || !Number.isFinite(Number(coords[1]))) continue;
          records.push({ lat: Number(coords[1]), lon: Number(coords[0]), count: 1, label: options.label(feature.properties || {}) });
          continue;
        }
        const parts = pathsOf(feature.geometry);
        if (!parts.length) continue;
        records.push({ parts, label: options.label(feature.properties || {}) });
      }
      if (features.length < page) break;
      if (matched && start + page >= matched) break;
    }
    return { kind: options.points ? 'points' : options.kind || 'lines', records, count: records.length, matched };
  }

  /** Lignes électriques BD TOPO : 14 486 tracés, tous les sommets, jamais un point. */
  function readLignesElectriques() {
    return readWfsFeatures('BDTOPO_V3:ligne_electrique', {
      kind: 'lines',
      label: (p) => `Ligne ${p.nature || p.voltage || 'électrique'}${p.tension ? ` · ${p.tension}` : ''}`.trim(),
    });
  }

  /** Postes de transformation BD TOPO : 4 133 emprises, anneaux fermés. */
  function readPostesTransformation() {
    return readWfsFeatures('BDTOPO_V3:poste_de_transformation', {
      kind: 'polygons',
      label: (p) => `Poste ${p.nature || ''}${p.tension ? ` · ${p.tension}` : ''}`.trim(),
    });
  }

  /**
   * Centres des communes publiés par l'API géo (Etalab) : 34 969 points, une
   * population par commune. Sert aussi de table de points pour les bases qui
   * ne publient qu'un code commune.
   */
  let communesPromise = null;
  function readCommunesCentre() {
    if (!communesPromise) {
      communesPromise = readJson(
        'https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,centre&format=json',
        { cache: 'force-cache' },
      ).then((rows) => {
        const byCode = new Map();
        const records = [];
        for (const row of Array.isArray(rows) ? rows : []) {
          const centre = row.centre && row.centre.coordinates;
          if (!centre || !Number.isFinite(Number(centre[1]))) continue;
          const point = {
            lat: Number(centre[1]),
            lon: Number(centre[0]),
            count: Number(row.population) || 0,
            label: row.nom || row.code,
            code: row.code,
            departement: row.codeDepartement || '',
            population: Number(row.population) || 0,
          };
          records.push(point);
          byCode.set(row.code, point);
        }
        return { records, byCode, total: Array.isArray(rows) ? rows.length : 0 };
      });
    }
    return communesPromise;
  }

  async function readCommunesPopulation() {
    const table = await readCommunesCentre();
    return {
      kind: 'points',
      records: table.records,
      count: table.records.length,
      derived: { method: 'centre communal publié par l’API géo', placed: table.records.length, total: table.total },
    };
  }

  /**
   * ODRE (RTE, Enedis, producteurs) : les 143 712 installations de production
   * et de stockage, agrégées par département. La base ne publie aucune
   * coordonnée : le point est le barycentre des centres communaux du
   * département, et la fiche dit la méthode.
   */
  async function readParcProductionDepartements() {
    const query =
      'select=codedepartement%2Csum(puismaxinstallee)%20as%20kw%2Ccount(*)%20as%20n&group_by=codedepartement&limit=200';
    const payload = await readJson(
      `https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/registre-national-installation-production-stockage-electricite-agrege/records?${query}`,
      { cache: 'force-cache' },
    );
    const rows = (payload && payload.results) || [];
    const table = await readCommunesCentre();
    const sums = new Map();
    for (const point of table.records) {
      const code = point.departement;
      if (!code) continue;
      const bin = sums.get(code) || { lat: 0, lon: 0, n: 0 };
      bin.lat += point.lat;
      bin.lon += point.lon;
      bin.n += 1;
      sums.set(code, bin);
    }
    const records = [];
    let total = 0;
    for (const row of rows) {
      const code = String(row.codedepartement || '').trim();
      const bin = sums.get(code.padStart(2, '0')) || sums.get(code);
      if (!bin || !bin.n) continue;
      const installations = Number(row.n) || 0;
      total += installations;
      records.push({
        lat: bin.lat / bin.n,
        lon: bin.lon / bin.n,
        count: installations,
        value: Math.round((Number(row.kw) || 0) / 100) / 10,
        label: `Département ${code} · ${installations} installations`,
        departement: code,
      });
    }
    return {
      kind: 'points',
      records,
      count: total,
      derived: {
        method: 'barycentre des centres communaux du département (la base ODRE ne publie que le code département)',
        placed: records.length,
        total,
        note: `${total} installations agrégées en ${records.length} points départementaux · puissance en MW`,
      },
    };
  }

  /**
   * RÉNaSS (EOST/CNRS) : le catalogue sismique français. Le service FDSN rend
   * au plus 20 000 événements par requête ; c'est son plafond, pas celui du
   * site, et le compteur affiché est le nombre réellement reçu.
   */
  async function readSeismesRenass() {
    const payload = await readJson('https://api.franceseisme.fr/fdsnws/event/1/query?format=json&limit=20000&orderby=time', {
      cache: 'force-cache',
    });
    const features = (payload && payload.features) || [];
    const records = [];
    for (const feature of features) {
      const p = feature.properties || {};
      const mag = Number(p.mag);
      if (!Number.isFinite(mag)) continue;
      const lat = Number(p.latitude ?? feature.geometry?.coordinates?.[1]);
      const lon = Number(p.longitude ?? feature.geometry?.coordinates?.[0]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      records.push({
        lat,
        lon,
        count: mag,
        value: mag,
        label: `${(p.description && (p.description.fr || p.description.en)) || 'Séisme'} · M${mag.toFixed(1)}`,
        time: p.time || '',
        depth: Number(p.depth) || 0,
      });
    }
    return { kind: 'points', records, count: records.length, received: features.length };
  }

  /**
   * Hubeau / ADES (BRGM) : les stations piézométriques de suivi des nappes.
   * L'API refuse `page * size > 20 000` : la France est donc découpée en huit
   * mailles `bbox` (deux pour la métropole, six pour l'outre-mer, Saint-Martin
   * compris) et chaque maille est lue page par page jusqu'à épuisement, dans la
   * limite `page * size <= 20 000`. Les mailles se touchent : les stations à
   * cheval sont dédoublonnées par `code_bss`. La somme des lectures égale le
   * `count` global (aucun trou). Trois stations de Saint-Martin n'ont pas de
   * point publié : elles sont posées au centre de leur commune (API géo).
   */
  const NAPPES_TILES = [
    '-5.5,41.2,3.0,51.3',
    '3.0,41.2,9.8,51.3',
    '-62.0,15.8,-60.9,16.6',
    '-63.3,17.7,-62.7,18.3',
    '-61.4,14.3,-60.7,15.0',
    '-54.7,2.0,-51.5,5.9',
    '55.1,-21.5,55.9,-20.8',
    '44.9,-13.1,45.4,-12.5',
  ];

  async function readNappesPiezometriques() {
    const endpoint = 'https://hubeau.eaufrance.fr/api/v1/niveaux_nappes/stations?format=json';
    const size = 10000;
    const maxDepth = 20000;
    const head = await readJson(`${endpoint}&size=1&page=1`, { cache: 'force-cache' });
    const announced = Number(head && head.count) || 0;
    const byBss = new Map();
    for (const bbox of NAPPES_TILES) {
      let tileCount = 0;
      let received = 0;
      for (let page = 1; page * size <= maxDepth; page += 1) {
        const payload = await readJson(`${endpoint}&size=${size}&page=${page}&bbox=${bbox}`, {
          cache: 'force-cache',
        });
        tileCount = Number(payload && payload.count) || tileCount;
        const rows = (payload && payload.data) || [];
        received += rows.length;
        for (const row of rows) {
          const key = row.code_bss || row.bss_id || row.urn_bss;
          if (key && !byBss.has(key)) byBss.set(key, row);
        }
        if (rows.length < size) break;
      }
      if (received < tileCount) {
        throw new Error(`Hubeau nappes : ${received}/${tileCount} stations lues dans la maille ${bbox} (plafond page * size = ${maxDepth})`);
      }
    }
    let communes = null;
    let derivedPoints = 0;
    const records = [];
    for (const row of byBss.values()) {
      const coords = row.geometry && row.geometry.coordinates;
      const rawLat = coords ? coords[1] : row.y;
      const rawLon = coords ? coords[0] : row.x;
      let lat = rawLat == null || rawLat === '' ? NaN : Number(rawLat);
      let lon = rawLon == null || rawLon === '' ? NaN : Number(rawLon);
      let derived = false;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        if (!communes) communes = await readCommunesCentre();
        const commune = communes.byCode.get(String(row.code_commune_insee || ''));
        if (!commune) {
          throw new Error(`Hubeau nappes : station ${row.code_bss || row.bss_id || '?'} sans point ni centre communal`);
        }
        lat = commune.lat;
        lon = commune.lon;
        derived = true;
        derivedPoints += 1;
      }
      records.push({
        lat,
        lon,
        count: Number(row.nb_mesures_piezo) || 1,
        label: `Nappe ${row.code_bss || ''} · ${row.nom_commune || row.libelle_pe || ''}`.trim(),
        bss: row.code_bss || '',
        mesures: Number(row.nb_mesures_piezo) || 0,
        altitude: Number(row.altitude_station) || 0,
        ...(derived ? { derived: 'centre communal' } : {}),
      });
    }
    return {
      kind: 'points',
      records,
      count: records.length,
      total: announced,
      derived: {
        method: 'coordonnées publiées par Hubeau (ADES) ; stations sans point publié placées au centre de leur commune (API géo)',
        placed: records.length,
        total: announced,
        note: `${records.length} stations posées sur ${announced} annoncées · ${NAPPES_TILES.length} mailles bbox lues sans trou · ${derivedPoints} point${derivedPoints > 1 ? 's' : ''} dérivé${derivedPoints > 1 ? 's' : ''} (centre communal) · ${byBss.size} stations uniques`, 
      },
    };
  }

  /* ---------- lecteurs ajoutés : éducation, biodiversité, marchés, monde ---------- */

  async function readText(url, options = {}) {
    const res = await fetch(url, { cache: 'force-cache', ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.text();
  }

  /** CSV minimal, guillemets compris : deux fichiers du monde entier en dépendent. */
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else quoted = false;
        } else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') {
        row.push(cell);
        cell = '';
      } else if (c === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (c !== '\r') cell += c;
    }
    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  /**
   * Annuaire de l'éducation nationale : 68 549 établissements, chacun à la
   * position publiée par le ministère. Aucun plafond : l'export rend tout.
   */
  async function readEcoles() {
    const rows = await readJson(
      'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-annuaire-education/exports/json' +
        '?select=nom_etablissement%2Ctype_etablissement%2Cstatut_public_prive%2Clatitude%2Clongitude',
      { cache: 'force-cache' },
    );
    const records = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const lat = Number(row.latitude);
      const lon = Number(row.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      records.push({
        lat,
        lon,
        count: 1,
        label: `${row.type_etablissement || 'Établissement'} · ${row.nom_etablissement || ''}`.trim(),
        type: row.type_etablissement || '',
        statut: row.statut_public_prive || '',
      });
    }
    return { kind: 'points', records, count: records.length };
  }

  /** Réserves naturelles nationales (INPN/PatriNat) : 189 sites, anneaux entiers. */
  function readReservesNaturelles() {
    return readWfsFeatures('patrinat_rnn:rnn', {
      kind: 'polygons',
      page: 200,
      label: (p) => `Réserve naturelle · ${p.nom_site || ''}`.trim(),
    });
  }

  /**
   * BOAMP (DILA) : 1 736 403 avis de marchés publics, comptés par département.
   * L'avis ne publie pas de coordonnée : le point est le barycentre des centres
   * communaux du département, et la fiche porte la méthode.
   */
  async function readMarchesPublics() {
    const payload = await readJson(
      'https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records' +
        '?select=code_departement%2C%20count(*)%20as%20n&group_by=code_departement&limit=200&order_by=code_departement',
      { cache: 'force-cache' },
    );
    const rows = (payload && payload.results) || [];
    // Le group_by rend le nombre de groupes comme total : le nombre d'avis du
    // jeu se lit sur une requête simple, pas sur la somme par département (un
    // avis peut viser plusieurs départements).
    const head = await readJson(
      'https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records?limit=1&select=idweb',
      { cache: 'force-cache' },
    );
    const datasetTotal = Number(head && head.total_count) || 0;
    const table = await readCommunesCentre();
    const sums = new Map();
    for (const point of table.records) {
      const code = point.departement;
      if (!code) continue;
      const bin = sums.get(code) || { lat: 0, lon: 0, n: 0 };
      bin.lat += point.lat;
      bin.lon += point.lon;
      bin.n += 1;
      sums.set(code, bin);
    }
    const records = [];
    let total = 0;
    for (const row of rows) {
      const code = String(row.code_departement || '').trim();
      if (!code) continue;
      const bin = sums.get(code) || sums.get(code.padStart(2, '0'));
      if (!bin || !bin.n) continue;
      const avis = Number(row.n) || 0;
      total += avis;
      records.push({ lat: bin.lat / bin.n, lon: bin.lon / bin.n, count: avis, label: `Département ${code} · ${avis} avis` });
    }
    return {
      kind: 'points',
      records,
      count: datasetTotal || total,
      derived: {
        method: 'barycentre des centres communaux du département (l’avis BOAMP ne porte que le code département)',
        placed: records.length,
        total: datasetTotal || total,
        note: `${records.length} départements posés · ${datasetTotal} avis dans le jeu · ${total} avis comptés par département (un avis peut en viser plusieurs)`,
      },
    };
  }

  /**
   * Global Power Plant Database (WRI) : 34 936 centrales dans le monde, chacune
   * à ses coordonnées publiées, avec sa puissance installée.
   */
  async function readWriCentrales() {
    const text = await readText(
      'https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv',
    );
    const rows = parseCsv(text);
    const head = rows[0] || [];
    const at = (name) => head.indexOf(name);
    const iLat = at('latitude');
    const iLon = at('longitude');
    const iName = at('name');
    const iCap = at('capacity_mw');
    const iFuel = at('primary_fuel');
    const iCountry = at('country_long');
    const records = [];
    for (let i = 1; i < rows.length; i += 1) {
      const row = rows[i];
      const lat = Number(row[iLat]);
      const lon = Number(row[iLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
      records.push({
        lat,
        lon,
        count: Number(row[iCap]) || 0,
        value: Number(row[iCap]) || 0,
        label: `${row[iName] || 'Centrale'} · ${row[iFuel] || ''} · ${row[iCountry] || ''}`.trim(),
        fuel: row[iFuel] || '',
        country: row[iCountry] || '',
      });
    }
    return { kind: 'points', records, count: records.length, rows: rows.length - 1 };
  }

  /**
   * OurAirports : 86 529 aéroports et héliports du monde, tous avec leurs
   * coordonnées, lus ligne à ligne, sans filtre.
   */
  async function readAeroports() {
    const text = await readText('https://davidmegginson.github.io/ourairports-data/airports.csv');
    const rows = parseCsv(text);
    const head = rows[0] || [];
    const at = (name) => head.indexOf(name);
    const iLat = at('latitude_deg');
    const iLon = at('longitude_deg');
    const iName = at('name');
    const iType = at('type');
    const iCountry = at('iso_country');
    const records = [];
    for (let i = 1; i < rows.length; i += 1) {
      const row = rows[i];
      const lat = Number(row[iLat]);
      const lon = Number(row[iLon]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      records.push({
        lat,
        lon,
        count: 1,
        label: `${row[iName] || 'Aéroport'} · ${row[iType] || ''} · ${row[iCountry] || ''}`.trim(),
        type: row[iType] || '',
        country: row[iCountry] || '',
      });
    }
    return { kind: 'points', records, count: records.length, rows: rows.length - 1 };
  }

  /**
   * Établissements de santé de France (OpenStreetMap, diffusé par Opendatasoft) :
   * 49 286 fiches géolocalisées, lues d'un seul export, sans plafond.
   */
  async function readEtablissementsSante() {
    const rows = await readJson(
      'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/osm-france-healthcare/exports/json' +
        '?select=name%2Ctype%2Coperator%2Cmeta_name_dep%2Cmeta_geo_point',
      { cache: 'force-cache' },
    );
    const records = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const point = row.meta_geo_point || {};
      const lat = Number(point.lat);
      const lon = Number(point.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      records.push({
        lat,
        lon,
        count: 1,
        label: `${row.type || 'Établissement'} · ${row.name || ''}`.trim(),
        type: row.type || '',
        departement: row.meta_name_dep || '',
      });
    }
    return { kind: 'points', records, count: records.length };
  }

  /** EONET (NASA) : les événements naturels ouverts, géométrie publiée. */
  let eonetPromise = null;
  function readEonetRaw() {
    if (!eonetPromise) {
      eonetPromise = readJson('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=1000', { cache: 'force-cache' }).then(
        (payload) => (payload && payload.events) || [],
      );
    }
    return eonetPromise;
  }

  function eonetPoints(event) {
    const out = [];
    for (const g of event.geometry || []) {
      if (g.type === 'Point' && Array.isArray(g.coordinates)) out.push(g.coordinates);
      else if ((g.type === 'Polygon' || g.type === 'MultiPolygon') && Array.isArray(g.coordinates)) {
        const ring = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0] && g.coordinates[0][0];
        if (Array.isArray(ring) && ring.length) {
          let lat = 0;
          let lon = 0;
          for (const q of ring) {
            lon += Number(q[0]);
            lat += Number(q[1]);
          }
          out.push([lon / ring.length, lat / ring.length]);
        }
      }
    }
    return out;
  }

  async function readEonetEvenements() {
    const events = await readEonetRaw();
    const records = [];
    for (const event of events) {
      const points = eonetPoints(event);
      if (!points.length) continue;
      const last = points[points.length - 1];
      const lat = Number(last[1]);
      const lon = Number(last[0]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const categorie = (event.categories && event.categories[0] && event.categories[0].title) || 'Événement';
      records.push({ lat, lon, count: 1, label: `${categorie} · ${event.title || event.id}` });
    }
    return { kind: 'points', records, count: records.length, received: events.length };
  }

  async function readEonetTraces() {
    const events = await readEonetRaw();
    const records = [];
    for (const event of events) {
      const points = eonetPoints(event).filter((q) => Number.isFinite(Number(q[0])) && Number.isFinite(Number(q[1])));
      if (points.length < 2) continue;
      const categorie = (event.categories && event.categories[0] && event.categories[0].title) || 'Événement';
      records.push({ parts: [points.map((q) => [Number(q[0]), Number(q[1])])], label: `${categorie} · ${event.title || event.id}` });
    }
    return { kind: 'lines', records, count: records.length };
  }

  /* ---------- référentiels officiels découpés côté dépôt ----------
   * Un fichier trop gros pour un seul chargement navigateur (FINESS, ZNIEFF,
   * Natura 2000, Vigicrues, SIRENE) est découpé par
   * `scripts/build-terrain-layers.mjs` en morceaux servis statiquement sous
   * `/atlas/referentiels/`. Le lecteur lit le manifeste, puis tous les
   * morceaux, et pose chaque fiche : aucun échantillon, aucun plafond.
   */
  const REFERENTIELS = '/atlas/referentiels/';

  async function readReferentiel(file) {
    return readJson(REFERENTIELS + file, { cache: 'force-cache' });
  }

  /** Lit les morceaux d'un manifeste par groupes, sans en perdre un. */
  async function readParts(files, onPart) {
    let missing = 0;
    for (let i = 0; i < files.length; i += 12) {
      const group = files.slice(i, i + 12);
      const payloads = await Promise.all(
        group.map((file) => readReferentiel(file).catch(() => null)),
      );
      payloads.forEach((payload, index) => {
        if (!payload) { missing += 1; return; }
        onPart(payload, group[index]);
      });
    }
    return missing;
  }

  /**
   * FINESS (ANS, diffusé par data.gouv.fr) : le référentiel officiel des
   * établissements de santé, lu en entier — 89 551 fiches, toutes
   * géolocalisées par la source, réparties en 92 fichiers départementaux.
   */
  async function readFiness() {
    const man = await readReferentiel('finess/index.json');
    const records = [];
    const missing = await readParts(
      (man.parts || []).map((part) => part.file),
      (payload) => {
        for (const point of payload.points || []) {
          records.push({ ...point, departement: payload.departement });
        }
      },
    );
    return {
      kind: 'points',
      records,
      count: records.length,
      missing,
      derived: {
        method: 'coordonnées publiées par FINESS (colonnes longitude et latitude du fichier open-finess)',
        placed: records.length,
        total: man.lines,
        note: `${man.lines} lignes du fichier officiel lues · ${records.length} établissements géolocalisés et posés · ${(man.parts || []).length} fichiers départementaux · ${man.writtenAt}`,
      },
    };
  }

  /**
   * ZNIEFF 1, ZNIEFF 2, Natura 2000 SIC et ZPS (INPN / PatriNat) : chaque
   * objet du WFS Géoplateforme est posé, en anneaux fermés, avec sa géométrie
   * simplifiée par Douglas-Peucker côté dépôt. Aucun objet n'est retiré.
   */
  async function readZoneProtegee(file) {
    const payload = await readReferentiel(file);
    const records = (payload.features || []).map((feature) => ({
      parts: feature.parts,
      label: feature.label,
      code: feature.code,
      surface: feature.surface,
    }));
    return {
      kind: 'polygons',
      records,
      count: records.length,
      derived: {
        method: `géométrie officielle simplifiée Douglas-Peucker (seuil ${payload.tolerance}°)`,
        placed: records.length,
        total: payload.matched,
        note: `${payload.objects} objets sur ${payload.matched} annoncés · ${payload.rawVertices} sommets → ${payload.vertices} · ${(payload.rawBytes / 1048576).toFixed(1)} Mo bruts`.replace(' · 0 Mo bruts', ''),
      },
    };
  }

  /**
   * Vigicrues (SCHAPI) : les 337 tronçons de vigilance, relevé versionné au
   * dépôt. La source ne donne aucun en-tête CORS et le relais du site n'accepte
   * que les URL de Release GitHub : la lecture directe est refusée par le
   * navigateur, le relevé mesuré est donc servi statiquement. Donnée linéaire :
   * chaque tronçon est une polyligne complète, jamais un point.
   */
  async function readVigicrues() {
    const payload = await readReferentiel('vigicrues.json');
    const records = (payload.features || []).map((feature) => ({
      parts: feature.parts,
      label: feature.label,
      niveau: feature.niveau,
      cours: feature.cours,
    }));
    return {
      kind: 'lines',
      records,
      count: records.length,
      derived: {
        method: 'relevé versionné du GeoJSON Vigicrues (aucun en-tête CORS sur la source)',
        placed: records.length,
        total: payload.received,
        note: `${payload.objects} tronçons sur ${payload.received} reçus · ${payload.vertices} sommets · ${payload.writtenAt}`,
      },
    };
  }

  /**
   * MagOSM pharmacies (OpenStreetMap) : la source annonçait CORS mais le
   * navigateur a bloqué la même réponse pour les hôpitaux du même WFS ; le
   * relevé de 19 157 pharmacies est servi statiquement, un point par officine.
   */
  async function readPharmaciesMagosm() {
    const payload = await readReferentiel('pharmacies.json');
    const records = (payload.points || []).map((point) => ({
      lat: point.lat,
      lon: point.lon,
      count: 1,
      label: point.label,
      ville: point.ville,
    }));
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'relevé versionné du WFS MagOSM (CORS incertain pour ce service)',
        placed: records.length,
        total: payload.received,
        note: `${payload.objects} pharmacies sur ${payload.received} reçues · ${payload.writtenAt}`,
      },
    };
  }

  /**
   * INSEE — géolocalisation des établissements du répertoire SIRENE
   * (novembre 2026). Aucune API de recherche : le fichier complet de 4,26 Go
   * est lu en entier au dépôt, ligne à ligne. Chaque établissement géolocalisé
   * tombe dans une maille de 0,01° : le compteur est le nombre réel
   * d'établissements lus, la fiche dit combien de mailles les portent.
   */
  async function readEntreprisesSirene() {
    const payload = await readReferentiel('entreprises.json');
    const records = (payload.points || []).map((point) => ({
      lat: point.lat,
      lon: point.lon,
      count: point.count,
    }));
    return {
      kind: 'points',
      records,
      count: payload.count,
      derived: {
        method: `maille de ${payload.pas}° sur la latitude et la longitude publiées par l'INSEE`,
        placed: records.length,
        total: payload.geolocated,
        note: `${payload.lines} lignes lues · ${payload.geolocated} établissements géolocalisés · ${payload.cells} mailles de ${payload.pas}° · ${payload.departements} départements · ${payload.writtenAt}`,
      },
    };
  }

  /**
   * Centres de santé (Annuaire santé Ameli, CNAM) : tous les centres du
   * fichier complet, posés au point du site FINESS quand il existe, sinon au
   * centre de la commune, sinon au géocodage BAN (la fiche dit la méthode).
   */
  async function readCentresSante() {
    const payload = await readReferentiel('centres-sante.json');
    const records = (payload.points || []).map((point) => ({
      lat: point.lat,
      lon: point.lon,
      count: 1,
      label: point.label,
      code: point.code,
      ville: point.ville,
      specialites: point.specialites,
      carteVitale: point.carteVitale,
      apcv: point.apcv,
      coordSource: point.coordSource,
    }));
    return {
      kind: 'points',
      records,
      count: records.length,
      derived: {
        method: 'site FINESS géolocalisé (open-finess) quand il existe, sinon centre de commune (API géo), sinon géocodage BAN',
        placed: records.length,
        total: payload.centres,
        note: `${payload.lines} lignes lues · ${payload.centres} centres uniques · ${records.length} posés (${payload.fromFiness} FINESS, ${payload.fromCommune} centre commune, ${payload.fromBan} BAN) · sync CNAM ${payload.writtenAt}`,
      },
    };
  }

  /**
   * Maillage IRIS partagé par les couches population, profils et revenus :
   * contours 2024 IGN/INSEE (France métropolitaine + quatre DROM), lus en
   * morceaux, avec les valeurs INSEE RP 2022 et FiLoSoFi 2021 fusionnées.
   */
  let irisPromise = null;
  function readIrisBase() {
    if (!irisPromise) {
      irisPromise = (async () => {
        const man = await readReferentiel('iris/index.json');
        const records = [];
        const missing = await readParts(
          (man.parts || []).map((part) => part.file),
          (payload) => {
            for (const r of payload.features || []) {
              const csp = r.s || [];
              records.push({
                code: r.i,
                label: r.l,
                type: r.t,
                commune: r.m,
                departement: r.d,
                parts: r.p,
                count: r.n,
                population: r.n,
                age65: r.a,
                age75: r.b,
                csp: {
                  agriculteurs: csp[0],
                  artisansComm: csp[1],
                  cadres: csp[2],
                  profInterm: csp[3],
                  employes: csp[4],
                  ouvriers: csp[5],
                  retraites: csp[6],
                  autres: csp[7],
                },
                familles: r.f,
                menages: r.h,
                filoRow: Boolean(r.o),
                revenuMedian: r.r,
                q1: r.q,
                q3: r.Q,
                tauxPauvrete: r.z,
              });
            }
          },
        );
        return { man, records, missing };
      })();
    }
    return irisPromise;
  }

  async function readIrisPopulation() {
    const base = await readIrisBase();
    const records = base.records.map((r) => ({
      parts: r.parts,
      label: r.label,
      code: r.code,
      type: r.type,
      commune: r.commune,
      departement: r.departement,
      count: r.population,
      population: r.population,
    }));
    return {
      kind: 'polygons',
      records,
      count: records.length,
      missing: base.missing,
      derived: {
        method: 'contours IRIS 2024 IGN/INSEE (géographie 01/01/2024) ; population RP 2022 INSEE',
        placed: records.length,
        total: base.man.populationRows,
        note: `${base.man.populationRows} mailles RP 2022 lues · ${records.length} polygones IRIS posés · ${base.man.vertices} sommets · ${base.man.parts.length} morceaux`,
      },
    };
  }

  async function readIrisProfils() {
    const base = await readIrisBase();
    const records = base.records.map((r) => ({
      parts: r.parts,
      label: r.label,
      code: r.code,
      type: r.type,
      commune: r.commune,
      departement: r.departement,
      count: r.population,
      population: r.population,
      age65: r.age65,
      age75: r.age75,
      csp: r.csp,
      familles: r.familles,
      menages: r.menages,
      revenuMedian: r.revenuMedian,
      q1: r.q1,
      q3: r.q3,
      tauxPauvrete: r.tauxPauvrete,
    }));
    return {
      kind: 'polygons',
      records,
      count: records.length,
      missing: base.missing,
      derived: {
        method: 'contours IRIS 2024 IGN/INSEE ; âge, CSP et familles RP 2022 INSEE ; revenu médian disponible FiLoSoFi 2021',
        placed: records.length,
        total: base.man.populationRows,
        note: `${base.man.populationRows} mailles RP 2022 lues · ${records.length} profils IRIS posés · ${base.man.famillesRows} lignes familles · ${base.man.filoAttached} mailles avec FiLoSoFi 2021`,
      },
    };
  }

  async function readIrisRevenus() {
    const base = await readIrisBase();
    const records = base.records
      .filter((r) => r.filoRow)
      .map((r) => ({
        parts: r.parts,
        label: r.label,
        code: r.code,
        type: r.type,
        commune: r.commune,
        departement: r.departement,
        count: r.revenuMedian == null ? 0 : r.revenuMedian,
        population: r.population,
        revenuMedian: r.revenuMedian,
        q1: r.q1,
        q3: r.q3,
        tauxPauvrete: r.tauxPauvrete,
      }));
    return {
      kind: 'polygons',
      records,
      count: records.length,
      missing: base.missing,
      derived: {
        method: 'contours IRIS 2024 IGN/INSEE ; revenu médian disponible, quartiles et taux de pauvreté FiLoSoFi 2021 (INSEE)',
        placed: records.length,
        total: base.man.revenueRows,
        note: `${base.man.filoRows} lignes FiLoSoFi 2021 lues · ${records.length} mailles posées sur ${base.man.revenueRows} (${base.man.filoUnmatched} codes de géographie antérieure sans contour 2024) · ${records.length} polygones`,
      },
    };
  }

  /**
   * RPPS / Annuaire Santé ANS : l'extraction complète PS Libre Accès
   * (personne-activité) est lue ligne à ligne au dépôt. Le fichier officiel
   * ne porte pas de coordonnée : le point vient du site FINESS géolocalisé
   * quand il existe, sinon du centre de commune (API géo), sinon du
   * géocodage BAN ; les lignes sans aucune adresse sont comptées.
   */
  let rppsPromise = null;
  function readRppsBase() {
    if (!rppsPromise) {
      rppsPromise = (async () => {
        const man = await readReferentiel('rpps/index.json');
        const records = [];
        const missing = await readParts(
          (man.parts || []).map((part) => part.file),
          (payload) => {
            for (const point of payload.points || []) {
              records.push({ lat: point[0], lon: point[1], count: 1 });
            }
          },
        );
        return { man, records, missing };
      })();
    }
    return rppsPromise;
  }

  async function readRpps() {
    const base = await readRppsBase();
    const records = base.records;
    return {
      kind: 'points',
      records,
      count: records.length,
      missing: base.missing,
      derived: {
        method: 'site FINESS géolocalisé quand il existe, sinon centre de commune (API géo), sinon géocodage BAN ; lignes sans adresse ni commune ni FINESS comptées à part',
        placed: records.length,
        total: base.man.lines,
        note: `${base.man.lines} lignes RPPS lues · ${records.length} points posés (${base.man.derivedFiness} FINESS, ${base.man.derivedCommune} centre commune, ${base.man.derivedBan} BAN) · ${base.man.withoutLocation} lignes sans localisation · ${base.man.parts.length} morceaux`,
      },
    };
  }

  /**
   * Ministère de la Culture — huit jeux data.gouv.fr lus au dépôt :
   * Muséofile, Mérimée, Palissy, SPR, Maisons des Illustres, Librairies,
   * Architecture contemporaine remarquable et Jardins remarquables.
   * Chaque morceau porte des points [lat, lon, libellé, compteur] ; Palissy
   * compte ses objets dans le centre de chaque commune, la base ne publiant
   * aucune coordonnée. Aucun objet n'est retiré au chargement.
   */
  let culturePromise = null;
  function readCultureBase() {
    if (!culturePromise) {
      culturePromise = (async () => {
        const man = await readReferentiel('culture/index.json');
        const layers = {};
        let missing = 0;
        for (const [key, layer] of Object.entries(man.layers || {})) {
          const points = [];
          missing += await readParts(
            (layer.parts || []).map((part) => part.file),
            (payload) => {
              for (const row of payload.points || []) {
                points.push({ lat: row[0], lon: row[1], label: row[2], count: row[3] ?? 1 });
              }
            },
          );
          layers[key] = { meta: layer, points };
        }
        return { man, layers, missing };
      })();
    }
    return culturePromise;
  }

  function readCultureLayer(key) {
    return async () => {
      const base = await readCultureBase();
      const layer = base.layers[key];
      const meta = layer.meta;
      const records = layer.points.map((point) => ({
        lat: point.lat,
        lon: point.lon,
        count: point.count,
        label: point.label,
      }));
      const snapshot = { kind: 'points', records, count: meta.placed, missing: base.missing };
      if (meta.derived || meta.unmatched) {
        snapshot.derived = {
          method: meta.method,
          placed: meta.placed,
          total: meta.rows,
          note: meta.note,
        };
      }
      return snapshot;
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
    {
      id: 'ouv-fr-lignes-electriques',
      label: 'Lignes électriques · BD TOPO IGN',
      unit: 'tracés',
      source: 'WFS Géoplateforme, BDTOPO_V3:ligne_electrique, CRS:84, pagination STARTINDEX',
      license: 'Licence Ouverte 2.0 (Etalab) — IGN BD TOPO',
      count: 14486,
      bytes: 19500000,
      readAt: '2026-12-15T00:00:00Z',
      read: readLignesElectriques,
    },
    {
      id: 'ouv-fr-postes-transformation',
      label: 'Postes de transformation · BD TOPO IGN',
      unit: 'postes',
      source: 'WFS Géoplateforme, BDTOPO_V3:poste_de_transformation, emprises',
      license: 'Licence Ouverte 2.0 (Etalab) — IGN BD TOPO',
      count: 4133,
      bytes: 3745000,
      readAt: '2026-12-15T00:00:00Z',
      read: readPostesTransformation,
    },
    {
      id: 'ouv-fr-parc-production',
      label: 'Parc de production électrique · ODRE',
      unit: 'installations',
      source: 'ODRE, registre national des installations de production et de stockage, agrégé par département',
      license: 'Licence Ouverte 2.0 (Etalab) — ODRE / RTE',
      count: 143712,
      bytes: 4395,
      readAt: '2026-12-15T00:00:00Z',
      read: readParcProductionDepartements,
    },
    {
      id: 'ouv-fr-seismes-renass',
      label: 'Séismes en France · RÉNaSS',
      unit: 'séismes',
      source: 'RÉNaSS, api.franceseisme.fr, FDSN event/query format=json, 20 000 derniers événements',
      license: 'RÉNaSS (EOST/CNRS) — licence non affichée par le service',
      count: 20000,
      bytes: 11166008,
      readAt: '2026-12-15T00:00:00Z',
      read: readSeismesRenass,
    },
    {
      id: 'ouv-fr-nappes',
      label: 'Stations de nappes · Hubeau/ADES',
      unit: 'stations',
      source: 'Hubeau, niveaux_nappes/stations, découpage bbox en 8 mailles, size=10000, page * size ≤ 20 000',
      license: 'Licence Ouverte 2.0 (Etalab) — BRGM / Eaufrance',
      count: 23416,
      bytes: 4000000,
      readAt: '2026-12-15T00:00:00Z',
      read: readNappesPiezometriques,
    },
    {
      id: 'ouv-fr-communes',
      label: 'Communes de France · population et centre',
      unit: 'communes',
      source: 'API géo (Etalab), /communes fields=nom,code,codeDepartement,population,centre',
      license: 'Licence Ouverte 2.0 (Etalab) — API géo',
      count: 34969,
      bytes: 4727698,
      readAt: '2026-12-15T00:00:00Z',
      read: readCommunesPopulation,
    },
    {
      id: 'ouv-fr-ecoles',
      label: 'Écoles et lycées · annuaire de l’Éducation nationale',
      unit: 'établissements',
      source: 'data.education.gouv.fr, fr-en-annuaire-education, export JSON complet',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de l’Éducation nationale',
      count: 68549,
      bytes: 13304726,
      readAt: '2026-12-15T00:00:00Z',
      read: readEcoles,
    },
    {
      id: 'ouv-fr-reserves-naturelles',
      label: 'Réserves naturelles nationales · INPN',
      unit: 'réserves',
      source: 'WFS Géoplateforme, patrinat_rnn:rnn, périmètres officiels',
      license: 'Licence Ouverte 2.0 (Etalab) — INPN / PatriNat (MNHN)',
      count: 189,
      bytes: 4100000,
      readAt: '2026-12-15T00:00:00Z',
      read: readReservesNaturelles,
    },
    {
      id: 'ouv-fr-marches-publics',
      label: 'Marchés publics · BOAMP par département',
      unit: 'avis',
      source: 'BOAMP (DILA), comptage de tous les avis par code département',
      license: 'Licence Ouverte 2.0 (Etalab) — DILA BOAMP',
      count: 1736403,
      bytes: 4395,
      readAt: '2026-12-15T00:00:00Z',
      read: readMarchesPublics,
    },
    {
      id: 'ouv-fr-hopitaux',
      label: 'Établissements de santé · OpenStreetMap France',
      unit: 'établissements',
      source: 'Opendatasoft public, osm-france-healthcare, export JSON complet (49 286 fiches)',
      license: 'ODbL 1.0 — OpenStreetMap',
      count: 49286,
      bytes: 8802472,
      readAt: '2026-12-15T00:00:00Z',
      read: readEtablissementsSante,
    },
    {
      id: 'ouv-fr-finess',
      label: 'Établissements de santé · FINESS (référentiel officiel)',
      unit: 'établissements',
      source: 'open-finess (data.gouv.fr / ANS), finess-enrichi.csv, 89 551 fiches géolocalisées, 92 fichiers départementaux',
      license: 'Licence Ouverte 2.0 (Etalab) — FINESS, ministère de la Santé / ANS',
      count: 89551,
      bytes: 13998000,
      readAt: '2026-12-15T00:00:00Z',
      read: readFiness,
    },
    {
      id: 'ouv-fr-znieff1',
      label: 'ZNIEFF type 1 · espaces naturels d’intérêt écologique',
      unit: 'zones',
      source: 'WFS Géoplateforme patrinat_znieff1:znieff1, tous les objets, géométrie simplifiée au dépôt',
      license: 'Licence Ouverte 2.0 (Etalab) — INPN / PatriNat (MNHN)',
      count: 17626,
      bytes: 8849285,
      readAt: '2026-12-15T00:00:00Z',
      read: () => readZoneProtegee('znieff1.json'),
    },
    {
      id: 'ouv-fr-znieff2',
      label: 'ZNIEFF type 2 · grands ensembles écologiques',
      unit: 'zones',
      source: 'WFS Géoplateforme patrinat_znieff2:znieff2, tous les objets, géométrie simplifiée au dépôt',
      license: 'Licence Ouverte 2.0 (Etalab) — INPN / PatriNat (MNHN)',
      count: 2271,
      bytes: 3436283,
      readAt: '2026-12-15T00:00:00Z',
      read: () => readZoneProtegee('znieff2.json'),
    },
    {
      id: 'ouv-fr-natura2000-sic',
      label: 'Natura 2000 · SIC (sites d’intérêt communautaire)',
      unit: 'sites',
      source: 'WFS Géoplateforme patrinat_sic:sic, tous les objets, géométrie simplifiée au dépôt',
      license: 'Licence Ouverte 2.0 (Etalab) — INPN / PatriNat (MNHN)',
      count: 1355,
      bytes: 3410370,
      readAt: '2026-12-15T00:00:00Z',
      read: () => readZoneProtegee('natura2000-sic.json'),
    },
    {
      id: 'ouv-fr-natura2000-zps',
      label: 'Natura 2000 · ZPS (zones de protection spéciale)',
      unit: 'sites',
      source: 'WFS Géoplateforme patrinat_zps:zps, tous les objets, géométrie simplifiée au dépôt',
      license: 'Licence Ouverte 2.0 (Etalab) — INPN / PatriNat (MNHN)',
      count: 407,
      bytes: 1027224,
      readAt: '2026-12-15T00:00:00Z',
      read: () => readZoneProtegee('natura2000-zps.json'),
    },
    {
      id: 'ouv-fr-vigicrues',
      label: 'Vigilance crues · Vigicrues (337 tronçons)',
      unit: 'tronçons',
      source: 'Vigicrues / SCHAPI, InfoVigiCru.geojson, relevé versionné au dépôt (source sans CORS)',
      license: 'Licence Ouverte 2.0 (Etalab) — SCHAPI / Vigicrues',
      count: 337,
      bytes: 1087000,
      readAt: '2026-12-15T00:00:00Z',
      geometry: 'line',
      read: readVigicrues,
    },
    {
      id: 'ouv-fr-pharmacies-magosm',
      label: 'Pharmacies de France · MagOSM (OpenStreetMap)',
      unit: 'officines',
      source: 'MagOSM WFS magosm:pharmacies_point, relevé versionné au dépôt (CORS incertain)',
      license: 'ODbL 1.0 — OpenStreetMap, diffusé par MagOSM / Magellium',
      count: 19157,
      bytes: 1590000,
      readAt: '2026-12-15T00:00:00Z',
      read: readPharmaciesMagosm,
    },
    {
      id: 'ouv-fr-entreprises-sirene',
      label: 'Établissements géolocalisés · répertoire SIRENE (INSEE)',
      unit: 'établissements',
      source: 'INSEE, géolocalisation des établissements SIRENE, fichier complet lu au dépôt (maille 0,01°)',
      license: 'Licence Ouverte 2.0 (Etalab) — INSEE, répertoire SIRENE',
      count: 38136337,
      bytes: 16880000,
      readAt: '2026-12-15T00:00:00Z',
      read: readEntreprisesSirene,
    },
    {
      id: 'ouv-fr-rpps',
      label: 'Professionnels de santé · Annuaire Santé RPPS (ANS)',
      unit: 'professionnels',
      source: 'Annuaire Santé ANS, extraction PS Libre Accès Personne-Activité complète (data.gouv.fr), points dérivés FINESS / commune / BAN',
      license: 'Licence Ouverte v2.0 — Annuaire Santé, Agence du Numérique en Santé (ANS)',
      count: 1747269,
      bytes: 31427559,
      readAt: '2026-12-15T00:00:00Z',
      read: readRpps,
    },
    {
      id: 'ouv-fr-centres-sante',
      label: 'Centres de santé · Annuaire santé Ameli (CNAM)',
      unit: 'centres',
      source: 'Annuaire santé Ameli (Assurance Maladie), liste complète des centres de santé (data.gouv.fr), points dérivés FINESS / commune / BAN',
      license: 'Mention obligatoire L.1461-2 CSP — Annuaire santé Ameli (Assurance Maladie)',
      count: 3625,
      bytes: 1235134,
      readAt: '2026-12-15T00:00:00Z',
      read: readCentresSante,
    },
    {
      id: 'ouv-fr-iris-population',
      label: 'Population par IRIS · Recensement INSEE 2022',
      unit: 'mailles IRIS',
      source: 'INSEE RP 2022 base infracommunale Population (IRIS, géographie 01/01/2024) + contours IRIS 2024 IGN/INSEE',
      license: 'Licence Ouverte 2.0 (Etalab) — INSEE / IGN',
      count: 49276,
      bytes: 29122974,
      readAt: '2026-12-15T00:00:00Z',
      geometry: 'polygon',
      read: readIrisPopulation,
    },
    {
      id: 'ouv-fr-iris-profils',
      label: 'Profils IRIS · âge, CSP, familles, revenu (INSEE)',
      unit: 'mailles IRIS',
      source: 'INSEE RP 2022 (âge, CSP, familles) et FiLoSoFi 2021 (revenu) au maillage IRIS, géographie 01/01/2024',
      license: 'Licence Ouverte 2.0 (Etalab) — INSEE / IGN',
      count: 49276,
      bytes: 29122974,
      readAt: '2026-12-15T00:00:00Z',
      geometry: 'polygon',
      read: readIrisProfils,
    },
    {
      id: 'ouv-fr-iris-revenus',
      label: 'Revenu médian par IRIS · FiLoSoFi 2021 (INSEE)',
      unit: 'mailles IRIS',
      source: 'INSEE FiLoSoFi 2021 revenus disponibles au maillage IRIS (médiane, quartiles, taux de pauvreté) + contours IRIS 2024',
      license: 'Licence Ouverte 2.0 (Etalab) — INSEE / IGN',
      count: 16014,
      bytes: 29122974,
      readAt: '2026-12-15T00:00:00Z',
      geometry: 'polygon',
      read: readIrisRevenus,
    },
    {
      id: 'ouv-fr-musees-france',
      label: 'Musées de France · base Muséofile (ministère de la Culture)',
      unit: 'musées',
      source: 'data.gouv.fr, jeu « Répertoire des Musées de France : base Muséofile » (5d12ee8206e3e762c0c89a4c), CSV officiel POP muséofile.csv ; coordonnées publiées, 1 ligne sans coordonnée placée au centre de sa commune',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 1216,
      bytes: 91749,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('museofile'),
    },
    {
      id: 'ouv-fr-monuments-historiques',
      label: 'Immeubles protégés au titre des Monuments historiques · Mérimée',
      unit: 'immeubles',
      source: 'data.gouv.fr, jeu « Immeubles protégés au titre des Monuments Historiques » (5af120e5b595087cfabcde81), CSV officiel POP merimee.csv ; coordonnées WGS84 publiées, notices sans coordonnée placées au centre de leur commune (première commune listée si plusieurs, API géo)',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 46685,
      bytes: 2660423,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('merimee'),
    },
    {
      id: 'ouv-fr-objets-mh',
      label: 'Objets mobiliers protégés · base Palissy (ministère de la Culture)',
      unit: 'objets mobiliers',
      source: 'data.gouv.fr, jeu « Liste des objets protégés au titre des Monuments historiques » (615bcdd729be9185b3b0681a), CSV officiel POP palissy.csv ; aucune coordonnée publiée : chaque objet est compté dans sa commune (code INSEE ou nom), point = centre de la commune (API géo)',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 291574,
      bytes: 1151492,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('palissy'),
    },
    {
      id: 'ouv-fr-sites-patrimoniaux-remarquables',
      label: 'Sites patrimoniaux remarquables · communes (ministère de la Culture)',
      unit: 'communes',
      source: 'data.gouv.fr, jeu « Liste des sites patrimoniaux remarquables (SPR) » (628da9ff836d8bf454c7fd48), CSV officiel ; coordonnées de la commune publiées par la source',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 1164,
      bytes: 75246,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('spr'),
    },
    {
      id: 'ouv-fr-maisons-illustres',
      label: 'Maisons des Illustres · label du ministère de la Culture',
      unit: 'maisons',
      source: 'data.gouv.fr, jeu « Liste des Maisons des illustres » (5c90a51306e3e731ee4d34ca), CSV officiel ; latitude et longitude publiées par la source',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 273,
      bytes: 20273,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('mdi'),
    },
    {
      id: 'ouv-fr-librairies',
      label: 'Librairies en France · base du ministère de la Culture',
      unit: 'librairies',
      source: 'data.gouv.fr, jeu « Base des librairies en France » (69e5fb301c888dce6cd521e9), CSV officiel ; aucune coordonnée publiée : point = centre de la commune INSEE (API géo)',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 3237,
      bytes: 198401,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('librairies'),
    },
    {
      id: 'ouv-fr-architecture-contemporaine',
      label: 'Architecture contemporaine remarquable · édifices labellisés',
      unit: 'édifices',
      source: 'data.gouv.fr, jeu « Liste des édifices labellisés Architecture contemporaine remarquable (ACR) » (6042fe6ba3ef9e914a7ce5a3), CSV officiel POP merimee_acr.csv ; coordonnées publiées, notices sans coordonnée placées au centre de leur commune (API géo)',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 1841,
      bytes: 151822,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('acr'),
    },
    {
      id: 'ouv-fr-jardins-remarquables',
      label: 'Jardins remarquables · label du ministère de la Culture',
      unit: 'jardins',
      source: 'data.gouv.fr, jeu « Liste des jardins remarquables » (5ee2fe1cba88d5c5a1179ef2), CSV officiel ; latitude et longitude publiées par la source',
      license: 'Licence Ouverte 2.0 (Etalab) — ministère de la Culture',
      count: 481,
      bytes: 34513,
      readAt: '2026-12-15T00:00:00Z',
      read: readCultureLayer('jardins'),
    },
    {
      id: 'ouv-monde-centrales-wri',
      label: 'Centrales électriques du monde · WRI',
      unit: 'centrales',
      source: 'Global Power Plant Database (WRI), CSV public, 46 colonnes',
      license: 'CC BY 4.0 — World Resources Institute',
      count: 34936,
      bytes: 11973385,
      readAt: '2026-12-15T00:00:00Z',
      read: readWriCentrales,
    },
    {
      id: 'ouv-monde-aeroports',
      label: 'Aéroports et héliports du monde · OurAirports',
      unit: 'aéroports',
      source: 'OurAirports, airports.csv, toutes les lignes',
      license: 'Domaine public — OurAirports',
      count: 86529,
      bytes: 12781953,
      readAt: '2026-12-15T00:00:00Z',
      read: readAeroports,
    },
    {
      id: 'ouv-monde-evenements-eonet',
      label: 'Événements naturels · NASA EONET',
      unit: 'événements',
      source: 'EONET v3, events?status=open, position la plus récente de chaque événement',
      license: 'Domaine public — NASA EONET',
      count: 1000,
      bytes: 705645,
      readAt: '2026-12-15T00:00:00Z',
      read: readEonetEvenements,
    },
    {
      id: 'ouv-monde-traces-eonet',
      label: 'Traces des événements naturels · NASA EONET',
      unit: 'tracés',
      source: 'EONET v3, toutes les positions publiées de chaque événement, en polyligne',
      license: 'Domaine public — NASA EONET',
      count: 1000,
      bytes: 705645,
      readAt: '2026-12-15T00:00:00Z',
      read: readEonetTraces,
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
          : id === 'ouv-fr-lignes-electriques'
            ? 'rgba(240,206,120,.62)'
            : id === 'ouv-fr-postes-transformation'
              ? 'rgba(246,180,110,.38)'
              : id === 'ouv-fr-reserves-naturelles'
                ? 'rgba(150,230,170,.34)'
                : id === 'ouv-fr-znieff1'
                  ? 'rgba(170,235,140,.30)'
                  : id === 'ouv-fr-znieff2'
                    ? 'rgba(110,210,170,.26)'
                    : id === 'ouv-fr-natura2000-sic'
                      ? 'rgba(120,190,240,.30)'
                      : id === 'ouv-fr-natura2000-zps'
                        ? 'rgba(170,150,240,.30)'
                : id === 'ouv-fr-iris-population'
                  ? 'rgba(120,200,255,.30)'
                  : id === 'ouv-fr-iris-profils'
                    ? 'rgba(255,190,120,.30)'
                    : id === 'ouv-fr-iris-revenus'
                      ? 'rgba(140,235,170,.32)'
                : id === 'ouv-fr-vigicrues'
                ? 'rgba(110,180,245,.85)'
                : id === 'ouv-fr-musees-france'
                  ? 'rgba(201,166,255,.85)'
                  : id === 'ouv-fr-monuments-historiques'
                    ? 'rgba(232,195,122,.85)'
                    : id === 'ouv-fr-objets-mh'
                      ? 'rgba(217,160,102,.80)'
                      : id === 'ouv-fr-sites-patrimoniaux-remarquables'
                        ? 'rgba(159,143,232,.85)'
                        : id === 'ouv-fr-maisons-illustres'
                          ? 'rgba(242,166,200,.85)'
                          : id === 'ouv-fr-librairies'
                            ? 'rgba(127,214,194,.85)'
                            : id === 'ouv-fr-architecture-contemporaine'
                              ? 'rgba(143,184,240,.85)'
                              : id === 'ouv-fr-jardins-remarquables'
                                ? 'rgba(134,217,143,.85)'
                : id === 'ouv-monde-traces-eonet'
                  ? 'rgba(240,150,190,.55)'
                  : null,
  };
})();
