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

async function main() {
  const [routesText, airportsText] = await Promise.all([
    read(ROUTES, 'OpenFlights routes.dat'),
    read(AIRPORTS, 'OpenFlights airports.dat'),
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

  const pairs = new Map();
  let rows = 0;
  let unplaced = 0;
  let completed = 0;
  for (const line of routesText.split('\n')) {
    if (!line.trim()) continue;
    rows += 1;
    const row = csvLine(line);
    const from = airports.get(Number(row[3])) || completions.get(row[2]);
    const to = airports.get(Number(row[5])) || completions.get(row[4]);
    if (!from || !to) {
      unplaced += 1;
      continue;
    }
    if (from.completion || to.completion) completed += 1;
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
      const proof = from.completion || to.completion;
      if (proof) {
        arc.proof = proof;
        arc.completedAirport = from.completion ? from.iata : to.iata;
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
      '4 aéroports absents d’OpenFlights (MLH, CFK, MCM, TZL) complétés par OurAirports (domaine public), preuve dans la fiche',
    license: 'ODbL 1.0 (OpenFlights)',
    sourceUrl: ROUTES,
    features,
    meta: {
      'Lignes publiées': String(rows),
      'Couples départ/arrivée': String(pairs.size),
      'Lignes sans aéroport localisé': String(unplaced),
      'Lignes localisées par complément': String(completed),
      'Aéroports complétés': String(completions.size),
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
