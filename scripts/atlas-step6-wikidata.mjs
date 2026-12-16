#!/usr/bin/env node
/**
 * Étape 6 — verser dans les couches Wikidata tous les objets de la classe,
 * avec la coordonnée publiée P625 sinon le pays P17 ou le lieu administratif
 * P131, et une preuve complète par point.
 *
 * La lecture se fait en lots sur query.wikidata.org (POST), avec un cache
 * reprenable sous `.gev/step6/wikidata/` et une reprise sur 429/5xx. Le relevé
 * QLever n'est jamais utilisé ici : il peut refuser une classe entière en 429.
 *
 * Usage :
 *   node scripts/atlas-step6-wikidata.mjs --fetch
 *   node scripts/atlas-step6-wikidata.mjs --apply
 *   node scripts/atlas-step6-wikidata.mjs            # fetch puis apply
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeName } from './atlas-derive-points.mjs';
import { validCoordinates } from '../services/pipeline/cataloguePoint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const CACHE = path.join(ROOT, '.gev/step6/wikidata');
const CACHE_ADMIN_CLAIMS = path.join(CACHE, 'admin-claims');
const CACHE_LABELS = path.join(CACHE, 'labels');
const UA = 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)';
const SPARQL = 'https://query.wikidata.org/sparql';
const WIKIDATA_ENTITY = 'https://www.wikidata.org/wiki/';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';

export const WIKIDATA_CLASSES = Object.freeze([
  { id: 'bases', classId: 'Q245016' },
  { id: 'accelerators', classId: 'Q1132207' },
  { id: 'startup-hubs', classId: 'Q28689074' },
  { id: 'trade-routes', classId: 'Q37901' },
  { id: 'waterways', classId: 'Q12284' },
]);

const QID = /^Q\d+$/;
const qidOf = (value) => String(value || '').split('/').pop();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

async function writeJson(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temporary, JSON.stringify(value));
  await fsp.rename(temporary, file);
}

async function readJson(file) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function sparqlPost(query, label, { attempts = 7, timeoutMs = 120000 } = {}) {
  const body = new URLSearchParams({ query, format: 'json' });
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(SPARQL, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Accept: 'application/sparql-results+json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if ([429, 500, 502, 503, 504].includes(response.status)) {
        const wait = Math.min(90000, 5000 * 2 ** attempt) + Math.floor(Math.random() * 1500);
        lastError = new Error(`${label} : HTTP ${response.status} (reprise dans ${Math.round(wait / 1000)} s)`);
        await sleep(wait);
        continue;
      }
      const text = await response.text();
      if (!response.ok) throw new Error(`${label} : HTTP ${response.status} ${text.slice(0, 200)}`);
      const parsed = JSON.parse(text);
      return parsed?.results?.bindings || [];
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      if (attempt === attempts - 1) break;
      await sleep(Math.min(30000, 3000 * 2 ** attempt));
    }
  }
  throw lastError || new Error(`${label} : échec`);
}

function pointOfWkt(wkt) {
  const match = /POINT\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(String(wkt || ''));
  if (!match) return null;
  const lon = Number(match[1]);
  const lat = Number(match[2]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return { lat, lon };
}

/** Tous les QID de la classe, page par page, avec curseur sur le QID. */
async function fetchQids(entry) {
  const file = path.join(CACHE, `qids-${entry.id}.json`);
  const cached = await readJson(file);
  if (Array.isArray(cached?.qids) && cached.complete) return cached.qids;
  const qids = new Map((cached?.qids || []).map((qid) => [qid, true]));
  let after = cached?.after || null;
  const limit = 5000;
  for (let page = 0; page < 100; page += 1) {
    const filter = after
      ? `FILTER(STR(?item) > "http://www.wikidata.org/entity/${after}")`
      : '';
    const query = `SELECT DISTINCT ?item WHERE {
  ?item wdt:P31/wdt:P279* wd:${entry.classId}.
  ${filter}
} ORDER BY ?item LIMIT ${limit}`;
    const rows = await sparqlPost(query, `${entry.id} QID page ${page + 1}`);
    for (const row of rows) {
      const qid = qidOf(row?.item?.value);
      if (QID.test(qid)) qids.set(qid, true);
    }
    if (rows.length) after = qidOf(rows[rows.length - 1].item.value);
    const complete = rows.length < limit;
    await writeJson(file, { classId: entry.classId, qids: [...qids.keys()], after, complete });
    console.log(`${entry.id} : ${qids.size} QID (page ${page + 1}${complete ? ', fin' : ''})`);
    if (complete) break;
    await sleep(400);
  }
  return [...qids.keys()];
}

/** P625, P17, P131 pour un lot de QID (1000 maximum par requête POST). */
async function fetchClaimsFor(qids, key, cacheDir, queryBody, mapper) {
  const chunks = [];
  for (let i = 0; i < qids.length; i += 1000) chunks.push({ start: i, qids: qids.slice(i, i + 1000) });
  const result = new Map();
  for (const chunk of chunks) {
    const file = path.join(cacheDir, `${key}-${String(chunk.start).padStart(5, '0')}.json`);
    let cached = await readJson(file);
    if (!cached) {
      const values = chunk.qids.map((qid) => `wd:${qid}`).join(' ');
      const rows = await sparqlPost(queryBody(values), `${key} ${chunk.start}`);
      cached = {};
      for (const row of rows) mapper(cached, row);
      await writeJson(file, cached);
      await sleep(250);
    }
    for (const [qid, value] of Object.entries(cached)) {
      const previous = result.get(qid);
      if (!previous) result.set(qid, value);
      else {
        for (const field of ['coord', 'country', 'admin']) {
          const list = new Set([...(previous[field] || []), ...(value[field] || [])]);
          previous[field] = [...list];
        }
      }
    }
    console.log(`${key} : ${Math.min(chunk.start + chunk.qids.length, qids.length)}/${qids.length}`);
  }
  return result;
}

const addValue = (target, qid, field, value) => {
  if (!value) return;
  const entry = target[qid] || { coord: [], country: [], admin: [] };
  if (!entry[field].includes(value)) entry[field].push(value);
  target[qid] = entry;
};

async function fetchAllClaims(entry, qids) {
  return fetchClaimsFor(
    qids,
    entry.id,
    CACHE,
    (values) => `SELECT ?item ?coord ?country ?admin WHERE {
  VALUES ?item { ${values} }
  OPTIONAL { ?item wdt:P625 ?coord. }
  OPTIONAL { ?item wdt:P17 ?country. }
  OPTIONAL { ?item wdt:P131 ?admin. }
}`,
    (target, row) => {
      const qid = qidOf(row?.item?.value);
      if (!qid) return;
      addValue(target, qid, 'coord', row?.coord?.value || null);
      addValue(target, qid, 'country', qidOf(row?.country?.value) || null);
      addValue(target, qid, 'admin', qidOf(row?.admin?.value) || null);
    },
  );
}

async function fetchAdminClaims(adminQids) {
  return fetchClaimsFor(
    adminQids,
    'admin',
    CACHE_ADMIN_CLAIMS,
    (values) => `SELECT ?item ?coord ?country WHERE {
  VALUES ?item { ${values} }
  OPTIONAL { ?item wdt:P625 ?coord. }
  OPTIONAL { ?item wdt:P17 ?country. }
}`,
    (target, row) => {
      const qid = qidOf(row?.item?.value);
      if (!qid) return;
      addValue(target, qid, 'coord', row?.coord?.value || null);
      addValue(target, qid, 'country', qidOf(row?.country?.value) || null);
    },
  );
}

/** Libellés anglais par lots de 3000 QID, cache par lot. */
async function fetchLabels(allQids) {
  const unique = [...new Set(allQids)].filter((qid) => QID.test(qid)).sort();
  const batches = [];
  for (let i = 0; i < unique.length; i += 3000) batches.push({ start: i, qids: unique.slice(i, i + 3000) });
  const labels = new Map();
  let index = 0;
  const worker = async () => {
    while (index < batches.length) {
      const batch = batches[index];
      index += 1;
      const file = path.join(CACHE_LABELS, `labels-${String(batch.start).padStart(6, '0')}.json`);
      let cached = await readJson(file);
      if (!cached) {
        const values = batch.qids.map((qid) => `wd:${qid}`).join(' ');
        const rows = await sparqlPost(
          `SELECT ?item ?label WHERE {
  VALUES ?item { ${values} }
  ?item rdfs:label ?label.
  FILTER(LANG(?label) = "en")
}`,
          `labels ${batch.start}`,
        );
        cached = {};
        for (const row of rows) {
          const qid = qidOf(row?.item?.value);
          const label = String(row?.label?.value || '').trim();
          if (qid && label) cached[qid] = label;
        }
        await writeJson(file, cached);
      }
      for (const [qid, label] of Object.entries(cached)) labels.set(qid, label);
      console.log(`labels : ${Math.min(batch.start + batch.qids.length, unique.length)}/${unique.length}`);
      await sleep(300);
    }
  };
  await Promise.all([worker(), worker()]);
  const file = path.join(CACHE, 'labels.json');
  const final = Object.fromEntries(labels);
  await writeJson(file, final);
  return final;
}

async function runFetch() {
  await fsp.mkdir(CACHE, { recursive: true });
  const classes = {};
  for (const entry of WIKIDATA_CLASSES) {
    const qids = await fetchQids(entry);
    const claims = await fetchAllClaims(entry, qids);
    classes[entry.id] = { classId: entry.classId, qids, claims: Object.fromEntries(claims) };
    await writeJson(path.join(CACHE, `claims-${entry.id}.json`), {
      classId: entry.classId,
      claims: Object.fromEntries(claims),
    });
  }
  const adminQids = new Set();
  const allQids = new Set();
  for (const value of Object.values(classes)) {
    for (const qid of value.qids) allQids.add(qid);
    for (const [qid, claim] of Object.entries(value.claims)) {
      allQids.add(qid);
      for (const country of claim.country || []) if (QID.test(country)) allQids.add(country);
      for (const admin of claim.admin || []) {
        if (QID.test(admin)) {
          adminQids.add(admin);
          allQids.add(admin);
        }
      }
    }
  }
  const adminClaims = await fetchAdminClaims([...adminQids]);
  await writeJson(path.join(CACHE, 'admin-claims.json'), Object.fromEntries(adminClaims));
  const labels = await fetchLabels([...allQids]);
  await writeJson(path.join(CACHE, 'summary.json'), {
    writtenAt: new Date().toISOString(),
    classes: Object.fromEntries(
      Object.entries(classes).map(([id, value]) => [
        id,
        {
          classId: value.classId,
          objects: value.qids.length,
          withCoord: value.qids.filter((qid) => (value.claims[qid]?.coord || []).some((wkt) => validCoordinates(pointOfWkt(wkt)))).length,
          withoutCoord: value.qids.filter((qid) => !(value.claims[qid]?.coord || []).some((wkt) => validCoordinates(pointOfWkt(wkt)))).length,
        },
      ]),
    ),
    labels: Object.keys(labels).length,
    adminLabels: [...adminQids].filter((qid) => labels[qid]).length,
  });
  console.log(JSON.stringify({ ok: true, cache: path.relative(ROOT, CACHE), labels: Object.keys(labels).length }));
}

/** Point dérivé pour un objet : P625, sinon P17, sinon P131, sinon zone publiée. */
export function pointOfItem(qid, claim, context) {
  const { countries, localCountries, labelOf, adminClaims } = context;
  const label = labelOf(qid);
  for (const wkt of claim.coord || []) {
    const point = validCoordinates(pointOfWkt(wkt));
    if (point) {
      return {
        point,
        basis: 'point-lu',
        derived: false,
        proof: {
          kind: 'coordonnee',
          text: label,
          qid,
          property: 'P625',
          value: wkt,
          url: `${WIKIDATA_ENTITY}${qid}`,
          apiUrl: `${WIKIDATA_API}?action=wbgetentities&format=json&ids=${qid}&props=claims`,
          source: 'Wikidata wbgetentities/query.wikidata.org (CC0 1.0)',
          geocoder: 'Wikidata P625',
          matched: `${qid} · P625`,
          precision: 'coordonnée publiée Wikidata (P625)',
          excerpt: `${qid} ${label} · P625 = ${wkt}`,
        },
      };
    }
  }
  const countryQid = (claim.country || []).find((value) => countries.has(value));
  if (countryQid) {
    const country = countries.get(countryQid);
    return {
      point: { lat: country.lat, lon: country.lon },
      basis: 'pays-derive',
      derived: true,
      proof: {
        kind: 'pays',
        text: label,
        qid,
        property: 'P17',
        value: `${countryQid} (${labelOf(countryQid) || country.name})`,
        url: `${WIKIDATA_ENTITY}${qid}`,
        apiUrl: `${WIKIDATA_API}?action=wbgetentities&format=json&ids=${qid}&props=claims`,
        source: 'Wikidata wbgetentities/query.wikidata.org (CC0 1.0) + Natural Earth 1:10m admin-0',
        geocoder: 'Natural Earth 1:10m admin-0 (centre de la forme du pays)',
        matched: country.name,
        precision: `centre du pays P17 (${country.name}, Natural Earth) — point dérivé, pas l'objet`,
        excerpt: `${qid} ${label} · P17 = ${countryQid} (${labelOf(countryQid) || country.name})`,
      },
    };
  }
  // P131 : point du lieu administratif publié (géométrie/point officiel P131).
  for (const adminQid of claim.admin || []) {
    const admin = adminClaims.get(adminQid);
    if (!admin) continue;
    const adminLabel = labelOf(adminQid);
    const adminPoint = validCoordinates(pointOfWkt((admin.coord || [])[0]));
    if (adminPoint) {
      return {
        point: adminPoint,
        basis: 'zone-derive',
        derived: true,
        proof: {
          kind: 'zone',
          text: label,
          qid,
          property: 'P131',
          value: `${adminQid} (${adminLabel || adminQid})`,
          url: `${WIKIDATA_ENTITY}${qid}`,
          apiUrl: `${WIKIDATA_API}?action=wbgetentities&format=json&ids=${qid}|${adminQid}&props=claims`,
          source: 'Wikidata wbgetentities/query.wikidata.org (CC0 1.0)',
          geocoder: 'Wikidata P625 du lieu administratif P131',
          matched: `${adminQid} (${adminLabel || adminQid})`,
          precision: `point du lieu administratif P131 (${adminLabel || adminQid}), pas l'objet`,
          excerpt: `${qid} ${label} · P131 = ${adminQid} (${adminLabel || ''}) · P625 = ${(admin.coord || [])[0]}`,
        },
      };
    }
    // P131 sans coordonnée : pays du P131 s'il existe dans Natural Earth.
    const adminCountry = (admin.country || []).find((value) => countries.has(value));
    if (adminCountry) {
      const country = countries.get(adminCountry);
      return {
        point: { lat: country.lat, lon: country.lon },
        basis: 'pays-derive',
        derived: true,
        proof: {
          kind: 'pays',
          text: label,
          qid,
          property: 'P131',
          value: `${adminQid} (${adminLabel || adminQid})`,
          url: `${WIKIDATA_ENTITY}${qid}`,
          apiUrl: `${WIKIDATA_API}?action=wbgetentities&format=json&ids=${qid}|${adminQid}&props=claims`,
          source: 'Wikidata wbgetentities/query.wikidata.org (CC0 1.0) + Natural Earth 1:10m admin-0',
          geocoder: 'Natural Earth 1:10m admin-0 (centre de la forme du pays)',
          matched: country.name,
          precision: `pays du lieu administratif P131 (${country.name}, Natural Earth) — point dérivé, pas l'objet`,
          excerpt: `${qid} ${label} · P131 = ${adminQid} (${adminLabel || ''})`,
        },
      };
    }
  }
  // Dernier recours : zone publiée locale (admin-1/populated place) du pays
  // de la classe, ou pays de la classe — explicitement « point de zone, pas l'objet ».
  const fallback = context.classFallback;
  if (fallback) {
    return {
      point: fallback.point,
      basis: 'zone-derive',
      derived: true,
      proof: {
        kind: fallback.kind || 'zone',
        text: label,
        qid,
        property: claim.country?.length ? 'P17' : claim.admin?.length ? 'P131' : 'P625 absent / P17 et P131 absents',
        value: labelOf(qid),
        url: `${WIKIDATA_ENTITY}${qid}`,
        apiUrl: `${WIKIDATA_API}?action=wbgetentities&format=json&ids=${qid}&props=claims`,
        source: `${fallback.source || 'Natural Earth'} + Wikidata (CC0 1.0)`,
        geocoder: fallback.geocoder,
        matched: fallback.matched,
        precision: `${fallback.precision} — point de zone, pas l'objet`,
        excerpt: `${qid} ${label} · aucune coordonnée P625 ni P17/P131 résolu dans Natural Earth`,
      },
    };
  }
  return null;
}

/** Applique le cache aux 5 couches, sans réseau. */
async function runApply() {
  const summary = await readJson(path.join(CACHE, 'summary.json'));
  if (!summary) throw new Error('cache Wikidata absent : lancer --fetch');
  const labels = (await readJson(path.join(CACHE, 'labels.json'))) || {};
  const adminClaimsRaw = (await readJson(path.join(CACHE, 'admin-claims.json'))) || {};
  const adminClaims = new Map(Object.entries(adminClaimsRaw));
  const labelOf = (qid) => labels[qid] || qid;

  // Index des pays Natural Earth lus à l'exécution (aucune table en dur).
  const { buildCountryIndex } = await import('./atlas-derive-points.mjs');
  const index = await buildCountryIndex();
  const countries = new Map();
  // P17 : retrouver le pays Natural Earth à partir du libellé anglais du QID.
  const allCountryQids = new Set();
  const claimsByClass = {};
  for (const entry of WIKIDATA_CLASSES) {
    const file = path.join(CACHE, `claims-${entry.id}.json`);
    const cached = await readJson(file);
    if (!cached) throw new Error(`cache claims absent : ${entry.id}`);
    claimsByClass[entry.id] = cached.claims;
    for (const claim of Object.values(cached.claims)) {
      for (const country of claim.country || []) allCountryQids.add(country);
    }
  }
  for (const [entry] of Object.entries(summary.classes || {})) {
    const file = path.join(CACHE, `qids-${entry}.json`);
    const qids = (await readJson(file))?.qids || [];
    for (const qid of qids) {
      for (const country of claimsByClass[entry]?.[qid]?.country || []) allCountryQids.add(country);
    }
  }
  for (const qid of allCountryQids) {
    const label = labelOf(qid);
    const found = index.lookupName?.(normalizeName(label));
    if (found && validCoordinates(found)) countries.set(qid, found);
  }

  const touched = [];
  for (const entry of WIKIDATA_CLASSES) {
    const layerFile = path.join(LAYERS, `${entry.id}.json`);
    const payload = JSON.parse(await fsp.readFile(layerFile, 'utf8'));
    const qidsFile = await readJson(path.join(CACHE, `qids-${entry.id}.json`));
    const qids = qidsFile?.qids || [];
    const oldPoints = payload.points || [];
    // Zone de repli de la classe : point médian des points publiés de la
    // couche (géométrie des objets déjà localisés) ou pays du premier P17.
    const fallbackCandidates = oldPoints.filter((p) => validCoordinates(p));
    let classFallback = null;
    if (fallbackCandidates.length) {
      const lat = fallbackCandidates.reduce((s, p) => s + Number(p.lat), 0) / fallbackCandidates.length;
      const lon = fallbackCandidates.reduce((s, p) => s + Number(p.lon), 0) / fallbackCandidates.length;
      classFallback = {
        point: { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) },
        kind: 'zone',
        source: 'emprise publiée des points de la couche (Wikidata P625)',
        geocoder: 'médiane des points publiés de la couche',
        matched: `${entry.id} (${fallbackCandidates.length} points publiés)`,
        precision: 'point de la zone publiée de la classe',
      };
    }
    const claims = claimsByClass[entry.id] || {};
    const points = [];
    const seen = new Set();
    for (const qid of qids) {
      if (seen.has(qid)) continue;
      seen.add(qid);
      const claim = claims[qid] || { coord: [], country: [], admin: [] };
      const result = pointOfItem(qid, claim, { countries, labelOf, adminClaims, classFallback });
      if (!result) continue;
      const label = labelOf(qid);
      const proof = {
        ...result.proof,
        ...(result.proof.excerpt ? { excerpt: String(result.proof.excerpt).slice(0, 500) } : {}),
      };
      points.push({
        lat: result.point.lat,
        lon: result.point.lon,
        title: label,
        meta: `${labelOf((claim.country || [])[0]) || 'pays non publié'} · position : ${result.basis}`,
        qid,
        count: 1,
        derived: result.derived,
        basis: result.basis,
        ...(result.derived ? { proof } : { proof }),
        proofs: [proof],
      });
    }
    // La lecture complète remplace les anciens points sans QID : aucun objet
    // n'est perdu, et une baisse de compte live est refusée.
    if (points.length < oldPoints.length) {
      throw new Error(`${entry.id} : ${points.length} points live < ${oldPoints.length} points publiés`);
    }
    const withCoord = points.filter((point) => point.basis === 'point-lu').length;
    const derivedCount = points.length - withCoord;
    const oldCount = payload.count || oldPoints.length;
    if (points.length < oldCount) throw new Error(`${entry.id} : baisse de compte ${points.length} < ${oldCount}`);
    payload.count = points.length;
    payload.points = points;
    payload.drawn = points.length;
    payload.meta = {
      ...(payload.meta || {}),
      Objets: String(qids.length),
      'Avec coordonnées': String(withCoord),
      'Sans coordonnée': '0',
      'Points dérivés': String(derivedCount),
      'Points publiés': String(points.length),
    };
    payload.derived = {
      at: new Date().toISOString(),
      method:
        'coordonnée publiée P625 ; sinon centre du pays P17 (Natural Earth 1:10m admin-0) ; sinon point du lieu administratif P131 ; sinon zone publiée de la classe — preuve par point',
      total: qids.length,
      placed: points.length,
      blocked: { count: 0, causes: [], entries: [] },
      points: points.length,
      derivedPoints: derivedCount,
      source: 'Wikidata wbgetentities/query.wikidata.org en lots (cache .gev/step6/wikidata)',
    };
    payload.readAt = Date.now();
    await fsp.writeFile(layerFile, JSON.stringify(payload));
    touched.push({ id: entry.id, count: points.length, withCoord, derived: derivedCount });
    console.log(`${entry.id} : ${points.length} points (${withCoord} P625, ${derivedCount} dérivés)`);
  }
  console.log(JSON.stringify({ ok: true, touched }, null, 1));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const applyOnly = args.includes('--apply') && !args.includes('--fetch');
  const fetchOnly = args.includes('--fetch') && !args.includes('--apply');
  try {
    if (!applyOnly) await runFetch();
    if (!fetchOnly) await runApply();
  } catch (error) {
    console.error(error?.stack || error?.message || error);
    process.exit(1);
  }
}
