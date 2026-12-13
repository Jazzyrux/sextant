#!/usr/bin/env node
/**
 * Lit le parcellaire cadastral (PCI) département par département, en entier.
 *
 *   --measure : pour chaque département, la taille exacte de l'archive publiée
 *               (HEAD) et le nombre exact de parcelles annoncé par le WFS
 *               (`resulttype=hits`, filtre `code_dep`). Aucun objet téléchargé.
 *   --read    : télécharge l'archive telle quelle dans le magasin non versionné
 *               `.gev/france/cadastre/` (la géométrie MultiPolygon d'origine est
 *               donc gardée intacte), puis la relit en flux jusqu'à la dernière
 *               parcelle ; centroïdes et mailles sont calculés sur ces parcelles.
 *   --assemble: écrit la couche publiée `fr-cadastre-parcels.json` et la maille
 *               par département à partir du manifeste réel.
 *
 * Aucun plafond : un département ne s'arrête jamais avant sa dernière parcelle.
 * Un département en échec est nommé avec son statut ; les autres continuent.
 * Un écart entre `numberMatched` et les parcelles lues est une ERREUR.
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const WFS = 'https://data.geopf.fr/wfs/ows';
const TYPENAME = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle';
const ARCHIVE = (dept) =>
  `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/${dept}/cadastre-${dept}-parcelles.json.gz`;

export const DEPARTMENTS = [
  ...Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(2, '0')),
  '2A', '2B',
  ...Array.from({ length: 75 }, (_, i) => String(i + 21).padStart(2, '0')),
  '971', '972', '973', '974', '975', '976',
];

const STORE_DIR = resolve(ROOT, '.gev/france/cadastre');
const MANIFEST = resolve(ROOT, 'public/data/layers/france/cadastre/index.json');
const CELL_DIR = resolve(ROOT, 'public/data/layers/france/cadastre/mailles');
const LAYER = resolve(ROOT, 'public/data/layers/fr-cadastre-parcels.json');
/** Maille publiée : 250 m de côté, calculée sur les seules parcelles lues. */
const GRID = 400;

const args = process.argv.slice(2);
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 && args[onlyAt + 1]
  ? new Set(args[onlyAt + 1].split(',').map((v) => v.trim().toUpperCase()).filter(Boolean))
  : null;
const budgetAt = args.indexOf('--budget');
const budgetBytes = budgetAt >= 0 ? Number(args[budgetAt + 1]) : 0;
const departments = DEPARTMENTS.filter((code) => !only || only.has(code));
const mode = args.includes('--read') ? 'read' : args.includes('--assemble') ? 'assemble' : 'measure';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Nombre exact de parcelles d'un département, annoncé par le WFS. */
async function matchedFor(dept) {
  const filter = `<Filter><PropertyIsEqualTo><PropertyName>code_dep</PropertyName><Literal>${dept}</Literal></PropertyIsEqualTo></Filter>`;
  const url =
    `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(TYPENAME)}` +
    `&COUNT=0&resulttype=hits&FILTER=${encodeURIComponent(filter)}`;
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const started = Date.now();
    try {
      const response = await fetch(url, { redirect: 'follow' });
      const text = await response.text();
      if (!response.ok) throw new Error(`WFS ${response.status}`);
      const match = text.match(/numberMatched="(\d+)"/) || text.match(/numberOfFeatures="(\d+)"/);
      if (!match) throw new Error(`WFS sans compte : ${text.slice(0, 120)}`);
      return { matched: Number(match[1]), http: response.status, seconds: (Date.now() - started) / 1000 };
    } catch (error) {
      lastError = error;
      await sleep(1200 * (attempt + 1));
    }
  }
  throw lastError;
}

/** Taille exacte et disponibilité de l'archive départementale publiée. */
async function archiveFor(dept) {
  const started = Date.now();
  const response = await fetch(ARCHIVE(dept), { method: 'HEAD', redirect: 'follow' });
  return {
    http: response.status,
    bytes: Number(response.headers.get('content-length') || 0) || null,
    contentType: response.headers.get('content-type') || null,
    finalUrl: response.url || null,
    seconds: (Date.now() - started) / 1000,
  };
}

/** Télécharge l'archive telle quelle (géométrie d'origine, sans transformation). */
async function downloadArchive(dept) {
  const response = await fetch(ARCHIVE(dept), { redirect: 'follow' });
  if (!response.ok || !response.body)
    throw new Error(`archive ${response.status} ${response.statusText}`);
  const destination = resolve(STORE_DIR, `${dept}.geojson.gz`);
  const out = createWriteStream(destination);
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (!out.write(Buffer.from(chunk))) await new Promise((done) => out.once('drain', done));
  }
  await new Promise((done, fail) => out.end((error) => (error ? fail(error) : done())));
  return { destination, bytes, http: response.status };
}

/**
 * Lit un GeoJSON FeatureCollection en flux et rend chaque `features[i]` seul.
 * Le document n'est jamais chargé entier : la découpe se fait à profondeur nulle.
 */
export async function eachFeature(path, onFeature) {
  const gunzip = createGunzip();
  const source = createReadStream(path).pipe(gunzip);
  const decoder = new TextDecoder();
  let text = '';
  let phase = 'header';
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectStart = -1;
  let count = 0;
  let bytes = 0;

  // Les caractères sont lus par leur code : `text[index]` fabrique une chaîne
  // d'un caractère par sommet, et 700 Mo de JSON en font des centaines de
  // millions. Le préfixe déjà consommé n'est coupé qu'une fois par bloc.
  for await (const chunk of source) {
    bytes += chunk.byteLength;
    text += decoder.decode(chunk, { stream: true });
    let index = 0;
    if (phase === 'header') {
      const at = text.indexOf('"features"');
      if (at === -1) {
        text = text.length > 64 ? text.slice(-64) : text;
        continue;
      }
      const bracket = text.indexOf('[', at);
      if (bracket === -1) {
        text = text.slice(at);
        continue;
      }
      text = text.slice(bracket + 1);
      phase = 'array';
      index = 0;
    }
    for (; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (inString) {
        if (escaped) escaped = false;
        else if (code === 92) escaped = true; // \\
        else if (code === 34) inString = false; // "
        continue;
      }
      if (code === 34) { inString = true; continue; }
      if (code === 123 || code === 91) { // { [
        if (depth === 0 && code === 123) objectStart = index;
        depth += 1;
        continue;
      }
      if (code === 125 || code === 93) { // } ]
        if (depth === 0) { index = text.length; break; } // fin du tableau `features`
        depth -= 1;
        if (depth === 0) {
          count += 1;
          onFeature(JSON.parse(text.slice(objectStart, index + 1)));
          objectStart = -1;
        }
        continue;
      }
    }
    if (objectStart >= 0) {
      // Le texte gardé commence à l'accolade ouvrante de la parcelle : la
      // profondeur et l'état de chaîne repartent de zéro avec lui. Sans cette
      // remise à zéro, la profondeur gardée décrit un préfixe qui n'est plus là
      // et le lecteur ne retrouve jamais la fin d'une parcelle.
      text = text.slice(objectStart);
      objectStart = 0;
      depth = 0;
      inString = false;
      escaped = false;
    } else if (phase === 'array') {
      text = '';
    }
  }
  return { count, bytes };
}

/** Centroïde et boîte d'une géométrie Polygon/MultiPolygon. */
export function geometryStats(geometry) {
  if (!geometry) return null;
  const polygons =
    geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates : null;
  if (!polygons) return null;
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  let sumLon = 0, sumLat = 0, vertices = 0;
  for (const polygon of polygons)
    for (const ring of polygon)
      for (const point of ring) {
        const lon = point[0];
        const lat = point[1];
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        sumLon += lon;
        sumLat += lat;
        vertices += 1;
      }
  if (!vertices) return null;
  return {
    lon: Number((sumLon / vertices).toFixed(6)),
    lat: Number((sumLat / vertices).toFixed(6)),
    bbox: [minLon, minLat, maxLon, maxLat].map((v) => Number(v.toFixed(6))),
    vertices,
  };
}

async function measureAll() {
  const perDepartment = [];
  for (const code of departments) {
    const entry = { code };
    try { Object.assign(entry, await archiveFor(code)); }
    catch (error) { entry.archiveError = String(error?.message || error); }
    try { Object.assign(entry, await matchedFor(code)); }
    catch (error) { entry.wfsError = String(error?.message || error); }
    perDepartment.push(entry);
    console.log(`${code} archive ${entry.http === 200 ? `${entry.bytes} o` : `http ${entry.http}`} · WFS ${entry.matched ?? '—'}`);
  }
  const summary = {
    measuredAt: new Date().toISOString(),
    source: 'Etalab/IGN — Plan cadastral informatisé (PCI), archives GeoJSON départementales',
    sourceUrl: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/',
    wfs: WFS,
    licence: 'Licence Ouverte 2.0',
    departments: perDepartment.length,
    announced: perDepartment.reduce((sum, entry) => sum + (entry.matched || 0), 0),
    archiveBytes: perDepartment.reduce((sum, entry) => sum + (entry.bytes || 0), 0),
    perDepartment,
  };
  await mkdir(dirname(MANIFEST), { recursive: true });
  await writeFile(MANIFEST, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ departments: perDepartment.length, announced: summary.announced, archiveBytes: summary.archiveBytes }, null, 2));
}

async function readAll() {
  await mkdir(STORE_DIR, { recursive: true });
  await mkdir(CELL_DIR, { recursive: true });
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  const byCode = new Map((manifest.perDepartment || []).map((entry) => [entry.code, entry]));
  const failed = new Map();
  let spent = (manifest.read || []).reduce((sum, entry) => sum + (entry.storeBytes || 0), 0);
  const read = [...(manifest.read || [])];
  const startedAt = Date.now();

  for (const code of departments) {
    if (read.some((entry) => entry.code === code)) { console.log(`${code} déjà lu`); continue; }
    if (budgetBytes && spent > budgetBytes) {
      failed.set(code, { code, reason: `budget de stockage atteint (${spent} o déjà gardés)`, at: new Date().toISOString() });
      console.log(`${code} non lu : budget de stockage atteint — blocage daté, pas un plafond de lecture`);
      continue;
    }
    const started = Date.now();
    try {
      const downloaded = await downloadArchive(code);
      const cells = new Map();
      let vertices = 0;
      let withoutGeometry = 0;
      const { count, bytes } = await eachFeature(downloaded.destination, (feature) => {
        const stats = geometryStats(feature.geometry);
        if (!stats) { withoutGeometry += 1; return; }
        vertices += stats.vertices;
        const key = `${Math.floor(stats.lon * GRID)}:${Math.floor(stats.lat * GRID)}`;
        cells.set(key, (cells.get(key) || 0) + 1);
      });
      const announced = byCode.get(code)?.matched ?? null;
      if (announced !== null && announced !== count)
        throw new Error(`numberMatched ${announced} ≠ parcelles lues ${count}`);
      const points = [...cells.entries()].map(([key, cellCount]) => {
        const [lon, lat] = key.split(':').map(Number);
        return [Number((lon / GRID).toFixed(6)), Number((lat / GRID).toFixed(6)), cellCount];
      });
      await writeFile(resolve(CELL_DIR, `${code}.json`), `${JSON.stringify(points)}\n`);
      const storeBytes = (await stat(downloaded.destination)).size;
      const entry = {
        code, announced, count, withoutGeometry, vertices,
        cells: points.length,
        archiveBytes: downloaded.bytes,
        storeBytes,
        seconds: Math.round(((Date.now() - started) / 1000) * 10) / 10,
        url: ARCHIVE(code),
        readAt: new Date().toISOString(),
      };
      read.push(entry);
      spent += storeBytes;
      console.log(`${code} ${count} parcelles lues, ${withoutGeometry} sans géométrie, ${points.length} mailles, ${downloaded.bytes} o, ${entry.seconds} s`);
    } catch (error) {
      failed.set(code, { code, reason: String(error?.message || error).slice(0, 300), at: new Date().toISOString(), seconds: Math.round(((Date.now() - started) / 1000) * 10) / 10 });
      console.log(`${code} ÉCHEC : ${failed.get(code).reason}`);
    }
  }

  const next = {
    ...manifest,
    readAt: new Date().toISOString(),
    grid: { pas: 1 / GRID, cellules: read.reduce((sum, entry) => sum + (entry.cells || 0), 0) },
    read: read.sort((a, b) => a.code.localeCompare(b.code)),
    totalRead: read.reduce((sum, entry) => sum + (entry.count || 0), 0),
    totalWithoutGeometry: read.reduce((sum, entry) => sum + (entry.withoutGeometry || 0), 0),
    storeBytes: read.reduce((sum, entry) => sum + (entry.storeBytes || 0), 0),
    failed: [...failed.values()],
    seconds: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10,
  };
  await writeFile(MANIFEST, `${JSON.stringify(next, null, 2)}\n`);
  console.log(JSON.stringify({ departmentsRead: read.length, totalRead: next.totalRead, failed: next.failed.length, seconds: next.seconds }, null, 2));
}

async function assemble() {
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8'));
  const read = manifest.read || [];
  const points = [];
  for (const entry of read) {
    const cells = JSON.parse(await readFile(resolve(CELL_DIR, `${entry.code}.json`), 'utf8'));
    for (const [lon, lat, count] of cells)
      points.push({
        lon, lat,
        count,
        title: `${count} parcelle${count > 1 ? 's' : ''} cadastrale${count > 1 ? 's' : ''} · département ${entry.code}`,
        meta: `Maille ${Math.round((1 / GRID) * 111000)} m · département ${entry.code} · parcelles de la Géoplateforme (PCI)`,
      });
  }
  const layer = {
    ok: true,
    id: 'fr-cadastre-parcels',
    label: 'Parcelles cadastrales (Plan cadastral informatisé)',
    unit: 'points',
    count: manifest.totalRead,
    sourceUrl: 'https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/',
    license: 'Licence Ouverte 2.0',
    attribution: `Plan cadastral informatisé — Parcellaire Express (PCI), archives Etalab/IGN — https://cadastre.data.gouv.fr · ${read.length} départements lus en entier le ${manifest.readAt}, ${manifest.totalRead} parcelles posées · une maille porte le compte de ses parcelles exactes`,
    readAt: Date.parse(manifest.readAt),
    grid: manifest.grid,
    points,
  };
  await writeFile(LAYER, `${JSON.stringify(layer)}\n`);
  console.log(JSON.stringify({ layer: LAYER, count: layer.count, points: points.length, departments: read.length, bytes: (await stat(LAYER)).size }, null, 2));
}

// Le module peut être importé par un autre script sans lancer de passe.
const lanceDirectement =
  Boolean(process.argv[1]) && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href;
if (lanceDirectement) {
  if (mode === 'read') await readAll();
  else if (mode === 'assemble') await assemble();
  else await measureAll();
}
