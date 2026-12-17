#!/usr/bin/env node
/**
 * Trajets : une source qui ne publie que le départ et l'arrivée.
 *
 * OpenFlights publie une ligne par liaison aérienne : deux aéroports, jamais de
 * tracé. Le lecteur de géométrie dessine donc un arc réel entre les deux
 * extrémités (`deriveArc`), et chaque objet porte `derived: true` : la fiche
 * dit que le tracé est dérivé des deux extrémités, jamais qu'il est mesuré.
 *
 * La lecture est faite une fois, entière, et mise en cache dans le dépôt :
 * `public/data/layers/trajets.json`. Un couple départ/arrivée est dessiné une
 * fois, même si plusieurs compagnies le publient ; ce n'est pas une coupe, le
 * tracé est le même.
 *
 *   node scripts/fetch-trajets.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveArc, layerPayload } from '../services/pipeline/geometry/index.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const OUT = resolve(root, 'public/data/layers/trajets.json');
const ROUTES =
  'https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat';
const AIRPORTS =
  'https://raw.githubusercontent.com/jpatokal/openflights/master/data/airports.dat';
const OURAIRPORTS = 'https://davidmegginson.github.io/ourairports-data/airports.csv';
const COMPLETIONS = resolve(root, 'data/france/trajets-completions.json');
// 32 points intermédiaires suffisent pour qu'un arc suive la sphère à l'écran,
// et chaque point est un vrai sommet du tracé : aucun n'est un échantillon
// jeté, tous sont dessinés.
const ARC_STEPS = 32;

/** Une ligne CSV, guillemets compris, sans dépendance. */
function csvLine(line) {
  const fields = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      fields.push(value);
      value = '';
    } else value += char;
  }
  fields.push(value);
  return fields;
}

async function read(url, label) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)' },
  });
  if (!response.ok) throw new Error(`${label} : HTTP ${response.status}`);
  const text = await response.text();
  console.log(`${label} · HTTP ${response.status} · ${Buffer.byteLength(text)} octets`);
  return text;
}

function parseOurAirports(text) {
  const lines = String(text || '').split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const headers = csvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const rows = [];
  for (const line of lines.slice(1)) {
    const values = csvLine(line);
    const row = Object.fromEntries(headers.map((h, i) => [h, values[i] ?? '']));
    const lat = Number(row.latitude_deg);
    const lon = Number(row.longitude_deg);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    rows.push({ row, line, lat, lon });
  }
  return rows;
}

async function main() {
  const [routesText, airportsText, ourAirportsText] = await Promise.all([
    read(ROUTES, 'OpenFlights routes.dat'),
    read(AIRPORTS, 'OpenFlights airports.dat'),
    read(OURAIRPORTS, 'OurAirports airports.csv'),
  ]);

  // Les aéroports : identifiant OpenFlights → nom, code, coordonnées.
  const airports = new Map();
  for (const line of airportsText.split('\n')) {
    if (!line.trim()) continue;
    const row = csvLine(line);
    const id = Number(row[0]);
    const lat = Number(row[6]);
    const lon = Number(row[7]);
    if (!Number.isFinite(id) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    airports.set(id, {
      id,
      name: row[1],
      city: row[2],
      country: row[3],
      iata: row[4] === '\\N' ? '' : row[4],
      icao: row[5] === '\\N' ? '' : row[5],
      lat,
      lon,
    });
  }

  // Trois aéroports desservis par des lignes françaises manquent dans
  // airports.dat (identifiant `\\N` côté routes.dat) : OurAirports les publie,
  // avec leur preuve (URL, extrait, lieu, précision, chemin) dans le fichier
  // de compléments versionné. Aucun autre aéroport n'est complété.
  const completions = new Map();
  if (existsSync(COMPLETIONS)) {
    const complement = JSON.parse(readFileSync(COMPLETIONS, 'utf8'));
    for (const entry of complement.airports || []) {
      const airport = {
        id: entry.id,
        name: entry.name,
        city: entry.city,
        country: entry.country,
        iata: entry.iata,
        icao: entry.icao || '',
        lat: entry.lat,
        lon: entry.lon,
        completion: entry.proof,
      };
      completions.set(entry.code, airport);
    }
  }

  // OurAirports : rapprochement des codes IATA qu'OpenFlights ne résout pas,
  // avec la preuve de la ligne CSV (ident, local_code, keywords). Un aéroport
  // fermé n'est retenu que s'il n'existe aucun aéroport ouvert pour ce code.
  const regionNames = (() => {
    try { return new Intl.DisplayNames(['fr'], { type: 'region' }); } catch { return null; }
  })();
  const openBy = { keyword: new Map(), iata: new Map(), local: new Map(), ident: new Map() };
  const closedBy = { keyword: new Map(), iata: new Map(), local: new Map(), ident: new Map() };
  const addIndex = (map, code, value) => {
    const key = String(code || '').trim().toUpperCase();
    if (key && key.length >= 3 && !map.has(key)) map.set(key, value);
  };
  for (const { row, line, lat, lon } of parseOurAirports(ourAirportsText)) {
    const countryCode = String(row.iso_country || '').trim().toUpperCase();
    const country = (countryCode && regionNames?.of(countryCode)) || countryCode || null;
    const airport = {
      id: `oa-${row.id}`,
      name: row.name || row.ident || row.id,
      city: row.municipality || '',
      country,
      countryCode,
      iata: String(row.iata_code || '').trim().toUpperCase() || String(row.local_code || '').trim().toUpperCase(),
      icao: String(row.ident || '').trim().toUpperCase(),
      lat,
      lon,
      ourAirports: {
        ident: row.ident || null,
        type: row.type || null,
        localCode: row.local_code || null,
        gpsCode: row.gps_code || null,
        keywords: row.keywords || null,
        isoCountry: countryCode || null,
      },
      proof: {
        kind: 'web-research',
        url: OURAIRPORTS,
        excerpt: line,
        source: 'OurAirports — airports.csv (domaine public)',
        location: `${row.municipality || row.name || ''} (${row.iso_region || countryCode || '?'}), ${country || countryCode || '?'}`.trim(),
        precision: 'coordonnées publiées (latitude_deg, longitude_deg) ; code rapproché par iata_code, keywords, local_code, gps_code ou ident',
        path: `ligne CSV id=${row.id}, ident=${row.ident}, local_code=${row.local_code || ''}, keywords=${row.keywords || ''}`,
      },
    };
    const target = String(row.type || '').toLowerCase() === 'closed' ? closedBy : openBy;
    addIndex(target.iata, row.iata_code, airport);
    addIndex(target.local, row.local_code, airport);
    addIndex(target.local, row.gps_code, airport);
    addIndex(target.ident, row.ident, airport);
    for (const token of String(row.keywords || '').split(/[\s,;]+/)) addIndex(target.keyword, token, airport);
  }
  const resolveOurAirports = (code) => {
    const key = String(code || '').trim().toUpperCase();
    if (!key || key === '\\N') return null;
    for (const maps of [openBy, closedBy]) {
      const hit = maps.keyword.get(key) || maps.iata.get(key) || maps.local.get(key) || maps.ident.get(key);
      if (hit) return hit;
    }
    return null;
  };

  const pairs = new Map();
  const ourAirportsUsed = new Set();
  let rows = 0;
  let unplaced = 0;
  let completed = 0;
  let ourAirportsLines = 0;
  for (const line of routesText.split('\n')) {
    if (!line.trim()) continue;
    rows += 1;
    const row = csvLine(line);
    let from = airports.get(Number(row[3])) || completions.get(row[2]) || resolveOurAirports(row[2]);
    let to = airports.get(Number(row[5])) || completions.get(row[4]) || resolveOurAirports(row[4]);
    if (!from || !to) {
      unplaced += 1;
      continue;
    }
    if (from.completion || to.completion) completed += 1;
    if (from.ourAirports || to.ourAirports) {
      ourAirportsLines += 1;
      if (from.ourAirports) ourAirportsUsed.add(from.id);
      if (to.ourAirports) ourAirportsUsed.add(to.id);
    }
    const key = `${from.id}->${to.id}`;
    if (pairs.has(key)) continue;
    pairs.set(key, { from, to });
  }

  const features = [];
  for (const { from, to } of pairs.values()) {
    const title = `${from.iata || from.icao || from.id} → ${to.iata || to.icao || to.id}`;
    const arc = deriveArc(
      { lon: from.lon, lat: from.lat },
      { lon: to.lon, lat: to.lat },
      {
        steps: ARC_STEPS,
        kind: 'route',
        id: `${from.id}-${to.id}`,
        title,
        source: 'OpenFlights, route aérienne publiée (ODbL 1.0) — tracé dérivé des deux extrémités',
        facts: {
          airports: [
            { iata: from.iata, name: from.name, city: from.city, country: from.country },
            { iata: to.iata, name: to.name, city: to.city, country: to.country },
          ],
        },
      },
    );
    if (arc) {
      const proof = from.completion || to.completion || from.proof || to.proof;
      if (proof) {
        arc.proof = proof;
        if (from.completion || to.completion) arc.completedAirport = from.completion ? from.iata : to.iata;
        const ours = from.ourAirports || to.ourAirports;
        if (ours) {
          arc.ourAirportsAirport = { iata: (from.ourAirports ? from : to).iata || null, ident: ours.ident, localCode: ours.localCode, type: ours.type };
        }
      }
      features.push(arc);
    }
  }

  const payload = layerPayload({
    id: 'trajets',
    label: 'Trajets',
    family: 'route',
    provider: 'OpenFlights',
    attribution:
      'OpenFlights (openflights.org), ODbL 1.0 — arcs dérivés des deux aéroports de chaque liaison ; ' +
      '4 aéroports absents d’OpenFlights (MLH, CFK, MCM, TZL) complétés par OurAirports (domaine public) et codes restants rapprochés par OurAirports (iata_code, keywords, local_code, gps_code, ident), preuve dans la fiche',
    license: 'ODbL 1.0 (OpenFlights)',
    sourceUrl: ROUTES,
    features,
    meta: {
      'Lignes publiées': String(rows),
      'Couples départ/arrivée': String(pairs.size),
      'Lignes sans aéroport localisé': String(unplaced),
      'Lignes localisées par complément': String(completed),
      'Aéroports complétés': String(completions.size),
      'Lignes rapprochées OurAirports': String(ourAirportsLines),
      'Aéroports rapprochés OurAirports': String(ourAirportsUsed.size),
      'Aéroports rapprochés OurAirports utilisés': [...ourAirportsUsed].sort().join(',') || 'aucun',
      'Tracé': `arc géodésique, ${ARC_STEPS + 1} sommets, dérivé des deux extrémités`,
    },
  });
  const text = `${JSON.stringify(payload)}\n`;
  await writeFile(OUT, text);
  console.log(
    `trajets.json · ${payload.count} objets · ${payload.vertices} sommets · ${Buffer.byteLength(text)} octets`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
