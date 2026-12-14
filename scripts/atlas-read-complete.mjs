#!/usr/bin/env node
/**
 * Relit une source tabulaire ENTIÈRE et écrit le relevé complet.
 *
 * Aucun plafond : le lecteur avale le fichier ligne par ligne, garde chaque
 * objet qui porte une coordonnée, et n'écrit pas de `limite`. Si le JSON dépasse
 * un seuil, il est découpé en morceaux et le fichier principal porte la liste
 * `parts[].file` ; le front lit le principal puis chaque morceau.
 *
 *   node scripts/atlas-read-complete.mjs minerals renewable-installations
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

async function readFull(id) {
  const spec = SOURCES[id];
  if (!spec) throw new Error(`source inconnue : ${id}`);
  const points = [];
  let header = null;
  let rows = 0;
  let withoutCoords = 0;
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
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) { withoutCoords += 1; continue; }
    points.push({
      lat,
      lon,
      title: cell(spec.title) || cell(spec.meta[0]) || id,
      meta: spec.meta.map(cell).filter(Boolean).join(' · '),
    });
  }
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
      Plafond: 'aucun',
    },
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

const ids = process.argv.slice(2);
if (!ids.length) { console.error('usage : atlas-read-complete.mjs <id…>'); process.exit(1); }
for (const id of ids) {
  const payload = await readFull(id);
  const out = writeLayer(id, payload);
  console.log(`${id} · ${payload.count} ${payload.unit} · ${out.files} fichier(s) · ${(out.bytes / 1048576).toFixed(1)} Mo · plafond aucun`);
}
