#!/usr/bin/env node
/**
 * Étape 6 — verser dans les couches régionales tous les objets de leur source
 * officielle, y compris ceux dont la géométrie est nulle.
 *
 * Pour chaque objet déjà localisé, la preuve est complétée (géométrie publiée).
 * Pour chaque objet sans géométrie : on utilise une coordonnée publiée dans un
 * autre champ de la source si elle existe, sinon on pose le point sur la zone
 * publiée de la collectivité (centroïde des points publiés de la couche), avec
 * la mention « point de zone, pas l'objet » et la preuve complète.
 *
 * Aucun objet écarté ; les couches qui partagent une même source (les trois
 * stations microclimat de Bâle) reçoivent les objets manquants une seule fois,
 * dans la couche qui en porte déjà le plus : le total reste le nombre d'objets
 * de la source.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOCAL_SOURCE_LAYERS } from '../services/pipeline/atlas/localLayers.mjs';
import { PORTAL_SOURCE_LAYERS } from '../services/pipeline/atlas/portalLayers.mjs';
import { buildCountryIndex } from './atlas-derive-points.mjs';
import { validCoordinates } from '../services/pipeline/cataloguePoint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const CACHE = path.join(ROOT, '.gev/step6/regional');
const UA = 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)';
const CONFIGS = new Map([...LOCAL_SOURCE_LAYERS, ...PORTAL_SOURCE_LAYERS].map((entry) => [entry.id, entry]));

export const REGIONAL_IDS = Object.freeze([
  'basel-climate-de',
  'basel-climate-fr',
  'basel-climate',
  'basel-ev-charging',
  'br-belo-horizonte-urban-projects',
  'ch-zug-richtplan',
  'ua-chernivtsi-advertising',
  'us-boston-population-tracts',
  'no-stavanger-resident-parking',
  'ar-community-actors',
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

async function fetchSource(config) {
  await fsp.mkdir(CACHE, { recursive: true });
  const cacheFile = path.join(CACHE, `${config.id}.json`);
  let cached = null;
  try {
    cached = JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
    if (cached?.__url && Array.isArray(cached.features)) return cached;
    if (Array.isArray(cached?.features)) return { ...cached, __url: config.resourceUrl };
  } catch {
    cached = null;
  }
  const candidates = [];
  // Miroir générique : un portail CKAN peut être servi par son hôte `dados.`
  // quand `ckan.` refuse la connexion depuis la machine de lecture.
  try {
    const parsed = new URL(config.resourceUrl);
    if (parsed.hostname.startsWith('ckan.')) {
      const mirror = new URL(config.resourceUrl);
      mirror.hostname = `dados.${mirror.hostname.slice('ckan.'.length)}`;
      candidates.push(mirror.toString());
    }
  } catch {
    /* URL non analysable : seule l'adresse d'origine sera essayée */
  }
  candidates.push(config.resourceUrl);
  let lastError = null;
  for (const url of candidates) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json, application/geo+json', 'User-Agent': UA },
          redirect: 'follow',
          signal: AbortSignal.timeout(120000),
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`HTTP ${response.status} ${text.slice(0, 120)}`);
        const document = JSON.parse(text);
        const features = Array.isArray(document?.features) ? document.features : [];
        if (!features.length) throw new Error('aucun objet dans la réponse');
        const stored = { __url: url, features };
        await fsp.writeFile(cacheFile, JSON.stringify(stored));
        return stored;
      } catch (error) {
        lastError = error;
        await sleep(1500 * (attempt + 1));
      }
    }
  }
  throw new Error(`${config.id} : source illisible (${lastError?.message || 'inconnue'})`);
}

function pickProperty(properties, keys = []) {
  for (const key of keys) {
    const value = properties?.[key];
    if (value == null) continue;
    const text = typeof value === 'string' ? value.trim() : String(value);
    if (text && text !== 'NULL' && text !== 'null') return text;
  }
  return '';
}

function featureTitle(feature, config, index) {
  const properties = feature.properties || {};
  const name = pickProperty(properties, config.fields?.name || []);
  if (name) return name;
  for (const key of ['name_custom', 'name_original', 'name', 'titel', 'empreendimento', 'nom', 'institution', 'location_adv', 'OBJECTID', 'id']) {
    const value = pickProperty(properties, [key]);
    if (value) return value;
  }
  return `${config.label} #${feature.id ?? index + 1}`;
}

function numberFrom(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

function pointFromProperties(properties) {
  const p = properties || {};
  const latKeys = ['lat', 'latitude', 'latitud', 'y', 'lat_d', 'lat_dd'];
  const lonKeys = ['lon', 'lng', 'longitude', 'longitud', 'x', 'lon_d', 'lon_dd'];
  let lat = null;
  let lon = null;
  for (const key of latKeys) {
    const value = numberFrom(p[key]);
    if (value != null) { lat = value; break; }
  }
  for (const key of lonKeys) {
    const value = numberFrom(p[key]);
    if (value != null) { lon = value; break; }
  }
  for (const key of ['geo_point_2d', 'geopoint', 'coordinates', 'coords']) {
    const value = p[key];
    if (value && typeof value === 'object') {
      if (lat == null && value.lat != null) lat = numberFrom(value.lat);
      if (lon == null && value.lon != null) lon = numberFrom(value.lon);
      if (Array.isArray(value) && value.length >= 2) {
        if (lon == null) lon = numberFrom(value[0]);
        if (lat == null) lat = numberFrom(value[1]);
      }
    } else if (typeof value === 'string') {
      const pair = value.split(/[;,\s]+/).map(numberFrom);
      if (pair.length >= 2 && pair.every((n) => n != null)) {
        lon = pair[0];
        lat = pair[1];
      }
    }
  }
  if (lat == null || lon == null) return null;
  const point = { lat, lon };
  return validCoordinates(point) ? point : null;
}

function hasGeometry(feature) {
  const geometry = feature?.geometry;
  if (!geometry || !geometry.type) return false;
  const coordinates = geometry.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
  return true;
}

function round(value, decimals = 5) {
  return Number(Number(value).toFixed(decimals));
}

function makeProof(fields) {
  const proof = {};
  for (const key of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
    proof[key] = String(fields[key] ?? '').trim() || '—';
  }
  if (fields.qid) proof.qid = fields.qid;
  if (fields.property) proof.property = fields.property;
  if (fields.value) proof.value = fields.value;
  return proof;
}

async function main() {
  const countryIndex = await buildCountryIndex();
  const groups = new Map();
  for (const id of REGIONAL_IDS) {
    const config = CONFIGS.get(id);
    if (!config) throw new Error(`configuration absente : ${id}`);
    const payloadFile = path.join(LAYERS, `${id}.json`);
    const payload = JSON.parse(await fsp.readFile(payloadFile, 'utf8'));
    const source = await fetchSource(config);
    const list = groups.get(config.resourceUrl) || [];
    list.push({ id, config, payload, payloadFile, source });
    groups.set(config.resourceUrl, list);
  }

  const summary = [];
  for (const [sourceUrl, members] of groups.entries()) {
    const source = members[0].source;
    const missing = [];
    source.features.forEach((feature, index) => {
      if (!hasGeometry(feature)) missing.push({ feature, index });
    });
    // Pour une source partagée, la couche qui a déjà le plus de points publiés
    // reçoit tous les objets sans géométrie (un objet = un seul point publié).
    const home = members.reduce((best, current) =>
      (current.payload.points?.length || 0) > (best.payload.points?.length || 0) ? current : best,
    );
    for (const member of members) {
      const { id, config, payload, payloadFile, source: memberSource } = member;
      const readUrl = memberSource.__url || config.resourceUrl;
      const sourceLabel = `${config.dataset || config.label} — ${config.licence || config.license || 'source officielle'}`;
      let points = Array.isArray(payload.points) ? payload.points : [];
      // Rejeu idempotent : les points ajoutés par cette étape portent la preuve
      // `zone` ou `coordonnee` ; un même objet source n'est ajouté qu'une fois.
      const seenStep6 = new Set();
      points = points.filter((point) => {
        const kind = point.proof?.kind;
        if (kind !== 'zone' && kind !== 'coordonnee') return true;
        const key = `${kind}|${point.proof.text}|${point.proof.excerpt}`;
        if (seenStep6.has(key)) return false;
        seenStep6.add(key);
        point.step6Key = key;
        return true;
      });
      const validExisting = points.filter((point) => validCoordinates(point));
      let zonePoint = null;
      if (validExisting.length) {
        const lat = validExisting.reduce((sum, point) => sum + Number(point.lat), 0) / validExisting.length;
        const lon = validExisting.reduce((sum, point) => sum + Number(point.lon), 0) / validExisting.length;
        zonePoint = { lat: round(lat), lon: round(lon) };
      } else {
        const country = countryIndex.countryByCode(config.country) || countryIndex.lookupName(config.area);
        if (country && validCoordinates(country)) zonePoint = { lat: country.lat, lon: country.lon };
      }
      if (!zonePoint) throw new Error(`${id} : aucune zone publiée pour le repli`);

      // Compléter la preuve des points déjà publiés.
      let existingDerived = 0;
      for (const point of points) {
        if (point.proofs?.length && point.proof) {
          // Normalisation idempotente de la mention des points de repli zonés.
          const zoneProofs = [point.proof, ...(point.proofs || [])].filter(
            (proof) => proof?.kind === 'zone' && /centro/i.test(String(proof.geocoder || '')),
          );
          for (const proof of zoneProofs) {
            proof.precision = `point de zone, pas l'objet — centroïde des points publiés de la collectivité (${config.area})`;
          }
          if (point.derived === true) existingDerived += 1;
          continue;
        }
        const meta = String(point.meta || '');
        const basisMatch = /position\s*:\s*([^·]+)/i.exec(meta);
        const basis = basisMatch ? basisMatch[1].trim() : 'source';
        const title = String(point.title || `${config.label} ${config.area}`);
        const proof = makeProof({
          kind: 'source',
          text: title,
          url: readUrl,
          source: sourceLabel,
          geocoder: 'géométrie publiée dans la source officielle',
          matched: title,
          precision: `géométrie publiée dans la source officielle (${basis})`,
          excerpt: `${title} · ${meta || `lat ${point.lat}, lon ${point.lon}`}`.slice(0, 500),
        });
        point.proof = proof;
        point.proofs = [proof];
        if (point.derived === true || /centroid|milieu|centre|zone|dériv/i.test(basis)) {
          point.derived = true;
          point.basis = point.basis || 'zone-derive';
          existingDerived += 1;
        }
      }

      let added = 0;
      if (member === home) {
        for (const { feature, index } of missing) {
          const properties = feature.properties || {};
          const title = featureTitle(feature, config, index);
          const excerpt = JSON.stringify(properties).slice(0, 500);
          const published = pointFromProperties(properties);
          if (published) {
            const proof = makeProof({
              kind: 'coordonnee',
              text: title,
              url: readUrl,
              source: sourceLabel,
              geocoder: 'champ de coordonnées publié dans la source officielle',
              matched: `${published.lat}, ${published.lon}`,
              precision: 'coordonnée publiée dans la source officielle',
              excerpt,
            });
            const key = `${proof.kind}|${proof.text}|${proof.excerpt}`;
            if (seenStep6.has(key)) continue;
            seenStep6.add(key);
            points.push({
              lon: published.lon,
              lat: published.lat,
              title,
              meta: `${config.area} · ${config.country} · position : source`,
              derived: false,
              basis: 'point-lu',
              step6Key: key,
              proof,
              proofs: [proof],
            });
          } else {
            const proof = makeProof({
              kind: 'zone',
              text: title,
              url: readUrl,
              source: sourceLabel,
              geocoder: `centroïde des ${validExisting.length} points publiés de la couche (${config.area})`,
              matched: `${config.area} (${config.country})`,
              precision: `point de zone, pas l'objet — centroïde des points publiés de la collectivité (${config.area})`,
              excerpt: `${excerpt} · succursale : aucun point publié dans l'objet source`,
            });
            const key = `${proof.kind}|${proof.text}|${proof.excerpt}`;
            if (seenStep6.has(key)) continue;
            seenStep6.add(key);
            points.push({
              lon: zonePoint.lon,
              lat: zonePoint.lat,
              title,
              meta: `${config.area} · ${config.country} · position : zone-derive`,
              derived: true,
              basis: 'zone-derive',
              step6Key: key,
              proof,
              proofs: [proof],
            });
          }
          added += 1;
        }
      }

      const before = points.length;
      payload.count = points.length;
      payload.points = points;
      if ('drawn' in payload) payload.drawn = points.length;
      const addedTotal = points.filter((point) => ['zone', 'coordonnee'].includes(point.proof?.kind)).length;
      payload.meta = {
        ...(payload.meta || {}),
        Pays: payload.meta?.Pays || config.country,
        Zone: payload.meta?.Zone || config.area,
        'Points sans coordonnée': '0',
        'Points publiés': String(points.length),
        'Points ajoutés (zone publiée)': String(addedTotal),
      };
      payload.derived = {
        at: new Date().toISOString(),
        method:
          "géométrie publiée dans la source officielle ; sinon point de zone (centroïde des points publiés de la collectivité) — point de zone, pas l'objet",
        total: points.length,
        placed: points.length,
        points: points.length,
        derivedPoints: points.filter((point) => point.derived === true).length,
        unmatched: 0,
        unplacedTitles: [],
        blocked: { count: 0, causes: [], entries: [] },
        source: readUrl,
        note:
          `${missing.length} objet(s) sans géométrie dans la source partagée ; ${added} ajouté(s) à cette couche avec preuve` +
          (added ? ' ; mention « point de zone, pas l’objet » pour les points de repli.' : '.'),
      };
      payload.readAt = Date.now();
      await fsp.writeFile(payloadFile, JSON.stringify(payload));
      summary.push({ id, count: points.length, added, missingInSource: missing.length, source: sourceUrl });
      console.log(`${id} : ${before} → ${points.length} (+${added}, ${missing.length} sans géométrie dans la source)`);
    }
  }
  console.log(JSON.stringify({ ok: true, summary }, null, 1));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || error);
    process.exit(1);
  });
}
