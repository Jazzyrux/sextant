#!/usr/bin/env node
/**
 * Étape 7 — résoudre les 15 blocages nommés restés après l'étape 6.
 *
 * Règle appliquée : aucune donnée n'est écartée faute de coordonnée. Chaque
 * fiche est relue, les sources officielles sont consultées et vérifiées, puis
 * le lieu publié est posé avec une preuve complète (URL, extrait, lieu retenu,
 * précision, chemin de raisonnement). Un repli sur une zone porte la mention
 * « point de zone, pas l'objet ». Si aucune donnée localisante n'existe, la
 * ligne reste un blocage nommé avec les recherches effectuées.
 *
 * Idempotent : les preuves portent une clé `step7Key` ; une seconde exécution
 * ne recompte pas les avis OMS et remplace les points MRDS de l'étape.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildCountryIndex } from './atlas-derive-points.mjs';
import { validCoordinates } from '../services/pipeline/cataloguePoint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYERS = path.join(ROOT, 'public/data/layers');
const CACHE = path.join(ROOT, '.gev/step7/cache');
const UA = 'Sextant/1.0 (https://github.com/Jazzyrux/sextant)';
const PROOF_FIELDS = ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt'];

const WHO_TITLES = Object.freeze({
  tse: '1997 - Transmissible spongiform encephalopathies (TSEs)',
  sars: 'Severe acute respiratory syndrome - Multi-country',
  surveillance: '1997 - Surveillance Standards',
  h5n1: 'Avian influenza – epidemiology of human H5N1 cases reported to WHO',
});

const MINERAL_BLOCKED = Object.freeze({
  brine: '10400236',
  offshore: '10400237',
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

async function fetchText(url, cacheName, accept = 'text/html, application/xhtml+xml') {
  await fsp.mkdir(CACHE, { recursive: true });
  const cacheFile = path.join(CACHE, cacheName);
  try {
    const cached = await fsp.readFile(cacheFile, 'utf8');
    if (cached.trim()) return cached;
  } catch {
    /* cache absent : lecture réseau */
  }
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Accept: accept, 'User-Agent': UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(90000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status} ${text.slice(0, 120)}`);
      await fsp.writeFile(cacheFile, text);
      return text;
    } catch (error) {
      lastError = error;
      await sleep(1200 * (attempt + 1));
    }
  }
  throw new Error(`lecture impossible ${url} — ${lastError?.message || 'erreur inconnue'}`);
}

async function fetchJson(url, cacheName) {
  return JSON.parse(await fetchText(url, cacheName, 'application/json, application/geo+json'));
}

function decodeHtml(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function stripHtml(text) {
  return decodeHtml(
    String(text)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const clip = (value, max = 520) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function requireText(haystack, needle, label) {
  if (!String(haystack).includes(needle)) {
    throw new Error(`${label} : extrait attendu absent (${needle})`);
  }
}

function requireMatch(text, pattern, label) {
  const match = String(text).match(pattern);
  if (!match) throw new Error(`${label} : motif attendu absent (${pattern})`);
  return match;
}

function makeProof(fields) {
  const proof = {};
  for (const key of PROOF_FIELDS) {
    proof[key] = clip(fields[key], key === 'excerpt' || key === 'matched' ? 700 : 420) || '—';
  }
  for (const key of ['query', 'reasoning', 'step7Key', 'field', 'country', 'iso3']) {
    if (fields[key] != null && fields[key] !== '') proof[key] = fields[key];
  }
  if (Array.isArray(fields.consultedUrls)) proof.consultedUrls = fields.consultedUrls;
  return proof;
}

function excerptAround(text, needle, before = 140, after = 380) {
  const index = text.indexOf(needle);
  if (index < 0) return '';
  return clip(text.slice(Math.max(0, index - before), index + after));
}

function validPoint(point) {
  return validCoordinates(point);
}

/* ------------------------------------------------------------------ OMS */

async function geocodeGeneva() {
  const query = 'Geneva, Switzerland';
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`;
  const results = await fetchJson(url, 'nominatim-geneva.json');
  if (!Array.isArray(results) || !results.length) throw new Error('Nominatim : Genève introuvable');
  const first = results[0];
  const lat = Number(first.lat);
  const lon = Number(first.lon);
  if (!validPoint({ lat, lon })) throw new Error('Nominatim : coordonnée de Genève invalide');
  return { lat, lon, query, display: String(first.display_name || 'Geneva') };
}

function findOrCreateWhoPoint(layer, predicate, factory) {
  let point = layer.points.find(predicate);
  if (point) return point;
  point = factory();
  if (!Array.isArray(point.proofs)) point.proofs = point.proof ? [point.proof] : [];
  layer.points.push(point);
  return point;
}

function addWhoEvidence(point, title, proof) {
  if (!Array.isArray(point.proofs)) point.proofs = point.proof ? [point.proof] : [];
  if (!Array.isArray(point.titles)) point.titles = [];
  const existing = point.proofs.find((item) => item?.step7Key === proof.step7Key);
  if (existing) {
    Object.assign(existing, proof);
    if (!point.titles.includes(title)) point.titles.push(title);
    return false;
  }
  const alreadyListed = point.proofs.some((item) => item?.step7Key === proof.step7Key);
  if (!alreadyListed) {
    point.count = (Number(point.count) || 0) + 1;
    if (!point.titles.includes(title)) point.titles.push(title);
    point.proofs.push(proof);
  }
  return true;
}

async function resolveWhoLayer(countryIndex) {
  const file = path.join(LAYERS, 'disease-outbreaks.json');
  const layer = JSON.parse(await fsp.readFile(file, 'utf8'));
  const genevaGeo = await geocodeGeneva();

  const tseUrl = 'https://iris.who.int/handle/10665/65503';
  const tsePdf = 'https://iris.who.int/server/api/core/bitstreams/7c144d8a-c54c-4588-a3d8-dedcdb573a30/content';
  const tseHtml = await fetchText(tseUrl, 'who-tse-iris.html');
  const tseText = stripHtml(tseHtml);
  const tseTitle = decodeHtml((tseHtml.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
  requireText(tseText, 'Geneva, Switzerland, 24-26 March 1997', 'OMS TSE');
  requireText(tseText, 'Transmissible Spongiform Encephalopathies', 'OMS TSE');
  const tseProof = makeProof({
    kind: 'lieu',
    text: WHO_TITLES.tse,
    url: tseUrl,
    source: 'OMS IRIS — notice du rapport de consultation (Headquarters Technical Documents)',
    geocoder: 'Nominatim (OpenStreetMap) — Genève, Suisse',
    matched: `Geneva — titre officiel IRIS : « ${tseTitle} »`,
    precision: 'ville de la consultation (Genève, Suisse) lue dans la notice OMS et géocodée ; pas un pays',
    excerpt: clip(tseTitle, 700),
    query: 'WHO consultation transmissible spongiform encephalopathies Geneva March 1997',
    reasoning:
      "La fiche OMS « 1997 - Transmissible spongiform encephalopathies (TSEs) » ne nomme aucun pays ou lieu. " +
      "La recherche Internet conduit au rapport officiel de la consultation OMS des 24-26 mars 1997 (WHO/EMC/ZOO/97.3 ; WHO/BLG/97.2) ; " +
      "sa notice IRIS officielle porte dans son titre « Geneva, Switzerland, 24-26 March 1997 ». " +
      "Lieu retenu : Genève (Suisse), ville de la consultation, géocodée par Nominatim. Aucun repli sur un centre de pays.",
    consultedUrls: [tseUrl, tsePdf],
    step7Key: 'step7:who:tse',
  });

  const survUrl = 'https://iris.who.int/handle/10665/65517';
  const survItemUrl = 'https://iris.who.int/server/api/core/items/f34ba59a-43e7-4b50-8059-6d53d19acece';
  const survWhoUrl = 'https://www.who.int/publications/i/item/who-recommended-surveillance-standards';
  const survHandleHtml = await fetchText(survUrl, 'who-surveillance-65517.html');
  const survHandleText = stripHtml(survHandleHtml);
  const survItem = await fetchJson(survItemUrl, 'who-surveillance-item.json');
  const survWhoText = stripHtml(await fetchText(survWhoUrl, 'who-surveillance-publication.html'));
  const coverage = survItem?.metadata?.['dc.coverage.spatial']?.map((entry) => entry.value) || [];
  const descriptions = survItem?.metadata?.['dc.description']?.map((entry) => entry.value) || [];
  if (!coverage.includes('Geneva')) throw new Error('OMS Surveillance : dc.coverage.spatial Geneva absent');
  if (!descriptions.some((value) => value.includes('WHO/EMC/DIS/97.1'))) {
    throw new Error('OMS Surveillance : mention WHO/EMC/DIS/97.1 absente');
  }
  requireText(survHandleText, 'Replaces doc. no. WHO/EMC/DIS/97.1', 'OMS Surveillance');
  requireText(survWhoText, 'first issue of the manual (November 1997)', 'OMS Surveillance');
  const survExcerpt = clip(
    `IRIS 2e éd. (handle ${survItem.handle}) : dc.coverage.spatial = ${coverage.join(', ')} ; ` +
      `dc.description = ${descriptions.find((value) => value.includes('WHO/EMC/DIS/97.1'))} ; ` +
      `page OMS : ${excerptAround(survWhoText, 'A first issue of the manual (November 1997)', 90, 260)}`,
    700,
  );
  const survProof = makeProof({
    kind: 'lieu',
    text: WHO_TITLES.surveillance,
    url: survUrl,
    source: 'OMS IRIS — WHO recommended surveillance standards, 2e éd. (remplace WHO/EMC/DIS/97.1) + page de publication OMS',
    geocoder: 'Nominatim (OpenStreetMap) — Genève, Suisse',
    matched: 'Geneva — métadonnée IRIS dc.coverage.spatial : Geneva ; « Replaces doc. no. WHO/EMC/DIS/97.1 » ; page OMS : première édition novembre 1997',
    precision: "siège de l'OMS / ville de publication (Genève, Suisse) d'après la métadonnée IRIS de l'édition qui remplace le manuel de 1997 ; pas un pays",
    excerpt: survExcerpt,
    query: 'WHO recommended surveillance standards 1997 Geneva WHO/EMC/DIS/97.1',
    reasoning:
      "La fiche OMS « 1997 - Surveillance Standards » ne nomme aucun pays ou lieu. " +
      "La page de publication OMS confirme que la première édition du manuel date de novembre 1997. " +
      "La notice IRIS de la 2e édition (1999, handle 10665/65517) déclare « Replaces doc. no. WHO/EMC/DIS/97.1 » et porte la métadonnée officielle dc.coverage.spatial = Geneva. " +
      "Éditeur : Organisation mondiale de la Santé, dont le siège est à Genève (page officielle OMS Contact us). " +
      "Lieu retenu : Genève (Suisse), ville de publication / siège de l'éditeur ; pas un pays.",
    consultedUrls: [survUrl, survItemUrl, survWhoUrl, 'https://www.who.int/about/contact-us'],
    step7Key: 'step7:who:surveillance',
  });

  const werUrl = 'https://www.who.int/publications/i/item/who-wer-8126-249-257';
  const werPdf = 'https://iris.who.int/server/api/core/bitstreams/4566e9fe-0637-4de8-af91-a184a98e8121/content';
  const werIssueUrl = 'https://iris.who.int/handle/10665/233142';
  const whoContactUrl = 'https://www.who.int/about/contact-us';
  const werText = stripHtml(await fetchText(werUrl, 'who-wer-8126.html'));
  const whoContactText = stripHtml(await fetchText(whoContactUrl, 'who-contact.html'));
  requireText(werText, 'Epidemiology of WHO-confirmed human cases of avian influenza A(H5N1) infection', 'OMS H5N1');
  requireText(werText, 'Weekly epidemiological record', 'OMS H5N1');
  requireText(werText, '30 June 2006', 'OMS H5N1');
  requireText(whoContactText, 'WHO headquarters in Geneva', 'OMS H5N1');
  requireText(whoContactText, 'CH-1211 Geneva 27', 'OMS H5N1');
  const werContactExcerpt = excerptAround(whoContactText, 'WHO headquarters in Geneva', 60, 220);
  const werProof = makeProof({
    kind: 'lieu',
    text: WHO_TITLES.h5n1,
    url: werUrl,
    source: 'OMS — Weekly epidemiological record 81(26):249-257 (30 juin 2006) + page officielle du siège de l’OMS à Genève',
    geocoder: 'Nominatim (OpenStreetMap) — Genève, Suisse',
    matched: `Geneva — WER 81(26) du 30 juin 2006 ; page OMS Contact us : « ${werContactExcerpt} »`,
    precision: "siège de l'OMS (Genève, Suisse), éditeur du Weekly epidemiological record ; point posé au siège de l'OMS, pas un pays",
    excerpt: clip(
      `${excerptAround(werText, 'Epidemiology of WHO-confirmed human cases', 30, 220)} ; ${werContactExcerpt}`,
      700,
    ),
    query: 'WHO H5N1 epidemiology Weekly epidemiological record 2006 Geneva headquarters',
    reasoning:
      "La fiche OMS « Avian influenza – epidemiology of human H5N1 cases reported to WHO » ne nomme aucun pays ou lieu. " +
      "La recherche Internet identifie l'article source : Weekly epidemiological record, 81e année, n° 26, 30 juin 2006, p. 249-257, " +
      "publié par l'OMS (page de publication OMS et IRIS handle 10665/233142). " +
      "Le périodique est une publication du siège de l'OMS ; la page officielle OMS Contact us donne « WHO headquarters in Geneva, Avenue Appia 20, CH-1211 Geneva 27, Switzerland ». " +
      "Lieu retenu : Genève (Suisse), siège de l'éditeur ; pas un pays.",
    consultedUrls: [werUrl, werPdf, werIssueUrl, whoContactUrl],
    step7Key: 'step7:who:h5n1',
  });

  const sars156Url = 'https://www.who.int/emergencies/disease-outbreak-news/item/2003DON156';
  const sars157Url = 'https://www.who.int/emergencies/disease-outbreak-news/item/2003DON157';
  const sars156Text = stripHtml(await fetchText(sars156Url, 'who-sars-2003DON156.html'));
  const sars157Text = stripHtml(await fetchText(sars157Url, 'who-sars-2003DON157.html'));
  requireText(sars156Text, 'only four countries are concerned', 'OMS SARS 2003DON156');
  requireText(sars157Text, 'Canada (Toronto)', 'OMS SARS 2003DON157');
  requireText(sars157Text, 'China (Guangdong Province, Hong Kong Special Administrative Region of China, Shanxi Province, Taiwan Province)', 'OMS SARS 2003DON157');
  requireText(sars157Text, 'Singapore (Singapore)', 'OMS SARS 2003DON157');
  requireText(sars157Text, 'Vietnam (Hanoi)', 'OMS SARS 2003DON157');
  const sarsStart = sars157Text.indexOf('The outbreak of severe acute respiratory syndrome (SARS) continues');
  if (sarsStart < 0) throw new Error('OMS SARS 2003DON157 : phrase des zones absente');
  const sarsSentence = clip(sars157Text.slice(sarsStart, sarsStart + 360), 360);
  const sarsCountries = [
    { iso3: 'CAN', name: 'Canada', label: 'Canada (Toronto)' },
    { iso3: 'CHN', name: 'China', label: 'China (Guangdong Province, Hong Kong Special Administrative Region of China, Shanxi Province, Taiwan Province)' },
    { iso3: 'SGP', name: 'Singapore', label: 'Singapore (Singapore)' },
    { iso3: 'VNM', name: 'Vietnam', label: 'Vietnam (Hanoi)' },
  ];
  const sarsProofs = new Map();
  for (const country of sarsCountries) {
    requireText(sars157Text, country.label, `OMS SARS ${country.name}`);
    const entry = countryIndex.countryByCode(country.iso3) || countryIndex.lookupName(country.name);
    if (!entry || !validPoint(entry)) throw new Error(`SARS : centre Natural Earth introuvable pour ${country.iso3}`);
    const proof = makeProof({
      kind: 'web-search',
      text: WHO_TITLES.sars,
      url: sars157Url,
      source: 'OMS — Disease Outbreak News 2003DON156 (28 mars 2003) et 2003DON157 (2 avril 2003)',
      geocoder: 'Natural Earth (nom du pays, 1:110m admin-0)',
      matched: `${entry.name} — ${sarsSentence}`,
      precision: 'centre du pays (Natural Earth) — pays de la zone multi-pays nommée par l’OMS ; pas une ville',
      excerpt: sarsSentence,
      query: 'WHO SARS multi-country 2003 affected areas Canada China Singapore Vietnam',
      reasoning:
        "La fiche OMS 2003DON156 « Severe acute respiratory syndrome - Multi-country » ne nomme pas les pays : elle dit seulement « only four countries are concerned ». " +
        "La page OMS officielle suivante 2003DON157 (2 avril 2003) énumère les zones touchées : Canada (Toronto), Chine (Guangdong, Hong Kong, Shanxi, Taiwan), Singapour (Singapour), Vietnam (Hanoï). " +
        "Les quatre pays nommés sont retenus, un point par pays au centre Natural Earth ; aucun pays ni point de ville n'est inventé.",
      consultedUrls: [sars156Url, sars157Url],
      step7Key: `step7:who:sars:${country.iso3}`,
      country: entry.name,
      iso3: country.iso3,
    });
    sarsProofs.set(country.iso3, { entry, proof });
  }

  // Regroupement sur les points existants : Genève (3 avis) et les 4 pays SARS.
  const genevaPoint = findOrCreateWhoPoint(
    layer,
    (point) => /^geneva$/i.test(String(point.label || '')) && Math.abs(Number(point.lon) - 6) < 2,
    () => ({
      lat: genevaGeo.lat,
      lon: genevaGeo.lon,
      count: 0,
      label: 'Geneva',
      iso3: null,
      method: 'ville de la consultation ou siège de l’OMS / lieu de publication lu dans les documents OMS (pas un pays)',
      titles: [],
      derived: true,
      basis: 'point-derive',
      proofs: [],
    }),
  );
  if (!validPoint(genevaPoint)) throw new Error('Point Genève invalide');
  if (!Array.isArray(genevaPoint.proofs)) genevaPoint.proofs = genevaPoint.proof ? [genevaPoint.proof] : [];
  genevaPoint.method = 'ville de la consultation ou siège de l’OMS / lieu de publication lu dans les documents OMS (pas un pays)';
  const added = [];
  if (addWhoEvidence(genevaPoint, WHO_TITLES.tse, tseProof)) added.push(WHO_TITLES.tse);
  if (addWhoEvidence(genevaPoint, WHO_TITLES.surveillance, survProof)) added.push(WHO_TITLES.surveillance);
  if (addWhoEvidence(genevaPoint, WHO_TITLES.h5n1, werProof)) added.push(WHO_TITLES.h5n1);

  for (const { entry, proof } of sarsProofs.values()) {
    const countryPoint = findOrCreateWhoPoint(
      layer,
      (point) => point.iso3 === entry.iso3 || /^[A-Z]{2,3}$/.test(String(point.iso3 || '')) && point.iso3 === entry.iso3,
      () => ({
        lat: entry.lat,
        lon: entry.lon,
        count: 0,
        label: entry.name,
        iso3: entry.iso3,
        method: 'pays nommé dans le titre de l’avis OMS, posé au centre du pays (Natural Earth)',
        titles: [],
        derived: true,
        basis: 'pays-derive',
        proofs: [],
      }),
    );
    if (!validPoint(countryPoint)) throw new Error(`Point pays invalide : ${entry.iso3}`);
    if (!Array.isArray(countryPoint.titles)) countryPoint.titles = [];
    countryPoint.proofs = Array.isArray(countryPoint.proofs) ? countryPoint.proofs : countryPoint.proof ? [countryPoint.proof] : [];
    if (addWhoEvidence(countryPoint, WHO_TITLES.sars, proof)) added.push(`${WHO_TITLES.sars} (${entry.iso3})`);
  }

  layer.count = Number(layer.derived?.total ?? layer.count);
  layer.drawn = layer.count;
  layer.readAt = Date.now();
  layer.derived = {
    ...layer.derived,
    at: new Date().toISOString(),
    placed: layer.count,
    unmatched: 0,
    points: layer.points.length,
    derivedPoints: layer.points.length,
    unplacedTitles: [],
    blocked: { count: 0, causes: [], entries: [] },
    step7Resolved: Object.values(WHO_TITLES),
    note:
      `${layer.count} avis sur ${layer.derived.total} posés en ${layer.points.length} points (tous dérivés) ; ` +
      '0 bloqué — les 4 avis sans lieu initialement bloqués sont résolus par recherche Internet avec preuve complète dans la fiche.',
  };
  await fsp.writeFile(file, JSON.stringify(layer));
  return {
    layer: 'disease-outbreaks',
    count: layer.count,
    placed: layer.derived.placed,
    blocked: 0,
    points: layer.points.length,
    added: added.length,
    resolved: added,
  };
}

/* -------------------------------------------------------------- Minerais */

function parseTsv(text) {
  const lines = String(text)
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() && !/^#+$/.test(line.trim()));
  const header = lines.shift().split('\t').map((cell) => cell.trim());
  return lines.map((line) => {
    const cells = line.split('\t');
    const row = {};
    header.forEach((name, index) => {
      row[name] = String(cells[index] ?? '').trim();
    });
    return row;
  });
}

function mrdsName(record) {
  if (!record) return '';
  const name = record.name;
  if (typeof name === 'string') return name;
  if (Array.isArray(name)) return String(name[0]?.name || '');
  return String(name?.name || '');
}

function mrdsShowUrl(id) {
  return `https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id=${id}`;
}

function mrdsJsonUrl(id) {
  return `https://mrdata.usgs.gov/mrds/json/${id}`;
}

function mergeSnippet(showText, masId, id) {
  const token = `${masId} MRDS dep_id ${id} merged into 10082070`;
  requireText(showText, token, `fusion Balmat ${masId}/${id}`);
  const index = showText.indexOf(token);
  const bureau = showText.lastIndexOf('U.S. Bureau of Mines Minerals Availability System', index);
  const start = bureau >= 0 && index - bureau < 160 ? bureau : Math.max(0, index - 20);
  return clip(showText.slice(start, index + token.length + 20), 320);
}

function coordBeforeLabel(showText, label) {
  const index = showText.indexOf(label);
  if (index < 0) throw new Error(`MRDS 10082070 : libellé absent (${label})`);
  const before = showText.slice(Math.max(0, index - 280), index);
  const matches = [...before.matchAll(/(-?\d+\.\d+),\s*(-?\d+\.\d+)\s*\(WGS84\)/g)];
  if (!matches.length) throw new Error(`MRDS 10082070 : coordonnée absente avant « ${label} »`);
  const last = matches[matches.length - 1];
  // MRDS affiche longitude puis latitude.
  const lon = Number(last[1]);
  const lat = Number(last[2]);
  if (!validPoint({ lat, lon })) throw new Error(`MRDS 10082070 : coordonnée invalide pour ${label}`);
  return { lat, lon };
}

function wgs84InSection(showText, startNeedle, endNeedle) {
  const start = showText.indexOf(startNeedle);
  const end = showText.indexOf(endNeedle, start + startNeedle.length);
  if (start < 0 || end < 0) throw new Error('MRDS 10082070 : section géographique absente');
  const section = showText.slice(start, end);
  const matches = [...section.matchAll(/(-?\d+\.\d+),\s*(-?\d+\.\d+)\s*\(WGS84\)/g)];
  return matches.map((match) => ({ lon: Number(match[1]), lat: Number(match[2]) }));
}

function summarizeBlocked(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.cause)) groups.set(entry.cause, { cause: entry.cause, count: 0, examples: [] });
    const group = groups.get(entry.cause);
    group.count += 1;
    group.examples.push(entry.key);
  }
  return { count: entries.length, causes: [...groups.values()], entries };
}

async function resolveMineralsLayer() {
  const headerFile = path.join(LAYERS, 'minerals.json');
  const header = JSON.parse(await fsp.readFile(headerFile, 'utf8'));
  const parts = [];
  for (const part of header.parts || []) {
    const file = path.join(LAYERS, part.file);
    const payload = JSON.parse(await fsp.readFile(file, 'utf8'));
    // Rejeu : retire seulement les points posés par cette étape.
    const points = (payload.points || []).filter((point) => !point?.proof?.step7Key?.startsWith('step7:mineral:'));
    parts.push({ part, file, payload, points });
  }
  const points = [];

  const ofrUrl = 'https://pubs.usgs.gov/of/2008/1155/data/PorCuTX2008.txt';
  const ofrReport = 'https://pubs.usgs.gov/of/2008/1155/';
  const ofrText = await fetchText(ofrUrl, 'usgs-ofr2008-1155-PorCuTX2008.txt', 'text/plain');
  const ofrRows = parseTsv(ofrText);
  const ofrExcerpt = (row) =>
    clip(
      `USGS OFR 2008-1155 · NameDeposit: ${row.NameDeposit} · Country: ${row.Country} · ` +
        `StateProvince: ${row.StateProvince || '—'} · LatitudeDecimal: ${row.LatitudeDecimal} · ` +
        `LongitudeDecimal: ${row.LongitudeDecimal} · DepositID: ${row.DepositID}`,
      520,
    );

  // 10400136 — Anita de Tibilos (Pérou)
  const anitaUrl = mrdsShowUrl('10400136');
  const anitaJsonUrl = mrdsJsonUrl('10400136');
  const anitaRecord = await fetchJson(anitaJsonUrl, 'mrds-10400136.json');
  if (anitaRecord?.deposits?.dep_id !== '10400136') throw new Error('MRDS 10400136 : identifiant inattendu');
  const anitaName = mrdsName(anitaRecord);
  if (!/anita de tibilos/i.test(anitaName)) throw new Error('MRDS 10400136 : nom Anita de Tibilos absent');
  const anitaRows = ofrRows.filter((row) => /^Anita de Tibilos$/i.test(row.NameDeposit));
  if (!anitaRows.length) throw new Error('USGS OFR 2008-1155 : ligne Anita de Tibilos absente');
  const anitaRow = anitaRows[0];
  const anitaLat = Number(anitaRow.LatitudeDecimal);
  const anitaLon = Number(anitaRow.LongitudeDecimal);
  if (!validPoint({ lat: anitaLat, lon: anitaLon })) throw new Error('Anita de Tibilos : coordonnées OFR invalides');
  const anitaProof = makeProof({
    kind: 'coordonnee',
    text: 'Anita de Tibilos',
    url: ofrUrl,
    source: 'USGS Open-File Report 2008-1155 — table PorCuTX2008 (gisements porphyres Cu-Au)',
    geocoder: 'coordonnées publiées dans la table USGS OFR 2008-1155 (latitude/longitude décimales, WGS84)',
    matched: `Anita de Tibilos — ${anitaRow.Country} — ${anitaRow.LatitudeDecimal}, ${anitaRow.LongitudeDecimal}`,
    precision: 'coordonnées publiées du gisement dans la table USGS OFR 2008-1155 ; pas un point de zone',
    excerpt: ofrExcerpt(anitaRow),
    query: '10400136 Anita de Tibilos USGS OFR 2008-1155 Peru latitude longitude',
    reasoning:
      "La notice MRDS 10400136 (nom « Anita de Tibilos », Prospect, sans pays ni coordonnée dans MRDS) correspond à la ligne " +
      "« Anita de Tibilos » de la table officielle USGS Open-File Report 2008-1155 (PorCuTX2008.txt) : pays Peru, " +
      `latitude ${anitaRow.LatitudeDecimal}, longitude ${anitaRow.LongitudeDecimal}, DepositID ${anitaRow.DepositID}. ` +
      "La coordonnée publiée du gisement est posée telle quelle ; aucun repli sur un centre de pays.",
    consultedUrls: [anitaUrl, anitaJsonUrl, ofrUrl, ofrReport],
    step7Key: 'step7:mineral:10400136',
    country: anitaRow.Country,
  });

  // 10400204 et 10400221 — Bajo El Durazno (Argentine, Catamarca)
  const bajoRows = ofrRows.filter((row) => /^Bajo El Durazno$/i.test(row.NameDeposit));
  if (!bajoRows.length) throw new Error('USGS OFR 2008-1155 : ligne Bajo El Durazno absente');
  const bajoRow = bajoRows[0];
  const bajoLat = Number(bajoRow.LatitudeDecimal);
  const bajoLon = Number(bajoRow.LongitudeDecimal);
  if (!validPoint({ lat: bajoLat, lon: bajoLon })) throw new Error('Bajo El Durazno : coordonnées OFR invalides');
  const bajoPoints = [];
  for (const id of ['10400204', '10400221']) {
    const showUrl = mrdsShowUrl(id);
    const jsonUrl = mrdsJsonUrl(id);
    const record = await fetchJson(jsonUrl, `mrds-${id}.json`);
    if (record?.deposits?.dep_id !== id) throw new Error(`MRDS ${id} : identifiant inattendu`);
    const name = mrdsName(record);
    if (!/bajo el durazno/i.test(name)) throw new Error(`MRDS ${id} : nom Bajo El Durazno absent`);
    const proof = makeProof({
      kind: 'coordonnee',
      text: 'Bajo El Durazno',
      url: ofrUrl,
      source: `USGS Open-File Report 2008-1155 — table PorCuTX2008 + notice MRDS ${id}`,
      geocoder: 'coordonnées publiées dans la table USGS OFR 2008-1155 (latitude/longitude décimales, WGS84)',
      matched: `Bajo El Durazno — ${bajoRow.Country} (${bajoRow.StateProvince}) — ${bajoRow.LatitudeDecimal}, ${bajoRow.LongitudeDecimal}`,
      precision: 'coordonnées publiées du gisement dans la table USGS OFR 2008-1155 ; pas un point de zone',
      excerpt: `${ofrExcerpt(bajoRow)} · notice MRDS ${id} (${record.deposits.rec_tp || 'Model Type'}, ${record.deposits.dev_st || '—'})`,
      query: `MRDS ${id} Bajo El Durazno Argentina Catamarca USGS OFR 2008-1155`,
      reasoning:
        `La notice MRDS ${id} (nom « Bajo El Durazno », ${record.deposits.rec_tp || 'Model Type'}, ${record.deposits.dev_st || 'statut inconnu'}, sans pays ni coordonnée dans MRDS) ` +
        "correspond à la ligne « Bajo El Durazno » de la table officielle USGS Open-File Report 2008-1155 (PorCuTX2008.txt) : " +
        `pays ${bajoRow.Country}, province ${bajoRow.StateProvince}, latitude ${bajoRow.LatitudeDecimal}, longitude ${bajoRow.LongitudeDecimal}, DepositID ${bajoRow.DepositID}. ` +
        "Les deux notices MRDS 10400204 et 10400221 portent le même nom et partagent cette coordonnée publiée ; aucun point de pays n'est utilisé.",
      consultedUrls: [showUrl, jsonUrl, ofrUrl, ofrReport],
      step7Key: `step7:mineral:${id}`,
      country: bajoRow.Country,
    });
    bajoPoints.push({
      lat: bajoLat,
      lon: bajoLon,
      title: 'Bajo El Durazno',
      meta: `${bajoRow.Country} · ${bajoRow.StateProvince} · Bajo El Durazno · ${record.deposits.dev_st || '—'} · notice MRDS ${id} · position : coordonnée publiée (USGS OFR 2008-1155)`,
      count: 1,
      derived: true,
      basis: 'point-derive',
      proof,
      proofs: [proof],
    });
  }

  // 10400179 — Castle Mountain (même gisement que 10400180)
  const castleUrl = mrdsShowUrl('10400179');
  const castleJsonUrl = mrdsJsonUrl('10400179');
  const sisterUrl = mrdsShowUrl('10400180');
  const sisterJsonUrl = mrdsJsonUrl('10400180');
  const castleRecord = await fetchJson(castleJsonUrl, 'mrds-10400179.json');
  if (castleRecord?.deposits?.dep_id !== '10400179') throw new Error('MRDS 10400179 : identifiant inattendu');
  const castleComment = String(castleRecord?.comment?.cmt_txt || '');
  if (!/same as 10400180/i.test(castleComment)) throw new Error('MRDS 10400179 : commentaire de renvoi vers 10400180 absent');
  const sisterText = stripHtml(await fetchText(sisterUrl, 'mrds-show-10400180.html'));
  requireText(sisterText, 'Castle Mountain', 'MRDS 10400180');
  requireText(sisterText, 'Meagher county in Montana, United States', 'MRDS 10400180');
  const sisterCoord = requireMatch(
    sisterText,
    /Geographic coordinates:\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\s*\(WGS84\)/,
    'MRDS 10400180 coordonnées',
  );
  const castleLon = Number(sisterCoord[1]);
  const castleLat = Number(sisterCoord[2]);
  if (!validPoint({ lat: castleLat, lon: castleLon })) throw new Error('Castle Mountain : coordonnées de la notice sœur invalides');
  const sisterExcerpt = excerptAround(sisterText, 'Geographic coordinates:', 60, 210);
  const castleProof = makeProof({
    kind: 'coordonnee',
    text: 'Castle Mountain',
    url: sisterUrl,
    source: 'USGS MRDS — notice sœur 10400180 (renvoi officiel depuis 10400179)',
    geocoder: 'coordonnée publiée dans la notice MRDS 10400180 (WGS84)',
    matched: `Castle Mountain — Meagher County, Montana, United States — ${sisterCoord[1]}, ${sisterCoord[2]} (WGS84)`,
    precision: 'coordonnée publiée de la notice sœur 10400180 (même gisement selon le commentaire USGS de 10400179) ; pas une coordonnée propre à 10400179',
    excerpt: clip(`MRDS 10400179 — commentaire Deposit : « ${castleComment} » ; MRDS 10400180 — ${sisterExcerpt}`, 700),
    query: 'MRDS 10400179 Castle Mountain 10400180 Montana coordinates',
    reasoning:
      "La notice MRDS 10400179 « Castle Mountain » n'a ni pays ni coordonnée, mais porte le commentaire officiel USGS de la catégorie Deposit : " +
      `« ${castleComment} » (DCAUSEY, 12-JUL-11). La notice sœur 10400180, même nom « Castle Mountain », même état Past Producer, mêmes années ` +
      "(découverte 1864, production 1888-1961), donne Meagher County, Montana, United States et la coordonnée " +
      `${sisterCoord[1]}, ${sisterCoord[2]} (WGS84). Le point de la notice sœur est retenu pour le même gisement ; ce n'est pas un repli sur une ville ou un pays.`,
    consultedUrls: [castleUrl, castleJsonUrl, sisterUrl, sisterJsonUrl],
    step7Key: 'step7:mineral:10400179',
    country: 'United States',
  });

  // 10040117 — Silver Belt, Florence (miroir MRDS Western Mining History)
  const silverShowUrl = mrdsShowUrl('10040117');
  const silverJsonUrl = mrdsJsonUrl('10040117');
  const silverWmhUrl = 'https://westernmininghistory.com/mine-detail/10040117/';
  const silverRecord = await fetchJson(silverJsonUrl, 'mrds-10040117.json');
  if (silverRecord?.deposits?.dep_id !== '10040117') throw new Error('MRDS 10040117 : identifiant inattendu');
  const wmhText = stripHtml(await fetchText(silverWmhUrl, 'wmh-10040117.html'));
  requireText(wmhText, 'The Silver Belt, Florence is a mercury mine located in Fergus county, Montana', 'WMH 10040117');
  const wmhMatch = requireMatch(
    wmhText,
    /Mine Info Name:\s*(.*?)\s+State:\s*(.*?)\s+County:\s*(.*?)\s+Elevation:[\s\S]{0,80}?Commodity:\s*(.*?)\s+Lat,\s*Long:\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    'WMH 10040117 fiche',
  );
  const silverName = wmhMatch[1].trim();
  const silverState = wmhMatch[2].trim();
  const silverCounty = wmhMatch[3].trim();
  const silverCommodity = wmhMatch[4].trim();
  const silverLat = Number(wmhMatch[5]);
  const silverLon = Number(wmhMatch[6]);
  if (!validPoint({ lat: silverLat, lon: silverLon })) throw new Error('WMH 10040117 : coordonnée invalide');
  const silverProof = makeProof({
    kind: 'coordonnee',
    text: silverName,
    url: silverWmhUrl,
    source: 'Western Mining History — fiche miroir MRDS 10040117 (données MRDS historiques) + notice USGS MRDS 10040117',
    geocoder: 'coordonnées publiées dans le miroir MRDS Western Mining History (WGS84)',
    matched: `${silverName} — ${silverCounty} County, ${silverState}, United States — ${wmhMatch[5]}, ${wmhMatch[6]}`,
    precision: 'coordonnées publiées du site par le miroir MRDS Western Mining History ; la notice USGS actuelle a perdu nom et coordonnées ; pas un point de zone',
    excerpt: clip(
      `Mine Info Name: ${silverName} · State: ${silverState} · County: ${silverCounty} · Commodity: ${silverCommodity} · Lat, Long: ${wmhMatch[5]}, ${wmhMatch[6]} ; ` +
        excerptAround(wmhText, 'The Silver Belt, Florence is a mercury mine', 0, 150),
      700,
    ),
    query: 'MRDS 10040117 Silver Belt Florence Montana latitude longitude M054773',
    reasoning:
      "La notice MRDS 10040117 ne contient plus que l'identifiant MAS/MILS M054773, le type Vein Occurrence et aucun nom, pays ou coordonnée. " +
      "La recherche Internet retrouve la fiche miroir MRDS Western Mining History 10040117, qui restitue le nom « Silver Belt, Florence », " +
      `${silverCounty} County, ${silverState}, la commodité Mercury et « Lat, Long: ${wmhMatch[5]}, ${wmhMatch[6]} » ; ` +
      "la fiche précise que « All mine locations were obtained from the USGS Mineral Resources Data System ». " +
      "Le lieu est recoupé par l'index Mindat (Silver Belt - Florence occurrence, Lewistown, Montana). " +
      "Coordonnée publiée retenue telle quelle, avec la mention que la notice USGS actuelle est incomplète ; pas de repli sur un pays ou une ville.",
    consultedUrls: [silverShowUrl, silverJsonUrl, silverWmhUrl, 'https://www.mindat.org/loc-164571.html'],
    step7Key: 'step7:mineral:10040117',
    country: 'United States',
  });

  // Balmat 10082070 — propriété consolidée (New York, St. Lawrence County)
  const balmatUrl = mrdsShowUrl('10082070');
  const balmatJsonUrl = mrdsJsonUrl('10082070');
  const balmatText = stripHtml(await fetchText(balmatUrl, 'mrds-show-10082070.html'));
  const balmatJson = await fetchJson(balmatJsonUrl, 'mrds-10082070.json');
  const balmatProps = balmatJson?.properties || balmatJson || {};
  const balmatComments = (balmatProps.comment || []).map((entry) => entry.cmt_txt || '').join('\n');
  requireText(balmatText, 'Geographic areas', 'MRDS 10082070');
  const pit2 = coordBeforeLabel(balmatText, 'No. 2 open pit (MAS record)');
  const pit3 = coordBeforeLabel(balmatText, 'No. 3 open pit (MAS record)');
  requireText(balmatComments, 'No. 2 open pit mine MSHA INSPECTION REPORT 3-1-79', 'MRDS 10082070 commentaire 2');
  requireText(balmatComments, 'No. 3 open pit mine METAL AND NONMETAL HEALTH AND SAFETY INSPECTION 8/10/72', 'MRDS 10082070 commentaire 3');

  const balmat2JsonUrl = mrdsJsonUrl('10248348');
  const balmat2Record = await fetchJson(balmat2JsonUrl, 'mrds-10248348.json');
  if (balmat2Record?.deposits?.mas_id !== '0360890174') throw new Error('MRDS 10248348 : MAS inattendu');
  const balmat2Refs = (balmat2Record.bib_references || []).map((entry) => entry.refs || '').join(' ; ');
  requireText(balmat2Refs, 'MSHA INSPECTION REPORT 3-1-79', 'MRDS 10248348 références');
  const balmat2Merge = mergeSnippet(balmatText, '0360890174', '10248348');
  const balmat2Excerpt = clip(`MRDS 10082070 — ${excerptAround(balmatText, 'No. 2 open pit (MAS record)', 120, 30)} ; fusion : ${balmat2Merge} ; références 10248348 : ${balmat2Refs}`, 700);
  const balmat2Proof = makeProof({
    kind: 'coordonnee',
    text: 'Balmat No. 2 open pit',
    url: balmatUrl,
    source: 'USGS MRDS 10082070 (Balmat No. 2, 3 and 4 mines) + notice fusionnée 10248348',
    geocoder: 'coordonnée publiée dans la notice MRDS 10082070, point « Ore Body — No. 2 open pit (MAS record) » (WGS84)',
    matched: `Balmat No. 2 open pit — St. Lawrence County, New York, United States — ${pit2.lon}, ${pit2.lat} (WGS84)`,
    precision: 'coordonnée publiée du point « No. 2 open pit (MAS record) » de la notice consolidée 10082070 (WGS84) ; pas un point de zone',
    excerpt: balmat2Excerpt,
    query: 'MRDS 10248348 MAS 0360890174 Balmat No 2 open pit coordinates merged 10082070',
    reasoning:
      "La notice MRDS 10248348 (MAS/MILS 0360890174, Past Producer, Lead/Zinc) n'a ni pays ni coordonnée. " +
      `La table officielle « Links to other databases » de la notice consolidée 10082070 indique « ${balmat2Merge} ». ` +
      "Le commentaire officiel de 10082070 (PSCHRUBE, 02-APR-10) et les références de 10248348 portent tous deux « MSHA INSPECTION REPORT 3-1-79 », " +
      "et le reporter de 10082070 mentionne « Balmat No 2 and 3 open pit mine records 10248348 and 10223636 ». " +
      `La notice 10082070 publie le point « Ore Body — No. 2 open pit (MAS record) » ${pit2.lon}, ${pit2.lat} (WGS84) ; ce point exact est retenu.`,
    consultedUrls: [balmatUrl, balmatJsonUrl, mrdsShowUrl('10248348'), balmat2JsonUrl],
    step7Key: 'step7:mineral:10248348',
    country: 'United States',
  });

  const balmat3JsonUrl = mrdsJsonUrl('10223636');
  const balmat3Record = await fetchJson(balmat3JsonUrl, 'mrds-10223636.json');
  if (balmat3Record?.deposits?.mas_id !== '0360890178') throw new Error('MRDS 10223636 : MAS inattendu');
  const balmat3Refs = (balmat3Record.bib_references || []).map((entry) => entry.refs || '').join(' ; ');
  requireText(balmat3Refs, '8/10/72', 'MRDS 10223636 références');
  const balmat3Merge = mergeSnippet(balmatText, '0360890178', '10223636');
  const balmat3Excerpt = clip(`MRDS 10082070 — ${excerptAround(balmatText, 'No. 3 open pit (MAS record)', 120, 30)} ; fusion : ${balmat3Merge} ; références 10223636 : ${balmat3Refs}`, 700);
  const balmat3Proof = makeProof({
    kind: 'coordonnee',
    text: 'Balmat No. 3 open pit',
    url: balmatUrl,
    source: 'USGS MRDS 10082070 (Balmat No. 2, 3 and 4 mines) + notice fusionnée 10223636',
    geocoder: 'coordonnée publiée dans la notice MRDS 10082070, point « Ore Body — No. 3 open pit (MAS record) » (WGS84)',
    matched: `Balmat No. 3 open pit — St. Lawrence County, New York, United States — ${pit3.lon}, ${pit3.lat} (WGS84)`,
    precision: 'coordonnée publiée du point « No. 3 open pit (MAS record) » de la notice consolidée 10082070 (WGS84) ; pas un point de zone',
    excerpt: balmat3Excerpt,
    query: 'MRDS 10223636 MAS 0360890178 Balmat No 3 open pit coordinates merged 10082070',
    reasoning:
      "La notice MRDS 10223636 (MAS/MILS 0360890178, Past Producer, Lead/Zinc) n'a ni pays ni coordonnée. " +
      `La table officielle « Links to other databases » de la notice consolidée 10082070 indique « ${balmat3Merge} ». ` +
      "Le commentaire officiel de 10082070 (PSCHRUBE, 02-APR-10) mentionne « No. 3 open pit mine METAL AND NONMETAL HEALTH AND SAFETY INSPECTION 8/10/72 » " +
      "et les références de 10223636 portent « METAL AND NONMETAL HEALTH AND SAFETY INSPECTION 8/10/72 » ; le reporter de 10082070 cite les dossiers 10248348 et 10223636. " +
      `La notice 10082070 publie le point « Ore Body — No. 3 open pit (MAS record) » ${pit3.lon}, ${pit3.lat} (WGS84) ; ce point exact est retenu.`,
    consultedUrls: [balmatUrl, balmatJsonUrl, mrdsShowUrl('10223636'), balmat3JsonUrl],
    step7Key: 'step7:mineral:10223636',
    country: 'United States',
  });

  const balmatPropJsonUrl = mrdsJsonUrl('10247734');
  const balmatPropRecord = await fetchJson(balmatPropJsonUrl, 'mrds-10247734.json');
  if (balmatPropRecord?.deposits?.mas_id !== '0360890010') throw new Error('MRDS 10247734 : MAS inattendu');
  const balmatPropRefs = (balmatPropRecord.bib_references || []).map((entry) => entry.refs || '').join(' ');
  requireText(balmatPropRefs, 'MAS REPT FOR #0360890001 (BALMAT MINES) COVERS THE BALMAT', 'MRDS 10247734 références');
  requireText(balmatPropRefs, '#4, 3, & 2 MINES AS ONE PROPERTY', 'MRDS 10247734 références');
  const balmatPropMerge = mergeSnippet(balmatText, '0360890010', '10247734');
  const balmatCoords = wgs84InSection(balmatText, 'Geographic coordinates', 'Geographic areas');
  if (balmatCoords.length < 3) throw new Error('MRDS 10082070 : moins de 3 points publiés pour le centroïde');
  const centroid = {
    lat: Number((balmatCoords.reduce((sum, entry) => sum + entry.lat, 0) / balmatCoords.length).toFixed(5)),
    lon: Number((balmatCoords.reduce((sum, entry) => sum + entry.lon, 0) / balmatCoords.length).toFixed(5)),
  };
  if (!validPoint(centroid)) throw new Error('Balmat propriété : centroïde invalide');
  const balmatPropProof = makeProof({
    kind: 'zone',
    text: 'Balmat No. 2, 3 et 4 — propriété consolidée (MRDS 10247734)',
    url: balmatUrl,
    source: 'USGS MRDS 10082070 (Balmat No. 2, 3 and 4 mines) + notice fusionnée 10247734',
    geocoder: `centroïde des ${balmatCoords.length} points publiés (Main Entrance / Ore Body) de la notice MRDS 10082070 (WGS84)`,
    matched: 'Balmat No. 2, 3 et 4 — St. Lawrence County, New York, United States',
    precision: 'point de zone, pas l\'objet — centroïde des points publiés de la propriété Balmat No. 2, 3 et 4 (notice consolidée 10082070) ; la ligne fusionnée 10247734 ne porte pas de coordonnée propre',
    excerpt: clip(
      `fusion : ${balmatPropMerge} ; références 10247734 : ${balmatPropRefs} ; ` +
        `points 10082070 : ${balmatCoords.map((entry) => `${entry.lon}, ${entry.lat}`).join(' | ')}`,
      700,
    ),
    query: 'MRDS 10247734 MAS 0360890010 Balmat mines property coordinates',
    reasoning:
      "La notice MRDS 10247734 (MAS/MILS 0360890010, W020679, sans pays ni coordonnée) est fusionnée dans la notice consolidée 10082070 : " +
      `« ${balmatPropMerge} ». Ses références précisent « MAS REPT FOR #0360890001 (BALMAT MINES) COVERS THE BALMAT #4, 3, & 2 MINES AS ONE PROPERTY ». ` +
      "Elle ne représente donc pas un point unique mais la propriété Balmat No. 2, 3 et 4. " +
      `La notice 10082070 publie ${balmatCoords.length} points (No. 2 shaft, No. 3 shaft, No. 4, No. 2 open pit, No. 3 open pit) ; ` +
      "leur centroïde est posé comme point de zone avec la mention « point de zone, pas l'objet ». " +
      "Lieu retenu : St. Lawrence County, New York (United States), d'après les liens de fusion et la zone géographique publiée de 10082070.",
    consultedUrls: [balmatUrl, balmatJsonUrl, mrdsShowUrl('10247734'), balmatPropJsonUrl],
    step7Key: 'step7:mineral:10247734',
    country: 'United States',
  });

  // 10272357 — MAS 0360890173 : aucun nom, pays ni coordonnée ; zone comté FIPS déduite du préfixe MAS
  const missingUrl = mrdsShowUrl('10272357');
  const missingJsonUrl = mrdsJsonUrl('10272357');
  const missingRecord = await fetchJson(missingJsonUrl, 'mrds-10272357.json');
  if (missingRecord?.deposits?.mas_id !== '0360890173') throw new Error('MRDS 10272357 : MAS inattendu');
  const missingRefs = (missingRecord.bib_references || []).map((entry) => entry.refs || '').join(' ; ');
  requireText(missingRefs, 'LOCATION FROM MSHA', 'MRDS 10272357 références');
  requireText(missingRefs, 'ASSOC. MILL SEQ. #0360899007', 'MRDS 10272357 références');
  if (balmatText.includes('0360890173') || balmatText.includes('10272357')) {
    throw new Error('MRDS 10272357 : la notice est désormais fusionnée dans 10082070, revoir le point');
  }
  const masId = missingRecord.deposits.mas_id;
  const stateCode = String(Number(masId.slice(0, 3))).padStart(2, '0');
  const countyCode = masId.slice(3, 6);
  const fips = `${stateCode}${countyCode}`;
  const gazetteerUrl = 'https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_gaz_counties_36.txt';
  const gazetteerText = await fetchText(gazetteerUrl, 'us-census-2025-gaz-counties-36.txt', 'text/plain');
  const gazLines = gazetteerText.split(/\r?\n/).filter((line) => line.trim());
  const gazHeader = gazLines[0].split('|').map((cell) => cell.trim());
  const gazRow = gazLines
    .slice(1)
    .map((line) => line.split('|'))
    .find((cells) => cells[1] === fips);
  if (!gazRow) throw new Error(`Census Gazetteer : comté FIPS ${fips} absent`);
  const countyName = gazRow[gazHeader.indexOf('NAME')].trim();
  const countyLat = Number(gazRow[gazHeader.indexOf('INTPTLAT')]);
  const countyLon = Number(gazRow[[gazHeader.indexOf('INTPTLONG'), gazHeader.indexOf('INTPTLON')].find((index) => index >= 0)]);
  if (!validPoint({ lat: countyLat, lon: countyLon })) throw new Error('Census Gazetteer : coordonnée de comté invalide');
  const missingTitle = `MRDS 10272357 — ${countyName}`;
  const missingProof = makeProof({
    kind: 'zone',
    text: missingTitle,
    url: gazetteerUrl,
    source: 'U.S. Census Bureau — Gazetteer 2025, comtés de New York (2025_gaz_counties_36.txt) + notice MRDS 10272357',
    geocoder: 'centre interne du comté (INTPTLAT/INTPTLON du Gazetteer Census 2025)',
    matched: `${countyName} (GEOID ${fips}) — ${countyLat}, ${countyLon}`,
    precision: `point de zone, pas l'objet — centre interne du comté (${countyName}, FIPS ${fips}), dérivé du préfixe MAS/MILS ${masId.slice(0, 6)} de la notice 10272357 ; coordonnée propre de la mine introuvable (notice MRDS sans nom ni coordonnée, absente de la fusion 10082070, rapport MSHA non publié en ligne)`,
    excerpt: clip(
      `MRDS 10272357 (MAS/MILS ${masId}, ${missingRecord.deposits.mrds_id || '—'}, ${missingRecord.deposits.dev_st || '—'}, ${missingRecord.deposits.oper_tp || '—'}, propriétaire ${missingRecord.ownership?.owner_name || '—'} ${missingRecord.ownership?.info_yr || ''}) ; ` +
        `références : ${missingRefs} ; Census : ${gazRow.join('|')}`,
      700,
    ),
    query: 'MRDS 10272357 MAS 0360890173 W044891 St. Lawrence County New York coordinates',
    reasoning:
      `La notice MRDS 10272357 (MAS/MILS ${masId}, MRDS ${missingRecord.deposits.mrds_id || '—'}, opérateur ${missingRecord.ownership?.owner_name || '—'} ${missingRecord.ownership?.info_yr || ''}) ` +
      "n'a ni nom, ni pays, ni coordonnée ; elle n'est pas citée dans la table de fusion de la notice 10082070 (Balmat) consultée. " +
      `Ses références indiquent « LOCATION FROM MSHA » et « ASSOC. MILL SEQ. #0360899007 » sans donnée géographique. ` +
      `Le préfixe MAS/MILS ${masId.slice(0, 6)} = code État ${stateCode} + code comté ${countyCode} donne le FIPS comté ${fips} ; ` +
      `le Gazetteer officiel du Census pour l'État ${stateCode} donne ${countyName}, latitude ${countyLat}, longitude ${countyLon}. ` +
      "Aucune coordonnée propre n'étant publiée dans les notices USGS/MRDS, le centre interne du comté est posé comme point de zone avec la mention « point de zone, pas l'objet ».",
    consultedUrls: [missingUrl, missingJsonUrl, balmatUrl, gazetteerUrl],
    step7Key: 'step7:mineral:10272357',
    country: 'United States',
  });

  // Blocages restants : aucune donnée localisante publiée.
  const blockedEntries = [];
  const blockedNotes = [];
  for (const [kind, id] of Object.entries(MINERAL_BLOCKED)) {
    const showUrl = mrdsShowUrl(id);
    const jsonUrl = mrdsJsonUrl(id);
    const record = await fetchJson(jsonUrl, `mrds-${id}.json`);
    if (record?.deposits?.dep_id !== id) throw new Error(`MRDS ${id} : identifiant inattendu`);
    if (mrdsName(record) || record.geo_coordinates || record.location?.country) {
      throw new Error(`MRDS ${id} : une donnée localisante est apparue, revoir le blocage`);
    }
    const operation = record.deposits.oper_tp || '—';
    await fetchText(showUrl, `mrds-show-${id}.html`);
    const cause =
      `ligne MRDS ${id} sans nom, pays ni coordonnée publiés (operation type ${operation} ; notice USGS JSON/HTML consultée ; ` +
      "recherches web sur l'identifiant et WBFERGUS sans résultat ; géométrie du service ArcGIS compact écartée car copiée de la notice précédente 10400234 Nowy Kosciol)";
    blockedEntries.push({ key: id, cause });
    blockedNotes.push(`${id} (${operation})`);
  }
  const blocked = summarizeBlocked(blockedEntries);

  // Points posés (9 lignes MRDS résolues)
  const newPoints = [
    {
      lat: anitaLat,
      lon: anitaLon,
      title: 'Anita de Tibilos',
      meta: `${anitaRow.Country} · Anita de Tibilos · Prospect · position : coordonnée publiée (USGS OFR 2008-1155)`,
      count: 1,
      derived: true,
      basis: 'point-derive',
      proof: anitaProof,
      proofs: [anitaProof],
    },
    ...bajoPoints,
    {
      lat: castleLat,
      lon: castleLon,
      title: 'Castle Mountain',
      meta: 'United States · Montana · Meagher · Castle Mountain · Past Producer · coordonnée de la notice sœur 10400180',
      count: 1,
      derived: true,
      basis: 'point-derive',
      proof: castleProof,
      proofs: [castleProof],
    },
    {
      lat: silverLat,
      lon: silverLon,
      title: silverName,
      meta: `United States · ${silverState} · ${silverCounty} · ${silverName} · ${silverCommodity} · position : coordonnée du miroir MRDS (Western Mining History)`,
      count: 1,
      derived: true,
      basis: 'point-derive',
      proof: silverProof,
      proofs: [silverProof],
    },
    {
      lat: pit2.lat,
      lon: pit2.lon,
      title: 'Balmat No. 2 open pit',
      meta: 'United States · New York · St. Lawrence · Balmat No. 2 open pit · Past Producer · coordonnée publiée (MRDS 10082070)',
      count: 1,
      derived: true,
      basis: 'point-derive',
      proof: balmat2Proof,
      proofs: [balmat2Proof],
    },
    {
      lat: pit3.lat,
      lon: pit3.lon,
      title: 'Balmat No. 3 open pit',
      meta: 'United States · New York · St. Lawrence · Balmat No. 3 open pit · Past Producer · coordonnée publiée (MRDS 10082070)',
      count: 1,
      derived: true,
      basis: 'point-derive',
      proof: balmat3Proof,
      proofs: [balmat3Proof],
    },
    {
      lat: centroid.lat,
      lon: centroid.lon,
      title: 'Balmat No. 2, 3 et 4 — propriété consolidée',
      meta: 'United States · New York · St. Lawrence · Balmat No. 2, 3 et 4 · point de zone, pas l\'objet (centroïde MRDS 10082070)',
      count: 1,
      derived: true,
      basis: 'zone-derive',
      proof: balmatPropProof,
      proofs: [balmatPropProof],
    },
    {
      lat: countyLat,
      lon: countyLon,
      title: missingTitle,
      meta: `United States · New York · ${countyName} · point de zone, pas l'objet (centre du comté, FIPS ${fips})`,
      count: 1,
      derived: true,
      basis: 'zone-derive',
      proof: missingProof,
      proofs: [missingProof],
    },
  ];

  for (const point of [...points, ...newPoints]) {
    if (!validPoint(point)) throw new Error(`Point minéral invalide : ${point.title}`);
    for (const proof of [point.proof, ...(point.proofs || [])]) {
      for (const field of PROOF_FIELDS) {
        if (typeof proof?.[field] !== 'string' || !proof[field].length) {
          throw new Error(`Preuve incomplète (${point.title} · ${field})`);
        }
      }
    }
    if (point.proof?.kind === 'zone' && !point.proof.precision.includes("point de zone, pas l'objet")) {
      throw new Error(`Mention de zone absente (${point.title})`);
    }
  }

  // Ajout au dernier lot pour garder les lots existants stables.
  const target = parts[parts.length - 1];
  target.points = [...target.points, ...newPoints];
  const allPoints = parts.flatMap((entry) => entry.points);
  const derivedPoints = allPoints.filter((point) => point.derived === true).length;
  const total = Number(header.derived?.total ?? header.meta?.['Lignes lues'] ?? allPoints.length);
  const placed = allPoints.length;
  if (placed + blocked.count !== total) {
    throw new Error(`Compteur incohérent : ${placed} posés + ${blocked.count} bloqués ≠ ${total}`);
  }
  const now = new Date().toISOString();
  const causesText = blocked.causes.map((entry) => `${entry.count} × ${entry.cause}`).join(' · ');
  const derived = {
    ...header.derived,
    at: now,
    method:
      "ligne MRDS sans coordonnée : recherche Internet et sources officielles (notice MRDS sœur, table USGS OFR 2008-1155, " +
      "miroir MRDS Western Mining History, table de fusion MRDS 10082070, gazetteer Census) ; centre du pays (Natural Earth) " +
      "quand le pays est publié ; repli sur une zone avec la mention « point de zone, pas l'objet » ; sinon blocage nommé",
    total,
    placed,
    unmatched: blocked.count,
    points: placed,
    derivedPoints,
    blocked,
    unplacedTitles: blocked.entries.map((entry) => entry.key),
    note:
      `${placed} lignes sur ${total} posées en ${placed} points (${derivedPoints} dérivées) ; ` +
      `${blocked.count} bloquée${blocked.count > 1 ? 's' : ''} (${causesText})`,
  };
  const meta = {
    ...header.meta,
    'Points dérivés': String(derivedPoints),
    Bloqués: String(blocked.count),
  };
  const readAt = Date.now();
  header.count = placed;
  header.drawn = placed;
  header.readAt = readAt;
  header.meta = meta;
  header.derived = derived;
  header.snapshot = { ...(header.snapshot || {}), writtenAt: now };
  header.parts = parts.map((entry) => ({
    ...entry.part,
    count: entry.points.length,
  }));
  for (const entry of parts) {
    entry.payload.count = placed;
    entry.payload.drawn = placed;
    entry.payload.readAt = readAt;
    entry.payload.meta = meta;
    entry.payload.derived = derived;
    if (entry.payload.snapshot) entry.payload.snapshot = { ...entry.payload.snapshot, writtenAt: now };
    entry.payload.points = entry.points;
    await fsp.writeFile(entry.file, JSON.stringify(entry.payload));
  }
  await fsp.writeFile(headerFile, JSON.stringify(header));
  return {
    layer: 'minerals',
    count: placed,
    placed,
    blocked: blocked.count,
    points: placed,
    derivedPoints,
    added: newPoints.length,
    parts: header.parts,
    blockedKeys: blocked.entries.map((entry) => entry.key),
  };
}

async function main() {
  const countryIndex = await buildCountryIndex();
  const who = await resolveWhoLayer(countryIndex);
  const minerals = await resolveMineralsLayer();
  console.log(JSON.stringify({ ok: true, who, minerals }, null, 1));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || error);
    process.exit(1);
  });
}
