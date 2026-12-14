#!/usr/bin/env node
/**
 * Lit un département et écrit ses morceaux de géométrie.
 *
 * Une seule logique pour les deux usages : la passe locale
 * (`cadastre-lots.mjs`) et la publication en Release GitHub
 * (`cadastre-release.mjs`, exécuté par Actions). L'appelant choisit le dossier
 * de sortie et le magasin d'archives ; rien d'autre ne change.
 */
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, writeFileSync } from 'node:fs';
import { mkdir, rename, stat, unlink } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { eachFeature, geometryStats } from './cadastre-lire.mjs';

const WFS = 'https://data.geopf.fr/wfs/ows';
const TYPENAME = 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS:parcelle';
export const MAX_MORCEAU = 20 * 1024 * 1024;
export const PAS_MAILLE = 0.02;

/**
 * Les 101 départements publiés, dans l'ordre du cadastre.
 *
 * Saint-Pierre-et-Miquelon (975) est une collectivité, pas un département :
 * Etalab ne publie aucune archive `cadastre-975-departements.geojson.gz`
 * (HTTP 404), donc elle ne fait pas partie du compte.
 */
export const DEPARTEMENTS_PAR_DEFAUT = [
  ...Array.from({ length: 19 }, (_, i) => String(i + 1).padStart(2, '0')),
  '2A', '2B',
  ...Array.from({ length: 75 }, (_, i) => String(i + 21).padStart(2, '0')),
  '971', '972', '973', '974', '976',
];

export const ARCHIVE = (dept) =>
  `https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/${dept}/cadastre-${dept}-parcelles.json.gz`;

const compact = (valeur) => Math.round(valeur * 1e5) / 1e5;

async function telecharger(dept, storeDir) {
  const destination = path.join(storeDir, `${dept}.geojson.gz`);
  if (existsSync(destination) && (await stat(destination)).size > 1000) {
    return { fichier: destination, bytes: (await stat(destination)).size };
  }
  await mkdir(storeDir, { recursive: true });
  const reponse = await fetch(ARCHIVE(dept), {
    redirect: 'follow',
    signal: AbortSignal.timeout(900_000),
  });
  if (!reponse.ok || !reponse.body) throw new Error(`archive HTTP ${reponse.status}`);
  const temporaire = `${destination}.partiel`;
  const sortie = createWriteStream(temporaire);
  let bytes = 0;
  for await (const morceau of reponse.body) {
    bytes += morceau.byteLength;
    if (!sortie.write(Buffer.from(morceau))) await once(sortie, 'drain');
  }
  await new Promise((fini, echec) => sortie.end((e) => (e ? echec(e) : fini())));
  await rename(temporaire, destination);
  return { fichier: destination, bytes };
}

async function annonceWfs(dept) {
  const filtre = `<Filter><PropertyIsEqualTo><PropertyName>code_dep</PropertyName><Literal>${dept}</Literal></PropertyIsEqualTo></Filter>`;
  const url =
    `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=${encodeURIComponent(TYPENAME)}` +
    `&COUNT=0&RESULTTYPE=hits&FILTER=${encodeURIComponent(filtre)}`;
  try {
    const reponse = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!reponse.ok) return null;
    const texte = await reponse.text();
    const trouve = texte.match(/numberMatched="(\d+)"/);
    const nombre = trouve ? Number(trouve[1]) : 0;
    return nombre > 0 ? nombre : null;
  } catch {
    return null;
  }
}

/** La parcelle compactée : identifiant, anneaux, centroïde. */
function parcelle(feature) {
  const geometrie = feature?.geometry;
  if (!geometrie) return null;
  const stats = geometryStats(geometrie);
  if (!stats) return null;
  const anneaux =
    geometrie.type === 'Polygon'
      ? geometrie.coordinates
      : geometrie.type === 'MultiPolygon'
        ? geometrie.coordinates.flat()
        : null;
  if (!anneaux?.length) return null;
  const proprietes = feature.properties || {};
  return {
    i: `${proprietes.code_insee ?? ''}-${proprietes.section ?? ''}-${proprietes.numero ?? ''}`,
    p: anneaux.map((anneau) => anneau.map(([lon, lat]) => [compact(lon), compact(lat)])),
    c: [compact(stats.lon), compact(stats.lat)],
    n: Number(proprietes.contenance ?? 0) || 0,
  };
}

/**
 * Écrit les morceaux d'un département dans `outDir`.
 *
 * `mailles` est rendu pour que l'index garde la maille du département. Le
 * magasin brut est jeté après lecture, sauf `garder`.
 */
export async function traiterDepartement(dept, {
  outDir,
  storeDir,
  garder = false,
  onProgress = null,
} = {}) {
  const debut = Date.now();
  const { fichier, bytes } = await telecharger(dept, storeDir);
  const annonce = await annonceWfs(dept);
  const morceaux = [];
  let tampon = [];
  let tailleTampon = 0;
  let parcelles = 0;
  let sansGeometrie = 0;
  let sommets = 0;
  let features = 0;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  const mailles = new Map();

  const ecrireMorceau = () => {
    if (!tampon.length) return;
    const numero = String(morceaux.length + 1).padStart(2, '0');
    const nom = `${dept}.part-${numero}.json`;
    const buffer = Buffer.from(
      `{"dept":"${dept}","objects":${tampon.length},"features":[${tampon.join(',')}]}`,
    );
    writeFileSync(path.join(outDir, nom), buffer);
    morceaux.push({
      file: nom,
      objects: tampon.length,
      bytes: buffer.byteLength,
      sha256: createHash('sha256').update(buffer).digest('hex'),
    });
    tampon = [];
    tailleTampon = 0;
  };

  // Lecture en flux, parcelle par parcelle : le document n'est jamais entier
  // en mémoire, et une parcelle n'est jamais coupée entre deux morceaux.
  await eachFeature(fichier, (feature) => {
    features += 1;
    if (onProgress && features % 100_000 === 0) onProgress(features);
    const p = parcelle(feature);
    if (!p) {
      sansGeometrie += 1;
      return;
    }
    parcelles += 1;
    sommets += p.p.reduce((somme, anneau) => somme + anneau.length, 0);
    if (p.c[0] < minLon) minLon = p.c[0];
    if (p.c[0] > maxLon) maxLon = p.c[0];
    if (p.c[1] < minLat) minLat = p.c[1];
    if (p.c[1] > maxLat) maxLat = p.c[1];
    const cle = `${Math.floor(p.c[0] / PAS_MAILLE)}:${Math.floor(p.c[1] / PAS_MAILLE)}`;
    mailles.set(cle, (mailles.get(cle) || 0) + 1);
    const texte = JSON.stringify({ i: p.i, p: p.p });
    if (tailleTampon + texte.length + 1 > MAX_MORCEAU) ecrireMorceau();
    tampon.push(texte);
    tailleTampon += texte.length + 1;
  });
  ecrireMorceau();

  const entree = {
    code: dept,
    parcelles,
    sansGeometrie,
    sommets,
    features,
    archiveBytes: bytes,
    bytes: morceaux.reduce((somme, m) => somme + m.bytes, 0),
    parts: morceaux,
    mailles: mailles.size,
    seconds: Math.round(((Date.now() - debut) / 1000) * 10) / 10,
    readAt: new Date().toISOString(),
    url: ARCHIVE(dept),
    annonceWfs: annonce,
    ecartWfs: annonce === null ? null : features - annonce,
  };
  if (Number.isFinite(minLon)) entree.bbox = [minLon, minLat, maxLon, maxLat];

  if (!garder) await unlink(fichier).catch(() => {});

  entree.maillesDetail = [...mailles.entries()].map(([cle, compte]) => {
    const [x, y] = cle.split(':').map(Number);
    return [
      Math.round((x + 0.5) * PAS_MAILLE * 1e4) / 1e4,
      Math.round((y + 0.5) * PAS_MAILLE * 1e4) / 1e4,
      compte,
    ];
  });
  return entree;
}
