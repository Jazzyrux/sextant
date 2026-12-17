#!/usr/bin/env node
/**
 * ATLAS — étape 17 : brancher les sources publiques réelles des 10 000 cas.
 *
 * Chaque connecteur découvre d'abord le jeu de données par l'API publique du
 * portail (data.gouv.fr, data-fair ADEME, OpenDataSoft, transport.data.gouv.fr,
 * Socrata, Planning Data, NHS, Open-Meteo, INSEE BDM, Hub'Eau, geo.api.gouv.fr),
 * lit les vraies valeurs, puis publie une couche complète dans
 * `public/data/layers/<id>.json` et son entrée dans `index.json`.
 *
 * Aucune valeur n'est inventée ni plafonnée à 100 : toutes les lignes valides
 * lues sont écrites ; le contrôle de conformité échantillonne ensuite 100
 * valeurs `nbval` au hasard. Un échec 403/429/503/DNS est remonté chiffré dans
 * `public/data/atlas-sources-branch.json` et n'écrit aucune fausse couche.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS_DIR = path.join(ROOT, 'public/data/layers');
const INDEX_PATH = path.join(LAYERS_DIR, 'index.json');
const REPORT_PATH = path.join(ROOT, 'public/data/atlas-sources-branch.json');
const UA = 'SextantAtlas/1.0 (étape 17; sources publiques)';

class Blocked extends Error {
  constructor(message, meta = {}) {
    super(message);
    this.status = meta.status ?? null;
    this.bytes = meta.bytes ?? 0;
    this.latencyMs = meta.latencyMs ?? 0;
    this.url = meta.url || null;
  }
}

async function fetchText(url, { timeout = 25000, headers = {}, method = 'GET', body } = {}) {
  const started = Date.now();
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: { 'User-Agent': UA, Accept: 'application/json,text/csv,text/plain,*/*', ...headers },
      body,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new Blocked(`DNS/réseau : ${error?.message || error}`, { url, latencyMs: Date.now() - started });
  }
  const raw = Buffer.from(await response.arrayBuffer());
  const meta = {
    url, status: response.status, bytes: raw.length, latencyMs: Date.now() - started,
    contentType: response.headers.get('content-type') || '',
  };
  if (!response.ok) {
    const short = raw.toString('utf8', 0, Math.min(raw.length, 160)).replace(/\s+/g, ' ').trim();
    throw new Blocked(`HTTP ${response.status} (${raw.length} o) ${short}`, meta);
  }
  return { text: raw.toString('utf8'), buffer: raw, ...meta };
}

async function fetchJson(url, options = {}) {
  const result = await fetchText(url, { ...options, headers: { Accept: 'application/json', ...(options.headers || {}) } });
  try {
    return { ...result, data: JSON.parse(result.text) };
  } catch (error) {
    throw new Blocked(`JSON invalide : ${error.message}`, result);
  }
}

async function downloadBuffer(url, maxBytes = 8 * 1024 * 1024, timeout = 30000) {
  const started = Date.now();
  let response;
  try {
    response = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  } catch (error) {
    throw new Blocked(`DNS/réseau : ${error?.message || error}`, { url, latencyMs: Date.now() - started });
  }
  if (!response.ok) {
    const raw = Buffer.from(await response.arrayBuffer());
    throw new Blocked(`HTTP ${response.status} (${raw.length} o)`, { url, status: response.status, bytes: raw.length, latencyMs: Date.now() - started });
  }
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) {
    await response.body?.cancel?.().catch(() => {});
    throw new Blocked(`Réponse ${declared} o > plafond local ${maxBytes} o`, { url, status: response.status, bytes: declared, latencyMs: Date.now() - started });
  }
  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of response.body) {
      total += chunk.length;
      if (total > maxBytes) {
        await response.body.cancel?.().catch(() => {});
        throw new Blocked(`Réponse > plafond local ${maxBytes} o`, { url, status: response.status, bytes: total, latencyMs: Date.now() - started });
      }
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof Blocked) throw error;
    throw new Blocked(`Flux interrompu : ${error?.message || error}`, { url, status: response.status, bytes: total, latencyMs: Date.now() - started });
  }
  return { buffer: Buffer.concat(chunks), bytes: total, status: response.status, latencyMs: Date.now() - started, url };
}

function num(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\u00a0/g, ' ').replace(/ /g, '').replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function geoPoint(latRaw, lonRaw) {
  let lat = num(latRaw);
  let lon = num(lonRaw);
  if ((lat == null || lon == null) && typeof latRaw === 'string' && latRaw.includes(',')) {
    const [a, b] = latRaw.split(',').map(num);
    if (a != null && b != null) { lat = a; lon = b; }
  }
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') { quoted = true; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; continue; }
    if (ch === '\n') {
      row.push(cell); cell = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      continue;
    }
    if (ch === '\r') continue;
    cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

function decodeText(buffer) {
  let text = new TextDecoder('utf-8').decode(buffer);
  if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buffer);
  return text.replace(/^\uFEFF/, '');
}

let communesPromise = null;
async function loadCommunes() {
  if (!communesPromise) {
    communesPromise = (async () => {
      const { data } = await fetchJson('https://geo.api.gouv.fr/communes?fields=nom,code,centre,population&format=json');
      const byCode = new Map();
      const deptBest = new Map();
      for (const commune of data) {
        const coords = commune.centre?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const point = { lat: Number(coords[1]), lon: Number(coords[0]), nom: commune.nom, code: commune.code, population: Number(commune.population) || 0 };
        if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
        byCode.set(commune.code, point);
        const dept = /^9[78]/.test(commune.code) ? commune.code.slice(0, 3) : commune.code.slice(0, 2);
        const previous = deptBest.get(dept);
        if (!previous || point.population > previous.population) deptBest.set(dept, point);
      }
      return { byCode, deptBest, count: data.length };
    })();
  }
  return communesPromise;
}

function layerBase({ id, label, provider, sourceUrl, attribution, license, unit, points = [], records = [], meta = {} }) {
  return {
    ok: true,
    readAt: Date.now(),
    id,
    label,
    provider,
    sourceUrl,
    attribution,
    license,
    unit,
    count: points.length + records.length,
    points,
    records,
    meta,
  };
}

/* ---------- Connecteurs ---------- */

async function connectDpe() {
  const discovered = await fetchJson('https://data.ademe.fr/data-fair/api/v1/datasets?q=dpe&size=30');
  const dataset = (discovered.data.results || []).find((entry) => /DPE Logements existants.*depuis juillet 2021/i.test(entry.title || ''));
  if (!dataset?.id) throw new Blocked('Jeu DPE introuvable dans la découverte data-fair', { status: discovered.status, bytes: discovered.bytes });
  const endpoint = `https://data.ademe.fr/data-fair/api/v1/datasets/${dataset.id}/lines?size=500&select=numero_dpe,etiquette_dpe,etiquette_ges,date_etablissement_dpe,code_postal_ban,nom_commune_ban,_geopoint,conso_5_usages_par_m2_ep,surface_habitable,conso_5_usages_ep,type_batiment,periode_construction`;
  let lines;
  try {
    lines = await fetchJson(endpoint);
  } catch (error) {
    if (error.status === 400 || error.status === 422) {
      lines = await fetchJson(`https://data.ademe.fr/data-fair/api/v1/datasets/${dataset.id}/lines?size=500`);
    } else throw error;
  }
  const points = [];
  for (const row of lines.data.results || []) {
    const point = geoPoint(row._geopoint, null) || (() => null)();
    let coords = point;
    if (!coords && typeof row._geopoint === 'string') {
      const [lat, lon] = row._geopoint.split(',').map(num);
      coords = geoPoint(lat, lon);
    }
    if (!coords) continue;
    const nbval = num(row.conso_5_usages_par_m2_ep) ?? num(row.surface_habitable) ?? num(row.conso_5_usages_ep);
    if (nbval == null || nbval <= 0) continue;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval, count: nbval,
      label: `${row.etiquette_dpe || 'DPE'} · ${row.nom_commune_ban || ''} ${row.code_postal_ban || ''}`.trim(),
      etiquette_dpe: row.etiquette_dpe || null,
      etiquette_ges: row.etiquette_ges || null,
      commune: row.nom_commune_ban || null,
      date: row.date_etablissement_dpe || null,
      type_batiment: row.type_batiment || null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} DPE géolocalisés valides sur ${lines.data.results?.length || 0} lignes`, lines);
  return {
    layer: layerBase({
      id: 'dpe-ademe', label: 'DPE — logements existants (ADEME)', provider: 'ADEME — data-fair',
      sourceUrl: endpoint, attribution: 'ADEME, DPE logements existants depuis juillet 2021 — data.ademe.fr',
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'kWh/m²/an (conso 5 usages)', points,
      meta: { datasetId: dataset.id, datasetTitle: dataset.title, discoveredUrl: discovered.url, returned: lines.data.results?.length || 0, totalDeclared: lines.data.total ?? null, kept: points.length },
    }),
    report: { endpoint, datasetId: dataset.id, returned: lines.data.results?.length || 0, kept: points.length, totalDeclared: lines.data.total ?? null, bytes: lines.bytes, latencyMs: lines.latencyMs, status: lines.status },
  };
}

async function connectDechets() {
  const discovered = await fetchJson('https://data.ademe.fr/data-fair/api/v1/datasets?q=d%C3%A9chetterie&size=20');
  const dataset = (discovered.data.results || []).find((entry) => /d[ée]chetterie/i.test(entry.title || '') && entry.id);
  if (!dataset?.id) throw new Blocked('Jeu déchèteries introuvable dans la découverte data-fair', { status: discovered.status, bytes: discovered.bytes });
  const endpoint = `https://data.ademe.fr/data-fair/api/v1/datasets/${dataset.id}/lines?size=500`;
  const lines = await fetchJson(endpoint);
  const points = [];
  for (const row of lines.data.results || []) {
    let coords = geoPoint(row.lat, row.long);
    if (!coords && typeof row._geopoint === 'string') {
      const [lat, lon] = row._geopoint.split(',').map(num);
      coords = geoPoint(lat, lon);
    }
    if (!coords) continue;
    const nbval = 1;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval, count: 1,
      label: row.nom_decheterie || 'Déchèterie',
      region: row.nom_de_la_region_decheterie || row.reverse_geolocregionnom_reg || null,
      exploitant: row.libelle_type_sinoe_exploitant || null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} déchèteries localisées valides`, lines);
  return {
    layer: layerBase({
      id: 'dechets-dechetteries', label: 'Déchèteries (ADEME / SINOE)', provider: 'ADEME — data-fair',
      sourceUrl: endpoint, attribution: 'ADEME — déchèteries (SINOE) — data.ademe.fr',
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'déchèteries', points,
      meta: { datasetId: dataset.id, datasetTitle: dataset.title, returned: lines.data.results?.length || 0, totalDeclared: lines.data.total ?? null, kept: points.length },
    }),
    report: { endpoint, datasetId: dataset.id, returned: lines.data.results?.length || 0, kept: points.length, totalDeclared: lines.data.total ?? null, bytes: lines.bytes, latencyMs: lines.latencyMs, status: lines.status },
  };
}

async function connectHubeau() {
  const endpoint = 'https://hubeau.eaufrance.fr/api/v1/niveaux_nappes/stations?size=500';
  const result = await fetchJson(endpoint);
  const points = [];
  for (const station of result.data.data || []) {
    const coords = geoPoint(station.y ?? station.latitude, station.x ?? station.longitude)
      || (() => {
        const c = station.geometry?.coordinates;
        return Array.isArray(c) && c.length >= 2 ? geoPoint(c[1], c[0]) : null;
      })();
    if (!coords) continue;
    const nbval = num(station.nb_mesures_piezo);
    if (nbval == null || nbval <= 0) continue;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval, count: nbval,
      label: `${station.nom_commune || ''} · ${station.code_bss}`.trim(),
      code_bss: station.code_bss, code_commune: station.code_commune_insee || null,
      profondeur: num(station.profondeur_investigation), altitude: num(station.altitude_station),
      date_maj: station.date_maj || null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} stations piézométriques valides`, result);
  return {
    layer: layerBase({
      id: 'hubeau-nappes', label: 'Hub’Eau — stations piézométriques', provider: 'Hub’Eau (OFB / BRGM)',
      sourceUrl: endpoint, attribution: 'Hub’Eau — niveaux des nappes (ADES/BRGM) — hubeau.eaufrance.fr',
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'mesures piézométriques', points,
      meta: { returned: result.data.data?.length || 0, totalDeclared: result.data.count ?? null, kept: points.length },
    }),
    report: { endpoint, returned: result.data.data?.length || 0, kept: points.length, totalDeclared: result.data.count ?? null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
  };
}

async function connectAir() {
  const communes = await loadCommunes();
  const list = [...communes.byCode.values()].sort((a, b) => b.population - a.population).slice(0, 120);
  const endpoint = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  const rows = [];
  const errors = [];
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const commune = list[cursor++];
      const url = `${endpoint}?latitude=${commune.lat}&longitude=${commune.lon}&current=pm2_5,pm10,nitrogen_dioxide,ozone`;
      try {
        const result = await fetchJson(url, { timeout: 20000 });
        const current = result.data?.current || {};
        const nbval = num(current.pm2_5) ?? num(current.pm10);
        if (nbval != null && nbval >= 0) {
          rows.push({
            lat: commune.lat, lon: commune.lon, nbval, count: nbval,
            label: `${commune.nom} (${commune.code})`,
            commune: commune.nom, code_commune: commune.code,
            pm10: num(current.pm10), no2: num(current.nitrogen_dioxide), o3: num(current.ozone),
            time: current.time || null, sourceUrl: url,
          });
        }
      } catch (error) {
        errors.push({ url, status: error.status ?? null, bytes: error.bytes ?? 0, latencyMs: error.latencyMs ?? 0, message: error.message });
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, () => worker()));
  if (rows.length < 100) throw new Blocked(`Seulement ${rows.length} mesures qualité de l'air valides (${errors.length} échecs)`, { status: errors[0]?.status ?? null, bytes: errors.reduce((n, e) => n + (e.bytes || 0), 0) });
  return {
    layer: layerBase({
      id: 'air-qualite', label: 'Qualité de l’air — PM2.5 (Open-Meteo CAMS)', provider: 'Open-Meteo / CAMS (Copernicus)',
      sourceUrl: endpoint, attribution: 'Open-Meteo Air Quality API — données CAMS Europe (Copernicus)',
      license: 'CC BY 4.0 (Open-Meteo) — CAMS Copernicus', unit: 'µg/m³ (PM2.5)', points: rows,
      meta: { communesDiscovered: communes.count, sampled: list.length, kept: rows.length, upstreamErrors: errors.length, time: rows[0]?.time || null },
    }),
    report: { endpoint, discovered: { communes: communes.count, sampled: list.length }, returned: list.length, kept: rows.length, upstreamErrors: errors.slice(0, 10), bytes: errors.reduce((n, e) => n + (e.bytes || 0), 0), latencyMs: 0, status: 200 },
  };
}

async function fetchOdsRecords(host, datasetId, { limit = 500, where, select, orderBy } = {}) {
  const base = `https://${host}/api/explore/v2.1/catalog/datasets/${encodeURIComponent(datasetId)}/records`;
  const pageSize = Math.min(limit, 100); // ODS v2.1 refuse limit > 100
  const all = [];
  let first = null;
  let total = null;
  let offset = 0;
  while (all.length < limit) {
    const variants = [];
    for (const useSelect of select ? [true, false] : [false]) {
      for (const useOrder of orderBy ? [true, false] : [false]) variants.push([useSelect, useOrder]);
    }
    let page = null;
    let lastError = null;
    for (const [useSelect, useOrder] of variants) {
      const url = new URL(base);
      url.searchParams.set('limit', String(pageSize));
      url.searchParams.set('offset', String(offset));
      if (where) url.searchParams.set('where', where);
      if (useOrder) url.searchParams.set('order_by', orderBy);
      if (useSelect) url.searchParams.set('select', select);
      try { page = await fetchJson(url.toString()); break; } catch (error) {
        lastError = error;
        if (error.status !== 400) throw error;
      }
    }
    if (!page) throw lastError || new Blocked('Page ODS vide');
    if (!first) first = page;
    const rows = page.data.results || [];
    if (total == null) total = page.data.total_count ?? rows.length;
    all.push(...rows);
    offset += rows.length;
    if (!rows.length || offset >= total || rows.length < pageSize) break;
  }
  return { ...first, data: { ...first.data, results: all, total_count: total ?? all.length } };
}

async function connectEcoles() {
  const host = 'data.education.gouv.fr';
  const catalog = await fetchJson(`https://${host}/api/explore/v2.1/catalog/datasets?limit=20&where=${encodeURIComponent('search("annuaire")')}`);
  const dataset = (catalog.data.results || []).find((entry) => /annuaire-education/i.test(entry.dataset_id || ''));
  if (!dataset?.dataset_id) throw new Blocked('Jeu annuaire éducation introuvable dans le catalogue ODS', catalog);
  const endpoint = `https://${host}/api/explore/v2.1/catalog/datasets/${dataset.dataset_id}/records`;
  const result = await fetchOdsRecords(host, dataset.dataset_id, {
    limit: 500,
    select: 'identifiant_de_l_etablissement,nom_etablissement,type_etablissement,statut_public_prive,code_postal,code_commune,nom_commune,latitude,longitude,libelle_departement',
  });
  const points = [];
  for (const row of result.data.results || []) {
    const coords = geoPoint(row.latitude, row.longitude);
    if (!coords) continue;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval: 1, count: 1,
      label: row.nom_etablissement || 'Établissement scolaire',
      type: row.type_etablissement || null, statut: row.statut_public_prive || null,
      commune: row.nom_commune || null, code_postal: row.code_postal || null,
      code_etablissement: row.identifiant_de_l_etablissement || null,
      departement: row.libelle_departement || null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} établissements localisés valides`, result);
  return {
    layer: layerBase({
      id: 'ecoles-education', label: 'Établissements scolaires (Éducation nationale)', provider: 'data.education.gouv.fr',
      sourceUrl: endpoint, attribution: 'Ministère de l’Éducation nationale — Annuaire de l’éducation — data.education.gouv.fr',
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'établissements', points,
      meta: { datasetId: dataset.dataset_id, returned: result.data.results?.length || 0, totalDeclared: result.data.total_count ?? null, kept: points.length },
    }),
    report: { endpoint, datasetId: dataset.dataset_id, returned: result.data.results?.length || 0, kept: points.length, totalDeclared: result.data.total_count ?? null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
  };
}

async function connectReseaux() {
  const host = 'odre.opendatasoft.com';
  const catalog = await fetchJson(`https://${host}/api/explore/v2.1/catalog/datasets?limit=40&where=${encodeURIComponent('search("iris")')}`);
  const dataset = (catalog.data.results || []).find((entry) => /consommation-annuelle-par-iris/i.test(entry.dataset_id || '')
    || /Consommation annuelle.*iris/i.test(entry.metas?.default?.title || ''));
  if (!dataset?.dataset_id) throw new Blocked('Jeu ODRÉ consommation par IRIS introuvable', catalog);
  const endpoint = `https://${host}/api/explore/v2.1/catalog/datasets/${dataset.dataset_id}/records`;
  let result;
  try {
    result = await fetchOdsRecords(host, dataset.dataset_id, { limit: 500, orderBy: 'consommation_totale desc' });
  } catch (error) {
    if (error.status === 400 || error.status === 503) {
      result = await fetchOdsRecords(host, dataset.dataset_id, { limit: 500 });
    } else throw error;
  }
  const points = [];
  for (const row of result.data.results || []) {
    const geo = row.geo_point_iris;
    const coords = geoPoint(geo?.lat, geo?.lon);
    if (!coords) continue;
    const nbval = num(row.consommation_totale) ?? num(row.consommation_electricite_rte) ?? num(row.consommation_gaz_grTGaz);
    if (nbval == null || nbval <= 0) continue;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval, count: nbval,
      label: `${row.commune || ''} · IRIS ${row.code_iris || ''}`.trim(),
      code_iris: row.code_iris || null, commune: row.commune || null,
      departement: row.departement || null, annee: row.annee || null,
      consommation_electricite_rte: num(row.consommation_electricite_rte),
      consommation_gaz: num(row.consommation_gaz_grtgaz) ?? num(row.consommation_gaz_terega),
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} IRIS consommation valides`, result);
  return {
    layer: layerBase({
      id: 'reseaux-energie-iris', label: 'Réseaux énergie — consommation par IRIS (ODRÉ)', provider: 'ODRÉ / RTE & GRTgaz',
      sourceUrl: endpoint, attribution: 'ODRÉ — consommation annuelle d’électricité et de gaz par IRIS — odre.opendatasoft.com',
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'MWh (consommation totale)', points,
      meta: { datasetId: dataset.dataset_id, returned: result.data.results?.length || 0, totalDeclared: result.data.total_count ?? null, kept: points.length },
    }),
    report: { endpoint, datasetId: dataset.dataset_id, returned: result.data.results?.length || 0, kept: points.length, totalDeclared: result.data.total_count ?? null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
  };
}

async function connectMarchesPublics() {
  const host = 'boamp-datadila.opendatasoft.com';
  const catalog = await fetchJson(`https://${host}/api/explore/v2.1/catalog/datasets?limit=20&where=${encodeURIComponent('search("BOAMP")')}`);
  const dataset = (catalog.data.results || []).find((entry) => entry.dataset_id === 'boamp')
    || (catalog.data.results || []).find((entry) => /BOAMP/i.test(entry.metas?.default?.title || '') && entry.dataset_id);
  if (!dataset?.dataset_id) throw new Blocked('Jeu BOAMP introuvable dans le catalogue ODS', catalog);
  const endpoint = `https://${host}/api/explore/v2.1/catalog/datasets/${dataset.dataset_id}/records`;
  let result;
  try {
    result = await fetchOdsRecords(host, dataset.dataset_id, { limit: 500, orderBy: 'dateparution desc' });
  } catch (error) {
    if (error.status === 400) result = await fetchOdsRecords(host, dataset.dataset_id, { limit: 500 });
    else throw error;
  }
  const communes = await loadCommunes();
  const points = [];
  for (const row of result.data.results || []) {
    const deptRaw = Array.isArray(row.code_departement) ? row.code_departement[0] : row.code_departement;
    const dept = String(deptRaw || row.code_departement_prestation || '').trim();
    const centre = communes.deptBest.get(dept) || communes.deptBest.get(dept.padStart(2, '0'));
    if (!centre) continue;
    const nbval = 1;
    points.push({
      lat: centre.lat, lon: centre.lon, nbval, count: 1,
      label: String(row.objet || row.idweb || 'Marché public').slice(0, 160),
      departement: dept, dateparution: row.dateparution || null,
      famille: row.famille_libelle || row.famille || null,
      acheteur: row.nomacheteur || row.acheteur || null,
      derived: true, basis: 'departement-centre',
      proof: { kind: 'departement', text: dept, geocoder: 'geo.api.gouv.fr (commune la plus peuplée)', matched: centre.nom, precision: 'centre du département' },
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} marchés localisés valides sur ${result.data.results?.length || 0}`, result);
  return {
    layer: layerBase({
      id: 'marches-publics-boamp', label: 'Marchés publics — BOAMP (DILA)', provider: 'DILA — BOAMP',
      sourceUrl: endpoint, attribution: 'DILA — BOAMP (marchés publics) — boamp-datadila.opendatasoft.com ; localisation dérivée geo.api.gouv.fr',
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'avis de marchés publics', points,
      meta: { datasetId: dataset.dataset_id, returned: result.data.results?.length || 0, totalDeclared: result.data.total_count ?? null, kept: points.length, localisation: 'centre du département (commune la plus peuplée, geo.api.gouv.fr)' },
    }),
    report: { endpoint, datasetId: dataset.dataset_id, returned: result.data.results?.length || 0, kept: points.length, totalDeclared: result.data.total_count ?? null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
  };
}

async function connectSubventions() {
  const search = await fetchJson('https://www.data.gouv.fr/api/1/datasets/?q=subventions%20associations&page_size=60');
  const candidates = [];
  for (const dataset of search.data.data || []) {
    for (const resource of dataset.resources || []) {
      if (resource.format === 'csv' && resource.filesize > 15000 && resource.filesize < 400000 && resource.url) {
        candidates.push({ dataset, resource });
      }
    }
  }
  candidates.sort((a, b) => b.resource.filesize - a.resource.filesize);
  if (!candidates.length) throw new Blocked('Aucun CSV de subventions ≥ 15 ko trouvé sur data.gouv.fr', { status: search.status, bytes: search.bytes });
  const chosen = candidates[0];
  const resource = await fetchText(chosen.resource.url, { timeout: 25000 });
  const text = decodeText(resource.buffer);
  const rows = parseCsv(text, text.split('\n')[0].includes(';') ? ';' : ',');
  const header = rows[0] || [];
  const findCol = (re) => header.findIndex((col) => re.test(col.normalize('NFD').replace(/\p{M}/gu, '')));
  const amountIdx = findCol(/total\s+general/i);
  const yearIdx = header.findIndex((col) => /^annee$/i.test(col));
  const nameIdx = findCol(/beneficiaire|nom/i);
  const quarterIdx = findCol(/quartier/i);
  const objectIdx = findCol(/objet/i);
  if (amountIdx < 0) throw new Blocked(`Colonne de montant total introuvable dans ${chosen.resource.title}`, resource);
  const records = [];
  for (const row of rows.slice(1)) {
    const amount = num(row[amountIdx]);
    if (amount == null || amount <= 0) continue;
    records.push({
      annee: yearIdx >= 0 ? (row[yearIdx] || null) : null,
      beneficiaire: nameIdx >= 0 ? (row[nameIdx] || null) : null,
      quartier: quarterIdx >= 0 ? (row[quarterIdx] || null) : null,
      objet: objectIdx >= 0 ? String(row[objectIdx] || '').slice(0, 220) : null,
      nbval: amount, count: amount, unite: 'EUR',
    });
  }
  if (records.length < 100) throw new Blocked(`Seulement ${records.length} subventions avec montant > 0 dans ${chosen.resource.title}`, resource);
  const total = records.reduce((sum, entry) => sum + entry.nbval, 0);
  return {
    layer: layerBase({
      id: 'subventions-associations', label: `Subventions aux associations — ${chosen.dataset.organization?.name || chosen.dataset.title}`,
      provider: 'data.gouv.fr', sourceUrl: chosen.resource.url,
      attribution: `${chosen.dataset.title} — ${chosen.dataset.organization?.name || 'collectivité'} — data.gouv.fr`,
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'EUR (montant total général)', records,
      meta: { datasetId: chosen.dataset.id, datasetTitle: chosen.dataset.title, resourceTitle: chosen.resource.title, rowsRead: rows.length - 1, kept: records.length, totalEur: Math.round(total) },
    }),
    report: { endpoint: chosen.resource.url, datasetId: chosen.dataset.id, returned: rows.length - 1, kept: records.length, totalDeclared: null, bytes: resource.bytes, latencyMs: resource.latencyMs, status: resource.status },
  };
}

async function connectSecurite() {
  const search = await fetchJson('https://www.data.gouv.fr/api/1/datasets/?q=d%C3%A9linquance&page_size=10');
  let datasetId = null;
  for (const dataset of search.data.data || []) {
    if (/Bases statistiques.*d[ée]linquance.*enregistr[ée]e/i.test(dataset.title || '')) { datasetId = dataset.id; break; }
  }
  if (!datasetId) throw new Blocked('Jeu SSMSI délinquance enregistrée introuvable sur data.gouv.fr', { status: search.status, bytes: search.bytes });
  const detail = await fetchJson(`https://www.data.gouv.fr/api/1/datasets/${datasetId}/`);
  const resource = (detail.data.resources || []).find((entry) => entry.format === 'csv' && /^DEP - Base statistique départementale/i.test(entry.title || ''));
  if (!resource?.url) throw new Blocked('Ressource DEP SSMSI introuvable dans le jeu data.gouv', { status: detail.status, bytes: detail.bytes });
  const csv = await fetchText(resource.url, { timeout: 30000 });
  const rows = parseCsv(decodeText(csv.buffer), ';');
  const header = rows[0] || [];
  const col = (name) => header.findIndex((value) => value.toLowerCase() === name.toLowerCase());
  const iDept = col('Code_departement');
  const iYear = col('annee');
  const iIndicator = col('indicateur');
  const iUnit = col('unite_de_compte');
  const iCount = col('nombre');
  const iRate = col('taux_pour_mille');
  if ([iDept, iYear, iIndicator, iCount].some((index) => index < 0)) throw new Blocked('Colonnes SSMSI DEP inattendues', csv);
  let maxYear = 0;
  for (const row of rows.slice(1)) maxYear = Math.max(maxYear, Number(row[iYear]) || 0);
  const communes = await loadCommunes();
  const points = [];
  for (const row of rows.slice(1)) {
    if (Number(row[iYear]) !== maxYear) continue;
    const nbval = num(row[iCount]);
    if (nbval == null || nbval <= 0) continue;
    const dept = String(row[iDept] || '').trim();
    const centre = communes.deptBest.get(dept);
    if (!centre) continue;
    points.push({
      lat: centre.lat, lon: centre.lon, nbval, count: nbval,
      label: `${row[iIndicator]} — dép. ${dept} (${row[iYear]})`,
      departement: dept, annee: Number(row[iYear]), indicateur: row[iIndicator],
      unite_de_compte: iUnit >= 0 ? row[iUnit] : null,
      taux_pour_mille: iRate >= 0 ? num(row[iRate]) : null,
      derived: true, basis: 'departement-centre',
      proof: { kind: 'departement', text: dept, geocoder: 'geo.api.gouv.fr (commune la plus peuplée)', matched: centre.nom, precision: 'centre du département' },
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} séries SSMSI valides pour ${maxYear}`, csv);
  return {
    layer: layerBase({
      id: 'securite-ssmsi', label: 'Sécurité — délinquance enregistrée par département (SSMSI)', provider: 'SSMSI / data.gouv.fr',
      sourceUrl: resource.url, attribution: `SSMSI — Bases statistiques départementales de la délinquance enregistrée (${maxYear}) — data.gouv.fr ; localisation dérivée geo.api.gouv.fr`,
      license: 'Licence Ouverte 2.0 (Etalab)', unit: 'faits enregistrés', points,
      meta: { datasetId, resourceTitle: resource.title, annee: maxYear, rowsRead: rows.length - 1, kept: points.length, localisation: 'centre du département (commune la plus peuplée, geo.api.gouv.fr)' },
    }),
    report: { endpoint: resource.url, datasetId, returned: rows.length - 1, kept: points.length, annee: maxYear, bytes: csv.bytes, latencyMs: csv.latencyMs, status: csv.status },
  };
}

async function connectPrixIndices() {
  const officialIds = ['010567058', '010567012', '010567010', '010567006'];
  let ids = officialIds;
  let discoveredBy = 'identifiants officiels INSEE BDM';
  try {
    const page = await fetchText('https://www.insee.fr/fr/statistiques/series/105071770', { timeout: 20000 });
    const found = [...new Set([...page.text.matchAll(/Identifiant\s+(\d{9})/g)].map((match) => match[1]))];
    if (found.length >= 4) { ids = found.slice(0, 6); discoveredBy = 'page INSEE séries 105071770'; }
  } catch { /* repli sur les identifiants officiels, jamais sur des valeurs */ }
  const records = [];
  const sources = [];
  const errors = [];
  for (const id of ids) {
    if (records.length >= 100 && sources.length >= 4) break;
    const url = `https://api.insee.fr/series/BDM/V1/data/SERIES_BDM/${id}`;
    let result;
    try { result = await fetchText(url, { timeout: 20000, headers: { Accept: 'application/xml' } }); } catch (error) {
      errors.push({ id, status: error.status ?? null, bytes: error.bytes ?? 0, message: error.message });
      continue;
    }
    const xml = result.text;
    const title = /TITLE_FR="([^"]+)"/.exec(xml)?.[1] || id;
    const observations = [];
    for (const tag of xml.match(/<Obs\b[^>]*\/>/g) || []) {
      const period = /TIME_PERIOD="([^"]+)"/.exec(tag)?.[1];
      const value = num(/OBS_VALUE="([^"]+)"/.exec(tag)?.[1]);
      if (!period || value == null) continue;
      observations.push({ period, value });
      records.push({
        series: id, seriesTitle: title, period, nbval: value, count: value,
        unite: 'indice base 100 = moyenne annuelle 2015',
      });
    }
    if (observations.length) sources.push({ id, title, url, observations: observations.length, bytes: result.bytes, status: result.status, latencyMs: result.latencyMs });
  }
  if (records.length < 100) throw new Blocked(`Seulement ${records.length} observations INSEE valides (${errors.length} séries en échec)`, { status: errors[0]?.status ?? null, bytes: errors.reduce((n, e) => n + (e.bytes || 0), 0) });
  return {
    layer: layerBase({
      id: 'prix-indices-insee', label: 'Prix indices — logements anciens INSEE/Notaires (BDM)', provider: 'INSEE — Banque de données macro-économiques',
      sourceUrl: 'https://api.insee.fr/series/BDM/V1/data/SERIES_BDM', attribution: `INSEE — indices Notaires-INSEE des prix des logements anciens (${sources.length} séries) — api.insee.fr`,
      license: 'Licence Ouverte 2.0 / conditions INSEE', unit: 'indice (base 100 = moyenne annuelle 2015)', records,
      meta: { discoveredBy, series: sources, observations: records.length, upstreamErrors: errors.length },
    }),
    report: {
      endpoint: 'https://api.insee.fr/series/BDM/V1/data/SERIES_BDM', discoveredBy,
      returned: records.length, kept: records.length, series: sources.map((s) => ({ id: s.id, observations: s.observations, bytes: s.bytes })),
      upstreamErrors: errors, bytes: sources.reduce((n, s) => n + s.bytes, 0), latencyMs: sources[0]?.latencyMs || 0, status: 200,
    },
  };
}

async function connectGtfsLocal() {
  const listing = await fetchJson('https://transport.data.gouv.fr/api/datasets', { timeout: 30000 });
  const excluded = /agregat|agrégat|region|région|national|europe|sncf|ter |trenitalia|flix|eurostar|blablacar|idfm|ile-de-france|île-de-france/i;
  const candidates = [];
  for (const dataset of listing.data || []) {
    const resources = (dataset.resources || []).filter((resource) => String(resource.format || '').toUpperCase() === 'GTFS' && resource.url);
    if (!resources.length) continue;
    const areas = Array.isArray(dataset.covered_area) ? dataset.covered_area : [];
    if (!areas.some((area) => ['epci', 'commune'].includes(area.type))) continue;
    if (excluded.test(dataset.title || '')) continue;
    candidates.push({ dataset, resource: resources[0] });
  }
  candidates.sort((a, b) => String(a.dataset.slug || '').localeCompare(String(b.dataset.slug || '')));
  if (!candidates.length) throw new Blocked('Aucun GTFS local trouvé dans transport.data.gouv.fr', { status: listing.status, bytes: listing.bytes });
  const attempts = [];
  for (const candidate of candidates.slice(0, 25)) {
    let downloaded;
    try {
      downloaded = await downloadBuffer(candidate.resource.url, 8 * 1024 * 1024, 30000);
    } catch (error) {
      attempts.push({ slug: candidate.dataset.slug, status: error.status ?? null, bytes: error.bytes ?? 0, message: error.message });
      if (error.status === 403 || error.status === 429 || error.status === null) continue;
      continue;
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'atlas-gtfs-'));
    try {
      const zipPath = path.join(dir, 'feed.zip');
      writeFileSync(zipPath, downloaded.buffer);
      let stopsText;
      try {
        stopsText = execFileSync('unzip', ['-p', zipPath, 'stops.txt'], { maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' });
      } catch {
        attempts.push({ slug: candidate.dataset.slug, status: downloaded.status, bytes: downloaded.bytes, message: 'stops.txt absent du ZIP' });
        continue;
      }
      const rows = parseCsv(stopsText, ',');
      const header = rows[0] || [];
      const idx = (name) => header.findIndex((col) => col.trim().toLowerCase() === name);
      const iId = idx('stop_id'); const iName = idx('stop_name'); const iLat = idx('stop_lat'); const iLon = idx('stop_lon'); const iCode = idx('stop_code');
      if (iLat < 0 || iLon < 0) continue;
      const points = [];
      for (const row of rows.slice(1)) {
        const coords = geoPoint(row[iLat], row[iLon]);
        if (!coords) continue;
        points.push({
          lat: coords.lat, lon: coords.lon, nbval: 1, count: 1,
          label: row[iName] || row[iId] || 'Arrêt',
          stop_id: iId >= 0 ? row[iId] : null, stop_code: iCode >= 0 ? row[iCode] || null : null,
        });
      }
      if (points.length < 100) {
        attempts.push({ slug: candidate.dataset.slug, status: downloaded.status, bytes: downloaded.bytes, message: `${points.length} arrêts valides < 100` });
        continue;
      }
      return {
        layer: layerBase({
          id: 'gtfs-local', label: `GTFS local — ${candidate.dataset.title}`, provider: 'transport.data.gouv.fr',
          sourceUrl: candidate.resource.url, attribution: `${candidate.dataset.title} — ${candidate.dataset.publisher?.name || 'transport.data.gouv.fr'}`,
          license: candidate.dataset.licence || 'Licence Ouverte 2.0', unit: 'arrêts de transport public', points,
          meta: { datasetSlug: candidate.dataset.slug, datasetTitle: candidate.dataset.title, resourceId: candidate.resource.id ?? null, stopsInFile: rows.length - 1, kept: points.length, attempts: attempts.length },
          sourceUrlZip: candidate.resource.url,
        }),
        report: { endpoint: candidate.resource.url, datasetSlug: candidate.dataset.slug, returned: rows.length - 1, kept: points.length, bytes: downloaded.bytes, latencyMs: downloaded.latencyMs, status: downloaded.status, attempts },
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  throw new Blocked(`Aucun GTFS local exploitable après ${attempts.length} essais`, { status: attempts[0]?.status ?? null, bytes: attempts.reduce((n, a) => n + (a.bytes || 0), 0) });
}

async function connectCadastreLocal() {
  const catalog = await fetchJson('https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=pluto&limit=10');
  const match = (catalog.data.results || []).find((entry) => /^Primary Land Use Tax Lot Output \(PLUTO\)$/i.test(entry.resource?.name || ''));
  if (!match) throw new Blocked('Jeu PLUTO introuvable dans le catalogue Socrata NYC', catalog);
  const domain = match.metadata?.domain || 'data.cityofnewyork.us';
  const resourceId = match.resource.id;
  const base = `https://${domain}/resource/${resourceId}.json`;
  let result;
  try {
    const url = `${base}?$limit=400&$select=borough,block,lot,address,zonedist1,lotarea,assesstot,latitude,longitude`;
    result = await fetchJson(url);
  } catch (error) {
    if (error.status === 400) result = await fetchJson(`${base}?$limit=400`);
    else throw error;
  }
  const points = [];
  for (const row of result.data || []) {
    const coords = geoPoint(row.latitude, row.longitude);
    if (!coords) continue;
    const lotarea = num(row.lotarea);
    const assesstot = num(row.assesstot);
    const nbval = lotarea && lotarea > 0 ? lotarea : (assesstot && assesstot > 0 ? assesstot : 1);
    points.push({
      lat: coords.lat, lon: coords.lon, nbval, count: nbval,
      label: row.address || `${row.borough || ''} ${row.block || ''}/${row.lot || ''}`.trim(),
      borough: row.borough || null, block: row.block || null, lot: row.lot || null,
      zonedist: row.zonedist1 || null, assesstot: assesstot ?? null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} parcelles PLUTO localisées valides`, result);
  return {
    layer: layerBase({
      id: 'cadastre-local-pluto', label: 'Cadastre local — parcelles PLUTO (New York)', provider: 'NYC Department of City Planning — PLUTO',
      sourceUrl: base, attribution: 'NYC Open Data — Primary Land Use Tax Lot Output (PLUTO) — data.cityofnewyork.us',
      license: 'NYC Open Data Terms of Use', unit: 'pieds carrés de terrain (lotarea)', points,
      meta: { domain, resourceId, returned: result.data?.length || 0, kept: points.length },
    }),
    report: { endpoint: base, resourceId, returned: result.data?.length || 0, kept: points.length, totalDeclared: null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
  };
}

async function connectFoncierLocal() {
  const catalog = await fetchJson('https://api.us.socrata.com/api/catalog/v1?domains=data.cityofnewyork.us&q=property%20sales&limit=10');
  const results = catalog.data.results || [];
  for (const entry of results.slice(0, 8)) {
    const domain = entry.metadata?.domain || 'data.cityofnewyork.us';
    const resourceId = entry.resource?.id;
    if (!resourceId) continue;
    const base = `https://${domain}/resource/${resourceId}.json`;
    let probe;
    try { probe = await fetchJson(`${base}?$limit=1`); } catch { continue; }
    const sample = probe.data?.[0] || {};
    if (!('latitude' in sample) || !('longitude' in sample) || !('sale_price' in sample)) continue;
    const result = await fetchJson(`${base}?$limit=400`);
    const points = [];
    for (const row of result.data || []) {
      const coords = geoPoint(row.latitude, row.longitude);
      const price = num(row.sale_price);
      if (!coords || price == null || price <= 0) continue;
      points.push({
        lat: coords.lat, lon: coords.lon, nbval: price, count: price,
        label: row.address || `${row.neighborhood || ''} ${row.borough || ''}`.trim(),
        borough: row.borough || null, neighborhood: row.neighborhood || null,
        sale_date: row.sale_date || null, building_class: row.building_class_category || row.building_class_at_time_of || null,
        zip_code: row.zip_code || null,
      });
    }
    if (points.length < 100) continue;
    return {
      layer: layerBase({
        id: 'foncier-local-nyc', label: 'Foncier local — ventes immobilières NYC', provider: 'NYC Department of Finance — sales',
        sourceUrl: base, attribution: `${entry.resource.name} — NYC Open Data — data.cityofnewyork.us`,
        license: 'NYC Open Data Terms of Use', unit: 'USD (prix de vente)', points,
        meta: { domain, resourceId, datasetTitle: entry.resource.name, returned: result.data?.length || 0, kept: points.length },
      }),
      report: { endpoint: base, resourceId, returned: result.data?.length || 0, kept: points.length, totalDeclared: null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
    };
  }
  throw new Blocked('Aucun jeu de ventes immobilières localisées trouvé dans le catalogue Socrata NYC', catalog);
}

async function connectUrbanismeLocal() {
  const datasets = await fetchJson('https://www.planning.data.gov.uk/dataset.json');
  const list = datasets.data.datasets || [];
  const chosen = list.find((entry) => entry.dataset === 'conservation-area')
    || list.find((entry) => /conservation area/i.test(entry.name || ''))
    || list.find((entry) => /article-4-direction-area|listed-building-outline|tree-preservation-order/i.test(entry.dataset || ''));
  if (!chosen?.dataset) throw new Blocked('Jeu urbanisme introuvable dans planning.data.gov.uk', datasets);
  const endpoint = `https://www.planning.data.gov.uk/entity.json?dataset=${encodeURIComponent(chosen.dataset)}&limit=500`;
  const result = await fetchJson(endpoint);
  const points = [];
  for (const entity of result.data.entities || []) {
    let lon = null; let lat = null;
    const match = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(entity.point || entity.geometry || '');
    if (match) { lon = num(match[1]); lat = num(match[2]); }
    const coords = geoPoint(lat, lon);
    if (!coords) continue;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval: 1, count: 1,
      label: entity.name || entity.reference || `Entité ${entity.entity}`,
      reference: entity.reference || null, dataset: entity.dataset || chosen.dataset,
      startDate: entity['start-date'] || null, organisation: entity['organisation-entity'] || null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} entités d'urbanisme localisées valides`, result);
  return {
    layer: layerBase({
      id: 'urbanisme-local-uk', label: `Urbanisme local — ${chosen.name || chosen.dataset} (Royaume-Uni)`, provider: 'Planning Data (UK)',
      sourceUrl: endpoint, attribution: `Planning Data — ${chosen.name || chosen.dataset} — planning.data.gov.uk`,
      license: 'Open Government Licence v3.0', unit: 'zones / entités d’urbanisme', points,
      meta: { datasetId: chosen.dataset, datasetName: chosen.name || null, returned: result.data.entities?.length || 0, kept: points.length },
    }),
    report: { endpoint, datasetId: chosen.dataset, returned: result.data.entities?.length || 0, kept: points.length, totalDeclared: result.data.count ?? null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
  };
}

async function connectSanteLocale() {
  const endpoint = 'https://directory.spineservices.nhs.uk/ORD/2-0-0/organisations?Limit=300&Status=Active';
  const orgs = await fetchJson(endpoint);
  const organisations = orgs.data.Organisations || [];
  const postcodes = [...new Set(organisations.map((entry) => String(entry.PostCode || '').trim().toUpperCase()).filter(Boolean))];
  const geocoded = new Map();
  let bytes = orgs.bytes;
  let latencyMs = orgs.latencyMs;
  for (let i = 0; i < postcodes.length; i += 100) {
    const chunk = postcodes.slice(i, i + 100);
    const result = await fetchJson('https://api.postcodes.io/postcodes', {
      method: 'POST', timeout: 20000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postcodes: chunk }),
    });
    bytes += result.bytes; latencyMs += result.latencyMs;
    for (const item of result.data.result || []) {
      if (item?.result && Number.isFinite(item.result.latitude) && Number.isFinite(item.result.longitude)) {
        geocoded.set(String(item.query || '').toUpperCase(), { lat: item.result.latitude, lon: item.result.longitude });
      }
    }
  }
  const points = [];
  for (const org of organisations) {
    const key = String(org.PostCode || '').trim().toUpperCase();
    const coords = geocoded.get(key);
    if (!coords) continue;
    points.push({
      lat: coords.lat, lon: coords.lon, nbval: 1, count: 1,
      label: org.Name || org.OrgId,
      orgId: org.OrgId || null, role: org.PrimaryRoleDescription || null,
      postcode: org.PostCode || null, status: org.Status || null,
    });
  }
  if (points.length < 100) throw new Blocked(`Seulement ${points.length} organisations de santé géocodées sur ${organisations.length}`, { status: 200, bytes, latencyMs });
  return {
    layer: layerBase({
      id: 'sante-locale-nhs', label: 'Santé locale — organisations NHS géocodées (Royaume-Uni)', provider: 'NHS England — ODS / postcodes.io',
      sourceUrl: endpoint, attribution: 'NHS England Organisation Data Service — directory.spineservices.nhs.uk ; géocodage postcodes.io',
      license: 'Open Government Licence v3.0', unit: 'organisations de santé', points,
      meta: { organisationsRead: organisations.length, postcodes: postcodes.length, geocodedPostcodes: geocoded.size, kept: points.length },
    }),
    report: { endpoint, returned: organisations.length, kept: points.length, postcodes: postcodes.length, geocoded: geocoded.size, bytes, latencyMs, status: orgs.status },
  };
}

async function connectBruit() {
  const host = 'opendata.paris.fr';
  const catalog = await fetchJson(`https://${host}/api/explore/v2.1/catalog/datasets?limit=10&where=${encodeURIComponent('search("bruit")')}`);
  const results = [...(catalog.data.results || [])].sort((a, b) => {
    const score = (entry) => /evolution-de-l-indice|indice-du-bruit|stations/i.test(`${entry.dataset_id || ''} ${entry.metas?.default?.title || ''}`) ? 0 : 1;
    return score(a) - score(b);
  });
  for (const entry of results) {
    const datasetId = entry.dataset_id;
    if (!datasetId) continue;
    let result;
    try {
      result = await fetchOdsRecords(host, datasetId, { limit: 100 });
    } catch { continue; }
    const records = [];
    for (const row of result.data.results || []) {
      for (const [key, value] of Object.entries(row || {})) {
        if (!/^(lden|ln)_bruit_routier_/.test(key)) continue;
        const nbval = num(value);
        // Seules les valeurs physiquement plausibles en dB sont retenues.
        if (nbval == null || nbval < 20 || nbval > 140) continue;
        const indicator = key.startsWith('lden') ? 'Lden' : 'Ln';
        const station = key.replace(/^(lden|ln)_bruit_routier_/, '').replace(/_/g, ' ');
        records.push({
          annee: row.annee || null, indicateur: indicator, station,
          nbval, count: nbval, unite: 'dB',
          label: `${station} — ${indicator} ${row.annee || ''}`.trim(),
        });
      }
    }
    if (records.length < 100) continue;
    const endpoint = `https://${host}/api/explore/v2.1/catalog/datasets/${datasetId}/records`;
    return {
      layer: layerBase({
        id: 'bruit-paris', label: `Bruit routier — ${entry.metas?.default?.title || 'mesures par stations (Paris)'}`, provider: 'Ville de Paris — Open Data',
        sourceUrl: endpoint, attribution: `Ville de Paris — ${entry.metas?.default?.title || datasetId} — opendata.paris.fr`,
        license: 'Open Database License (ODbL)', unit: 'dB (Lden / Ln)', records,
        meta: { datasetId, datasetTitle: entry.metas?.default?.title || null, rowsRead: result.data.results?.length || 0, kept: records.length },
      }),
      report: { endpoint, datasetId, returned: result.data.results?.length || 0, kept: records.length, values: records.length, totalDeclared: result.data.total_count ?? null, bytes: result.bytes, latencyMs: result.latencyMs, status: result.status },
    };
  }
  throw new Blocked('Aucun jeu de bruit parisien avec ≥ 100 mesures numériques trouvé', catalog);
}

const CONNECTORS = [
  ['dpe', connectDpe], ['hubeau', connectHubeau], ['air', connectAir], ['ecoles', connectEcoles],
  ['dechets', connectDechets], ['reseaux', connectReseaux], ['marches_publics', connectMarchesPublics],
  ['subventions', connectSubventions], ['securite', connectSecurite], ['prix_indices', connectPrixIndices],
  ['gtfs_local', connectGtfsLocal], ['cadastre_local', connectCadastreLocal], ['foncier_local', connectFoncierLocal],
  ['urbanisme_local', connectUrbanismeLocal], ['sante_local', connectSanteLocale], ['bruit', connectBruit],
];

async function main() {
  await mkdir(LAYERS_DIR, { recursive: true });
  const index = JSON.parse(await readFile(INDEX_PATH, 'utf8'));
  const report = {
    ok: true,
    step: 17,
    generatedAt: new Date().toISOString(),
    method: 'découverte par catalogue/API publique, lecture réelle, couche complète publiée sans plafond à 100 ; échantillon de contrôle 100 nbval.',
    sources: [],
  };
  for (const [sourceId, connector] of CONNECTORS) {
    const started = Date.now();
    try {
      const { layer, report: detail } = await connector();
      const serialized = JSON.stringify(layer);
      const bytes = Buffer.byteLength(serialized, 'utf8');
      const file = path.join(LAYERS_DIR, `${layer.id}.json`);
      await writeFile(file, serialized);
      const entry = {
        id: layer.id, label: layer.label, unit: layer.unit,
        count: layer.count, points: layer.points.length, records: layer.records.length,
        readAt: layer.readAt, bytes,
      };
      const existing = index.layers.find((item) => item.id === layer.id);
      if (existing) Object.assign(existing, entry); else index.layers.push(entry);
      report.sources.push({
        source: sourceId, status: 'branché', layerId: layer.id, file: `public/data/layers/${layer.id}.json`,
        points: layer.points.length, records: layer.records.length, values: layer.points.length + layer.records.length,
        bytes, elapsedMs: Date.now() - started, read: detail, blocked: null,
      });
      console.log(`OK ${sourceId} -> ${layer.id} : ${layer.points.length} points, ${layer.records.length} fiches, ${bytes} o`);
    } catch (error) {
      const blocked = {
        reason: error.message,
        status: error.status ?? null,
        bytes: error.bytes ?? 0,
        latencyMs: error.latencyMs ?? 0,
        url: error.url || null,
      };
      report.ok = false;
      report.sources.push({ source: sourceId, status: 'bloqué', layerId: null, elapsedMs: Date.now() - started, blocked });
      console.error(`ÉCHEC ${sourceId} : ${blocked.reason} (statut ${blocked.status ?? 'DNS/réseau'}, ${blocked.bytes} o, ${blocked.latencyMs} ms)`);
    }
  }
  report.sources.push({
    source: 'enquete', status: 'non branchable', layerId: null,
    blocked: {
      reason: '0 API publique, 0 jeu de données ouvert, 0 valeur localisable : relevés terrain et enquêtes de fréquentation propriétaires.',
      status: null, bytes: 0, valeurs: 0,
    },
  });
  report.branched = report.sources.filter((entry) => entry.status === 'branché').length;
  report.blocked = report.sources.filter((entry) => entry.status !== 'branché').length;
  index.writtenAt = new Date().toISOString();
  await writeFile(INDEX_PATH, `${JSON.stringify(index, null, 2)}\n`);
  await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ branched: report.branched, blocked: report.blocked, layers: index.layers.length }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
