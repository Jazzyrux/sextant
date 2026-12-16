#!/usr/bin/env node
/**
 * nbval profond des quatre couches PLU : 100 entités tirées au hasard dans
 * toute la plage lue de chaque couche, à partir des feuilles (plages de champ
 * de partition) et de leurs comptes enregistrés par plu-read-complete.mjs.
 * Chaque tirage est lu par le WFS avec sa géométrie complète ; le résultat est
 * ajouté à public/atlas/plu-read-state.json.
 */
import {readFileSync, writeFileSync, renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATE_FILE = path.join(ROOT, 'public/atlas/plu-read-state.json');
const GPU = 'https://data.geopf.fr/wfs/ows';
const args = process.argv.slice(2);
const WORKERS = Math.max(1, Math.min(10, Number(args[args.indexOf('--workers') + 1]) || 6));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function wfsUrl(params) {
  return GPU + '?' + new URLSearchParams({SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', OUTPUTFORMAT: 'application/json', SRSNAME: 'EPSG:4326', ...params});
}
async function fetchJson(url, tries = 3, timeout = 60000) {
  let last = null;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(timeout)});
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        if ([400, 401, 403, 404].includes(res.status)) throw err;
        last = err;
      } else {
        const data = await res.json();
        if (!data || !Array.isArray(data.features)) throw new Error('réponse sans features');
        return data;
      }
    } catch (e) {
      if (e?.status && [400, 401, 403, 404].includes(e.status)) throw e;
      last = e;
    }
    if (i < tries) await pause(1000 * i);
  }
  throw last || new Error('échec WFS');
}
function validerPoint(p) {
  return Number.isFinite(Number(p?.[0])) && Number.isFinite(Number(p?.[1])) && Math.abs(Number(p[0])) <= 180 && Math.abs(Number(p[1])) <= 90;
}
function validerGeometrie(g) {
  if (!g || typeof g !== 'object') return {ok: false, famille: null, sommets: 0};
  const t = String(g.type || '');
  let famille = null;
  if (t === 'Point') famille = 'point';
  else if (t === 'MultiPoint') famille = 'point';
  else if (t === 'LineString' || t === 'MultiLineString') famille = 'ligne';
  else if (t === 'Polygon' || t === 'MultiPolygon') famille = 'polygone';
  const c = g.coordinates;
  let sommets = 0;
  const check = (arr, min) => {
    if (!Array.isArray(arr) || arr.length < min) return false;
    for (const p of arr) {
      if (!Array.isArray(p) || p.length < 2 || !validerPoint(p)) return false;
      sommets++;
    }
    return true;
  };
  let ok = false;
  if (t === 'Point') ok = validerPoint(c);
  else if (t === 'MultiPoint') ok = Array.isArray(c) && c.length > 0 && c.every(validerPoint);
  else if (t === 'LineString') { ok = check(c, 2); sommets = Array.isArray(c) ? c.length : 0; }
  else if (t === 'MultiLineString') {
    ok = Array.isArray(c) && c.length > 0;
    if (ok) for (const line of c) if (!check(line, 2)) { ok = false; break; }
  } else if (t === 'Polygon') {
    ok = Array.isArray(c) && c.length > 0;
    if (ok) for (const ring of c) if (!check(ring, 4)) { ok = false; break; }
  } else if (t === 'MultiPolygon') {
    ok = Array.isArray(c) && c.length > 0;
    if (ok) for (const poly of c) {
      if (!Array.isArray(poly) || !poly.length) { ok = false; break; }
      for (const ring of poly) if (!check(ring, 4)) { ok = false; break; }
      if (!ok) break;
    }
  }
  if (t === 'Point') sommets = 1;
  if (t === 'MultiPoint') sommets = Array.isArray(c) ? c.length : 0;
  return {ok, famille, sommets};
}

function tirage(offsets, leaves) {
  // Retourne la feuille et l'index local pour un offset global dans le corpus.
  // Les feuilles sont ordonnées par champ de partition, l'ordre de lecture.
  const sorted = [...leaves].sort((a, b) => a[0] - b[0]);
  let cum = 0;
  for (const [a, b, n] of sorted) {
    if (offsets < cum + n) return {a, b, local: offsets - cum};
    cum += n;
  }
  return null;
}

export async function runNbval({tirages = 100, onProgress} = {}) {
  const state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  for (const L of state.layers) {
    if (L.file?.length) throw new Error(`lecture incomplète pour ${L.id} : ${L.file.length} plage(s) restante(s)`);
    if (!L.feuilles?.length) throw new Error(`aucune feuille lue pour ${L.id}`);
  }
  const jobs = [];
  for (const L of state.layers) {
    const total = L.lu;
    if (!total) continue;
    for (let i = 0; i < tirages; i++) {
      const offset = crypto.randomInt(0, total);
      const cible = tirage(offset, L.feuilles);
      if (cible) jobs.push({L, offset, ...cible});
    }
  }
  const resultats = new Map(state.layers.map((L) => [L.id, {tirages: 0, valides: 0, echecs: [], offsets: [], minOffset: null, maxOffset: null}]));
  let curseur = 0;
  let faits = 0;
  const worker = async () => {
    while (curseur < jobs.length) {
      const j = jobs[curseur++];
      const r = resultats.get(j.L.id);
      r.tirages += 1;
      r.minOffset = r.minOffset == null ? j.offset : Math.min(r.minOffset, j.offset);
      r.maxOffset = r.maxOffset == null ? j.offset : Math.max(r.maxOffset, j.offset);
      if (r.offsets.length < 8) r.offsets.push(j.offset);
      try {
        const cql = `${j.L.partition.champ} >= ${j.a} AND ${j.L.partition.champ} <= ${j.b}`;
        const data = await fetchJson(wfsUrl({
          TYPENAMES: j.L.layer,
          COUNT: '1',
          STARTINDEX: String(j.local),
          CQL_FILTER: cql,
        }));
        const f = data.features[0];
        if (!f) throw new Error('aucune entité au tirage');
        const g = validerGeometrie(f.geometry);
        const familleOk = !j.L.familleGeometrie || !g.famille || g.famille === j.L.familleGeometrie;
        const propsOk = f.properties && typeof f.properties === 'object' && Object.keys(f.properties).length > 0;
        if (!g.ok || !familleOk || !propsOk) {
          r.echecs.push({offset: j.offset, plage: [j.a, j.b], local: j.local, raison: !g.ok ? 'géométrie invalide' : !familleOk ? `famille ${g.famille} != ${j.L.familleGeometrie}` : 'propriétés vides'});
        } else {
          r.valides += 1;
        }
      } catch (error) {
        r.echecs.push({offset: j.offset, plage: [j.a, j.b], local: j.local, raison: error.message});
      }
      faits += 1;
      if (onProgress && faits % 25 === 0) onProgress(faits, jobs.length);
    }
  };
  await Promise.all(Array.from({length: WORKERS}, worker));
  for (const L of state.layers) {
    const r = resultats.get(L.id);
    L.nbval = {
      tirages: r.tirages,
      valides: r.valides,
      echecs: r.tirages - r.valides,
      minOffset: r.minOffset,
      maxOffset: r.maxOffset,
      exemplesOffsets: r.offsets,
      detailsEchecs: r.echecs.slice(0, 10),
      date: new Date().toISOString(),
      methode: '100 tirages aléatoires uniformes sur toute la plage lue, lus par le WFS avec géométrie complète (STARTINDEX local dans la feuille de partition)',
    };
    state.nbval = state.nbval || {};
    state.nbval[L.id] = L.nbval;
  }
  state.nbvalDate = new Date().toISOString();
  state.revision = Number(state.revision || 0) + 1;
  state.updatedAt = new Date().toISOString();
  const tmp = STATE_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, STATE_FILE);
  return state;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const n = Number(args[args.indexOf('--tirages') + 1]) || 100;
  const state = await runNbval({tirages: n, onProgress: (f, t) => console.log(`nbval ${f}/${t}`)});
  for (const L of state.layers) {
    console.log(`${L.id} · ${L.nbval.valides}/${L.nbval.tirages} · offsets ${L.nbval.minOffset}–${L.nbval.maxOffset}${L.nbval.echecs ? ` · ${L.nbval.echecs} échec(s)` : ''}`);
  }
}
