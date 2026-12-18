/**
 * Catalogue dynamique des couches et des sources pour le chat agent ATLAS.
 *
 * Aucun identifiant de couche, de commune, de cas ou de source n'est écrit ici :
 * tout est lu dans les assets publiés du dépôt au moment de l'appel :
 *   - /data/atlas-zones/inventory.json   (148 couches mesurées)
 *   - /data/layers/index.json            (index des couches servies)
 *   - /atlas/ai/catalog.json             (connecteurs natifs, MCP)
 *   - /data/live-sources/index.json      (13 848 sources par paquets de 200)
 *   - /data/live-sources/part-XXX.json   (paquets de sources)
 *   - /atlas/catalogue-cas/index.json    (sources du catalogue des cas)
 * Les listes de flux zone/WFS viennent des définitions de routes existantes.
 *
 * Chaque résultat porte la source et le chemin (asset ou route) qui l'a produit.
 */
import { ZONE_FLUX_LAYERS } from '../src/layers/franceIgn/zoneFlux.js';
import { FLUX_LAYERS } from '../src/layers/franceIgn/wfsFlux.js';

const normaliser = (value) => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase();

const mots = (value) => [...new Set(
  normaliser(value).split(/[^a-z0-9]+/g).filter((token) => token.length >= 2),
)].slice(0, 12);

const entier = (value, min, max, defaut) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return defaut;
  return Math.min(max, Math.max(min, Math.trunc(number)));
};

const texte = (value, max = 200) => {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
};

export function classeGeometrie(value) {
  const text = normaliser(value);
  if (!text) return null;
  if (/point|station|sommet|marqueur/.test(text)) return 'points';
  if (/line|trace|arc|trait|route|cours/.test(text)) return 'lines';
  if (/poly|surface|parcel|zone|perimetre/.test(text)) return 'polygons';
  return text;
}

/** Lit un asset JSON du Worker. Un asset absent ou non JSON rend `null`. */
export async function aiLireAssetJson(env, requestUrl, path) {
  try {
    if (!env?.ASSETS?.fetch) return null;
    const response = await env.ASSETS.fetch(new Request(new URL(path, requestUrl), { method: 'GET' }));
    if (!response?.ok) return null;
    const text = await response.text();
    if (!text) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Fusionne les catalogues réels des couches en une seule liste normalisée.
 * Chaque entrée garde ses catalogues d'origine, ses compteurs, ses attributs
 * disponibles et les routes/chemins qui permettent de la lire.
 */
export async function aiChargerCatalogueCouches(env, requestUrl, options = {}) {
  const zoneFluxLayers = options.zoneFluxLayers || ZONE_FLUX_LAYERS;
  const fluxLayers = options.fluxLayers || FLUX_LAYERS;
  const [inventaire, index, catalogue] = await Promise.all([
    aiLireAssetJson(env, requestUrl, '/data/atlas-zones/inventory.json'),
    aiLireAssetJson(env, requestUrl, '/data/layers/index.json'),
    options.catalogue || aiLireAssetJson(env, requestUrl, '/atlas/ai/catalog.json'),
  ]);
  const map = new Map();
  const provenance = [];
  const ajouter = (id) => {
    const clean = texte(id, 120);
    if (!clean) return null;
    let row = map.get(clean);
    if (!row) {
      row = {
        id: clean,
        key: null,
        label: clean,
        unit: null,
        geometry: null,
        theme: null,
        country: null,
        license: null,
        attribution: null,
        catalogues: [],
        objects: null,
        points: null,
        lines: null,
        records: null,
        bytes: null,
        heavy: null,
        zoneCapable: null,
        spatial: null,
        kind: null,
        source: null,
        routes: {},
        provenance: [],
      };
      map.set(clean, row);
    }
    return row;
  };
  const fusionner = (row, patch, catalogueName, sourcePath) => {
    if (!row) return;
    if (catalogueName && !row.catalogues.includes(catalogueName)) row.catalogues.push(catalogueName);
    if (sourcePath && !row.provenance.includes(sourcePath)) {
      row.provenance.push(sourcePath);
      if (!provenance.includes(sourcePath)) provenance.push(sourcePath);
    }
    for (const [key, value] of Object.entries(patch || {})) {
      if (value === undefined || value === null || value === '') continue;
      if (key === 'routes') {
        row.routes = { ...row.routes, ...value };
        continue;
      }
      if (value && typeof value === 'object' && !Array.isArray(value) && row[key] && typeof row[key] === 'object' && !Array.isArray(row[key])) {
        row[key] = { ...row[key], ...value };
        continue;
      }
      const current = row[key];
      if (current === null || current === undefined || current === '' || (key === 'label' && current === row.id)) {
        row[key] = value;
      }
    }
  };

  const invLayers = Array.isArray(inventaire?.layers) ? inventaire.layers : [];
  for (const entry of invLayers) {
    const id = texte(entry?.id, 120);
    if (!id) continue;
    const row = ajouter(id);
    fusionner(row, {
      label: texte(entry.label, 200) || id,
      unit: texte(entry.unit, 80) || null,
      geometry: texte(entry.kind, 40) || null,
      kind: texte(entry.kind, 40) || null,
      source: entry.source ? texte(String(entry.source), 80) : null,
      spatial: typeof entry.spatial === 'boolean' ? entry.spatial : null,
      bytes: Number.isFinite(Number(entry.bytes)) ? Number(entry.bytes) : null,
      objects: Number.isFinite(Number(entry.objects)) ? Number(entry.objects) : null,
      heavy: typeof entry.heavy === 'boolean' ? entry.heavy : null,
      zoneCapable: typeof entry.zoneCapable === 'boolean' ? entry.zoneCapable : null,
      routes: { zones: `/api/atlas/zones?layer=${encodeURIComponent(id)}` },
    }, 'inventaire', '/data/atlas-zones/inventory.json');
  }

  const idxLayers = Array.isArray(index?.layers) ? index.layers : [];
  for (const entry of idxLayers) {
    const id = texte(entry?.id, 120);
    if (!id) continue;
    const row = ajouter(id);
    const parts = Number(entry.parts || 1);
    const assetPath = `/data/layers/${id}${parts > 1 ? '.part-01' : ''}.json`;
    fusionner(row, {
      label: texte(entry.label, 200) || id,
      unit: texte(entry.unit, 80) || null,
      points: Number.isFinite(Number(entry.points)) ? Number(entry.points) : null,
      records: Number.isFinite(Number(entry.records)) ? Number(entry.records) : null,
      objects: Number.isFinite(Number(entry.count)) ? Number(entry.count) : null,
      bytes: Number.isFinite(Number(entry.bytes)) ? Number(entry.bytes) : null,
      routes: { asset: assetPath, zones: `/api/atlas/zones?layer=${encodeURIComponent(id)}` },
    }, 'index', '/data/layers/index.json');
  }

  const connectors = Array.isArray(catalogue?.connectors) ? catalogue.connectors : [];
  for (const entry of connectors) {
    const id = texte(entry?.id, 120);
    if (!id) continue;
    const row = ajouter(id);
    fusionner(row, {
      label: texte(entry.label, 200) || id,
      geometry: texte(entry.geometry, 40) || null,
      theme: texte(entry.theme, 80) || null,
      license: texte(entry.license, 120) || null,
      attribution: texte(entry.attribution, 160) || null,
      points: Number.isFinite(Number(entry.points)) ? Number(entry.points) : null,
      lines: Number.isFinite(Number(entry.lines)) ? Number(entry.lines) : null,
      routes: { connector: `/atlas/connectors/${encodeURIComponent(id)}.json` },
    }, 'connecteurs-natifs', '/atlas/ai/catalog.json');
  }

  for (const spec of Object.values(zoneFluxLayers)) {
    const id = texte(spec?.id, 120);
    if (!id) continue;
    const row = ajouter(id);
    fusionner(row, {
      key: texte(spec.key, 80) || null,
      label: texte(spec.label, 200) || id,
      unit: texte(spec.unit, 80) || null,
      routes: {
        zones: `/api/atlas/zones?layer=${encodeURIComponent(id)}`,
        zoneFlux: `/api/atlas/zone-flux?layer=${encodeURIComponent(spec.key)}`,
      },
      affichage: {
        outil: 'atlas_zone_flux', action: 'frameZone', params: ['layer', 'place'],
        note: 'Pour afficher cette couche sur une zone : atlas_zone_flux avec cet identifiant et place (ou bbox) ; l’outil lit une tranche agrégée et émet l’action carte frameZone qui charge la couche complète.',
      },
    }, 'zone-flux', 'src/layers/franceIgn/zoneFlux.js');
  }

  for (const spec of Object.values(fluxLayers)) {
    const id = texte(spec?.id, 120);
    if (!id) continue;
    const row = ajouter(id);
    fusionner(row, {
      key: texte(spec.key, 80) || null,
      label: texte(spec.label, 200) || id,
      unit: texte(spec.unit, 80) || null,
      geometry: 'lines',
      routes: { wfsZone: `/api/atlas/wfs-zone?layer=${encodeURIComponent(spec.key)}` },
      affichage: {
        outil: 'atlas_wfs_zone', action: 'frameZone', params: ['layer', 'place'],
        note: 'Pour afficher cette couche sur une zone : atlas_wfs_zone avec cet identifiant et place (ou bbox) ; l’outil lit une tranche agrégée et émet l’action carte frameZone qui charge la couche complète.',
      },
    }, 'wfs-zone', 'src/layers/franceIgn/wfsFlux.js');
  }

  const mcpLayers = Array.isArray(catalogue?.mcpLayers) ? catalogue.mcpLayers : [];
  for (const entry of mcpLayers) {
    const id = texte(entry?.id, 120);
    if (!id) continue;
    const row = ajouter(id);
    fusionner(row, {
      label: texte(entry.label, 200) || id,
      routes: { mcp: '/api/ai/mcp' },
    }, 'mcp', texte(entry.source, 200) || '/atlas/ai/catalog.json');
  }

  const layers = [...map.values()].map((row) => ({
    ...row,
    geometryClass: classeGeometrie(row.geometry),
  }));
  return {
    layers,
    paths: provenance,
    totals: {
      couches: layers.length,
      inventaire: invLayers.length,
      index: idxLayers.length,
      connecteurs: connectors.length,
      mcp: mcpLayers.length,
      zoneFlux: Object.keys(zoneFluxLayers).length,
      wfs: Object.keys(fluxLayers).length,
    },
  };
}

/** Recherche générique de couches : mot-clé, thème, pays, géométrie, catalogue. */
export async function aiChercherCouches(env, requestUrl, params = {}) {
  const catalogue = await aiChargerCatalogueCouches(env, requestUrl);
  const q = texte(params.q ?? params.query ?? params.recherche, 160);
  const theme = normaliser(texte(params.theme, 80));
  const country = normaliser(texte(params.country ?? params.pays, 80));
  const geometryRaw = texte(params.geometry ?? params.geometrie, 40);
  const geometry = normaliser(geometryRaw);
  const geometryClass = classeGeometrie(geometryRaw);
  const catalogueFilter = normaliser(texte(params.catalogue, 60));
  const limit = entier(params.limit, 1, 50, 15);
  const qTokens = mots(q);

  const matches = catalogue.layers.filter((row) => {
    if (catalogueFilter && !row.catalogues.some((name) => normaliser(name).includes(catalogueFilter))) return false;
    if (geometry) {
      const rawGeometry = normaliser(`${row.geometry || ''} ${row.geometryClass || ''}`);
      if (!rawGeometry.includes(geometry) && !(geometryClass && row.geometryClass === geometryClass)) return false;
    }
    if (theme && !normaliser([row.theme, row.unit, row.label, row.id, row.catalogues.join(' ')].join(' ')).includes(theme)) return false;
    if (country && !normaliser([row.country, row.label, row.id, row.unit].join(' ')).includes(country)) return false;
    if (qTokens.length) {
      const hay = normaliser([
        row.id, row.key, row.label, row.unit, row.geometry, row.theme, row.source,
        row.catalogues.join(' '),
      ].join(' '));
      if (!qTokens.every((token) => hay.includes(token))) return false;
    }
    return true;
  });

  const score = (row) => {
    if (!qTokens.length) return Number(row.objects || 0) + Number(row.points || 0) * 0.001;
    const target = normaliser(q);
    const id = normaliser(row.id);
    const key = normaliser(row.key);
    const label = normaliser(row.label);
    let value = 0;
    if (id === target || key === target) value += 100;
    if (id.startsWith(target) || key.startsWith(target)) value += 30;
    if (label.startsWith(target)) value += 20;
    if (label.includes(target)) value += 10;
    value += Math.min(1, Number(row.objects || 0) / 1e7);
    return value;
  };
  matches.sort((a, b) => score(b) - score(a) || String(a.label).localeCompare(String(b.label), 'fr'));

  const countBy = (rows, selector) => {
    const out = {};
    for (const row of rows) {
      for (const value of selector(row)) {
        if (!value) continue;
        out[value] = (out[value] || 0) + 1;
      }
    }
    return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 12));
  };

  const items = matches.slice(0, limit).map((row) => ({
    id: row.id,
    key: row.key,
    label: row.label,
    catalogues: row.catalogues,
    attributes: {
      unit: row.unit,
      geometry: row.geometry,
      geometryClass: row.geometryClass,
      theme: row.theme,
      country: row.country,
      objects: row.objects,
      points: row.points,
      lines: row.lines,
      records: row.records,
      bytes: row.bytes,
      heavy: row.heavy,
      zoneCapable: row.zoneCapable,
      spatial: row.spatial,
      source: row.source,
      license: row.license,
      attribution: row.attribution,
    },
    routes: row.routes,
    sourcePaths: row.provenance,
  }));

  return {
    ok: true,
    q: q || null,
    filters: {
      theme: theme || null,
      country: country || null,
      geometry: geometryRaw || null,
      catalogue: catalogueFilter || null,
    },
    totals: catalogue.totals,
    matches: matches.length,
    returned: items.length,
    truncated: matches.length > items.length,
    counts: {
      catalogues: countBy(matches, (row) => row.catalogues),
      geometries: countBy(matches, (row) => [row.geometryClass || row.geometry]),
      themes: countBy(matches, (row) => [row.theme]),
    },
    items,
    source: {
      name: 'Catalogue ATLAS des couches (inventaire, index, connecteurs, flux)',
      paths: catalogue.paths,
    },
    path: catalogue.paths,
  };
}

/** Recherche générique de sources : 13 848 sources live par paquets + catalogues curés. */
export async function aiChercherSources(env, requestUrl, params = {}) {
  const [liveIndex, catalogue, cases] = await Promise.all([
    aiLireAssetJson(env, requestUrl, '/data/live-sources/index.json'),
    aiLireAssetJson(env, requestUrl, '/atlas/ai/catalog.json'),
    aiLireAssetJson(env, requestUrl, '/atlas/catalogue-cas/index.json'),
  ]);
  const shards = Array.isArray(liveIndex?.shards) ? liveIndex.shards : [];
  const totalParts = shards.length;
  const part = entier(params.part, 1, Math.max(1, totalParts), 1);
  const parts = entier(params.parts, 1, 10, 6);
  const start = totalParts ? part - 1 : 0;
  const end = Math.min(totalParts, start + parts);
  const paths = ['/data/live-sources/index.json'];
  const errors = [];
  const liveItems = [];
  let liveScanned = 0;

  if (totalParts) {
    const lot = shards.slice(start, end);
    const charges = await Promise.all(lot.map(async (shard) => {
      const nom = texte(shard?.nom, 120);
      if (!/^live-sources\/[a-zA-Z0-9_-]+$/.test(nom)) return null;
      const path = `/data/${nom}.json`;
      const data = await aiLireAssetJson(env, requestUrl, path);
      return { path, data };
    }));
    for (const charge of charges) {
      if (!charge) continue;
      paths.push(charge.path);
      if (!charge.data) {
        errors.push({ path: charge.path, error: 'asset illisible' });
        continue;
      }
      const sources = Array.isArray(charge.data.sources) ? charge.data.sources : [];
      for (const source of sources) {
        liveScanned += 1;
        liveItems.push({
          id: texte(source?.id, 120),
          name: texte(source?.name || source?.label, 200),
          label: texte(source?.name || source?.label, 200),
          catalogue: 'live-sources',
          family: texte(source?.family, 100) || null,
          country: texte(source?.country || source?.region, 80) || null,
          region: texte(source?.region, 80) || null,
          url: texte(source?.url, 300) || null,
          protocol: texte(source?.protocol, 40) || null,
          geometry: texte(source?.geom, 40) || null,
          license: texte(source?.license, 160) || null,
          auth: texte(source?.auth, 100) || null,
          cadence: texte(source?.cadence, 100) || null,
          needsKey: typeof source?.needsKey === 'boolean' ? source.needsKey : null,
          realtime: typeof source?.realtime === 'boolean' ? source.realtime : null,
          tracks: texte(source?.tracks, 200) || null,
          sourcePath: charge.path,
        });
      }
    }
  }

  const curated = [];
  if (catalogue) paths.push('/atlas/ai/catalog.json');
  for (const entry of Array.isArray(catalogue?.connectors) ? catalogue.connectors : []) {
    curated.push({
      id: texte(entry.id, 120),
      name: texte(entry.label, 200),
      label: texte(entry.label, 200),
      catalogue: 'connecteurs-natifs',
      family: texte(entry.theme, 100) || 'Connecteur natif',
      country: texte(entry.country, 80) || null,
      region: null,
      url: texte(entry.endpoint, 300) || null,
      protocol: 'http',
      geometry: texte(entry.geometry, 40) || null,
      license: texte(entry.license, 160) || null,
      attribution: texte(entry.attribution, 160) || null,
      sourcePath: 'public/atlas/connectors/index.json',
    });
  }
  for (const entry of Array.isArray(catalogue?.mcp) ? catalogue.mcp : []) {
    curated.push({
      id: texte(entry.id, 120),
      name: texte(entry.label, 200),
      label: texte(entry.label, 200),
      catalogue: 'mcp',
      family: 'Serveur MCP',
      country: texte(entry.country, 80) || null,
      region: null,
      url: texte(entry.endpoint, 300) || null,
      protocol: texte(entry.transport, 40) || 'mcp',
      geometry: null,
      license: null,
      sourcePath: texte(entry.source, 200) || 'public/atlas/ai/catalog.json',
    });
  }
  if (cases) paths.push('/atlas/catalogue-cas/index.json');
  for (const entry of Array.isArray(cases?.sources) ? cases.sources : []) {
    curated.push({
      id: texte(entry.id, 120),
      name: texte(entry.nom || entry.libelle || entry.id, 200),
      label: texte(entry.libelle || entry.nom || entry.id, 200),
      catalogue: 'catalogue-cas',
      family: 'Catalogue des cas d’usage',
      country: texte(entry.portee, 80) || null,
      region: texte(entry.portee, 80) || null,
      url: null,
      protocol: null,
      geometry: null,
      license: null,
      statut: texte(entry.statut, 60) || null,
      layerId: entry.layerId || null,
      count: Number.isFinite(Number(entry.count)) ? Number(entry.count) : null,
      sourcePath: '/atlas/catalogue-cas/index.json',
    });
  }

  const q = texte(params.q ?? params.query ?? params.recherche, 160);
  const family = normaliser(texte(params.family ?? params.famille, 100));
  const country = normaliser(texte(params.country ?? params.pays, 100));
  const protocol = normaliser(texte(params.protocol ?? params.protocole, 60));
  const geometry = normaliser(texte(params.geometry ?? params.geometrie, 40));
  const catalogueFilter = normaliser(texte(params.catalogue, 60));
  const limit = entier(params.limit, 1, 50, 15);
  const qTokens = mots(q);

  const tous = [...liveItems, ...curated];
  const matches = tous.filter((item) => {
    if (catalogueFilter && !normaliser(item.catalogue).includes(catalogueFilter)) return false;
    if (family && !normaliser([item.family, item.catalogue].join(' ')).includes(family)) return false;
    if (country && !normaliser([item.country, item.region, item.name, item.label].join(' ')).includes(country)) return false;
    if (protocol && !normaliser(`${item.protocol || ''}`).includes(protocol)) return false;
    if (geometry && !normaliser(`${item.geometry || ''}`).includes(geometry)) return false;
    if (qTokens.length) {
      const hay = normaliser([
        item.id, item.name, item.label, item.family, item.country, item.region,
        item.url, item.protocol, item.geometry, item.license, item.cadence, item.tracks,
      ].join(' '));
      if (!qTokens.every((token) => hay.includes(token))) return false;
    }
    return true;
  });

  const score = (item) => {
    if (!qTokens.length) return item.catalogue === 'live-sources' ? 1 : 2;
    const target = normaliser(q);
    const id = normaliser(item.id);
    const name = normaliser(item.name);
    let value = item.catalogue === 'live-sources' ? 1 : 2;
    if (id === target) value += 100;
    if (id.startsWith(target)) value += 30;
    if (name.startsWith(target)) value += 20;
    if (name.includes(target)) value += 10;
    return value;
  };
  matches.sort((a, b) => score(b) - score(a) || String(a.name).localeCompare(String(b.name), 'fr'));

  const countBy = (rows, selector) => {
    const out = {};
    for (const row of rows) {
      const key = selector(row);
      if (!key) continue;
      out[key] = (out[key] || 0) + 1;
    }
    return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 12));
  };

  const items = matches.slice(0, limit);
  const nextPart = totalParts && end < totalParts ? end + 1 : null;
  return {
    ok: true,
    q: q || null,
    filters: {
      family: family || null,
      country: country || null,
      protocol: protocol || null,
      geometry: geometry || null,
      catalogue: catalogueFilter || null,
    },
    totals: {
      liveCount: Number.isFinite(Number(liveIndex?.count)) ? Number(liveIndex.count) : 0,
      liveShards: totalParts,
      auditDate: liveIndex?.auditDate || null,
      curated: curated.length,
    },
    scanned: {
      parts: totalParts ? Array.from({ length: end - start }, (_, index) => start + index + 1) : [],
      entries: liveScanned + curated.length,
      liveEntries: liveScanned,
      nextPart,
      errors,
    },
    matches: matches.length,
    returned: items.length,
    truncated: matches.length > items.length || Boolean(nextPart),
    counts: {
      catalogues: countBy(matches, (item) => item.catalogue),
      families: countBy(matches, (item) => item.family),
      regions: countBy(matches, (item) => item.region || item.country),
      protocols: countBy(matches, (item) => item.protocol),
    },
    items,
    source: {
      name: 'Sources ATLAS (live-sources, connecteurs natifs, MCP, catalogue des cas)',
      paths,
      liveIndex: '/data/live-sources/index.json',
    },
    path: paths,
  };
}

/* ---------- Modèle personnel ATLAS : politique d’appel d’outils (runtime pur, sans fs) ---------- */

const POLITIQUE_DIM_DEFAUT = 192;
const POLITIQUE_ENTITES_COPIE = /ATL-\d{5}/g;

function politiqueHash(texte) {
  let h = 2166136261;
  const s = String(texte ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const politiqueNormaliser = (texte) => String(texte ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/_/g, ' ');

/**
 * Caractéristiques creuses et déterministes d’une demande : unigrammes et
 * bigrammes de mots, n-grammes de caractères (4-grammes des mots de 5 lettres
 * ou plus), préfixes/suffixes courts, segments entre guillemets et marqueurs
 * de forme (question, flèche). Projection dans un espace de dimension fixe par
 * hachage. Aucun lexique de réponses n’est écrit ici : les poids viennent du
 * modèle.
 */
export function aiFeaturesPolitique(demande, dimension = POLITIQUE_DIM_DEFAUT) {
  const dim = Number.isInteger(dimension) && dimension > 0 ? dimension : POLITIQUE_DIM_DEFAUT;
  const texteBrut = String(demande ?? '');
  const tokens = politiqueNormaliser(texteBrut).match(/[a-z0-9]+/g) || [];
  const sac = new Map();
  const ajouter = (cle, poids) => {
    const h = politiqueHash(cle);
    const index = h % dim;
    const signe = (h >>> 8) & 1 ? -1 : 1;
    sac.set(index, (sac.get(index) || 0) + signe * poids);
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const mot = tokens[i];
    ajouter(`m:${mot}`, 1);
    if (i + 1 < tokens.length) ajouter(`b:${mot}|${tokens[i + 1]}`, 0.7);
    if (mot.length >= 5) {
      for (let j = 0; j + 4 <= mot.length; j += 1) ajouter(`c:${mot.slice(j, j + 4)}`, 0.35);
      ajouter(`p:${mot.slice(0, 3)}`, 0.2);
      ajouter(`s:${mot.slice(-3)}`, 0.2);
    }
  }
  /* Citation : les mots entre guillemets (ou apostrophes doubles) pèsent plus
   * fort, ce qui isole les libellés de sortie ou de skill recopiés. */
  const citations = texteBrut.match(/[«"“]([^»"”]{2,160})[»"”]/g) || [];
  for (const bloc of citations) {
    const mots = politiqueNormaliser(bloc).match(/[a-z0-9]+/g) || [];
    for (let i = 0; i < mots.length; i += 1) {
      ajouter(`q:${mots[i]}`, 0.8);
      if (i + 1 < mots.length) ajouter(`qb:${mots[i]}|${mots[i + 1]}`, 0.5);
    }
  }
  if (texteBrut.includes('?') || texteBrut.includes('？')) ajouter('f:question', 0.15);
  if (/->|→|=>/.test(texteBrut)) ajouter('f:arrow', 0.6);
  if (/ATL-\d{5}/.test(texteBrut)) ajouter('f:cas', 1.2);
  let norme = 0;
  for (const valeur of sac.values()) norme += valeur * valeur;
  const facteur = norme > 0 ? 1 / Math.sqrt(norme) : 1;
  return [...sac.entries()]
    .filter(([, valeur]) => valeur !== 0)
    .map(([index, valeur]) => ({ index, valeur: valeur * facteur }));
}

/** Ajoute le contexte prédit (outil + gabarit) aux traits de la tête cible. */
export function aiFeaturesPolitiqueContexte(features, outil, gabarit, dimension = POLITIQUE_DIM_DEFAUT) {
  const dim = Number.isInteger(dimension) && dimension > 0 ? dimension : POLITIQUE_DIM_DEFAUT;
  const ajouter = (cle, poids) => {
    const h = politiqueHash(cle);
    const index = h % dim;
    const signe = (h >>> 8) & 1 ? -1 : 1;
    return { index, valeur: signe * poids };
  };
  return [
    ...features,
    ajouter(`ctx:outil:${politiqueNormaliser(outil)}`, 0.6),
    ajouter(`ctx:gabarit:${politiqueNormaliser(gabarit)}`, 0.6),
  ];
}

const politiqueFormeCopie = (texte) => politiqueNormaliser(texte).replace(/[^a-z0-9]+/g, ' ').trim();
const politiqueJetonsCopie = (texte) => [...new Set(politiqueFormeCopie(texte).split(' ').filter((jeton) => jeton.length >= 4))];

/** Copie par mots : tous les mots significatifs de l’étiquette sont dans le texte
 * (pluriel simple et préfixe de mot acceptés), sans table de correspondance. */
function politiqueCopieParMots(etiquette, jetonsTexte) {
  const jetons = politiqueJetonsCopie(etiquette);
  if (jetons.length < 2) return false;
  return jetons.every((jeton) => {
    const base = jeton.endsWith('s') && jeton.length >= 6 ? jeton.slice(0, -1) : jeton;
    return jetonsTexte.some((autre) => autre === jeton || autre === base || (base.length >= 5 && autre.startsWith(base)));
  });
}

function politiqueFormesCopie(etiquette) {
  const brut = politiqueNormaliser(etiquette);
  const formes = [politiqueFormeCopie(brut)];
  const separateur = brut.lastIndexOf(':');
  if (separateur >= 0) formes.push(politiqueFormeCopie(brut.slice(separateur + 1)));
  return formes.filter(Boolean);
}

function politiquePositionCopie(formes, texteCopie, jetonsTexte) {
  let meilleure = Infinity;
  for (const forme of formes) {
    if (forme.length < 3) continue;
    const position = texteCopie.indexOf(forme);
    if (position >= 0 && position < meilleure) meilleure = position;
  }
  if (meilleure !== Infinity) return meilleure;
  for (const forme of formes) {
    const jetonsEtiquette = politiqueJetonsCopie(forme);
    if (jetonsEtiquette.length < 2) continue;
    for (const jeton of jetonsEtiquette) {
      const base = jeton.endsWith('s') && jeton.length >= 6 ? jeton.slice(0, -1) : jeton;
      const position = jetonsTexte.findIndex((autre) => autre === jeton || autre === base || (base.length >= 5 && autre.startsWith(base)));
      if (position >= 0 && position < meilleure) meilleure = position;
    }
  }
  return meilleure;
}

function politiqueScoresTete(tete, features, options = {}) {
  const labels = Array.isArray(tete?.labels) ? tete.labels : [];
  const poids = Array.isArray(tete?.poids) ? tete.poids : [];
  const biais = tete?.biais && typeof tete.biais.length === 'number' ? tete.biais : [];
  const scores = new Array(labels.length).fill(0);
  const bonusCopie = Number(options.bonusCopie || 0);
  const texteNormalise = options.texteNormalise || '';
  const texteCopie = politiqueFormeCopie(texteNormalise);
  const jetonsTexte = politiqueJetonsCopie(texteNormalise);
  const copies = [];
  for (let c = 0; c < labels.length; c += 1) {
    let s = Number(biais[c] || 0);
    const ligne = poids[c] || [];
    for (const f of features) s += f.valeur * Number(ligne[f.index] || 0);
    if (bonusCopie > 0 && texteCopie) {
      const etiquette = labels[c];
      if (typeof etiquette === 'string' && etiquette.length >= 3) {
        /* Copie lexicale générique : forme complète normalisée, ou forme après
         * un préfixe d’espace de noms (`repo:`, `atlas:`…), sans table en dur. */
        const formes = politiqueFormesCopie(etiquette);
        const copieExacte = formes.some((forme) => forme.length >= 3 && texteCopie.includes(forme));
        const copieMots = !copieExacte && formes.some((forme) => politiqueCopieParMots(forme, jetonsTexte));
        if (copieExacte || copieMots) {
          /* Une copie exacte du libellé complet prime sur une simple copie
           * par mots (qui peut correspondre à plusieurs libellés voisins). */
          s += copieExacte ? bonusCopie : bonusCopie * 0.5;
          copies.push({ c, position: politiquePositionCopie(formes, texteCopie, jetonsTexte) });
        }
      }
    }
    scores[c] = s;
  }
  /* Ordre positionnel générique : quand plusieurs libellés sont copiés et que
   * le modèle hésite entre eux (écart de logits faible), privilégier le plus
   * tôt pour la première cible et le plus tard pour la seconde. */
  if (options.ordreCopie && copies.length > 1) {
    const tries = copies.slice().sort((a, b) => scores[b.c] - scores[a.c]);
    const ecart = scores[tries[0].c] - scores[tries[1].c];
    const seuilOrdre = Number.isFinite(Number(options.seuilOrdre)) ? Number(options.seuilOrdre) : 0.9;
    if (ecart < seuilOrdre) {
      const positions = copies.map((row) => row.position).filter(Number.isFinite);
      const cible = options.ordreCopie === 'dernier' ? Math.max(...positions) : Math.min(...positions);
      const bonusPosition = Number.isFinite(Number(options.bonusPosition)) ? Number(options.bonusPosition) : 1.5;
      if (positions.length) {
        for (const row of copies) if (row.position === cible) scores[row.c] += bonusPosition;
      }
    }
  }
  if (options.exclureLabel && labels.length > 1) {
    const exclu = labels.indexOf(options.exclureLabel);
    if (exclu >= 0) scores[exclu] = -Infinity;
  }
  let max = -Infinity;
  for (const s of scores) if (s > max) max = s;
  let somme = 0;
  for (let c = 0; c < scores.length; c += 1) {
    if (!Number.isFinite(scores[c])) {
      scores[c] = 0;
      continue;
    }
    scores[c] = Math.exp(Math.max(-60, Math.min(60, scores[c] - max)));
    somme += scores[c];
  }
  for (let c = 0; c < scores.length; c += 1) scores[c] = somme > 0 ? scores[c] / somme : 0;
  const ordre = scores
    .map((prob, index) => ({ label: labels[index], prob, index }))
    .sort((a, b) => b.prob - a.prob || a.label.localeCompare(b.label));
  return {
    label: ordre[0]?.label ?? null,
    prob: Number((ordre[0]?.prob ?? 0).toFixed(6)),
    top: ordre.slice(0, 3).map((row) => ({ label: row.label, prob: Number(row.prob.toFixed(6)) })),
  };
}

function politiqueTeteValide(tete) {
  return Boolean(tete && Array.isArray(tete.labels) && tete.labels.length && Array.isArray(tete.poids) && tete.poids.length === tete.labels.length);
}

function politiqueTailleTete(tete) {
  if (!tete || typeof tete !== 'object') return 0;
  if (Array.isArray(tete.labels)) return tete.labels.length;
  if (tete.parOutil && typeof tete.parOutil === 'object') {
    return Object.values(tete.parOutil).reduce((sum, enfant) => sum + politiqueTailleTete(enfant), 0);
  }
  return 0;
}

function politiqueTeteOutil(tete, outil) {
  if (!tete || typeof tete !== 'object') return null;
  if (tete.parOutil && typeof tete.parOutil === 'object') {
    const enfant = tete.parOutil[outil];
    return politiqueTeteValide(enfant) ? enfant : null;
  }
  return politiqueTeteValide(tete) ? tete : null;
}

/** Valide la forme minimale d’un modèle personnel sérialisé. */
export function aiModelePolitiqueValide(modele) {
  if (!modele || typeof modele !== 'object') return false;
  const tetes = modele.tetes;
  if (!tetes || typeof tetes !== 'object') return false;
  for (const nom of ['outil', 'couche', 'parametres']) {
    if (!politiqueTeteValide(tetes[nom])) return false;
  }
  for (const nom of ['cible', 'cible2', 'parametresOutil']) {
    const tete = tetes[nom];
    if (!tete) continue;
    if (tete.parOutil) {
      if (typeof tete.parOutil !== 'object') return false;
      for (const enfant of Object.values(tete.parOutil)) if (!politiqueTeteValide(enfant)) return false;
    } else if (!politiqueTeteValide(tete)) return false;
  }
  return true;
}

/** Fiche courte du modèle pour une ressource MCP ou une réponse d’outil. */
export function aiFicheModelePolitique(modele) {
  if (!aiModelePolitiqueValide(modele)) return null;
  const tailles = Object.fromEntries(Object.entries(modele.tetes).map(([nom, tete]) => [nom, politiqueTailleTete(tete)]));
  return {
    nom: modele.nom || 'atlas-policy',
    version: modele.version || null,
    entraineLe: modele.entraineLe || null,
    dimension: modele.dimension || POLITIQUE_DIM_DEFAUT,
    classes: tailles,
    metriques: modele.metriques || null,
    source: modele.source || null,
    limites: modele.limites || null,
  };
}

/**
 * Interroge le modèle personnel : outil, couche, paramètres reconstruits, avec
 * confiance par tête. Si le modèle n’est pas sûr, la proposition reste rendue
 * mais marquée `repli: true` pour que l’appelant poursuive avec les outils
 * ordinaires au lieu de bloquer.
 */
export function aiPolitiqueDemander(modele, demande, options = {}) {
  const seuil = Number.isFinite(Number(options.seuilConfiance)) ? Number(options.seuilConfiance) : 0.45;
  const texte = String(demande ?? '').trim();
  if (!texte) {
    return { ok: true, disponible: false, repli: true, raison: 'demande_vide', proposition: null };
  }
  if (!aiModelePolitiqueValide(modele)) {
    return { ok: true, disponible: false, repli: true, raison: 'modele_indisponible', proposition: null };
  }
  const dimension = modele.dimension || POLITIQUE_DIM_DEFAUT;
  const features = aiFeaturesPolitique(texte, dimension);
  const outil = politiqueScoresTete(modele.tetes.outil, features);
  const couche = politiqueScoresTete(modele.tetes.couche, features);
  const teteGabarit = politiqueTeteOutil(modele.tetes.parametresOutil, outil.label) || modele.tetes.parametres;
  const parametres = politiqueScoresTete(teteGabarit, features);
  const gabarit = parametres.label || '-';
  const featuresCible = aiFeaturesPolitiqueContexte(features, outil.label, gabarit, dimension);
  const teteCible = politiqueTeteOutil(modele.tetes.cible, outil.label);
  const teteCible2 = politiqueTeteOutil(modele.tetes.cible2, outil.label);
  const texteNormalise = politiqueNormaliser(texte);
  const optionsCopie = { bonusCopie: 2.5, texteNormalise };
  const cible = teteCible
    ? politiqueScoresTete(teteCible, featuresCible, { ...optionsCopie, ordreCopie: 'premier' })
    : { label: null, prob: 1 };
  const cible2 = teteCible2
    ? politiqueScoresTete(teteCible2, featuresCible, { ...optionsCopie, ordreCopie: 'dernier', exclureLabel: cible.label })
    : { label: null, prob: 1 };
  const cles = gabarit === '-' ? [] : gabarit.split('+').filter(Boolean);
  const valeurs = [cible.label, cible2.label];
  let curseurValeur = 0;
  const params = {};
  let besoinCouche = false;
  let besoinCible = false;
  let besoinCible2 = false;
  for (const cle of cles) {
    if (cle === 'layer' || cle === 'layerId') {
      besoinCouche = true;
      if (couche.label && couche.label !== '-') params[cle] = couche.label;
      continue;
    }
    if (cle === 'cas') {
      const trouve = texte.match(POLITIQUE_ENTITES_COPIE);
      if (trouve?.[0]) params[cle] = trouve[0];
      continue;
    }
    const valeur = valeurs[curseurValeur];
    if (curseurValeur === 0) besoinCible = true;
    if (curseurValeur === 1) besoinCible2 = true;
    curseurValeur += 1;
    if (valeur && valeur !== '-') params[cle] = valeur;
  }

  const confiance = Math.min(
    Number(outil.prob || 0),
    Number(parametres.prob || 0),
    besoinCouche ? Number(couche.prob || 0) : 1,
    besoinCible ? Number(cible.prob || 0) : 1,
    besoinCible2 ? Number(cible2.prob || 0) : 1,
  );
  const fiable = Boolean(outil.label && outil.label !== '-') && confiance >= seuil;
  const proposition = {
    outil: outil.label,
    couche: couche.label && couche.label !== '-' ? couche.label : null,
    parametres: params,
    confiance: {
      globale: Number(confiance.toFixed(4)),
      outil: outil.prob,
      couche: couche.prob,
      parametres: parametres.prob,
      cible: cible.prob,
    },
    alternatives: {
      outil: outil.top,
      couche: couche.top,
      parametres: parametres.top,
    },
  };
  return {
    ok: true,
    disponible: true,
    repli: !fiable,
    raison: fiable ? null : 'confiance_faible',
    seuil,
    modele: { nom: modele.nom || 'atlas-policy', version: modele.version || null },
    proposition,
  };
}
