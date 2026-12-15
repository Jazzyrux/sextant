/* ATLAS — couches MCP openstreetmap (serveur https://openstreetmap.caseyjhand.com/mcp).
 *
 * Le MCP expose 6 outils sans clé (openstreetmap_search_places, reverse_geocode,
 * lookup_objects, query_nearby, query_bbox, query_raw) ; Nominatim et les
 * miroirs Overpass classiques n'ont pas de CORS exploitable en navigateur
 * (overpass-api.de HTTP 406, kumi.systems HTTP 429, Nominatim HTTP 403).
 * L'interpréteur Overpass de NextGIS, utilisé par le MCP, répond avec CORS `*` :
 * les deux couches interrogent donc l'aire France (ISO3166-1=FR) en direct,
 * sans plafond (réponse complète, pas de pagination à 500) :
 * - gares ferroviaires : railway=station (2 934 objets : 2 614 nœuds, 312 ways, 8 relations) ;
 * - phares : man_made=lighthouse (588 objets : 336 nœuds, 250 ways, 2 relations).
 * Les nœuds portent leurs coordonnées publiées ; les ways et relations sont
 * placés au centre de leur emprise publié par Overpass (`out center`).
 */
(function () {
  'use strict';
  const mcp = window.ATLAS_MCP_BASES;
  if (!mcp) return;

  const OVERPASS = 'https://overpass.nextgis.com/api/interpreter';
  const timeoutSeed = Math.floor(Math.random() * 90);
  let querySerial = 0;

  async function queryOverpass(query) {
    let lastError;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      // NextGIS renvoie « duplicate_query » pour une requête identique
      // rejouée dans la minute : un timeout distinct par appel lève le doublon
      // sans changer le résultat demandé.
      querySerial += 1;
      const timeout = 90 + ((timeoutSeed + querySerial) % 90);
      const stamped = String(query).replace('[timeout:90]', `[timeout:${timeout}]`);
      const res = await fetch(OVERPASS, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: 'application/json',
        },
        body: 'data=' + encodeURIComponent(stamped),
      });
      const body = await res.text();
      let payload = null;
      try {
        payload = JSON.parse(body);
      } catch (error) {
        payload = null;
      }
      if (res.ok && payload && !payload.remark && Array.isArray(payload.elements)) return payload;
      lastError = new Error(
        res.ok
          ? `Overpass : réponse non JSON ou en erreur (${body.slice(0, 120)})`
          : `Overpass HTTP ${res.status}`,
      );
      if (!res.ok && res.status !== 429 && res.status < 500) throw lastError;
      const retry = !res.ok && res.headers.get('retry-after') ? Number(res.headers.get('retry-after')) : 10;
      await new Promise((resolve) => setTimeout(resolve, Math.min(retry, 30) * 1000));
    }
    throw lastError;
  }

  const AREA = '[out:json][timeout:90];area["ISO3166-1"="FR"][admin_level=2]->.a;';
  const STATIONS_QUERY = AREA + 'nwr["railway"="station"](area.a);out tags center;';
  const LIGHTHOUSES_QUERY = AREA + 'nwr["man_made"="lighthouse"](area.a);out tags center;';

  function readOsm(query, options) {
    return queryOverpass(query).then((payload) => {
      const elements = (payload && payload.elements) || [];
      const timestamp = payload && payload.osm3s && payload.osm3s.timestamp_osm_base;
      const records = [];
      const types = { node: 0, way: 0, relation: 0 };
      for (const element of elements) {
        const lat = Number(element.lat ?? (element.center && element.center.lat));
        const lon = Number(element.lon ?? (element.center && element.center.lon));
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const tags = element.tags || {};
        const type = String(element.type || 'node');
        if (type in types) types[type] += 1;
        records.push({
          lat,
          lon,
          count: 1,
          name: options.name(tags, element),
          label: options.label(tags, element),
          osmId: element.id,
          osmType: type,
          operator: tags.operator || '',
          uic: tags.uic_ref || '',
          height: tags.height || '',
          lightColor: tags['seamark:light:1:colour'] || tags['seamark:light:colour'] || '',
        });
      }
      return {
        kind: 'points',
        records,
        count: records.length,
        derived: {
          method:
            'point publié par OpenStreetMap : coordonnées du nœud, ou centre de l’emprise publié par Overpass (`out center`) pour les ways et relations ; aire France ISO3166-1=FR',
          placed: records.length,
          total: elements.length,
          note: `${records.length} ${options.unit} sur ${elements.length} objets Overpass (${types.node} nœuds, ${types.way} ways, ${types.relation} relations) · base OpenStreetMap ${timestamp || 'timestamp inconnu'} · ${options.title}`,
        },
      };
    });
  }

  const clean = (value) => String(value || '').trim();

  function stationName(tags, element) {
    return (
      clean(tags.name) ||
      clean(tags['name:fr']) ||
      clean(tags.official_name) ||
      clean(tags['railway:ref']) ||
      `Gare OSM ${tags.uic_ref || element.id}`
    );
  }

  function stationLabel(tags, element) {
    const name = stationName(tags, element);
    const operator = clean(tags.operator);
    return operator ? `${name} · ${operator}` : name;
  }

  function lighthouseName(tags, element) {
    return (
      clean(tags.name) ||
      clean(tags['name:fr']) ||
      clean(tags['seamark:name']) ||
      clean(tags['ref:FR:ANFR']) ||
      `Phare OSM ${element.id}`
    );
  }

  function lighthouseLabel(tags, element) {
    const name = lighthouseName(tags, element);
    const details = [];
    if (clean(tags.height)) details.push(`${clean(tags.height)} m`);
    const color = clean(tags['seamark:light:1:colour'] || tags['seamark:light:colour']);
    if (color) details.push(`feu ${color}`);
    return details.length ? `${name} · ${details.join(' · ')}` : name;
  }

  mcp.register([
    {
      id: 'ouv-fr-gares-osm',
      label: 'Gares ferroviaires de France · OpenStreetMap',
      unit: 'gares',
      source:
        'MCP openstreetmap (query_raw, search_places, reverse_geocode), interpréteur Overpass de NextGIS en direct (CORS *) ; requête railway=station sur l’aire France, nœuds et centres de ways/relations',
      license: '© Contributeurs OpenStreetMap — ODbL 1.0 (attribution obligatoire)',
      count: 2934,
      bytes: 1904944,
      readAt: '2026-12-15T12:50:00Z',
      color: 'rgba(255,190,120,.82)',
      read: () =>
        readOsm(STATIONS_QUERY, {
          unit: 'gares',
          title: 'gares ferroviaires railway=station',
          name: stationName,
          label: stationLabel,
        }),
    },
    {
      id: 'ouv-fr-phares-osm',
      label: 'Phares de France · OpenStreetMap',
      unit: 'phares',
      source:
        'MCP openstreetmap (query_raw, search_places, reverse_geocode), interpréteur Overpass de NextGIS en direct (CORS *) ; requête man_made=lighthouse sur l’aire France, nœuds et centres de ways/relations',
      license: '© Contributeurs OpenStreetMap — ODbL 1.0 (attribution obligatoire)',
      count: 588,
      bytes: 456391,
      readAt: '2026-12-15T12:50:00Z',
      color: 'rgba(255,232,130,.82)',
      read: () =>
        readOsm(LIGHTHOUSES_QUERY, {
          unit: 'phares',
          title: 'phares man_made=lighthouse',
          name: lighthouseName,
          label: lighthouseLabel,
        }),
    },
  ]);
})();
