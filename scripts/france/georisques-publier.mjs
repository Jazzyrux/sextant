#!/usr/bin/env node
/**
 * Publie les zonages Géorisques lus en entier : un relevé découpé sous 25 Mio,
 * avec un index qui porte le compte, les octets et un sha256 par morceau.
 *
 * Chaque objet est une zone : sa géométrie d'origine (Polygon ou MultiPolygon)
 * devient `parts`, la liste de ses anneaux, chaque anneau la liste de ses
 * sommets `[lon, lat]`. Le contour est fermé par le lecteur (`loop`).
 *
 * Ce que la compaction fait, et qu'elle dit : les propriétés de la source sont
 * réduites à l'aléa, au niveau, au libellé du zonage, au département et à la
 * source ; les sommets sont arrondis à 5 décimales (environ 1 m). Aucune zone
 * n'est retirée, aucun anneau n'est supprimé, aucun sommet n'est décimé.
 *
 * Les fichiers départementaux bruts, lus par `georisques-lire.mjs`, sont
 * déplacés dans `.gev/france/georisques/` : la géométrie publiée est celle des
 * morceaux, le brut reste sur la machine, hors du dépôt.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const RACINE = path.resolve(import.meta.dirname, '..', '..');
const GEO = path.join(RACINE, 'public', 'data', 'layers', 'france', 'georisques');
const STORE = path.join(RACINE, '.gev', 'france', 'georisques');
const LAYERS = path.join(RACINE, 'public', 'data', 'layers');
const MAX_MORCEAU = 20 * 1024 * 1024;

const manifeste = JSON.parse(readFileSync(path.join(GEO, 'index.json'), 'utf8'));

/** Le niveau publié d'une zone, pris dans ses propriétés, ou null. */
function niveauOf(properties) {
  for (const cle of ['niveau', 'niveau_alea', 'classe', 'zone_sismicite', 'alea', 'type_alea', 'categorie']) {
    const valeur = properties?.[cle];
    if (valeur !== undefined && valeur !== null && String(valeur).trim() !== '') {
      return String(valeur).slice(0, 60);
    }
  }
  return null;
}

/** Les anneaux d'une géométrie Polygon ou MultiPolygon, arrondis à 1 m. */
function anneauxDe(geometry) {
  if (!geometry) return { parts: [], type: null };
  const round = (point) => [Math.round(point[0] * 1e5) / 1e5, Math.round(point[1] * 1e5) / 1e5];
  if (geometry.type === 'Polygon') {
    return { parts: geometry.coordinates.map((ring) => ring.map(round)), type: 'Polygon' };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      parts: geometry.coordinates.flatMap((polygon) => polygon.map((ring) => ring.map(round))),
      type: 'MultiPolygon',
    };
  }
  return { parts: [], type: geometry.type ?? null };
}

const zones = [];
const pointsReels = [];
let zonesPoints = 0;
let objetsPoints = 0;
const parCouche = [];
for (const couche of manifeste.layers) {
  const dossier = [path.join(GEO, couche.id), path.join(STORE, couche.id)].find((d) => existsSync(d));
  if (!dossier) continue;
  let objets = 0;
  let anneaux = 0;
  let sommets = 0;
  for (const nom of readdirSync(dossier).filter((n) => n.endsWith('.geojson'))) {
    const collection = JSON.parse(readFileSync(path.join(dossier, nom), 'utf8'));
    const departement = nom.replace('.geojson', '');
    for (const feature of collection.features || []) {
      const { parts, type } = anneauxDe(feature.geometry);
      const point =
        feature.geometry?.type === 'Point' && Array.isArray(feature.geometry.coordinates)
          ? feature.geometry.coordinates
          : null;
      if (!parts.length && !point) continue;
      const proprietes = feature.properties ?? {};
      const libelle =
        proprietes.nom_zone ??
        proprietes.nom ??
        proprietes.lbl_zone ??
        proprietes.lieu_dit ??
        proprietes.nom_cavite ??
        proprietes.nom_com ??
        proprietes.nom_inst ??
        proprietes.libelle_court ??
        couche.label;
      if (point) {
        pointsReels.push({
          lon: Number(point[0].toFixed(6)),
          lat: Number(point[1].toFixed(6)),
          title: `${couche.label} · ${String(libelle).slice(0, 90)}`,
          alea: couche.alea,
          risque: couche.risque,
          niveau: niveauOf(proprietes),
          couche: couche.id,
          departement,
        });
        zonesPoints += 1;
        objetsPoints += 1;
        continue;
      }
      zones.push({
        geometry: 'polygon',
        kind: 'route',
        parts,
        title: `${couche.label} · ${String(libelle).slice(0, 90)}`,
        alea: couche.alea,
        risque: couche.risque,
        niveau: niveauOf(proprietes),
        couche: couche.id,
        departement,
        source: 'Géorisques — WFS ouvert (Licence Ouverte 2.0)',
        geometryType: type,
      });
      objets += 1;
      anneaux += parts.length;
      sommets += parts.reduce((somme, ring) => somme + ring.length, 0);
    }
  }
  parCouche.push({ id: couche.id, label: couche.label, alea: couche.alea, risque: couche.risque, objets, anneaux, sommets, read: couche.read, bytes: couche.bytes, readAt: couche.readAt });
}

// Les morceaux : sous 20 Mio chacun, sans couper une zone.
const morceaux = [];
let tampon = [];
let taille = 0;
const ecrireMorceau = () => {
  if (!tampon.length) return;
  const corps = JSON.stringify({ features: tampon });
  const nom = `france-georisques.part-${String(morceaux.length + 1).padStart(2, '0')}.json`;
  const chemin = path.join(LAYERS, nom);
  writeFileSync(chemin, corps);
  morceaux.push({
    file: nom,
    objects: tampon.length,
    bytes: statSync(chemin).size,
    sha256: createHash('sha256').update(readFileSync(chemin)).digest('hex'),
  });
  tampon = [];
  taille = 0;
};
const SEPARATEUR = 1; // la virgule entre deux objets dans `features`
for (const zone of zones) {
  const poids = Buffer.byteLength(JSON.stringify(zone)) + SEPARATEUR;
  if (taille + poids > MAX_MORCEAU) ecrireMorceau();
  tampon.push(zone);
  taille += poids;
}
ecrireMorceau();

const totalObjets = morceaux.reduce((somme, m) => somme + m.objects, 0);
if (totalObjets !== zones.length) {
  console.error(`Compte incohérent : ${totalObjets} objets découpés pour ${zones.length} zones`);
  process.exitCode = 1;
  process.exit();
}

const totalBytes = morceaux.reduce((somme, m) => somme + m.bytes, 0);
const luLe = manifeste.layers.map((l) => l.readAt).filter(Boolean).sort().at(-1);
const parRisque = zones.reduce((acc, zone) => {
  acc[zone.risque] = (acc[zone.risque] || 0) + 1;
  return acc;
}, {});

writeFileSync(
  path.join(LAYERS, 'france-georisques.parts.json'),
  `${JSON.stringify(
    {
      ok: true,
      id: 'france-georisques',
      count: zones.length,
      parts: morceaux,
      totalBytes,
      maxPartBytes: Math.max(...morceaux.map((m) => m.bytes)),
      splitAt: new Date().toISOString(),
      header: {
        ok: true,
        id: 'france-georisques',
        label: 'Zonages de risque localisés (Géorisques)',
        family: 'route',
        geometry: 'polygon',
        provider: 'Géorisques — WFS ouvert',
        attribution:
          'Géorisques — WFS ouvert (https://www.georisques.gouv.fr), Licence Ouverte 2.0 ; ' +
          `${zones.length} zonages lus en entier, géométrie d'origine gardée, sommets arrondis à 5 décimales (environ 1 m)`,
        license: 'Licence Ouverte 2.0',
        sourceUrl: manifeste.endpoint,
        readAt: Date.parse(luLe),
        count: zones.length,
        byRisk: parRisque,
        layers: parCouche,
        meta: {
          Zone: 'France entière',
          Objets: String(zones.length),
          'Objets lus': String(manifeste.layers.reduce((s, l) => s + (l.read || 0), 0)),
          Morceaux: String(morceaux.length),
          Octets: String(totalBytes),
        },
      },
    },
    null,
    1,
  )}\n`,
);

// Le brut quitte le dépôt : il reste sur la machine, hors versionnement.
if (!existsSync(STORE)) mkdirSync(STORE, { recursive: true });
for (const couche of manifeste.layers) {
  const dossier = path.join(GEO, couche.id);
  if (existsSync(dossier)) renameSync(dossier, path.join(STORE, couche.id));
}
for (const nom of readdirSync(GEO).filter((n) => n.endsWith('-centroides.json') || n === 'par-departement.json')) {
  renameSync(path.join(GEO, nom), path.join(STORE, nom));
}

// La couche statique porte les zones ponctuelles à leur coordonnée réelle.
const PAS = 0.02;
const useGrid = pointsReels.length > 120000;
let publies = pointsReels;
if (useGrid) {
  const cellules = new Map();
  for (const point of pointsReels) {
    const cle = `${Math.floor(point.lon / PAS)}:${Math.floor(point.lat / PAS)}`;
    const cellule = cellules.get(cle) || { lon: 0, lat: 0, count: 0, aleas: new Set() };
    cellule.lon += point.lon;
    cellule.lat += point.lat;
    cellule.count += 1;
    cellule.aleas.add(point.alea);
    cellules.set(cle, cellule);
  }
  publies = [...cellules.values()].map((cellule) => ({
    lon: Math.round((cellule.lon / cellule.count) * 1e4) / 1e4,
    lat: Math.round((cellule.lat / cellule.count) * 1e4) / 1e4,
    count: cellule.count,
    title: `${cellule.count} zone(s) de risque ponctuelle`,
    meta: `${cellule.aleas.size} aléa(s) · maille ${PAS}° · position : maille`,
  }));
}
writeFileSync(
  path.join(LAYERS, 'fr-georisques-risks.json'),
  `${JSON.stringify({
    ok: true,
    id: 'fr-georisques-risks',
    label: 'Risques naturels et technologiques localisés (Géorisques, WFS ouvert)',
    unit: 'points',
    count: zones.length + pointsReels.length,
    posed: zones.length + pointsReels.length,
    sourceUrl: manifeste.endpoint,
    license: 'Licence Ouverte 2.0',
    attribution:
      'Géorisques — WFS ouvert (https://www.georisques.gouv.fr), Licence Ouverte 2.0 ; ' +
      `${manifeste.layers.length} couches lues en entier, ${zones.length} zonages en polygone et ` +
      `${pointsReels.length} zones ponctuelles. Les polygones sont publiés entiers dans ` +
      'france-georisques.parts.json (contour complet, jamais un point) ; cette couche porte les ' +
      `zones ponctuelles${useGrid ? `, regroupées en mailles de ${PAS}° qui comptent des zones réelles` : ' à leur coordonnée réelle'}.`,
    readAt: Date.parse(luLe),
    grid: useGrid ? { pas: PAS, cellules: publies.length } : null,
    points: publies,
  })}\n`,
);

console.log(
  JSON.stringify(
    {
      ok: true,
      zones: zones.length,
      zonesPonctuelles: pointsReels.length,
      pointsPublies: publies.length,
      maille: useGrid ? PAS : null,
      couches: manifeste.layers.length,
      parRisque,
      morceaux: morceaux.length,
      totalBytes,
      maxPartBytes: Math.max(...morceaux.map((m) => m.bytes)),
      parCouche: parCouche.map((c) => ({ id: c.id, objets: c.objets, anneaux: c.anneaux })),
    },
    null,
    1,
  ),
);
