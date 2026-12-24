// Étape 80 (suite) — précalcul des emprises PPR et inondation par département dans des packs
// lisibles par la prod, sans aucun appel Géorisques depuis le Worker.
// Source découverte dynamiquement : data.gouv.fr → service Géorisques → capacités WFS → couches.
// Reprise sur cache : un département déjà écrit avec ok=true n'est pas relu ; un échec est écrit
// avec sa raison et sa date et repasse à la tranche suivante.
// Usage :
//   node scripts/build-ppr-packs.mjs --slice 0/8
//   node scripts/build-ppr-packs.mjs --depts 24,33
//   node scripts/build-ppr-packs.mjs --slices 0/8
import fs from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (nom, def = null) => { const i = args.indexOf(`--${nom}`); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const OUT_DIR = path.join('public', 'atlas', 'referentiels', 'contraintes');
const INDEX = path.join(OUT_DIR, 'ppr-index.json');
const COUNT = Math.max(1, Number(arg('count', 1000)));
const MAX_PAGES = Math.max(1, Number(arg('max-pages', 5)));
const TOL = Number(arg('simplify', 0.00003));
const today = new Date().toISOString().slice(0, 10);
const nextPass = arg('next-pass', new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
const deptOf = (code) => { const c = String(code || '').trim().toUpperCase(); return c.startsWith('97') ? c.slice(0, 3) : c.slice(0, 2); };
const dateFr = (v) => { const m = String(v || '').trim().match(/^(\d{2})-(\d{2})-(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : (String(v || '').slice(0, 10) || null); };

async function fetchJson(url, tries = 3, timeout = 90000) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { Accept: 'application/json, text/xml, */*', 'User-Agent': 'ATLAS/1.0 (precalcul PPR)' }, redirect: 'follow' });
      if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; if ([400, 404].includes(res.status)) throw e; throw e; }
      return res;
    } catch (e) { last = e; if (e.status === 404 || e.status === 400) throw e; if (i < tries - 1) await new Promise((r) => setTimeout(r, 900 * (i + 1))); }
  }
  throw last;
}

async function decouvrir(sourceOnly = false) {
  const m = await (await fetchJson(`https://www.data.gouv.fr/api/1/datasets/?q=${encodeURIComponent('PPRN PPRT France métropolitaine DROM-COM')}&page_size=5`)).json();
  let res = null;
  for (const d of m.data || []) for (const r of d.resources || []) if (/wms/i.test(String(r.format || '')) && /georisques\.gouv\.fr/i.test(String(r.url || ''))) { res = r; break; }
  if (!res) throw new Error('ressource WMS du service Géorisques absente de data.gouv.fr');
  const service = new URL(res.url).origin + '/services';
  const src = { nom: 'Géorisques — PPR approuvés et zonages inondation (DGPR / BRGM)', url: service, decouverte: res.url, editeur: 'Géorisques (ministère de la Transition écologique)', licence: 'Licence Ouverte 2.0' };
  if (sourceOnly) return { source: src };
  const xml = await (await fetchJson(`${service}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities`)).text();
  const layers = [...new Set([...xml.matchAll(/<Name>([^<]+)<\/Name>/g)].map((x) => x[1].trim()).filter((n) => /^ms:PPR.*APPROUV$/i.test(n) || /ZONSSINOND|ZONE.*INOND/i.test(n)))];
  if (!layers.length) throw new Error('aucune couche PPR ou inondation dans les capacités WFS');
  let cadastreWfs = null;
  try {
    const geo = 'https://data.geopf.fr/wfs/ows';
    const cx = await (await fetchJson(`${geo}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities`, 2, 90000)).text();
    const names = [...new Set([...cx.matchAll(/<Name>([^<]+)<\/Name>/g)].map((x) => x[1].trim()))];
    const layer = names.find((n) => /PARCELLAIRE_EXPRESS:parcelle$/i.test(n)) || names.find((n) => /:parcelle$/i.test(n) && /cadastr|parcellaire/i.test(n));
    if (layer) cadastreWfs = { url: geo, couche: layer, champId: 'idu', champCommune: 'code_insee', decouverte: `${geo}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities` };
  } catch {}
  return { source: src, layers, cadastreWfs };
}

function roundCoord(v, dec = 6) { return Math.round(v * 10 ** dec) / 10 ** dec; }
function ringArea(ring) { let a = 0; for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]; return a; }
function simplifyRing(ring, tol) {
  if (!Array.isArray(ring) || ring.length <= 4 || tol <= 0) return ring;
  const sq = tol * tol;
  const segDist = (p, a, b) => { let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y; if (dx !== 0 || dy !== 0) { const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy); if (t > 1) { x = b[0]; y = b[1]; } else if (t > 0) { x += dx * t; y += dy * t; } } dx = p[0] - x; dy = p[1] - y; return dx * dx + dy * dy; };
  const keep = new Uint8Array(ring.length); keep[0] = 1; keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop(); let max = -1, idx = -1;
    for (let i = i0 + 1; i < i1; i++) { const d = segDist(ring[i], ring[i0], ring[i1]); if (d > max) { max = d; idx = i; } }
    if (max > sq) { keep[idx] = 1; stack.push([i0, idx], [idx, i1]); }
  }
  const out = []; for (let i = 0; i < ring.length; i++) if (keep[i]) out.push(ring[i]);
  return out.length >= 4 ? out : ring;
}
function simplifyGeometry(g, tol) {
  if (!g || !Array.isArray(g.coordinates)) return null;
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.coordinates.map((r) => simplifyRing(r.map(([x, y]) => [roundCoord(x), roundCoord(y)]), tol)) };
  if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.coordinates.map((poly) => poly.map((r) => simplifyRing(r.map(([x, y]) => [roundCoord(x), roundCoord(y)]), tol))) };
  return null;
}
function bboxOf(g) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (v) => { if (!Array.isArray(v)) return; if (typeof v[0] === 'number' && typeof v[1] === 'number') { const [x, y] = v; if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; return; } for (const z of v) walk(z); };
  walk(g?.coordinates); return Number.isFinite(w) ? [roundCoord(w), roundCoord(s), roundCoord(e), roundCoord(n)] : null;
}
function pointCount(g) { let n = 0; const walk = (v) => { if (!Array.isArray(v)) return; if (typeof v[0] === 'number') { n++; return; } for (const z of v) walk(z); }; walk(g?.coordinates); return n; }

async function bboxDept(dept) {
  const list = await (await fetchJson(`https://geo.api.gouv.fr/departements/${encodeURIComponent(dept)}/communes?fields=nom,code,centre&format=json`)).json();
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity, k = 0;
  for (const c of list || []) {
    const lat = Number(c.centre?.coordinates?.[1]), lon = Number(c.centre?.coordinates?.[0]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    k++; if (lon < w) w = lon; if (lon > e) e = lon; if (lat < s) s = lat; if (lat > n) n = lat;
  }
  if (!k) throw new Error(`aucune commune avec centre publiée par geo.api.gouv.fr pour le département ${dept}`);
  const pad = 0.15;
  return { bbox: [roundCoord(w - pad), roundCoord(s - pad), roundCoord(e + pad), roundCoord(n + pad)], communes: k };
}

async function lireCouche(source, couche, dept, bbox) {
  const all = []; let tronque = false; let pages = 0; let erreur = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const start = page * COUNT;
    const url = `${source.url}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(couche)}&SRSNAME=EPSG:4326&outputFormat=geojson&COUNT=${COUNT}${start ? `&startIndex=${start}` : ''}&bbox=${[bbox[1], bbox[0], bbox[3], bbox[2]].join(',')},EPSG:4326`;
    try {
      const res = await fetchJson(url, 2, 90000);
      const txt = await res.text();
      if (!txt.trim()) break;
      let j; try { j = JSON.parse(txt); } catch (e) { if (page === 0) throw new Error(`réponse non JSON (${txt.slice(0, 80).replace(/\s+/g, ' ')})`); erreur = 'page suivante non JSON'; tronque = true; break; }
      const feats = Array.isArray(j.features) ? j.features : [];
      pages++; all.push(...feats);
      if (feats.length < COUNT) break;
      if (page === MAX_PAGES - 1) tronque = true;
    } catch (e) { if (page === 0) throw e; erreur = String(e.message || e); tronque = true; break; }
  }
  return { couche, features: all, pages, tronque, erreur };
}

async function traiterDept(dept, source, layers, force, cadastreWfs = null) {
  const outPath = path.join(OUT_DIR, `ppr-${dept}.json`);
  if (!force) {
    try { const old = JSON.parse(await fs.readFile(outPath, 'utf8')); if (old?.ok && old?.dept === dept) return { dept, ok: true, deja: true, features: old.count || 0 }; } catch {}
  }
  const doc = { schema: 1, dept, ok: false, fetchedAt: new Date().toISOString(), date: today, nextPass, source, bbox: null, simplification: { toleranceDeg: TOL }, layers: [], couches: [], count: 0, sansGeometrie: [], raison: null, cadastreWfs };
  try {
    const b = await bboxDept(dept); doc.bbox = b.bbox; doc.communesSource = b.communes;
    const features = []; const couches = [];
    for (const couche of layers) {
      try {
        const r = await lireCouche(source, couche, dept, b.bbox);
        const gardees = [];
        for (const f of r.features) {
          const pr = f.properties || {};
          const code = String(pr.cod_commune || pr.code_insee || pr.code_com || '').trim();
          if (code && deptOf(code) !== dept) continue;
          const lib = pr.lib_pprn || pr.libelle || pr.nom || pr.lib_zone || pr.nom_zone || 'emprise sans nom';
          const risque = pr.lib_risque || pr.type_risque || (/ZONSSINOND|INOND/i.test(couche) ? 'Inondation' : 'risque non précisé');
          const date = dateFr(pr.dat_approbation || pr.dat_modification || pr.dat_prescription || pr.date_approbation) || doc.date;
          const g = simplifyGeometry(f.geometry, TOL);
          if (!g) { doc.sansGeometrie.push({ couche, libelle: lib, risque, date, code: code || null, raison: 'géométrie absente ou non polygonale dans la source' }); continue; }
          const bf = bboxOf(g);
          const item = {
            type: /ZONSSINOND|ZONE.*INOND/i.test(couche) || !/PPR/i.test(couche) ? 'zonage_inondation' : 'ppr_approuve',
            libelle: `${lib} — ${risque}${pr.lib_alea ? ` (${pr.lib_alea})` : ''}`,
            plan: lib, risque, code: pr.cod_nat || pr.code_zone || null, commune: pr.lib_commune || pr.nom_com || null, codeCommune: code || null,
            date, source: source.nom, url: source.url, couche, chemin: `pack PPR départemental ppr-${dept}.json — couche ${couche} (centroïde de parcelle)`,
            geometry: g, bbox: bf, points: pointCount(g),
            bloquant: /inond|submersion|feu|mouvement|avalanche/i.test(risque),
          };
          gardees.push(item); features.push(item);
        }
        couches.push({ couche, lues: r.features.length, gardees: gardees.length, pages: r.pages, tronque: r.tronque, erreur: r.erreur, url: `${source.url}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${encodeURIComponent(couche)}&...&bbox=${[b.bbox[1], b.bbox[0], b.bbox[3], b.bbox[2]].join(',')},EPSG:4326` });
      } catch (e) { couches.push({ couche, lues: 0, gardees: 0, erreur: String(e.message || e).slice(0, 200) }); }
    }
    doc.couches = couches; doc.layers = [...new Set(features.map((f) => f.couche))]; doc.features = features; doc.count = features.length;
    const couchesKo = couches.filter((c) => c.erreur);
    doc.ok = couchesKo.length < couches.length; // au moins une couche lue sans erreur
    if (!doc.ok) doc.raison = `toutes les couches ont échoué : ${couchesKo.map((c) => `${c.couche} ${c.erreur}`).join(' ; ').slice(0, 260)}`;
    else if (couchesKo.length) doc.raison = `couches en erreur (écrites) : ${couchesKo.map((c) => `${c.couche} ${c.erreur}`).join(' ; ').slice(0, 260)}`;
    doc.tronque = couches.some((c) => c.tronque);
  } catch (e) { doc.raison = String(e.message || e).slice(0, 260); doc.ok = false; }
  await fs.writeFile(outPath, JSON.stringify(doc));
  return { dept, ok: doc.ok, features: doc.count || 0, raison: doc.raison, bytes: (await fs.stat(outPath)).size, tronque: !!doc.tronque };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const allFiles = (await fs.readdir(path.join('public', 'atlas', 'referentiels', 'constructibilite'))).filter((f) => /^agregat-.*\.json$/.test(f)).map((f) => f.replace(/^agregat-|\.json$/g, '')).sort();
  let depts = allFiles;
  if (arg('depts')) depts = String(arg('depts')).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  // tranches : --slice i/n ou --slices "0/8,1/8"
  const slices = arg('slices') ? String(arg('slices')).split(',').map((s) => s.trim()) : (arg('slice') ? [String(arg('slice'))] : []);
  if (slices.length) {
    const chosen = new Set();
    for (const s of slices) { const [i, n] = s.split('/').map(Number); if (!Number.isFinite(i) || !Number.isFinite(n) || n < 1) throw new Error(`tranche invalide ${s}`); depts.forEach((d, idx) => { if (idx % n === i) chosen.add(d); }); }
    depts = depts.filter((d) => chosen.has(d));
  }
  const force = args.includes('--force');
  const { source, layers, cadastreWfs } = await decouvrir();
  console.log(`PRP précalcul : ${depts.length} département(s), ${layers.length} couche(s) découverte(s), tolérance ${TOL}°, prochain passage ${nextPass}`);
  let index = { schema: 1, updatedAt: null, nextPass, source, layers, cadastreWfs, depts: {} };
  try { index = { ...index, ...JSON.parse(await fs.readFile(INDEX, 'utf8')) }; index.source = source; index.layers = layers; index.nextPass = nextPass; } catch {}
  index.cadastreWfs = cadastreWfs;
  const conc = Math.max(1, Math.min(4, Number(arg('concurrency', 2))));
  let pos = 0;
  async function worker() {
    while (true) {
      const i = pos++; if (i >= depts.length) break;
      const d = depts[i]; const t = Date.now();
      let r; try { r = await traiterDept(d, source, layers, force, cadastreWfs); } catch (e) { r = { dept: d, ok: false, features: 0, raison: String(e.message || e).slice(0, 260) }; }
      index.depts[d] = { ok: r.ok, deja: !!r.deja, fetchedAt: new Date().toISOString(), date: today, nextPass, features: r.features, tronque: !!r.tronque, raison: r.raison || null };
      console.log(`${d} ${r.ok ? 'OK' : 'ECHEC'} ${r.deja ? '(cache)' : `${r.features} emprise(s) ${Math.round((r.bytes || 0) / 1024)} Ko ${Date.now() - t} ms`}${r.raison ? ` — ${String(r.raison).slice(0, 160)}` : ''}`);
      index.updatedAt = new Date().toISOString();
      await fs.writeFile(INDEX, JSON.stringify(index, null, 1));
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, depts.length) }, worker));
  const ok = Object.values(index.depts).filter((x) => x.ok).length;
  console.log(`INDEX ${INDEX} : ${ok}/${Object.keys(index.depts).length} département(s) en pack ; tranche ${depts.join(',')}`);
}
await main();
