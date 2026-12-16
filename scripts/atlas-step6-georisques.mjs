#!/usr/bin/env node
/**
 * Étape 6 — corriger la maille (0,0) de `fr-georisques-risks`.
 *
 * La source WFS officielle Géorisques publie un établissement
 * (`ms:ETABLISSEMENTS_POLLUEURS`) avec une géométrie littéralement [0,0] et un
 * code postal 61340. On relit cet objet à la source, on documente sa
 * coordonnée d'origine [0,0], et on pose la maille au centroïde des communes
 * publiées par l'API officielle `geo.api.gouv.fr` pour ce code postal.
 *
 * Le relevé et le maillage de base `atlas-zones/base/fr-georisques-risks/`
 * sont mis à jour ensemble : la cellule (0,0) disparaît et la cellule corrigée
 * est ajoutée, sans changement du nombre d'objets posés.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYER = path.join(ROOT, 'public/data/layers/fr-georisques-risks.json');
const BASE = path.join(ROOT, 'public/data/atlas-zones/base/fr-georisques-risks');
const CACHE = path.join(ROOT, '.gev/step6/georisques');
const UA = 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)';
const WFS_FORMAT = 'application/json; subtype=geojson; charset=utf-8';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

const valid = (point) =>
  Number.isFinite(point?.lat) && Number.isFinite(point?.lon) &&
  Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180 &&
  (Math.abs(point.lat) > 0.0001 || Math.abs(point.lon) > 0.0001);

async function cachedJson(file, loader) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    const value = await loader();
    await fsp.writeFile(file, JSON.stringify(value));
    return value;
  }
}

async function fetchJson(url, attempts = 4) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json, application/geo+json', 'User-Agent': UA },
        signal: AbortSignal.timeout(90000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status} ${text.slice(0, 120)}`);
      return JSON.parse(text);
    } catch (error) {
      lastError = error;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw lastError;
}

function round(value, decimals = 4) {
  return Number(Number(value).toFixed(decimals));
}

function makeProof(fields) {
  const proof = {};
  for (const key of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
    proof[key] = String(fields[key] ?? '').trim() || '—';
  }
  return proof;
}

function ensureAllProofs(payload, points) {
  let added = 0;
  const url = payload.sourceUrl || 'https://www.georisques.gouv.fr/services';
  const source = 'Géorisques — WFS ouvert, Licence Ouverte 2.0';
  for (const point of points) {
    if (point.proof && point.proof.kind !== 'maille' && Array.isArray(point.proofs) && point.proofs.length) continue;
    const title = String(point.title || `${point.count || 1} zone(s) de risque ponctuelle`);
    const proof = makeProof({
      kind: 'maille',
      text: title,
      url,
      source,
      geocoder: 'maille 0,02°',
      matched: 'maille 0,02°',
      precision: "point de zone, pas l'objet",
      excerpt: `${point.count || 1} · ${point.meta || 'maille'}`.slice(0, 120),
    });
    point.proof = proof;
    point.proofs = [proof];
    added += 1;
  }
  return added;
}

async function main() {
  const payload = JSON.parse(await fsp.readFile(LAYER, 'utf8'));
  const points = Array.isArray(payload.points) ? payload.points : [];
  const badIndex = points.findIndex((point) => !valid(point));
  if (badIndex < 0) {
    const addedProofs = ensureAllProofs(payload, points);
    if (addedProofs) {
      payload.readAt = Date.now();
      await fsp.writeFile(LAYER, JSON.stringify(payload));
    }
    console.log(`fr-georisques-risks : aucune maille invalide, ${addedProofs} preuve(s) ajoutée(s)`);
    return;
  }
  const bad = points[badIndex];

  // Relire la source WFS autour de (0,0) : l'emprise est petite et ne renvoie
  // que les objets publiés à cette coordonnée par la source.
  const wfsUrl =
    'https://www.georisques.gouv.fr/services?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature' +
    '&TYPENAMES=ms:ETABLISSEMENTS_POLLUEURS&COUNT=500&BBOX=-0.2,-0.2,0.2,0.2,EPSG:4326' +
    `&OUTPUTFORMAT=${encodeURIComponent(WFS_FORMAT)}&SRSNAME=EPSG:4326`;
  const wfs = await cachedJson(path.join(CACHE, 'wfs-0-0-etablissements-pollueurs.json'), () => fetchJson(wfsUrl));
  const sourceFeatures = (wfs.features || []).filter((feature) => {
    const coordinates = feature.geometry?.coordinates;
    return Array.isArray(coordinates) && Number(coordinates[0]) === 0 && Number(coordinates[1]) === 0;
  });
  if (!sourceFeatures.length) throw new Error('source WFS : aucun objet à [0,0] retrouvé');
  const sourceFeature = sourceFeatures[0];
  const sourceProperties = sourceFeature.properties || {};
  const postcode = String(sourceProperties.cp || '').trim();
  if (!/^\d{5}$/.test(postcode)) throw new Error(`source WFS : code postal illisible (${postcode})`);

  // Communes officielles du code postal, via l'API officielle geo.api.gouv.fr.
  const communesUrl = `https://geo.api.gouv.fr/communes?codePostal=${postcode}&fields=nom,centre,code,population&format=json`;
  const communes = await cachedJson(path.join(CACHE, `communes-${postcode}.json`), () => fetchJson(communesUrl));
  const centres = (communes || [])
    .map((commune) => ({
      nom: commune.nom,
      code: commune.code,
      lon: Number(commune.centre?.coordinates?.[0]),
      lat: Number(commune.centre?.coordinates?.[1]),
    }))
    .filter((commune) => valid(commune));
  if (!centres.length) throw new Error(`geo.api.gouv.fr : aucune commune pour le CP ${postcode}`);
  const lat = round(centres.reduce((sum, commune) => sum + commune.lat, 0) / centres.length);
  const lon = round(centres.reduce((sum, commune) => sum + commune.lon, 0) / centres.length);
  const correctedPoint = { lon, lat };
  if (!valid(correctedPoint)) throw new Error('centroïde des communes invalide');

  const communesLabel = centres.map((commune) => `${commune.nom} (${commune.code})`).join(', ');
  const sourceUrl = 'https://www.georisques.gouv.fr/services';
  const geoUrl = communesUrl;
  const proof = makeProof({
    kind: 'zone',
    text: String(sourceProperties.nom || sourceProperties.identifiant || 'établissement pollué'),
    url: geoUrl,
    source:
      'Géorisques WFS officiel (ms:ETABLISSEMENTS_POLLUEURS, identifiant ' +
      `${sourceProperties.identifiant || '?'}) + geo.api.gouv.fr (communes du CP ${postcode})`,
    geocoder: 'API officielle geo.api.gouv.fr — centroïde des communes du code postal',
    matched: `CP ${postcode} — ${centres.length} commune(s) : ${communesLabel}`,
    precision:
      `centroïde des ${centres.length} communes du CP ${postcode} ; coordonnée source [0,0] documentée (défaut de la source WFS) ; point de zone, pas l'objet`,
    excerpt:
      `Source WFS ${sourceUrl} · ${JSON.stringify(sourceProperties).slice(0, 320)} · geometry [0,0] · ` +
      `communes ${communesLabel}`,
  });

  const corrected = {
    lon,
    lat,
    count: bad.count ?? 1,
    title: bad.title || `${bad.count ?? 1} zone(s) de risque ponctuelle`,
    meta:
      `${bad.meta || 'maille 0.02° · position : maille'} · coordonnée source [0,0] documentée · ` +
      `corrigée au centroïde des ${centres.length} communes du CP ${postcode} (${centres.map((commune) => commune.nom).join(', ')})`,
    proof,
    proofs: [proof],
    correctedFrom: { lon: bad.lon, lat: bad.lat, title: bad.title, count: bad.count },
  };
  if (points.some((point, index) => index !== badIndex && Math.abs(Number(point.lat) - lat) < 1e-9 && Math.abs(Number(point.lon) - lon) < 1e-9)) {
    throw new Error('la maille corrigée entre en collision avec une maille existante');
  }
  points[badIndex] = corrected;
  payload.points = points;
  const zoneIndex = payload.points.reduce((sum, point) => sum + Number(point.count || 0), 0);
  payload.posed = zoneIndex;
  payload.count = points.length;
  payload.grid = { ...(payload.grid || {}), cellules: points.length };
  ensureAllProofs(payload, points);
  payload.anomalies = [
    ...(Array.isArray(payload.anomalies) ? payload.anomalies : []),
    {
      id: 'maille-0-0-etablissement-pollueur',
      before: { lat: bad.lat, lon: bad.lon, count: bad.count },
      after: { lat, lon, count: corrected.count },
      cause: 'La source WFS officielle publie une géométrie [0,0] pour cet établissement (défaut de géocodage de la source).',
      originalCoordinate: [0, 0],
      documented: `Coordonnée d'origine [0,0] conservée dans cette fiche ; l'objet source porte le CP ${postcode} et a été posé au centroïde des communes publiées par geo.api.gouv.fr.`,
      sourceFeature: { geometry: [0, 0], properties: sourceProperties, url: sourceUrl },
      resolution: {
        url: geoUrl,
        communes: centres,
        lat,
        lon,
        precision: proof.precision,
      },
    },
  ];
  payload.readAt = Date.now();
  await fsp.writeFile(LAYER, JSON.stringify(payload));

  // Mise à jour du maillage de base, même pas de 0,02°.
  const pas = Number(payload.grid?.pas) || 0.02;
  const spanCells = 250; // 5° / 0,02° = 250 cellules par tuile
  const tileOf = (point) => {
    const cx = Math.floor((Number(point.lon) + 180) / pas);
    const cy = Math.floor((Number(point.lat) + 90) / pas);
    return { cx, cy, tx: Math.floor(cx / spanCells), ty: Math.floor(cy / spanCells) };
  };
  const oldCell = tileOf(bad);
  const newCell = tileOf(corrected);
  const oldTileFile = path.join(BASE, `${String(oldCell.tx).padStart(2, '0')}_${oldCell.ty}.json`);
  let oldTile = null;
  try {
    oldTile = JSON.parse(await fsp.readFile(oldTileFile, 'utf8'));
  } catch {
    oldTile = null;
  }
  if (oldTile && Array.isArray(oldTile.cells)) {
    const oldIndex = oldTile.cells.findIndex((cell) => cell[0] === oldCell.cx && cell[1] === oldCell.cy);
    if (oldIndex >= 0) oldTile.cells.splice(oldIndex, 1);
    if (oldTile.cells.length) {
      await fsp.writeFile(oldTileFile, JSON.stringify(oldTile));
    } else {
      await fsp.unlink(oldTileFile);
    }
  }
  const newTileFile = path.join(BASE, `${String(newCell.tx).padStart(2, '0')}_${newCell.ty}.json`);
  let newTile = null;
  try {
    newTile = JSON.parse(await fsp.readFile(newTileFile, 'utf8'));
  } catch {
    newTile = { tx: newCell.tx, ty: newCell.ty, cells: [] };
  }
  if (!Array.isArray(newTile.cells)) newTile.cells = [];
  if (!newTile.cells.some((cell) => cell[0] === newCell.cx && cell[1] === newCell.cy)) {
    newTile.cells.push([newCell.cx, newCell.cy, Number(corrected.count || 1)]);
    newTile.cells.sort((left, right) => left[1] - right[1] || left[0] - right[0]);
  }
  await fsp.writeFile(newTileFile, JSON.stringify(newTile));

  console.log(
    JSON.stringify(
      {
        ok: true,
        before: { lat: bad.lat, lon: bad.lon, title: bad.title },
        after: { lat, lon, communes: centres.length, postcode },
        sourceFeature: sourceProperties,
        base: { removed: oldCell, added: newCell },
      },
      null,
      1,
    ),
  );
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
