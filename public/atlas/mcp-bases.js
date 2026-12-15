/* ATLAS — couches des serveurs MCP publics, ajoutées à la liste unique Couches.
 *
 * Chaque module `mcp-<serveur>.js` appelle `ATLAS_MCP_BASES.register([...])`
 * avec des bases de même forme que `open-bases.js` : identifiant, libellé,
 * unité, source, licence, date de lecture, lecteur. Le catalogue, la lecture
 * et les couleurs de `ATLAS_OPEN_BASES` sont étendus sans toucher aux bases
 * existantes ; `live-layers.js` lit le résultat comme une seule liste.
 */
(function () {
  'use strict';

  const core = window.ATLAS_OPEN_BASES;
  if (!core) return;

  const original = {
    catalog: core.catalog.bind(core),
    has: core.has.bind(core),
    read: core.read.bind(core),
    ids: core.ids.bind(core),
    color: core.color.bind(core),
  };
  const bases = [];
  const byId = new Map();

  const json = async (url, options = {}) => {
    const res = await fetch(url, {
      cache: 'no-cache',
      headers: { accept: 'application/json' },
      ...options,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  };

  const text = async (url, options = {}) => {
    const res = await fetch(url, { cache: 'force-cache', ...options });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.text();
  };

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

  /** CSV minimal, guillemets compris (même règle que open-bases.js). */
  function parseCsv(source) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const c = source[i];
      if (quoted) {
        if (c === '"') {
          if (source[i + 1] === '"') {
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

  let communesPromise = null;
  /** Communes de France avec population et centre publiés par l'API géo. */
  function communes() {
    if (!communesPromise) {
      communesPromise = json(
        'https://geo.api.gouv.fr/communes?fields=nom,code,codeDepartement,population,centre&format=json',
        { cache: 'force-cache' },
      ).then((rows) => {
        const records = [];
        for (const row of Array.isArray(rows) ? rows : []) {
          const centre = row.centre && row.centre.coordinates;
          if (!centre || !Number.isFinite(Number(centre[1]))) continue;
          records.push({
            lat: Number(centre[1]),
            lon: Number(centre[0]),
            count: Number(row.population) || 0,
            label: row.nom || row.code,
            code: row.code,
            departement: row.codeDepartement || '',
            population: Number(row.population) || 0,
          });
        }
        return { records, total: Array.isArray(rows) ? rows.length : 0 };
      });
    }
    return communesPromise;
  }

  let chefsLieuxPromise = null;
  /** Les 101 chefs-lieux de département, au centre communal publié par l'API géo. */
  function chefsLieux() {
    if (!chefsLieuxPromise) {
      chefsLieuxPromise = Promise.all([
        communes(),
        json('https://geo.api.gouv.fr/departements?fields=nom,code,chefLieu&format=json', { cache: 'force-cache' }),
      ]).then(([comm, rows]) => {
        const byCode = new Map(comm.records.map((record) => [record.code, record]));
        const out = [];
        for (const row of Array.isArray(rows) ? rows : []) {
          const record = byCode.get(row.chefLieu);
          if (!record) continue;
          out.push({ ...record, dep: row.code, nomDep: row.nom || '' });
        }
        return out;
      });
    }
    return chefsLieuxPromise;
  }

  const referentiel = (file) => json('/atlas/referentiels/' + file, { cache: 'force-cache' });

  function register(list) {
    for (const base of list || []) {
      if (!base || !base.id || byId.has(base.id)) continue;
      byId.set(base.id, base);
      bases.push(base);
    }
    window.ATLAS_OPEN_BASES = {
      catalog: () => [
        ...original.catalog(),
        ...bases.map((base) => ({
          id: base.id,
          label: base.label,
          unit: base.unit,
          count: base.count,
          bytes: base.bytes,
          readAt: base.readAt,
          source: base.source,
          license: base.license,
        })),
      ],
      has: (id) => byId.has(id) || original.has(id),
      read: async (id) => {
        const base = byId.get(id);
        if (!base) return original.read(id);
        const snapshot = await base.read();
        return {
          ...snapshot,
          desc: { id, label: base.label, unit: base.unit, source: base.source, license: base.license },
        };
      },
      ids: () => [...original.ids(), ...bases.map((base) => base.id)],
      color: (id) => {
        const base = byId.get(id);
        if (base) return base.color || null;
        return original.color(id);
      },
    };
  }

  window.ATLAS_MCP_BASES = { register, has: (id) => byId.has(id), json, text, pathsOf, parseCsv, communes, chefsLieux, referentiel };
})();
