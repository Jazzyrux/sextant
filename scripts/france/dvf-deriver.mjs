#!/usr/bin/env node
/**
 * Dérive explicitement les 492 418 ventes DVF sans coordonnée publiée à partir
 * du centre de leur commune, lu sur l'API officielle geo.api.gouv.fr.
 *
 *   node scripts/france/dvf-deriver.mjs
 *
 * Aucune ligne n'est écartée : chaque vente reçoit lat/lon, derived=true,
 * derivedMethod='commune-center' et positionBasis. Les morceaux sont réécrits
 * sous 20 Mio avec un sha256 par morceau ; l'index porte les comptes avant/après
 * et les départements absents de la source (57, 67, 68, 976).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const OUT = path.join(RACINE, 'public', 'data', 'layers', 'france-dvf');
const INDEX_OUT = path.join(OUT, 'sans-coordonnee.parts.json');
const MAX_MORCEAU = 20 * 1024 * 1024;
const LIMITE_TAMPON = MAX_MORCEAU - 4096;
const CENTRES_URL = 'https://geo.api.gouv.fr/communes?fields=nom,code,centre,anciensCodes&format=json';
const DEPARTEMENTS_URL = 'https://geo.api.gouv.fr/departements?fields=code,nom,region&format=json';

const lireJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const ecrireJson = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);

async function jsonUrl(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000), headers: { Accept: 'application/json', 'User-Agent': 'Sextant-ATLAS/1.0 (DVF derive)' } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

const centresList = await jsonUrl(CENTRES_URL);
if (!Array.isArray(centresList) || centresList.length < 30000) {
  throw new Error(`Référentiel des communes incomplet : ${centresList?.length ?? 0}`);
}
const centres = new Map();
const byAncien = new Map();
const byNomDepartement = new Map();
const byNom = new Map();
const byNomOverseas = new Map();
const normalizeNom = (nom) => String(nom || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
for (const c of centresList) {
  const lon = Number(c?.centre?.coordinates?.[0]);
  const lat = Number(c?.centre?.coordinates?.[1]);
  if (!c?.code || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
  const centre = { lon, lat, nom: c.nom || null };
  centres.set(String(c.code), centre);
  for (const ancien of Array.isArray(c.anciensCodes) ? c.anciensCodes : []) byAncien.set(String(ancien), centre);
  const dept = String(c.code).startsWith('97') ? String(c.code).slice(0, 3) : String(c.code).slice(0, 2);
  const key = `${dept}|${normalizeNom(c.nom)}`;
  if (!byNomDepartement.has(key)) byNomDepartement.set(key, centre);
  const nomKey = normalizeNom(c.nom);
  if (!byNom.has(nomKey)) byNom.set(nomKey, centre);
  else if (byNom.get(nomKey) !== centre) byNom.set(nomKey, null);
  if (/^9[78]/.test(String(c.code)) && !byNomOverseas.has(nomKey)) byNomOverseas.set(nomKey, centre);
}
const departementsList = await jsonUrl(DEPARTEMENTS_URL);
const departements = new Map((Array.isArray(departementsList) ? departementsList : []).map((d) => [String(d.code), { code: String(d.code), nom: d.nom || null, region: d.region?.nom || d.region || null }]));
const missingDepartmentCodes = ['57', '67', '68', '976'];
const missingDepartments = missingDepartmentCodes.map((code) => ({
  code,
  nom: departements.get(code)?.nom || null,
  region: departements.get(code)?.region || null,
  rawLines: 0,
  archiveStatus: 404,
  enrichedLines: 0,
  reason: 'La source officielle DVF ne publie ni fichier départemental ni ligne dans les 6 fichiers géolocalisés enrichis ; 0 ligne sur 20 060 182 lues.',
}));

const oldIndex = lireJson(INDEX_OUT);
const oldParts = Array.isArray(oldIndex.parts) ? oldIndex.parts : [];
const features = [];
for (const part of oldParts) {
  const payload = lireJson(path.join(OUT, part.file));
  const rows = Array.isArray(payload.features) ? payload.features : [];
  for (const row of rows) features.push(row);
}
if (!features.length) throw new Error('Aucune vente sans coordonnée dans les morceaux publiés');

const missingCommunes = [];
let derived = 0;
for (const row of features) {
  const code = String(row.codeCommune || '').trim();
  let centre = centres.get(code) || byAncien.get(code) || null;
  if (!centre && row.commune) {
    const raw = String(row.commune)
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\s+\d+\s*(?:eme|er|e)?\s*(?:arrondissement)?\s*$/i, '')
      .trim();
    const base = normalizeNom(raw);
    const dept = String(row.departement || (code.length === 5 && code.startsWith('97') ? code.slice(0, 3) : code.slice(0, 2)));
    centre = byNomDepartement.get(`${dept}|${base}`) || (dept.startsWith('97') ? byNomOverseas.get(base) : null) || byNom.get(base) || null;
  }
  if (centre) {
    row.lat = centre.lat;
    row.lon = centre.lon;
    row.derived = true;
    row.derivedMethod = 'commune-center';
    row.positionBasis = `centre de commune ${centre.nom || row.commune || code} (coordonnée absente de la source DVF${centre && centres.get(code) ? '' : ' ; code commune rattaché au référentiel courant'})`;
    derived += 1;
  } else {
    row.lat = null;
    row.lon = null;
    row.derived = false;
    row.derivedMethod = null;
    row.positionBasis = 'commune absente du référentiel geo.api';
    missingCommunes.push(code || null);
  }
}

// Nouveaux morceaux sous 20 Mio.
for (const part of oldParts) {
  const file = path.join(OUT, part.file);
  if (existsSync(file)) unlinkSync(file);
}
const morceaux = [];
let tampon = [];
let taille = 0;
const ecrire = () => {
  if (!tampon.length) return;
  const numero = String(morceaux.length + 1).padStart(2, '0');
  const nom = `sans-coordonnee.part-${numero}.json`;
  const buffer = Buffer.from(`{"objects":${tampon.length},"features":[${tampon.join(',')}]}`);
  if (buffer.byteLength > MAX_MORCEAU) throw new Error(`${nom} dépasse 20 Mio`);
  writeFileSync(path.join(OUT, nom), buffer);
  morceaux.push({
    file: nom,
    objects: tampon.length,
    bytes: buffer.byteLength,
    sha256: createHash('sha256').update(buffer).digest('hex'),
  });
  tampon = [];
  taille = 0;
};
for (const row of features) {
  const texte = JSON.stringify(row);
  const octets = Buffer.byteLength(texte) + 1;
  if (taille + octets > LIMITE_TAMPON) ecrire();
  tampon.push(texte);
  taille += octets;
}
ecrire();

const index = {
  ...oldIndex,
  ok: features.length === oldIndex.count && missingCommunes.length === 0,
  count: features.length,
  beforeDerived: oldIndex.count,
  derived,
  derivedMethod: 'commune-center',
  positionBasis: 'centre de commune (coordonnée absente de la source DVF)',
  sourceUrlCentre: CENTRES_URL,
  referentialCommunes: centres.size,
  missingCommunes: { count: missingCommunes.length, sample: [...new Set(missingCommunes)].slice(0, 20) },
  missingDepartments,
  parts: morceaux,
  totalBytes: morceaux.reduce((somme, m) => somme + m.bytes, 0),
  note:
    'Chaque vente sans coordonnée publiée est posée au centre de sa commune (geo.api.gouv.fr) ' +
    'avec derived=true, derivedMethod=commune-center et positionBasis ; aucune ligne écartée. ' +
    'Les départements 57, 67, 68 et 976 restent absents de la source officielle (0 ligne sur 20 060 182, archive 404).',
  updatedAt: new Date().toISOString(),
};
ecrireJson(INDEX_OUT, index);

// Complète l'index national et la couche posée avec les mêmes métadonnées.
const idxNational = path.join(OUT, 'index.json');
if (existsSync(idxNational)) {
  const national = lireJson(idxNational);
  national.missingDepartments = missingDepartments;
  national.sansCoordonnee = {
    count: features.length,
    derived,
    derivedMethod: index.derivedMethod,
    positionBasis: index.positionBasis,
    sourceUrlCentre: CENTRES_URL,
    missingCommunes: index.missingCommunes.count,
  };
  national.sourceUrlCentre = CENTRES_URL;
  national.updatedAt = new Date().toISOString();
  ecrireJson(idxNational, national);
}
const couche = path.join(RACINE, 'public', 'data', 'layers', 'fr-dvf-sales.json');
if (existsSync(couche)) {
  const layer = lireJson(couche);
  layer.missingDepartments = missingDepartments;
  layer.sansCoordonnee = {
    count: features.length,
    derived,
    derivedMethod: index.derivedMethod,
    positionBasis: index.positionBasis,
    sourceUrlCentre: CENTRES_URL,
    missingCommunes: index.missingCommunes.count,
  };
  ecrireJson(couche, layer);
}

console.log(JSON.stringify({
  count: features.length,
  derived,
  missingCommunes: index.missingCommunes.count,
  parts: morceaux.length,
  totalBytes: index.totalBytes,
  missingDepartments: missingDepartments.map((d) => `${d.code} ${d.nom}`),
}, null, 1));
