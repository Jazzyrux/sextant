/**
 * Gestes GeoJSON partagés par les couches thématiques du pipeline.
 *
 * `places.mjs` et `defibrillators.mjs` recopiaient les mêmes lectures : un champ
 * texte, un repli d'accents, les features d'une réponse, un corps refusé
 * au-delà d'un plafond, un cache écrit sans laisser de fichier à moitié rempli.
 * Ils viennent d'ici.
 */

import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

export function textOf(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function pick(properties, keys = []) {
  for (const key of keys) {
    const value = textOf(properties?.[key]);
    if (value) return value;
  }
  return '';
}

export function pickAll(properties, keys = []) {
  const values = [];
  for (const key of keys) {
    const value = textOf(properties?.[key]);
    if (value && !values.includes(value)) values.push(value);
  }
  return values.join(' · ');
}

export function fold(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slug(value, fallback = 'point') {
  return fold(value).replace(/\s+/g, '-').slice(0, 120) || fallback;
}

export function featuresOf(payload) {
  if (!payload || typeof payload !== 'object') return [];
  if (payload.type === 'FeatureCollection' && Array.isArray(payload.features))
    return payload.features;
  if (payload.type === 'Feature') return [payload];
  if (Array.isArray(payload)) return payload.flatMap(featuresOf);
  return [];
}

/** Le corps d'une ressource GeoJSON, refusé au-delà du plafond. */
export async function fetchGeojsonText(
  url,
  {
    fetchImpl = globalThis.fetch,
    userAgent,
    maxBytes = MAX_BYTES,
    timeoutMs = FETCH_TIMEOUT_MS,
  } = {},
) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      Accept: 'application/geo+json, application/json, */*',
      'User-Agent': userAgent,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes)
    throw new Error(
      `fichier de ${Math.round(declared / (1024 * 1024))} Mo (plafond ${Math.round(maxBytes / (1024 * 1024))} Mo)`,
    );
  const body = await response.text();
  if (Buffer.byteLength(body) > maxBytes)
    throw new Error('fichier au-delà du plafond');
  return body;
}

/** Premier point de chaque identifiant, et le nombre d'écartés. */
export function uniquePoints(points) {
  const unique = new Map();
  let duplicates = 0;
  for (const point of points) {
    if (unique.has(point.id)) {
      duplicates += 1;
      continue;
    }
    unique.set(point.id, point);
  }
  return { points: [...unique.values()], duplicates };
}

/** Écrit le snapshot par un temporaire nommé par pid, puis un rename. */
export function writeSnapshotAtomic(file, snapshot) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(snapshot));
  fs.renameSync(temporary, file);
}
