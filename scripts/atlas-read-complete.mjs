#!/usr/bin/env node
/**
 * Relit une source tabulaire ENTIÈRE et écrit le relevé complet.
 *
 * Aucun plafond : le lecteur avale le fichier ligne par ligne, garde chaque
 * objet qui porte une coordonnée, et n'écrit pas de `limite`. Si le JSON dépasse
 * un seuil, il est découpé en morceaux et le fichier principal porte la liste
 * `parts[].file` ; le front lit le principal puis chaque morceau.
 *
 * Une ligne sans coordonnée mais dont le pays est publié est posée au centre
 * de ce pays (Natural Earth), avec sa preuve ; sinon elle est bloquée avec sa
 * cause exacte. Aucun pays, aucune ville et aucun siège ne sont écrits ici.
 *
 *   node scripts/atlas-read-complete.mjs minerals renewable-installations
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildCountryIndex } from './atlas-derive-points.mjs';
import { validCoordinates } from '../services/pipeline/cataloguePoint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const NOW = new Date().toISOString();
const PART_BYTES = 18 * 1024 * 1024; // un morceau reste sous 18 Mo de points

const SOURCES = {
  minerals: {
    url: 'https://mrdata.usgs.gov/mrds/mrds.csv',
    label: 'Critical Minerals',
    unit: 'gisements',
    provider: 'USGS Mineral Resources Data System (MRDS)',
    attribution: 'Source : USGS Mineral Resources Data System (MRDS), domaine public américain',
    license: 'U.S. Public Domain',
    lat: 'latitude',
    lon: 'longitude',
    title: 'site_name',
    meta: ['country', 'state', 'county', 'commod1', 'dev_stat', 'dep_type'],
    countryFallback: true,
  },
  'renewable-installations': {
    url: 'https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv',
    label: 'Clean Energy',
    unit: 'centrales',
    provider: 'WRI Global Power Plant Database',
    attribution: 'Source : World Resources Institute, Global Power Plant Database',
    license: 'CC BY 4.0',
    lat: 'latitude',
    lon: 'longitude',
    title: 'name',
    meta: ['country_long', 'primary_fuel', 'capacity_mw', 'owner', 'commissioning_year'],
  },
};

/** CSV en flux : une ligne = un tableau de champs, guillemets compris. */
async function* csvRows(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let field = '';
  let row = [];
  let quoted = false;
  let pending = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    for (let i = 0; i < pending.length; i += 1) {
      const char = pending[i];
      if (quoted) {
        if (char !== '"') field += char;
        else if (pending[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
        continue;
      }
      if (char === '"') { quoted = true; continue; }
      if (char === ',') { row.push(field); field = ''; continue; }
      if (char === '\n' || char === '\r') {
        if (char === '\r' && pending[i + 1] === '\n') i += 1;
        row.push(field);
        field = '';
        yield row;
        row = [];
        continue;
      }
      field += char;
    }
    pending = '';
  }
  if (field.length || row.length) { row.push(field); yield row; }
}

function blockedSummary(blocked) {
  const causes = new Map();
  for (const item of blocked) {
    const entry = causes.get(item.cause) || { cause: item.cause, count: 0, examples: [] };
    entry.count += 1;
    if (entry.examples.length < 5) entry.examples.push(item.key);
    causes.set(item.cause, entry);
  }
  return {
    count: blocked.length,
    causes: [...causes.values()].sort((left, right) => right.count - left.count),
    entries: blocked,
  };
}

/**
 * Ligne MRDS sans coordonnée : si le champ `country` est publié et reconnu
 * dans Natural Earth, le point est le centre de ce pays (jamais le gisement) ;
 * sinon la ligne est bloquée avec sa cause exacte. Fonction pure, testable.
 */
export function mineralFallbackPoint({ header, row, spec, countryIndex }) {
  const cell = (name) => {
    const index = header.indexOf(name);
    return index < 0 ? '' : String(row[index] ?? '').trim();
  };
  const depId = cell('dep_id') || cell('mrds_id') || cell(spec.title) || 'ligne sans identifiant';
  const site = cell(spec.title) || cell('mrds_id') || cell('dep_id') || 'MRDS';
  const country = cell('country');
  if (!country) {
    return {
      blocked: {
        key: depId,
        cause: `ligne MRDS ${depId}${site !== depId ? ` (${site})` : ''} sans latitude/longitude ni pays publié (champ country vide)`,
      },
    };
  }
  const entry = countryIndex?.matchText?.(country, { allowIso2: false, allowIso3: true })?.entry || null;
  if (!entry || !validCoordinates(entry)) {
    return {
      blocked: {
        key: depId,
        cause: `ligne MRDS ${depId}${site !== depId ? ` (${site})` : ''} : pays « ${country} » sans centre Natural Earth valide`,
      },
    };
  }
  const state = cell('state');
  const county = cell('county');
  const url = cell('url') || spec.url;
  const proof = {
    kind: 'pays',
    text: site,
    query: `${depId} ${site}`,
    url,
    source: url,
    geocoder: 'Natural Earth (nom du pays) + USGS MRDS',
    matched: `${country} → ${entry.name}`,
    precision:
      "centre du pays (Natural Earth) d'après le champ « country » de la ligne MRDS ; pas le gisement",
    excerpt: [depId, site, country, state, county].filter(Boolean).join(' · '),
    field: 'country',
    country: entry.name,
    iso3: entry.iso3 || null,
  };
  return {
    point: {
      lat: Number(entry.lat),
      lon: Number(entry.lon),
      title: site,
      meta: [...spec.meta.map(cell).filter(Boolean), 'position : centre du pays (Natural Earth)'].join(' · '),
      count: 1,
      derived: true,
      basis: 'pays-derive',
      proof,
      proofs: [proof],
    },
  };
}

export async function readFull(id, { countryIndex = null } = {}) {
  const spec = SOURCES[id];
  if (!spec) throw new Error(`source inconnue : ${id}`);
  const points = [];
  const blocked = [];
  let header = null;
  let rows = 0;
  let withoutCoords = 0;
  let derivedPoints = 0;
  let index = countryIndex;
  for await (const row of csvRows(spec.url)) {
    if (!header) { header = row.map((h) => h.trim()); continue; }
    rows += 1;
    if (!row.length || (row.length === 1 && !row[0])) continue;
    const cell = (name) => {
      const index = header.indexOf(name);
      return index < 0 ? '' : String(row[index] ?? '').trim();
    };
    const lat = Number(cell(spec.lat));
    const lon = Number(cell(spec.lon));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
      withoutCoords += 1;
      if (spec.countryFallback) {
        if (!index) index = await buildCountryIndex();
        const fallback = mineralFallbackPoint({ header, row, spec, countryIndex: index });
        if (fallback.point) {
          points.push(fallback.point);
          derivedPoints += 1;
        } else {
          blocked.push(fallback.blocked);
        }
      }
      continue;
    }
    points.push({
      lat,
      lon,
      title: cell(spec.title) || cell(spec.meta[0]) || id,
      meta: spec.meta.map(cell).filter(Boolean).join(' · '),
    });
  }
  const summary = blockedSummary(blocked);
  const payload = {
    ok: true,
    id,
    label: spec.label,
    provider: spec.provider,
    sourceUrl: spec.url,
    attribution: spec.attribution,
    license: spec.license,
    unit: spec.unit,
    count: points.length,
    drawn: points.length,
    readAt: Date.now(),
    meta: {
      'Lignes lues': String(rows),
      'Sans coordonnée': String(withoutCoords),
      ...(derivedPoints ? { 'Points dérivés': String(derivedPoints) } : {}),
      ...(blocked.length ? { Bloqués: String(blocked.length) } : {}),
      Plafond: 'aucun',
    },
    ...(spec.countryFallback
      ? {
          derived: {
            at: NOW,
            method:
              "ligne MRDS sans coordonnée mais avec pays publié : centre du pays (Natural Earth) ; sinon blocage nommé",
            total: rows,
            placed: points.length,
            unmatched: blocked.length,
            points: points.length,
            derivedPoints,
            blocked: summary,
            unplacedTitles: blocked.map((item) => item.key),
            note: blocked.length
              ? `${points.length} lignes sur ${rows} posées en ${points.length} points (${derivedPoints} dérivées) ; ${blocked.length} bloquées (${summary.causes.slice(0, 3).map((item) => `${item.count} × ${item.cause}`).join(' · ')})`
              : `${points.length} lignes sur ${rows} posées en ${points.length} points (${derivedPoints} dérivées).`,
          },
        }
      : {}),
    points,
    snapshot: { entry: id, path: `data/layers/${id}.json`, writtenAt: NOW },
  };
  return payload;
}

function writeLayer(id, payload) {
  const main = { ...payload, points: undefined };
  delete main.points;
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) <= PART_BYTES) {
    fs.writeFileSync(path.join(LAYERS, `${id}.json`), body);
    return { files: 1, bytes: Buffer.byteLength(body) };
  }
  // Découpe : le principal ne porte que l'en-tête et la liste des morceaux.
  const perPart = Math.ceil(payload.points.length / Math.ceil(Buffer.byteLength(body) / PART_BYTES));
  const files = [];
  for (let start = 0, n = 1; start < payload.points.length; start += perPart, n += 1) {
    const file = `${id}.part-${String(n).padStart(2, '0')}.json`;
    const slice = { ...payload, points: undefined, count: payload.count };
    delete slice.points;
    delete slice.parts;
    fs.writeFileSync(path.join(LAYERS, file), JSON.stringify({ ...slice, points: payload.points.slice(start, start + perPart) }));
    files.push({ file, count: Math.min(perPart, payload.points.length - start) });
  }
  main.parts = files;
  fs.writeFileSync(path.join(LAYERS, `${id}.json`), JSON.stringify(main));
  return { files: files.length + 1, bytes: Buffer.byteLength(body) };
}

async function main() {
  const ids = process.argv.slice(2);
  if (!ids.length) { console.error('usage : atlas-read-complete.mjs <id…>'); process.exit(1); }
  for (const id of ids) {
    const payload = await readFull(id);
    const out = writeLayer(id, payload);
    console.log(`${id} · ${payload.count} ${payload.unit} · ${out.files} fichier(s) · ${(out.bytes / 1048576).toFixed(1)} Mo · plafond aucun`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
