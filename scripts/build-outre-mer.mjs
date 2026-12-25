// Étape 84 — découverte générique des sources publiées d'outre-mer, par la donnée uniquement :
// - territoires : geo.api.gouv.fr/departements (codes à 3 caractères = DROM-COM, règle INSEE de structure des codes, aucune liste en dur) ;
// - cadastre : recherche ArcGIS Online (« <nom territoire> parcelles cadastrales », « cadastre centroide », « PPI cadastre »),
//   inspection des schémas de couches, sélection d'une couche qui expose commune + surface + géométrie, lecture paginée ;
// - sites classés/inscrits : portail SITE (MTE) découvert depuis sa page de cartographie (champs cachés, liste des territoires),
//   lecture WFS `site_polygone` du Mapfile du territoire (type_site 1 = inscrit, 2 = classé, les entités sans nom sont ignorées) ;
// - monuments : recherche du jeu « patrimoine » publié sur data.gouv.nc (couvre la Nouvelle-Calédonie, Province Sud seulement)
//   et recherche data.gouv.fr pour les autres territoires ; aucun jeu trouvé = pas de pack, blocage daté avec URL testée.
// Écrit : public/atlas/referentiels/cadastre-outre-mer/<code>.json, contraintes/sites-<dept>.json,
// contraintes/monuments-<dept>.json, contraintes/sources-outre-mer.json (URL testée, statut, objets lus, date).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const OUT_CAD = path.join('public', 'atlas', 'referentiels', 'cadastre-outre-mer');
const OUT_CON = path.join('public', 'atlas', 'referentiels', 'contraintes');
const TODAY = new Date().toISOString().slice(0, 10);
const NOW = new Date().toISOString();
const UA = 'ATLAS/1.0 (decouverte-outre-mer)';
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const compact = (v) => norm(v).replace(/\s+/g, '');

async function getJson(url, timeout = 60000) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* non JSON */ }
  return { status: res.status, ok: res.ok, json, text };
}

function parseSurface(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v);
  const s = String(v ?? '').trim().replace(',', '.');
  if (!s) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) { const n = Number(s); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; }
  const ha = s.match(/(\d+)\s*ha\s*(\d+)\s*a\s*(\d+)\s*ca/i);
  if (ha) return Math.round(Number(ha[1]) * 10000 + Number(ha[2]) * 100 + Number(ha[3]));
  const ha2 = s.match(/(\d+(?:[.,]\d+)?)\s*ha/i);
  if (ha2) return Math.round(Number(ha2[1].replace(',', '.')) * 10000);
  const m2 = s.match(/(\d[\d\s.,]*)\s*m(?:²|2|etres? carres?)/i);
  if (m2) return Math.round(Number(m2[1].replace(/\s/g, '').replace(',', '.')));
  return null;
}

function ringCentroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
    const c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-14) {
    const n = Math.max(1, ring.length - 1); let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += ring[i][0]; sy += ring[i][1]; }
    return [sx / n, sy / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}
function centroidOfGeometry(g) {
  if (!g) return null;
  // GeoJSON (Point/Polygon/MultiPolygon) et géométries Esri JSON (x/y ou rings) renvoyées par f=json.
  if (g.type === 'Point' && Array.isArray(g.coordinates)) return g.coordinates.slice(0, 2);
  if (Number.isFinite(g.x) && Number.isFinite(g.y)) return [g.x, g.y];
  if (Array.isArray(g.rings) && g.rings.length) {
    let best = null, bestArea = -1;
    for (const ring of g.rings) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      let area = 0; for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      area = Math.abs(area) / 2; const c = ringCentroid(ring); if (c && area > bestArea) { best = c; bestArea = area; }
    }
    return best;
  }
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let best = null, bestArea = -1;
  for (const poly of polys) {
    const ring = poly?.[0]; if (!Array.isArray(ring) || ring.length < 4) continue;
    let area = 0; for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    area = Math.abs(area) / 2; const c = ringCentroid(ring);
    if (c && area > bestArea) { best = c; bestArea = area; }
  }
  return best;
}

// ---------- Cadastre : découverte ArcGIS Online par le nom du territoire ----------
async function discoverArcGisCadastre(dept) {
  const queries = [`${dept.nom} parcelles cadastrales`, `${dept.nom} cadastre centroide`, `${dept.nom} PPI cadastre`];
  const urlsTestees = [];
  const candidats = new Map();
  for (const q of queries) {
    const searchUrl = `https://www.arcgis.com/sharing/rest/search?f=json&num=20&q=${encodeURIComponent(q)}`;
    try {
      const r = await getJson(searchUrl);
      urlsTestees.push({ url: searchUrl, libelle: `recherche ArcGIS Online « ${q} »`, statut: r.status });
      for (const it of r.json?.results || []) {
        if (!['Feature Service', 'Map Service'].includes(it.type)) continue;
        const base = String(it.url || '').replace(/\/+$/, '');
        if (!base || candidats.has(base)) continue;
        candidats.set(base, { base, titre: it.title || it.name || base, type: it.type, query: q });
      }
    } catch (e) { urlsTestees.push({ url: searchUrl, libelle: `recherche ArcGIS Online « ${q} »`, statut: 'ERR', raison: String(e.message || e).slice(0, 120) }); }
  }
  // Inspection des schémas : on ne garde que les couches qui exposent commune + surface + géométrie.
  const validates = [];
  for (const c of [...candidats.values()].slice(0, 10)) {
    const metaUrl = `${c.base}?f=json`;
    try {
      const mr = await getJson(metaUrl, 30000);
      if (!mr.ok || !mr.json) { validates.push({ ...c, url: metaUrl, statut: mr.status, raison: 'métadonnées illisibles' }); continue; }
      const layers = [...(mr.json.layers || []), ...(mr.json.tables || [])].filter((l) => l.type !== 'Group Layer' && l.geometryType);
      for (const l of layers.slice(0, 12)) {
        const layerUrl = `${c.base}/${l.id}`;
        const lr = await getJson(`${layerUrl}?f=json`, 30000);
        if (!lr.ok || !lr.json?.fields) continue;
        const fields = lr.json.fields.map((f) => f.name);
        const communeField = fields.find((f) => /^(commune|nom_commune|nomcommune|libelle_commune|commune_nom)$/i.test(f)) || fields.find((f) => /commune/i.test(f) && !/code|insee|id/i.test(f));
        const surfaceField = fields.find((f) => /^(surface_m2|surf_cad|surface_cadastrale|contenance|surface)$/i.test(f)) || fields.find((f) => /surf|contenance/i.test(f) && !/lib|code/i.test(f));
        if (!communeField || !surfaceField) continue;
        const idField = fields.find((f) => /^(nic|iu_parcelle|idu|id)$/i.test(f)) || fields.find((f) => /^(nic|idu|id_parcelle)$/i.test(f));
        const sectionField = fields.find((f) => /section/i.test(f));
        const numeroField = fields.find((f) => /^(numero|num|lot|num_parcelle)$/i.test(f));
        const maxRecordCount = Math.min(5000, Number(lr.json.maxRecordCount) || 1000);
        const geomOk = /point|polygon/i.test(String(lr.json.geometryType || l.geometryType || ''));
        if (!geomOk) continue;
        const sampleUrl = `${layerUrl}/query?where=1%3D1&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=5&f=json`;
        const sr = await getJson(sampleUrl, 30000);
        const feats = sr.json?.features || [];
        const geomOkSample = feats.some((f) => centroidOfGeometry(f.geometry || (f.centroid ? { type: 'Point', coordinates: [f.centroid.x, f.centroid.y] } : null)));
        const surfaceOk = feats.filter((f) => parseSurface(f.attributes?.[surfaceField]) != null).length >= Math.max(1, Math.ceil(feats.length * 0.6));
        const communeOk = feats.some((f) => f.attributes?.[communeField]);
        const validation = { url: layerUrl, statut: sr.status, titre: c.titre, type: c.type, champs: { commune: communeField, surface: surfaceField, id: idField || null, section: sectionField || null, numero: numeroField || null }, geometryType: lr.json.geometryType, maxRecordCount, echantillon: feats.length, surfaceOk, communeOk, geomOkSample };
        if (sr.ok && feats.length && geomOkSample && surfaceOk && communeOk) {
          validates.push(validation);
        } else {
          validates.push({ ...validation, raison: !sr.ok ? `HTTP ${sr.status}` : !feats.length ? '0 objet' : !geomOkSample ? 'géométrie absente' : !surfaceOk ? 'surface non parseable' : 'champ commune vide' });
        }
      }
    } catch (e) { validates.push({ ...c, url: metaUrl, statut: 'ERR', raison: String(e.message || e).slice(0, 120) }); }
  }
  if (!validates.length) return { source: null, urlsTestees, candidatsTestes: [], raison: `aucune couche ArcGIS avec commune + surface + géométrie publiée pour ${dept.nom} (${candidats.size} candidat(s) inspecté(s))` };
  // Priorité aux Feature Services (pagination resultOffset plus large) ; on vérifie que les valeurs commune recoupent les communes officielles.
  const scored = validates.filter((v) => !v.raison).sort((a, b) => (b.type === 'Feature Service' ? 1 : 0) - (a.type === 'Feature Service' ? 1 : 0) || b.maxRecordCount - a.maxRecordCount);
  for (const v of scored) {
    const distUrl = `${v.url}/query?where=1%3D1&outFields=${encodeURIComponent(v.champs.commune)}&returnGeometry=false&returnDistinctValues=true&f=json`;
    try {
      const dr = await getJson(distUrl, 30000);
      const vals = [...new Set((dr.json?.features || []).map((f) => String(f.attributes?.[v.champs.commune] ?? '').trim()).filter(Boolean))];
      v.distinctUrl = distUrl; v.statutDistinct = dr.status; v.valeursCommune = vals.length;
      if (vals.length) return { source: { ...v, nom: `${v.titre} (ArcGIS ${v.type})`, couche: v.url }, urlsTestees, candidatsTestes: validates, valeursCommune: vals };
    } catch (e) { v.raisonDistinct = String(e.message || e).slice(0, 100); }
  }
  return { source: null, urlsTestees, candidatsTestes: validates, raison: `couches candidates inspectées mais aucune ne recoupe les communes officielles de ${dept.nom}` };
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function canonCommune(v) {
  // Retire l'article initial (Le Mont-Dore → montdore, L'Île-des-Pins → iledespins) sans dictionnaire de communes.
  return compact(String(v ?? '').replace(/^(?:l['’]|le\s+|la\s+|les\s+)/i, ''));
}
function matchCommuneValues(valeurs, communes) {
  const byCode = new Map();
  const compactVals = valeurs.map((v) => ({ raw: v, c: compact(v), base: compact(v.replace(/\(.*?\)/g, '')), canon: canonCommune(v.replace(/\(.*?\)/g, '')) }));
  for (const c of communes) {
    const cn = compact(c.nom), cc = canonCommune(c.nom);
    const hits = compactVals.filter((v) => {
      if (v.c === cn || v.base === cn || v.c.startsWith(cn + ' ') || v.canon === cc) return true;
      // Variantes orthographiques publiées (pluriel, article, accent) : préfixe ou 1 faute sur un nom assez long.
      const a = v.canon, b = cc;
      if (a.length >= 6 && b.length >= 6) {
        if (a.startsWith(b) && a.length - b.length <= 2) return true;
        if (b.startsWith(a) && b.length - a.length <= 2) return true;
        if (levenshtein(a, b) <= 1) return true;
      }
      return false;
    }).map((v) => v.raw);
    if (hits.length) byCode.set(c.code, hits);
  }
  return byCode;
}


// ---------- Découvertes alternatives E85 (génériques, validées par la donnée) ----------
function bboxDeCommunes(communes) {
  const pts = (communes || []).map((c) => c.centre?.coordinates).filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!pts.length) return null;
  const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
  const pad = 0.2;
  return [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad].map((v) => Math.round(v * 1e4) / 1e4).join(',');
}

function valeurProche(v, indices) {
  for (const i of indices) if (v[i] != null && String(v[i]).trim() !== '') return v[i];
  return null;
}
function dateIso(v) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

// Portail Lizmap : l'organisation productrice (DEAL/DREAL) est cherchée sur data.gouv.fr, puis les hôtes
// Lizmap candidats dérivés de son identifiant et du code territoire sont validés par GetCapabilities.
// La couche est choisie par son titre/name (sites classés/inscrits), les champs par leur nom, jamais par département.
async function discoverLizmapSites(dept) {
  const urlsTestees = [];
  const orgUrl = `https://www.data.gouv.fr/api/1/organizations/?q=${encodeURIComponent(`DEAL ${dept.nom}`)}&page_size=5`;
  const slugs = [];
  try {
    const r = await getJson(orgUrl, 30000);
    urlsTestees.push({ url: orgUrl, libelle: 'recherche organisation DEAL/DREAL', statut: r.status, objets: r.json?.data?.length ?? null });
    for (const o of r.json?.data || []) {
      const nom = String(o.name || '');
      if (/deal|dreal/i.test(nom) && compact(nom).includes(compact(dept.nom).slice(0, 5))) slugs.push(String(o.slug || nom).toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    }
  } catch (e) { urlsTestees.push({ url: orgUrl, libelle: 'recherche organisation DEAL/DREAL', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
  const hosts = [...new Set([...slugs.flatMap((s) => [`https://${s}.lizmap.com/`, `https://${s.replace(/-/g, '')}.lizmap.com/`]), `https://deal${dept.code}.lizmap.com/`])];
  for (const host of hosts) {
    let home;
    try { home = await getJson(host, 20000); } catch (e) { urlsTestees.push({ url: host, libelle: 'hôte Lizmap candidat', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); continue; }
    urlsTestees.push({ url: host, libelle: 'hôte Lizmap candidat', statut: home.status });
    if (!home.ok || typeof home.text !== 'string') continue;
    const caps = [...new Set([...home.text.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0].replace(/&amp;/g, '&')).filter((u) => /SERVICE=WFS/i.test(u) && /GetCapabilities/i.test(u)))];
    for (const cap of caps) {
      const base = cap.split('?')[0];
      const u = `${base}?SERVICE=WFS&VERSION=1.1.0&REQUEST=GetCapabilities`;
      const cr = await getJson(u, 30000);
      urlsTestees.push({ url: u, libelle: 'GetCapabilities WFS Lizmap', statut: cr.status, ok: cr.ok });
      if (!cr.ok || typeof cr.text !== 'string') continue;
      const layers = [...cr.text.matchAll(/<Name>([^<]+)<\/Name>\s*<Title>([^<]+)<\/Title>/gi)].map((m) => ({ name: m[1].trim(), title: m[2].trim() }));
      const wanted = layers.filter((l) => /site/i.test(`${l.name} ${l.title}`) && /(class|inscrit)/i.test(`${l.name} ${l.title}`));
      for (const layer of wanted) {
        const fu = `${base}?SERVICE=WFS&VERSION=1.1.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(layer.name)}&outputFormat=application/json&SRSNAME=EPSG:4326`;
        const fr = await getJson(fu, 90000);
        if (!fr.ok || !Array.isArray(fr.json?.features) || !fr.json.features.length) {
          urlsTestees.push({ url: fu, libelle: `WFS couche ${layer.title || layer.name}`, statut: fr.status, ok: false, objets: fr.json?.features?.length ?? null });
          continue;
        }
        const feats = fr.json.features;
        urlsTestees.push({ url: fu, libelle: `WFS couche ${layer.title || layer.name}`, statut: fr.status, ok: true, objets: feats.length });
        const sites = [];
        for (const f of feats) {
          const p = f.properties || {};
          const keys = Object.keys(p);
          const kNom = keys.find((k) => /^(nom|titre|libelle|name|title)$/i.test(k)) || keys.find((k) => /nom|titre|libelle|name/i.test(k));
          const kType = keys.find((k) => /^(type|protection|statut)$/i.test(k)) || keys.find((k) => /type|protection|statut/i.test(k));
          const kDate = keys.find((k) => /^date/i.test(k));
          const kSurf = keys.find((k) => /^surface/i.test(k));
          const kId = keys.find((k) => /^(identifian|id|code|oid|objectid)$/i.test(k));
          const kComm = keys.find((k) => /^(commune|nom_commune|codcom|code_commune)$/i.test(k));
          const nom = String(kNom ? p[kNom] : '').trim();
          if (!nom) continue;
          const typeTxt = norm(kType ? p[kType] : '');
          const protection = /inscrit/.test(typeTxt) ? 'inscrit' : /class/.test(typeTxt) ? 'classé' : (typeTxt ? String(p[kType]) : null);
          const geom = f.geometry;
          const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
          const rings = [];
          for (const poly of polys) for (const ring of poly) if (Array.isArray(ring) && ring.length >= 4) rings.push(ring.map(([lon, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]));
          if (!rings.length) continue;
          sites.push({
            code: String(kId ? p[kId] : `${dept.code}-${sites.length + 1}`), libelle: nom,
            protection, date: kDate ? dateIso(p[kDate]) : null, surface: kSurf ? (Number(p[kSurf]) || null) : null,
            commune: kComm ? String(p[kComm] ?? '').trim() || null : null, departement: dept.code, url: fu,
            source: `Inventaire publié par la collectivité — Lizmap ${host} (${layer.title || layer.name})`,
            codeSource: String(kId ? p[kId] : nom), rings,
          });
        }
        if (sites.length) return { sites, url: fu, page: host, host, couche: layer.name, titre: layer.title || layer.name, reponseSource: feats.length, urlsTestees };
      }
    }
  }
  return { sites: null, urlsTestees, raison: `aucune couche WFS « sites classés/inscrits » publiée sur les portails Lizmap candidats de ${dept.nom} (${hosts.length} hôte(s) testé(s))` };
}

// Inventaire du patrimoine publié sur ArcGIS Online : recherche par mots-clés « patrimoine » restreinte à l'emprise
// du territoire (bbox calculée sur ses communes officielles), puis validation par recoupement des communes lues.
async function discoverArcGisPatrimoine(dept, communes) {
  const urlsTestees = [];
  const bbox = bboxDeCommunes(communes);
  if (!bbox) return { source: null, urlsTestees, raison: 'emprise communale indisponible' };
  const searchUrl = `https://www.arcgis.com/sharing/rest/search?f=json&num=30&q=${encodeURIComponent('patrimoine')}&bbox=${encodeURIComponent(bbox)}`;
  let results = [];
  try {
    const r = await getJson(searchUrl, 30000);
    urlsTestees.push({ url: searchUrl, libelle: 'recherche ArcGIS Online « patrimoine » dans l’emprise du territoire', statut: r.status, objets: r.json?.total ?? r.json?.results?.length ?? null });
    results = (r.json?.results || []).filter((it) => ['Feature Service', 'Map Service'].includes(it.type) && it.url);
  } catch (e) { urlsTestees.push({ url: searchUrl, libelle: 'recherche ArcGIS Online « patrimoine »', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
  const compCommunes = new Set((communes || []).map((c) => compact(c.nom)));
  const [bx0, by0, bx1, by1] = bbox.split(',').map(Number);
  for (const it of results.slice(0, 10)) {
    const base = String(it.url || '').replace(/\/+$/, '');
    let meta;
    try { meta = await getJson(`${base}?f=json`, 25000); } catch { continue; }
    if (!meta.ok || !meta.json) continue;
    const layers = (meta.json.layers || []).filter((l) => l.geometryType && /point/i.test(String(l.geometryType)));
    for (const l of layers.slice(0, 5)) {
      const layerUrl = `${base}/${l.id}`;
      const lm = await getJson(`${layerUrl}?f=json`, 25000);
      if (!lm.ok || !lm.json?.fields) continue;
      const fields = lm.json.fields.map((f) => f.name);
      const fTitle = fields.find((f) => /^(titre|title|nom|libelle|name)$/i.test(f)) || fields.find((f) => /titre|title|nom|libelle/i.test(f));
      const fCommune = fields.find((f) => /^commune$/i.test(f)) || fields.find((f) => /commune/i.test(f) && !/code|insee/i.test(f));
      if (!fTitle || !fCommune) continue;
      let vals = [];
      try {
        const du = `${layerUrl}/query?where=1%3D1&outFields=${encodeURIComponent(fCommune)}&returnDistinctValues=true&returnGeometry=false&f=json`;
        const dr = await getJson(du, 25000);
        vals = [...new Set((dr.json?.features || []).map((f) => String(f.attributes?.[fCommune] ?? '').trim()).filter(Boolean))];
      } catch { continue; }
      const communesRecoupees = vals.filter((v) => compCommunes.has(compact(v)) || [...compCommunes].some((c) => c.length >= 5 && (compact(v).includes(c) || c.includes(compact(v))))).length;
      if (communesRecoupees < 2) continue;
      // La couche doit réellement porter sur l'emprise du territoire : au moins 80 % des points échantillonnés y sont.
      let count = null;
      try {
        const sUrl = `${layerUrl}/query?where=1%3D1&outFields=${encodeURIComponent(fCommune)}&returnGeometry=true&outSR=4326&resultRecordCount=20&f=json`;
        const sr = await getJson(sUrl, 25000);
        const pts = (sr.json?.features || []).map((f) => [Number(f.geometry?.x), Number(f.geometry?.y)]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
        if (!pts.length || pts.filter(([x, y]) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1).length < pts.length * 0.8) continue;
      } catch { continue; }
      try { const cr = await getJson(`${layerUrl}/query?where=1%3D1&returnCountOnly=true&f=json`, 25000); count = cr.json?.count ?? null; } catch { /* continue */ }
      const max = Math.min(2000, Number(lm.json.maxRecordCount) || 1000);
      const fCat = fields.find((f) => /^categorie$/i.test(f));
      const fSub = fields.find((f) => /^sous_categorie$/i.test(f));
      const points = []; let offset = 0, pages = 0, lus = 0, erreur = null;
      while (pages < 30) {
        const qu = `${layerUrl}/query?where=${encodeURIComponent('1=1')}&outFields=*&returnGeometry=true&outSR=4326&resultOffset=${offset}&resultRecordCount=${max}&f=json`;
        let qr;
        try { qr = await getJson(qu, 90000); } catch (e) { erreur = String(e.message || e).slice(0, 120); break; }
        if (!qr.ok || !qr.json || qr.json.error) { erreur = qr.json?.error?.message || `HTTP ${qr.status}`; break; }
        const feats = qr.json.features || [];
        for (const f of feats) {
          const a = f.attributes || {};
          const lat = Number(f.geometry?.y), lon = Number(f.geometry?.x);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          // Filtre sémantique générique : monuments, bâti et patrimoine archéologique/religieux publiés.
          if (fCat || fSub) {
            const txt = norm(`${fCat ? a[fCat] ?? '' : ''} ${fSub ? a[fSub] ?? '' : ''}`);
            if (!/monument|batiment|maison|marae|tombe|fortification|phare|four|puits|tiki|tohua|pierre|patrimoine religieux|archeolog|site historique|commerce|mairie/.test(txt)) continue;
          }
          const titre = String(a[fTitle] ?? '').trim();
          const comm = String(a[fCommune] ?? '').trim();
          points.push([Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, `${titre || 'monument'} · ${comm || 'commune non renseignée'} (${dept.nom})`]);
        }
        lus += feats.length; pages += 1; offset += feats.length;
        if (!feats.length || feats.length < max || (count != null && offset >= count)) break;
      }
      if (!points.length) continue;
      const nom = `Inventaire du patrimoine publié — ${it.title || l.name} (ArcGIS, ${dept.nom})`;
      urlsTestees.push({ url: layerUrl, libelle: `couche patrimoine « ${it.title || l.name} »`, statut: lm.status, ok: true, objets: count ?? lus, communesRecoupees });
      return { source: { nom, url: layerUrl, layer: l.name, titre: it.title || l.name, champs: { title: fTitle, commune: fCommune, categorie: fCat || null, sousCategorie: fSub || null }, totalSource: count, lus, erreur, couverture: 'inventaire culturel publié par la collectivité (ne constitue pas le registre légal des protections)' }, points, urlsTestees };
    }
  }
  return { source: null, urlsTestees, raison: `aucune couche ArcGIS patrimoine géolocalisée avec communes recoupant ${dept.nom} (${results.length} candidat(s) dans l’emprise)` };
}

async function preuvesSites(dept, rec) {
  const agol = `https://www.arcgis.com/sharing/rest/search?f=json&num=10&q=${encodeURIComponent(`${dept.nom} sites classés`)}`;
  try { const r = await getJson(agol, 25000); rec.urlsTestees.push({ url: agol, libelle: 'recherche ArcGIS Online « sites classés »', statut: r.status, objets: r.json?.total ?? null }); } catch (e) { rec.urlsTestees.push({ url: agol, libelle: 'recherche ArcGIS Online « sites classés »', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
  const dg = `https://www.data.gouv.fr/api/1/datasets/?q=${encodeURIComponent(`${dept.nom} sites classés inscrits`)}&page_size=5`;
  try { const r = await getJson(dg, 25000); rec.urlsTestees.push({ url: dg, libelle: 'recherche data.gouv.fr « sites classés inscrits »', statut: r.status, objets: r.json?.data?.length ?? null }); rec.objetsTrouves = r.json?.data?.length ?? 0; } catch (e) { rec.urlsTestees.push({ url: dg, libelle: 'recherche data.gouv.fr « sites classés inscrits »', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
}

async function buildCadastre(dept, communes) {
  const disc = await discoverArcGisCadastre(dept);
  const rec = {
    dept: dept.code, nom: dept.nom, date: TODAY, source: null, urlsTestees: disc.urlsTestees,
    candidatsTestes: (disc.candidatsTestes || []).slice(0, 12).map((c) => ({ url: c.url, statut: c.statut, titre: c.titre, champs: c.champs || null, raison: c.raison || null, echantillon: c.echantillon ?? null })),
  };
  if (disc.source) {
    const src = disc.source;
    rec.source = { nom: src.nom, url: src.url, requeteModele: `${src.url}/query?where=${src.champs.commune}%3D%27<commune>%27&outFields=*&outSR=4326&f=json`, champs: src.champs, geometryType: src.geometryType, maxRecordCount: src.maxRecordCount, echelle: 'centroïde de parcelle publié par la source' };
    const byCode = matchCommuneValues(disc.valeursCommune, communes);
    rec.communesOfficielles = communes.length;
    rec.communesAvecValeurs = byCode.size;
    let lus = 0, communesEcrites = 0;
    for (const c of communes) {
      const vals = byCode.get(c.code);
      if (!vals) continue;
      const parcelles = [];
      let offset = 0, pages = 0, tronque = false, erreur = null;
      const max = src.maxRecordCount || 1000;
      while (pages < 300) {
        const where = vals.map((v) => `${src.champs.commune}='${String(v).replace(/'/g, "''")}'`).join(' OR ');
        const url = `${src.url}/query?where=${encodeURIComponent(where)}&outFields=*&returnGeometry=true&outSR=4326&resultOffset=${offset}&resultRecordCount=${max}&f=json`;
        let r;
        try { r = await getJson(url, 90000); } catch (e) { erreur = String(e.message || e).slice(0, 120); break; }
        if (!r.ok || !r.json || r.json.error) { erreur = r.json?.error?.message || `HTTP ${r.status}`; break; }
        const feats = r.json.features || [];
        for (const f of feats) {
          const a = f.attributes || {};
          const surface = parseSurface(a[src.champs.surface]);
          if (surface == null) continue;
          const geom = f.geometry || (f.centroid ? { type: 'Point', coordinates: [f.centroid.x, f.centroid.y] } : null);
          const pt = centroidOfGeometry(geom);
          if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
          const id = String(src.champs.id ? a[src.champs.id] : (a[src.champs.id] ?? `${c.code}-${parcelles.length + 1}`));
          const section = src.champs.section ? (a[src.champs.section] ?? null) : null;
          const numero = src.champs.numero ? (a[src.champs.numero] ?? null) : null;
          parcelles.push([`${c.code}-${id}`, surface, Math.round(Number(pt[1]) * 1e6) / 1e6, Math.round(Number(pt[0]) * 1e6) / 1e6, section, numero]);
        }
        lus += feats.length;
        pages += 1;
        offset += feats.length;
        if (!feats.length) break;
        if (!r.json.exceededTransferLimit && feats.length < max) break;
        tronque = feats.length >= max && pages >= 300;
      }
      // Écrit le pack même vide si la requête a abouti : une commune sans parcelle publiée n'est pas un silence.
      await fsp.writeFile(path.join(OUT_CAD, `${c.code}.json`), JSON.stringify({
        code: c.code, dept: dept.code, commune: c.nom, date: TODAY, source: rec.source,
        valeursSource: vals, lus: parcelles.length, pages, erreur, tronque,
        parcelles,
      }));
      communesEcrites += 1;
      if (parcelles.length) rec.communesAvecParcelles = (rec.communesAvecParcelles || 0) + 1;
    }
    rec.objetsLus = lus;
    rec.communesEcrites = communesEcrites;
  } else {
    rec.raison = disc.raison;
    // Vérifie l'archive nationale pour la première commune : URL réelle testée, code HTTP consigné.
    const c0 = communes[0];
    if (c0) {
      const d = c0.code.startsWith('97') ? c0.code.slice(0, 3) : c0.code.slice(0, 2);
      const url = `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/communes/${d}/${c0.code}/cadastre-${c0.code}-parcelles.json.gz`;
      try { const r = await fetch(url, { method: 'GET', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }); rec.urlsTestees.push({ url, libelle: 'archive communale cadastre Etalab', statut: r.status, ok: r.ok }); } catch (e) { rec.urlsTestees.push({ url, libelle: 'archive communale cadastre Etalab', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
    }
  }
  return rec;
}

// ---------- Sites : portail SITE (MTE), Mapfiles découverts depuis la page ----------
async function buildSites(territoires) {
  const PORTAL = 'https://site.din.developpement-durable.gouv.fr/public/cartographie';
  const base = new URL(PORTAL).origin;
  let html = '';
  const urlTestees = [];
  try {
    const r = await getJson(PORTAL, 45000);
    html = r.text || '';
    urlTestees.push({ url: PORTAL, libelle: 'portail SITE — page cartographie', statut: r.status, ok: r.ok });
  } catch (e) { urlTestees.push({ url: PORTAL, libelle: 'portail SITE — page cartographie', statut: 'ERR', raison: String(e.message || e).slice(0, 120) }); }
  const hidden = {};
  for (const m of html.matchAll(/<input[^>]*>/g)) {
    const tag = m[0];
    const id = (tag.match(/id=["']([^"']+)["']/i) || [])[1];
    const val = (tag.match(/value=["']([^"']*)["']/i) || [])[1];
    if (id) hidden[id] = val ?? '';
  }
  let mapserver = hidden.urlMapserver || '/cartes/mapserv?';
  if (!/^https?:/i.test(mapserver)) mapserver = base + mapserver;
  const maps = Object.entries(hidden).filter(([id, val]) => /^map[A-Za-z]/.test(id) && /Mapfile/i.test(val || ''));
  const records = [];
  const ecrire = async (dept, rec, sites, meta) => {
    await fsp.writeFile(path.join(OUT_CON, `sites-${dept.code}.json`), JSON.stringify({
      dept: dept.code, sites, readAt: TODAY, source: meta.source, url: meta.url,
      compteSource: meta.compteSource, ignoresSansNom: meta.ignoresSansNom ?? 0,
    }));
  };
  for (const dept of territoires) {
    const rec = { dept: dept.code, nom: dept.nom, date: TODAY, source: null, statut: 'bloque', urlsTestees: [] };
    const key = norm(dept.nom).replace(/\s+/g, '');
    const found = maps.find(([id]) => compact(id.replace(/^map/i, '')) === compact(key))
      || maps.find(([id]) => compact(id.replace(/^map/i, '')).includes(compact(key)) || compact(key).includes(compact(id.replace(/^map/i, ''))));
    let needAlt = true, emptySource = false, wfsUrl = null, mapfile = null;
    if (!found) {
      rec.raison = `aucun Mapfile de sites publié pour ${dept.nom} dans le portail SITE (champs carte découverts : ${maps.map(([id]) => id).join(', ') || 'aucun'})`;
    } else {
      const [, mf] = found; mapfile = mf;
      wfsUrl = `${mapserver}MAP=${encodeURIComponent(mf)}&SERVICE=WFS&VERSION=1.0.0&REQUEST=GetFeature&TYPENAME=site_polygone&outputformat=geojson`;
      try {
        const r = await getJson(wfsUrl, 90000);
        if (!r.ok || !r.json || !Array.isArray(r.json.features)) {
          const exc = (r.text || '').match(/ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/i);
          const msg = (exc ? exc[1].trim().replace(/\s+/g, ' ') : 'réponse non GeoJSON').slice(0, 180);
          rec.urlsTestees.push({ url: wfsUrl, libelle: `WFS site_polygone (${mf})`, statut: r.status, ok: false, raison: msg });
          rec.raison = `WFS site_polygone en échec pour ${dept.nom} (HTTP ${r.status} : ${msg.slice(0, 160)})`;
        } else {
          const feats = r.json.features;
          rec.urlsTestees.push({ url: wfsUrl, libelle: `WFS site_polygone (${mf})`, statut: r.status, ok: true, objets: feats.length });
          if (!feats.length) {
            emptySource = true;
            rec.raison = `source publiée vide : WFS site_polygone (${mf}) HTTP ${r.status}, 0 objet (${dept.nom})`;
          } else {
            const sites = [];
            for (const f of feats) {
              const p = f.properties || {};
              const nom = String(p.nom ?? '').trim();
              const type = Number(p.type_site);
              if (!nom || ![1, 2].includes(type)) continue;
              const geom = f.geometry;
              const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
              const rings = [];
              for (const poly of polys) for (const ring of poly) if (Array.isArray(ring) && ring.length >= 4) rings.push(ring.map(([lon, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]));
              if (!rings.length) continue;
              const clean = nom.replace(/^AC2_+/, '').replace(/_(gen|sup)$/i, '').replace(/_/g, ' ').trim();
              const dateM = String(p.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
              sites.push({
                code: String(p.oid ?? `${dept.code}-${sites.length + 1}`), libelle: clean,
                protection: type === 2 ? 'classé' : 'inscrit', date: dateM ? `${dateM[3]}-${dateM[2]}-${dateM[1]}` : null,
                surface: null, commune: null, departement: dept.code, url: wfsUrl, source: `Portail SITE (MTE) — ${mf}`,
                codeSource: nom, rings,
              });
            }
            const source = `Sites classés et inscrits — portail SITE (MTE), Mapfile ${mf}`;
            rec.source = { nom: source, url: wfsUrl, mapfile: mf, page: PORTAL };
            rec.objetsLus = sites.length; rec.reponseSource = feats.length; rec.ignoresSansNom = feats.length - sites.length; rec.statut = 'couvert'; rec.raison = null;
            await ecrire(dept, rec, sites, { source, url: wfsUrl, compteSource: feats.length, ignoresSansNom: feats.length - sites.length });
            records.push(rec); continue;
          }
        }
      } catch (e) {
        rec.urlsTestees.push({ url: wfsUrl, libelle: `WFS site_polygone (${mf})`, statut: 'ERR', ok: false, raison: String(e.message || e).slice(0, 140) });
        rec.raison = `WFS site_polygone injoignable pour ${dept.nom} : ${String(e.message || e).slice(0, 140)}`;
      }
    }
    // Repli générique : portail Lizmap de la collectivité (organisation DEAL/DREAL cherchée sur data.gouv.fr,
    // hôte candidat validé par GetCapabilities, couche choisie sur son titre/nom, champs choisis sur leur nom).
    if (needAlt) {
      const alt = await discoverLizmapSites(dept);
      rec.urlsTestees.push(...(alt.urlsTestees || []));
      if (alt.sites && alt.sites.length) {
        const source = `Sites classés et inscrits — inventaire publié par la collectivité (Lizmap ${alt.host}, couche ${alt.titre || alt.couche})`;
        await ecrire(dept, rec, alt.sites, { source, url: alt.url, compteSource: alt.reponseSource, ignoresSansNom: alt.reponseSource - alt.sites.length });
        rec.source = { nom: source, url: alt.url, page: alt.page, couche: alt.couche, hote: alt.host };
        rec.objetsLus = alt.sites.length; rec.reponseSource = alt.reponseSource; rec.ignoresSansNom = alt.reponseSource - alt.sites.length;
        rec.statut = 'couvert'; rec.raison = null;
        records.push(rec); continue;
      }
      await preuvesSites(dept, rec);
      if (emptySource) {
        rec.source = null; rec.statut = 'vide';
        rec.raison = `source publiée vide : ${mapfile ? `WFS SITE Site_${mapfile} HTTP 200, 0 objet` : 'aucune source'} ; ${alt.raison || 'aucune autre source publiée'}`;
        try { await fsp.unlink(path.join(OUT_CON, `sites-${dept.code}.json`)); } catch { /* déjà absent */ }
      } else {
        rec.statut = 'bloque';
        rec.raison = `${rec.raison || `aucune source publiée pour ${dept.nom}`} ; ${alt.raison || 'aucune source alternative publiée'}`;
      }
    }
    records.push(rec);
  }
  return { page: PORTAL, urlTestees, records };
}

// ---------- Monuments : jeux « patrimoine » publiés localement ----------
async function buildMonuments(territoires, communesParDept = {}) {
  const records = [];
  for (const dept of territoires) {
    const rec = { dept: dept.code, nom: dept.nom, date: TODAY, source: null, urlsTestees: [] };
    const ncSearch = `https://data.gouv.nc/api/explore/v2.1/catalog/datasets?limit=20&where=${encodeURIComponent(`search(title,"patrimoine") OR search(description,"patrimoine")`)}`;
    let datasets = [];
    try {
      const r = await getJson(ncSearch, 30000);
      rec.urlsTestees.push({ url: ncSearch, libelle: 'recherche data.gouv.nc « patrimoine »', statut: r.status, objets: r.json?.results?.length ?? null });
      datasets = r.json?.results || [];
    } catch (e) { rec.urlsTestees.push({ url: ncSearch, libelle: 'recherche data.gouv.nc', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
    const dgSearch = `https://www.data.gouv.fr/api/1/datasets/?q=${encodeURIComponent(`${dept.nom} patrimoine monuments historiques`)}&page_size=10`;
    try {
      const r = await getJson(dgSearch, 30000);
      rec.urlsTestees.push({ url: dgSearch, libelle: 'recherche data.gouv.fr « patrimoine monuments historiques »', statut: r.status, objets: r.json?.data?.length ?? null });
      rec.objetsDataGouvFr = r.json?.data?.length ?? 0;
    } catch (e) { rec.urlsTestees.push({ url: dgSearch, libelle: 'recherche data.gouv.fr', statut: 'ERR', raison: String(e.message || e).slice(0, 100) }); }
    const communesDept = communesParDept[dept.code] || [];
    const compCommunes = new Set(communesDept.map((c) => compact(c.nom)));
    // Un jeu n'est retenu que si ses enregistrements exposent un titre, une commune, des coordonnées,
    // et si au moins une commune lue recoupe les communes officielles du territoire (preuve par la donnée).
    let chosen = null;
    for (const ds of datasets.slice(0, 10)) {
      const probeUrl = `https://data.gouv.nc/api/explore/v2.1/catalog/datasets/${ds.dataset_id}/records?limit=20`;
      try {
        const pr = await getJson(probeUrl, 30000);
        const rows = pr.json?.results || [];
        if (!rows.length) continue;
        const keys = Object.keys(rows[0]);
        const fTitle = keys.find((f) => /^(title|titre|nom|libelle|name)$/i.test(f));
        const fCommune = keys.find((f) => /commune/i.test(f));
        const fLat = keys.find((f) => /^(latitude|lat)$/i.test(f));
        const fLon = keys.find((f) => /^(longitude|lon|long)$/i.test(f));
        if (!fTitle || !fCommune || !fLat || !fLon) continue;
        const communesLues = rows.map((r) => compact(r[fCommune])).filter(Boolean);
        const recoupement = communesLues.some((c) => compCommunes.has(c));
        if (!recoupement) { rec.urlsTestees.push({ url: probeUrl, libelle: `jeu « ${ds.dataset_id} » : communes hors du territoire`, statut: pr.status, ok: false }); continue; }
        chosen = { ds, fields: { title: fTitle, commune: fCommune, lat: fLat, lon: fLon }, probeUrl };
        break;
      } catch { /* continue */ }
    }
    if (chosen) {
      const vals = chosen.ds.dataset_id;
      const base = `https://data.gouv.nc/api/explore/v2.1/catalog/datasets/${vals}/records`;
      const points = [];
      let offset = 0, total = null, lus = 0;
      while (true) {
        const url = `${base}?limit=100&offset=${offset}`;
        const r = await getJson(url, 45000);
        if (!r.ok || !r.json) { rec.urlsTestees.push({ url, libelle: 'lecture données patrimoine', statut: r.status, ok: false }); break; }
        if (total == null) { total = r.json.total_count ?? null; rec.urlsTestees.push({ url: `${base}?limit=100`, libelle: 'lecture données patrimoine', statut: r.status, ok: true, total, objets: r.json.results?.length ?? 0 }); }
        const rows = r.json.results || [];
        for (const row of rows) {
          const lat = Number(row[chosen.fields.lat]), lon = Number(row[chosen.fields.lon]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          const titre = String(row[chosen.fields.title] ?? '').trim();
          const comm = String(row[chosen.fields.commune] ?? '').trim();
          points.push([Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, `${titre || 'monument'} · ${comm || 'commune non renseignée'} (${dept.nom})`]);
        }
        lus += rows.length; offset += rows.length;
        if (!rows.length || rows.length < 100 || (total != null && offset >= total)) break;
      }
      await fsp.writeFile(path.join(OUT_CON, `monuments-${dept.code}.json`), JSON.stringify({ dept: dept.code, points, readAt: TODAY, source: `Inventaire du patrimoine historique et culturel — monuments (${chosen.ds.dataset_id}, data.gouv.nc)`, url: `${base}?limit=100`, totalSource: total, couverture: 'partielle : inventaire publié de la Province Sud seulement' }));
      rec.source = { nom: `Inventaire du patrimoine historique et culturel — monuments (${chosen.ds.dataset_id}, data.gouv.nc)`, url: `${base}?limit=100`, dataset: chosen.ds.dataset_id, champs: chosen.fields, totalSource: total, couverture: 'partielle (Province Sud)' };
      rec.objetsLus = points.length; rec.lignesLues = lus;
      rec.raison = `source publiée partielle : couvre la Province Sud seulement (${points.length} notice(s) géolocalisée(s) sur ${total ?? '?'} notice(s)) — les autres communes restent sans inventaire publié`;
    } else {
      rec.raison = `aucun jeu « patrimoine » géolocalisé publié pour ${dept.nom} sur data.gouv.nc / data.gouv.fr au ${TODAY}`;
      rec.statut = 'bloque';
      // Un pack monuments déjà publié (Base Mérimée national, construit par le pipeline) vaut source publiée :
      // on ne l'écrase pas par une découverte alternative moins complète.
      let existing = null;
      try { existing = JSON.parse(await fsp.readFile(path.join(OUT_CON, `monuments-${dept.code}.json`), 'utf8')); } catch { existing = null; }
      if (existing?.points?.length) {
        rec.source = { nom: existing.source || 'Base Mérimée (POP, ministère de la Culture)', url: existing.url || null, totalSource: existing.totalSource ?? existing.points.length, couverture: existing.couverture || null };
        rec.objetsLus = existing.points.length; rec.statut = 'couvert';
        rec.raison = existing.couverture ? `pack existant : ${existing.couverture}` : null;
        records.push(rec); continue;
      }
      const alt = await discoverArcGisPatrimoine(dept, communesDept);
      rec.urlsTestees.push(...(alt.urlsTestees || []));
      if (alt.source) {
        const source = alt.source.nom;
        await fsp.writeFile(path.join(OUT_CON, `monuments-${dept.code}.json`), JSON.stringify({ dept: dept.code, points: alt.points, readAt: TODAY, source, url: alt.source.url, totalSource: alt.source.totalSource, couverture: alt.source.couverture }));
        rec.source = { nom: source, url: alt.source.url, layer: alt.source.layer, champs: alt.source.champs, totalSource: alt.source.totalSource, couverture: alt.source.couverture };
        rec.objetsLus = alt.points.length; rec.lignesLues = alt.source.lus; rec.statut = 'couvert';
        rec.raison = `inventaire du patrimoine publié par la collectivité : ${alt.points.length} point(s) retenus — ${alt.source.couverture}`;
      } else {
        rec.raison = `${rec.raison} ; ${alt.raison || 'aucune source alternative publiée'}`;
      }
    }
    records.push(rec);
  }
  return records;
}

async function main() {
  await fsp.mkdir(OUT_CAD, { recursive: true });
  await fsp.mkdir(OUT_CON, { recursive: true });
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1] || 'all';
  const indexFile = path.join(OUT_CON, 'sources-outre-mer.json');
  // Les collectivités d'outre-mer ne figurent pas toutes dans /departements : on découvre les codes
  // directement dans les communes officielles (codeDepartement à 3 caractères = DROM-COM, règle INSEE).
  const commR = await getJson('https://geo.api.gouv.fr/communes?fields=code,nom,codeDepartement&format=json', 60000);
  const allComm = Array.isArray(commR.json) ? commR.json : [];
  const codes = [...new Set(allComm.map((c) => String(c.codeDepartement || '')).filter((c) => c.length === 3))].sort();
  const territoires = [];
  for (const code of codes) {
    try {
      const dr = await getJson(`https://geo.api.gouv.fr/departements/${code}?fields=code,nom&format=json`, 30000);
      territoires.push({ code, nom: dr.json?.nom || code });
    } catch { territoires.push({ code, nom: code }); }
  }
  let index = { date: TODAY, ecritLe: NOW, territoires: territoires.map((t) => ({ code: t.code, nom: t.nom })), cadastre: [], sites: null, monuments: [] };
  if (only !== 'all') {
    try {
      const old = JSON.parse(await fsp.readFile(indexFile, 'utf8'));
      index = { ...old, ...index, cadastre: old.cadastre || [], sites: old.sites || null, monuments: old.monuments || [] };
    } catch { /* premier passage */ }
  }
  const save = async () => fsp.writeFile(indexFile, JSON.stringify(index, null, 1));
  console.log(`Territoires INSEE à 3 caractères (${territoires.length}) : ${territoires.map((t) => `${t.code} ${t.nom}`).join(', ')} · mode ${only}`);
  const communesParDept = {};
  for (const dept of territoires) {
    try {
      const cr = await getJson(`https://geo.api.gouv.fr/departements/${dept.code}/communes?fields=code,nom,centre,codeDepartement&format=json`, 45000);
      communesParDept[dept.code] = Array.isArray(cr.json) ? cr.json : [];
    } catch { communesParDept[dept.code] = []; }
  }
  if (only === 'all' || only === 'cadastre') {
    index.cadastre = [];
    for (const dept of territoires) {
      console.log(`\n=== ${dept.code} ${dept.nom} ===`);
      const communes = communesParDept[dept.code] || [];
      try {
        console.log(`communes officielles : ${communes.length}`);
        if (communes.length) {
          const rec = await buildCadastre(dept, communes);
          index.cadastre.push(rec); await save();
          console.log(`cadastre : ${rec.source ? `${rec.source.nom} — ${rec.objetsLus} objet(s), ${rec.communesEcrites} commune(s), ${rec.communesAvecParcelles || 0} avec parcelles` : `sans source — ${rec.raison}`}`);
        }
      } catch (e) { index.cadastre.push({ dept: dept.code, nom: dept.nom, date: TODAY, source: null, raison: `communes indisponibles : ${String(e.message || e).slice(0, 120)}` }); await save(); console.log('ERREUR cadastre', e.message); }
    }
  }
  if (only === 'all' || only === 'sites') {
    const sites = await buildSites(territoires);
    index.sites = sites; await save();
    console.log(`\nsites : ${sites.records.filter((r) => r.source && r.objetsLus != null).length} pack(s) écrit(s) · ${sites.records.map((r) => `${r.dept}:${r.source && r.objetsLus != null ? r.objetsLus : (r.statut || 'bloqué')}`).join(' ')}`);
  }
  if (only === 'all' || only === 'monuments') {
    const monuments = await buildMonuments(territoires, communesParDept);
    index.monuments = monuments; await save();
    console.log(`monuments : ${monuments.map((r) => `${r.dept}:${r.source ? r.objetsLus : 'bloqué'}`).join(' ')}`);
  }
  await fsp.writeFile(path.join(OUT_CAD, 'index.json'), JSON.stringify({ date: TODAY, ecritLe: NOW, sources: index.cadastre.map((r) => ({ dept: r.dept, nom: r.nom, source: r.source, objetsLus: r.objetsLus ?? null, communesAvecParcelles: r.communesAvecParcelles ?? 0, raison: r.raison || null, urlsTestees: r.urlsTestees || [] })) }, null, 1));
  console.log('\nIndex écrit :', indexFile);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
