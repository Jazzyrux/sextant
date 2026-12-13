/**
 * Le magasin compact de la BAN — la France entière, département par département.
 *
 * La BAN publie un fichier CSV par département (96 métropolitains et 6
 * d'outre-mer). Une couche qui lit tout ne peut pas garder 27 millions de
 * points dans un JSON : ce module écrit, pour chaque département, un fichier
 * de géométrie à enregistrements fixes, trié par latitude puis longitude, et
 * un fichier de dictionnaires. Le serveur lit un département entier et sert
 * une fenêtre (`bbox`), une page (`limit`, `offset`) ou une agrégation par
 * maille (`grid`) calculée sur les points réels. Le magasin est un cache non
 * versionné (`.gev/`), retrouvé par son index `manifest.json`.
 *
 * Aucun point n'est inventé : une ligne sans coordonnée publiée est comptée
 * dans `sansCoordonnee`, jamais posée.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { splitCsvLine } from './csv.mjs';
import { fetchTextMaybeGzip } from './http.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..',
);
// lon, lat (entiers 1e-6), voie, numéro+répétition, type ; 20 octets alignés.
const RECORD_BYTES = 20;

export const BAN_BASE_URL =
  'https://adresse.data.gouv.fr/data/ban/adresses/latest/csv';

/** 96 départements métropolitains, puis les 6 départements d'outre-mer. */
export const BAN_DEPARTMENTS = Object.freeze([
  ...Array.from({ length: 19 }, (_, index) => String(index + 1).padStart(2, '0')),
  '2A',
  '2B',
  ...Array.from({ length: 75 }, (_, index) => String(index + 21)),
  '971',
  '972',
  '973',
  '974',
  '975',
  '976',
]);

export function banStoreDir(dir = null) {
  return path.resolve(
    dir || process.env.GEV_BAN_STORE || path.join(ROOT, '.gev', 'pipeline', 'atlas', 'ban'),
  );
}

function departmentFile(dir, code, extension) {
  return path.join(dir, `${code}.${extension}`);
}

/** L'index du magasin, ou `null` s'il n'a jamais été construit. */
export function readBanManifest(dir = banStoreDir()) {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(banStoreDir(dir), 'manifest.json'), 'utf8'),
    );
    return manifest?.schema === 'ban-store/1' && Array.isArray(manifest.departments)
      ? manifest
      : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, file);
}

function writeManifest(dir, manifest) {
  writeJsonAtomic(path.join(dir, 'manifest.json'), manifest);
}

/** Le nom du fichier lu par département, pour que le relevé le nomme. */
export function banResourceUrl(code) {
  return `${BAN_BASE_URL}/adresses-${encodeURIComponent(code)}.csv.gz`;
}

/** Lit un CSV BAN ligne par ligne : un en-tête, puis une visite par ligne. */
function visitRows(text, visit) {
  let header = null;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cells = splitCsvLine(raw, ';');
    if (!header) {
      header = cells.map((cell) => cell.trim());
      continue;
    }
    const row = {};
    for (let index = 0; index < header.length; index += 1)
      row[header[index]] = (cells[index] ?? '').trim();
    visit(row);
  }
}

function dictionaryId(map, list, key) {
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const id = list.length;
  list.push(key);
  map.set(key, id);
  return id;
}

function growBuffer(buffer, used) {
  const next = Buffer.alloc(Math.max(buffer.length * 2, used + RECORD_BYTES));
  buffer.copy(next, 0, 0, used);
  return next;
}

/**
 * Lit un département entier et écrit ses deux fichiers. Rien n'est coupé : le
 * fichier est lu jusqu'à sa dernière ligne.
 */
async function buildDepartment(code, { dir, fetchImpl, maxBytes }) {
  const started = Date.now();
  const text = await fetchTextMaybeGzip(banResourceUrl(code), {
    fetchImpl,
    maxBytes,
  });
  const communes = [];
  const communeIds = new Map();
  const streets = []; // [nom_voie, communeId]
  const streetIds = new Map();
  const numeros = [];
  const numeroIds = new Map();
  const types = [];
  const typeIds = new Map();
  let buffer = Buffer.alloc(RECORD_BYTES * 4096);
  let used = 0;
  let count = 0;
  let sansCoordonnee = 0;
  let minLat = 90;
  let maxLat = -90;
  let minLon = 180;
  let maxLon = -180;

  visitRows(text, (row) => {
    const lon = Number(row.lon);
    const lat = Number(row.lat);
    if (
      row.lon === '' ||
      row.lat === '' ||
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180 ||
      (Math.abs(lat) < 1e-3 && Math.abs(lon) < 1e-3)
    ) {
      sansCoordonnee += 1;
      return;
    }
    const insee = row.code_insee || null;
    const commune = insee
      ? dictionaryId(
          communeIds,
          communes,
          [insee, row.nom_commune || '', row.code_postal || ''].join('\u0000'),
        )
      : 0xffffffff;
    const street = dictionaryId(
      streetIds,
      streets,
      `${commune}\u0000${row.nom_voie || ''}`,
    );
    // Le numéro et sa répétition (« 12 bis ») forment une seule valeur : la
    // source en publie parfois des milliers, et rien ne doit être perdu.
    const numero = dictionaryId(
      numeroIds,
      numeros,
      `${row.numero || ''}\u0000${row.rep || ''}`,
    );
    const type = dictionaryId(typeIds, types, row.type_position || '');
    if (types.length > 0xff)
      throw new Error(`${code} : plus de 255 types d'adresse distincts`);
    if (used + RECORD_BYTES > buffer.length) buffer = growBuffer(buffer, used);
    const lonE6 = Math.round(lon * 1e6);
    const latE6 = Math.round(lat * 1e6);
    buffer.writeInt32LE(lonE6, used);
    buffer.writeInt32LE(latE6, used + 4);
    buffer.writeUInt32LE(street, used + 8);
    buffer.writeUInt32LE(numero, used + 12);
    buffer.writeUInt8(type, used + 16);
    used += RECORD_BYTES;
    count += 1;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  });

  // Les enregistrements sont triés par latitude puis longitude : une fenêtre
  // se lit par recherche dichotomique, sans parcourir la France entière.
  const order = new Uint32Array(count);
  for (let index = 0; index < count; index += 1) order[index] = index;
  order.sort(
    (left, right) =>
      buffer.readInt32LE(left * RECORD_BYTES + 4) -
        buffer.readInt32LE(right * RECORD_BYTES + 4) ||
      buffer.readInt32LE(left * RECORD_BYTES) -
        buffer.readInt32LE(right * RECORD_BYTES),
  );
  const sorted = Buffer.alloc(count * RECORD_BYTES);
  for (let index = 0; index < count; index += 1) {
    buffer.copy(
      sorted,
      index * RECORD_BYTES,
      order[index] * RECORD_BYTES,
      order[index] * RECORD_BYTES + RECORD_BYTES,
    );
  }

  const binFile = departmentFile(dir, code, 'bin');
  const jsonFile = departmentFile(dir, code, 'json');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(binFile, sorted);
  writeJsonAtomic(jsonFile, {
    code,
    count,
    sansCoordonnee,
    bounds: [minLon, minLat, maxLon, maxLat],
    communes: communes.map((entry) => entry.split('\u0000')),
    streets: streets.map((entry) => {
      const split = entry.indexOf('\u0000');
      return [entry.slice(split + 1), Number(entry.slice(0, split))];
    }),
    numeros,
    types,
    builtAt: new Date().toISOString(),
    bytes: sorted.length,
    resourceUrl: banResourceUrl(code),
  });

  return {
    code,
    count,
    sansCoordonnee,
    streets: streets.length,
    communes: communes.length,
    bytes: sorted.length,
    bounds: [minLon, minLat, maxLon, maxLat],
    resourceUrl: banResourceUrl(code),
    builtAt: new Date().toISOString(),
    seconds: Math.round((Date.now() - started) / 100) / 10,
  };
}

/**
 * Construit le magasin pour les départements demandés. Un département en
 * échec est inscrit dans `failed` avec son motif et sa date, et les autres
 * continuent — un département absent est un incident, pas la règle.
 */
export async function buildBanStore({
  dir = banStoreDir(),
  fetchImpl = globalThis.fetch,
  departments = BAN_DEPARTMENTS,
  maxBytes = 512 * 1024 * 1024,
  force = false,
  onDepartment = null,
} = {}) {
  const target = banStoreDir(dir);
  fs.mkdirSync(target, { recursive: true });
  const previous = readBanManifest(target);
  const done = new Map(
    (previous?.departments || []).map((entry) => [entry.code, entry]),
  );
  const manifest = {
    schema: 'ban-store/1',
    source: 'Base Adresse Nationale — adresses/latest',
    datasetUrl: 'https://adresse.data.gouv.fr/data/ban/adresses/latest/',
    startedAt: previous?.startedAt || new Date().toISOString(),
    builtAt: null,
    departments: [],
    failed: [],
    count: 0,
    sansCoordonnee: 0,
  };
  for (const code of departments) {
    const existing = done.get(code);
    if (!force && existing && Number(existing.count) >= 0) {
      manifest.departments.push(existing);
      manifest.count += Number(existing.count) || 0;
      manifest.sansCoordonnee += Number(existing.sansCoordonnee) || 0;
      onDepartment?.(existing, true);
      continue;
    }
    try {
      const entry = await buildDepartment(code, { dir: target, fetchImpl, maxBytes });
      manifest.departments.push(entry);
      manifest.count += entry.count;
      manifest.sansCoordonnee += entry.sansCoordonnee;
      onDepartment?.(entry, false);
    } catch (error) {
      const failure = {
        code,
        error: String(error?.message || error).slice(0, 240),
        at: new Date().toISOString(),
      };
      manifest.failed.push(failure);
      onDepartment?.(failure, false);
    }
    writeManifest(target, manifest);
  }
  manifest.departments.sort((left, right) => String(left.code).localeCompare(String(right.code), 'fr'));
  manifest.builtAt = new Date().toISOString();
  manifest.bytes = manifest.departments.reduce(
    (sum, entry) => sum + (Number(entry.bytes) || 0),
    0,
  );
  writeManifest(target, manifest);
  return manifest;
}

function lowerBoundLat(bin, count, minLatE6) {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (bin.readInt32LE(middle * RECORD_BYTES + 4) < minLatE6) low = middle + 1;
    else high = middle;
  }
  return low;
}

function insideModuleBounds(bounds, box) {
  if (!box || !Array.isArray(bounds) || bounds.length !== 4) return true;
  const [west, south, east, north] = box;
  const [minLon, minLat, maxLon, maxLat] = bounds;
  if (!(maxLat >= south && minLat <= north)) return false;
  if (west <= east) return maxLon >= west && minLon <= east;
  return maxLon >= west || minLon <= east;
}

function addressLabel({ numero, rep, name }) {
  const head = [numero, rep].filter(Boolean).join(' ');
  return [head, name].filter(Boolean).join(' ').trim();
}

/**
 * Sert les points d'une fenêtre, d'une page ou d'une maille. `total` compte
 * les points qui répondent au filtre, `plotted` ceux de cette réponse. La
 * maille est calculée sur les points réels, jamais stockée comme une couche.
 */
export function queryBanPoints({
  dir = banStoreDir(),
  layer = {},
  bbox = null,
  limit = 5000,
  offset = 0,
  grid = null,
  category = null,
  manifest = null,
} = {}) {
  const target = banStoreDir(dir);
  const index = manifest || readBanManifest(target);
  if (!index) throw new Error('magasin BAN absent : lancer npm run ban:build');
  const box =
    Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : null;
  if (box && box.some((value) => !Number.isFinite(value)))
    throw new Error('bbox invalide');
  // Aucun plafond caché : le demandeur dit combien de points il veut, et le
  // magasin les rend. Le plafond de 200 000 cellules qui vivait ici élargissait
  // la maille publiée de 500 m à 2 km sans que personne ne le voie.
  const cap = Math.max(1, Math.floor(Number(limit) || 5000));
  const start = Math.max(0, Number(offset) || 0);
  const step = grid === null || grid === undefined ? null : Number(grid);
  if (step !== null && !(step > 0)) throw new Error('maille invalide');
  const stepE6 = step === null ? null : Math.round(step * 1e6);
  const points = [];
  const cells = new Map();
  let matching = 0;
  const complete = !box && !category && step === null;

  for (const department of index.departments) {
    if (!department?.count) continue;
    if (!insideModuleBounds(department.bounds, box)) continue;
    const meta = JSON.parse(
      fs.readFileSync(departmentFile(target, department.code, 'json'), 'utf8'),
    );
    const bin = fs.readFileSync(departmentFile(target, department.code, 'bin'));
    const count = Math.min(Number(meta.count) || 0, Math.floor(bin.length / RECORD_BYTES));
    const southE6 = box ? Math.round(box[1] * 1e6) : -Infinity;
    const northE6 = box ? Math.round(box[3] * 1e6) : Infinity;
    const westE6 = box ? Math.round(box[0] * 1e6) : -Infinity;
    const eastE6 = box ? Math.round(box[2] * 1e6) : Infinity;
    let indexRecord = box ? lowerBoundLat(bin, count, southE6) : 0;
    for (; indexRecord < count; indexRecord += 1) {
      const base = indexRecord * RECORD_BYTES;
      const latE6 = bin.readInt32LE(base + 4);
      if (latE6 > northE6) break;
      const lonE6 = bin.readInt32LE(base);
      if (box) {
        if (latE6 < southE6) continue;
        // Une fenêtre qui franchit l'antiméridien est lue en deux morceaux.
        const lonInside =
          westE6 <= eastE6
            ? lonE6 >= westE6 && lonE6 <= eastE6
            : lonE6 >= westE6 || lonE6 <= eastE6;
        if (!lonInside) continue;
      }
      const type = meta.types[bin.readUInt8(base + 16)] || null;
      if (category && type !== category) continue;
      matching += 1;
      if (stepE6) {
        const cellLat = Math.floor(latE6 / stepE6);
        const cellLon = Math.floor(lonE6 / stepE6);
        const key = `${cellLat}:${cellLon}`;
        const cell = cells.get(key) || {
          lat: (cellLat + 0.5) * step,
          lon: (cellLon + 0.5) * step,
          count: 0,
          categories: {},
        };
        cell.count += 1;
        if (type) cell.categories[type] = (cell.categories[type] || 0) + 1;
        cells.set(key, cell);
        continue;
      }
      if (matching <= start) continue;
      if (points.length >= cap) {
        if (complete) {
          matching = Number(index.count) || matching;
          return {
            total: matching,
            matching,
            plotted: points.length,
            offset: start,
            limit: cap,
            grid: null,
            hasMore: matching > start + points.length,
            points,
          };
        }
        continue;
      }
      const street = meta.streets[bin.readUInt32LE(base + 8)] || ['', 0xffffffff];
      const commune = meta.communes[street[1]] || null;
      const [numero = '', rep = ''] = (
        meta.numeros[bin.readUInt32LE(base + 12)] || ''
      ).split('\u0000');
      const name = street[0] || null;
      points.push({
        id: `${layer.id || 'fr-ban-adresses'}:${department.code}:${indexRecord}`,
        layerId: layer.id || 'fr-ban-adresses',
        layerLabel: layer.label || 'Adresses de la Base Adresse Nationale',
        indicatorId: layer.indicator || null,
        sourceLayerId: layer.id || 'fr-ban-adresses',
        level: layer.level || 3,
        levelLabel: layer.levelLabel || 'Site',
        theme: layer.theme || 'administrations',
        country: 'FR',
        countryLabel: 'France',
        area: commune ? `${commune[1]} (${department.code})` : department.code,
        name,
        label:
          addressLabel({ numero, rep, name }) ||
          `Adresse ${department.code} · ${indexRecord + 1}`,
        category: type,
        street: name,
        locality: commune?.[1] || null,
        postcode: commune?.[2] || null,
        notes: commune ? [`code_insee: ${commune[0]}`, `numero: ${numero}${rep ? ` ${rep}` : ''}`] : [],
        metrics: {},
        lat: latE6 / 1e6,
        lon: lonE6 / 1e6,
        positionBasis: 'published-point',
        positionEstimated: false,
        positionSource: null,
        source: layer.dataset || 'Base Adresse Nationale',
        sourceUrl: layer.datasetUrl || null,
        resourceUrl: meta.resourceUrl,
        licence: layer.licence || 'Licence Ouverte 2.0 (Etalab)',
        portal: layer.portal || 'https://adresse.data.gouv.fr',
        fetchedAt: meta.builtAt || null,
      });
    }
  }

  if (stepE6) {
    const aggregated = [...cells.values()].map((cell, position) => ({
      id: `ban-grid:${cell.lat}:${cell.lon}:${position}`,
      layerId: layer.id || 'fr-ban-adresses',
      layerLabel: layer.label || 'Adresses de la Base Adresse Nationale',
      indicatorId: layer.indicator || null,
      sourceLayerId: layer.id || 'fr-ban-adresses',
      level: layer.level || 3,
      levelLabel: layer.levelLabel || 'Site',
      theme: layer.theme || 'administrations',
      country: 'FR',
      countryLabel: 'France',
      area: 'France entière',
      name: `${cell.count} adresses`,
      label: `${cell.count} adresses · maille ${step * 1000} m`,
      category: null,
      categories: cell.categories,
      count: cell.count,
      grid: step,
      lat: cell.lat,
      lon: cell.lon,
      positionBasis: 'grid-cell-centre',
      positionEstimated: true,
      source: layer.dataset || 'Base Adresse Nationale',
      sourceUrl: layer.datasetUrl || null,
      resourceUrl: null,
      licence: layer.licence || 'Licence Ouverte 2.0 (Etalab)',
      portal: layer.portal || 'https://adresse.data.gouv.fr',
      fetchedAt: index.builtAt || null,
    }));
    aggregated.sort((left, right) => right.count - left.count);
    return {
      total: matching,
      matching,
      plotted: Math.min(aggregated.length, cap),
      offset: start,
      limit: cap,
      grid: step,
      hasMore: aggregated.length > start + cap,
      points: aggregated.slice(start, start + cap),
    };
  }

  return {
    total: matching,
    matching,
    plotted: points.length,
    offset: start,
    limit: cap,
    grid: null,
    hasMore: matching > start + points.length,
    points,
  };
}
