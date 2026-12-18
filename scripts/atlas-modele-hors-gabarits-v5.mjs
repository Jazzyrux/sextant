#!/usr/bin/env node
/**
 * ATLAS — jeu de validation « hors gabarits » v5 du modèle personnel.
 *
 *   node scripts/atlas-modele-hors-gabarits-v5.mjs
 *
 * Second jeu de validation, distinct du jeu historique de 180 exemples et plus
 * large. Les formulations sont libres et les étiquettes dérivent des entrées
 * réelles du catalogue, du corpus, des référentiels ou des couches. Le fichier
 * n’est jamais ajouté au train ; le générateur écarte toute demande déjà
 * présente dans les jeux de référence et exige des formulations uniques.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { aiChargerCatalogueCouches } from './atlas-ai-outils.mjs';
import { ZONE_REFERENTIAL_NAMES } from './atlas-zone-flux.mjs';

export const HORS_GABARITS_V5_VERSION = 5;
export const HORS_GABARITS_V5_SEED = 20261219;
export const HORS_GABARITS_V5_CHEMIN = 'public/data/atlas-policy/validation-hors-gabarits-v5.jsonl';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const hashFnv = (texte) => {
  let h = 2166136261;
  const s = String(texte ?? '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const normaliser = (texte) => String(texte ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();
const cleGarde = (texte) => normaliser(texte).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
const lireJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function assetEnvRacine(root) {
  return {
    ASSETS: {
      async fetch(request) {
        const pathname = new URL(request.url).pathname;
        const file = path.join(root, 'public', pathname.replace(/^\/+/, ''));
        try {
          return new Response(readFileSync(file, 'utf8'), { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
        }
      },
    },
  };
}

function chargerTerritoires(root) {
  const index = lireJson(path.join(root, 'public/atlas/catalogue-cas/index.json'));
  const communes = new Map();
  const departements = new Map();
  const secteurs = new Set();
  const casIds = [];
  for (const shard of index.shards || []) {
    const fichier = path.join(root, 'public/atlas/catalogue-cas', shard.file);
    if (!existsSync(fichier)) continue;
    for (const row of lireJson(fichier)) {
      const label = String(row?.territoire || row?.simulation?.parametres?.zone || '').trim();
      const niveau = String(row?.simulation?.parametres?.niveau || '').trim();
      if (label) {
        if (niveau === 'commune' || /^Commune de /i.test(label)) communes.set(label, label);
        if (niveau === 'departement' || /^Département /i.test(label)) departements.set(label, label);
      }
      if (row?.secteur) secteurs.add(String(row.secteur).trim());
      if (casIds.length < 16 && row?.id) casIds.push(String(row.id).trim());
    }
  }
  return {
    communes: [...communes.values()].sort((a, b) => a.localeCompare(b, 'fr')),
    departements: [...departements.values()].sort((a, b) => a.localeCompare(b, 'fr')),
    secteurs: [...secteurs].sort((a, b) => a.localeCompare(b, 'fr')),
    casIds,
  };
}

function chargerInvention(root) {
  const dossier = path.join(root, 'data/atlas/invention');
  if (!existsSync(dossier)) return [];
  let passes = [];
  try {
    const index = lireJson(path.join(dossier, 'index.json'));
    passes = (Array.isArray(index?.passes) ? index.passes : []).map((p) => String(p?.file || '').trim()).filter((nom) => /^[a-zA-Z0-9._-]+\.jsonl$/.test(nom));
  } catch {
    passes = [];
  }
  const rows = [];
  for (const nom of passes) {
    const fichier = path.join(dossier, nom);
    if (!existsSync(fichier)) continue;
    for (const ligne of readFileSync(fichier, 'utf8').split('\n')) {
      const texte = ligne.trim();
      if (!texte) continue;
      try {
        const row = JSON.parse(texte);
        if (row && row.demande && row.type_calcul && row.zone) rows.push(row);
      } catch {
        // ligne illisible ignorée
      }
    }
  }
  return rows;
}

function chargerDemandesInterdites(root) {
  const interdites = new Set();
  for (const rel of ['public/data/atlas-policy/validation-hors-gabarits.jsonl']) {
    const fichier = path.join(root, rel);
    if (!existsSync(fichier)) continue;
    for (const ligne of readFileSync(fichier, 'utf8').split('\n')) {
      const texte = ligne.trim();
      if (!texte) continue;
      try {
        const row = JSON.parse(texte);
        if (row?.demande) interdites.add(cleGarde(row.demande));
      } catch {
        // ligne illisible ignorée
      }
    }
  }
  return interdites;
}

function villeDe(lieu) {
  const match = String(lieu || '').match(/^Commune de (.+?) \((\d+)\)$/);
  return match ? { ville: match[1], code: match[2] } : { ville: lieu, code: '' };
}

function zoneNaturelle(zone) {
  return String(zone || '')
    .replace(/^Commune de /i, '')
    .replace(/^Département (?:de |des |du |de l')/i, '')
    .trim();
}

export async function genererValidationHorsGabaritsV5({ root = ROOT, seed = HORS_GABARITS_V5_SEED } = {}) {
  const catalog = lireJson(path.join(root, 'public/atlas/ai/catalog.json'));
  const couches = (await aiChargerCatalogueCouches(assetEnvRacine(root), 'https://atlas.local/', { catalogue: catalog })).layers
    .slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const territoires = chargerTerritoires(root);
  const invention = chargerInvention(root);
  const interdites = chargerDemandesInterdites(root);
  const skills = (Array.isArray(catalog.skills) ? catalog.skills : [])
    .filter((s) => s?.id && s?.name)
    .slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const rows = [];
  const vus = new Set();
  const h = (...parties) => hashFnv([seed, ...parties].join('|'));
  const prendre = (liste, ...cles) => (liste.length ? liste[h(...cles) % liste.length] : null);
  const ajouter = (famille, demande, outil, couche, parametres) => {
    const texte = String(demande || '').replace(/\s+/g, ' ').trim();
    const cle = cleGarde(texte);
    if (!texte || !outil || !cle || vus.has(cle) || interdites.has(cle)) return false;
    vus.add(cle);
    rows.push({
      id: `atl-hors-v5-${String(rows.length + 1).padStart(4, '0')}`,
      demande: texte,
      famille,
      source: 'validation-hors-gabarits-v5',
      attendu: {
        outil,
        couche: couche || null,
        parametres: parametres || {},
        sequence: [{ outil, parametres: parametres || {} }],
      },
    });
    return true;
  };

  /* 1. Invention : un cas réel par type de calcul, formulations neuves. */
  const parType = new Map();
  for (const cas of invention) {
    const type = String(cas.type_calcul || '').trim();
    if (!type) continue;
    if (!parType.has(type)) parType.set(type, []);
    parType.get(type).push(cas);
  }
  const formulesInvention = [
    (c) => `${c.acteur} demande « ${c.sortie} » (${c.typeMots}) sur ${c.zoneCourte}${c.secteur ? `, secteur ${c.secteur}` : ''}${c.effet ? ` ; ${c.effet}` : ''}.`,
    (c) => `Dans ${c.zoneCourte}, on veut « ${c.sortie} » — ${c.typeMots}${c.libelle ? ` (${c.libelle})` : ''}.`,
    (c) => `Peux-tu lancer ${c.typeMots} pour ${c.zoneCourte} ? Sortie attendue : « ${c.sortie} »${c.acteur ? `, pour ${c.acteur}` : ''}.`,
    (c) => `Question de ${c.secteur || 'métier'} : sur ${c.zoneCourte}, « ${c.sortie} » en ${c.typeMots}, c’est quoi le résultat ?`,
    (c) => `${c.typeMots} sur ${c.zoneCourte}${c.effet ? ` avec comme contrainte : ${c.effet}` : ''} — je veux « ${c.sortie} ».`,
  ];
  let rangInvention = 0;
  for (const type of [...parType.keys()].sort((a, b) => a.localeCompare(b, 'fr'))) {
    const groupe = parType.get(type).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const cas = prendre(groupe, 'invention-v5', type);
    if (!cas) continue;
    const premier = Array.isArray(cas.contraintes_metier) ? cas.contraintes_metier[0] : null;
    const contexte = {
      acteur: String(cas.acteur || '').trim(),
      secteur: String(cas.secteur || '').trim(),
      sortie: String(cas.sortie_attendue || cas.type_calcul).trim(),
      typeMots: String(cas.type_calcul).replace(/_/g, ' '),
      zoneCourte: zoneNaturelle(cas.zone),
      libelle: String(premier?.libelle || '').trim(),
      effet: String(premier?.effet || '').trim(),
    };
    const demande = formulesInvention[rangInvention % formulesInvention.length](contexte);
    ajouter('simulation-invention', demande, 'atlas_simulation', null, {
      type: String(cas.type_calcul),
      zone: String(cas.zone || cas.territoire || ''),
    });
    rangInvention += 1;
  }

  /* 2. Skills : nouvelles tournures autour des libellés réels. */
  const formulesSkill = [
    (n) => `Peux-tu me faire tourner ${n} ?`,
    (n) => `J’ai besoin de ${n} maintenant`,
    (n) => `Tu peux lancer ${n} pour moi ?`,
    (n) => `On démarre ${n} ?`,
    (n) => `Fais-moi tourner ${n} stp`,
    (n) => `Je veux utiliser ${n}`,
    (n) => `Passe-moi ${n}`,
    (n) => `C’est possible de lancer ${n} ?`,
    (n) => `Active-moi ${n} s’il te plaît`,
    (n) => `Exécute-moi ${n} rapidement`,
    (n) => `Besoin du skill ${n}`,
    (n) => `Lancement de ${n} demandé`,
  ];
  const poolSkills = skills.filter((_, index) => index % 5 === 0).slice(0, 36);
  poolSkills.forEach((skill, index) => {
    const nom = String(skill.name || skill.id).trim();
    ajouter('skill', formulesSkill[index % formulesSkill.length](nom), 'atlas_skill', null, { id: String(skill.id) });
  });

  /* 3. Couches : lecture localisée, recherche, liste, carte, sélection. */
  const communes = territoires.communes;
  const formulesLecture = [
    (l, v) => `sur ${v.ville}${v.code ? ` (${v.code})` : ''}, j’aimerais ${l}`,
    (l, v) => `tu me sors ${l} pour ${v.ville}${v.code ? ` (${v.code})` : ''} ?`,
    (l, v) => `j’ai besoin de ${l} sur la commune de ${v.ville}${v.code ? ` (${v.code})` : ''}`,
    (l, v) => `explore ${l} à ${v.ville}${v.code ? ` (${v.code})` : ''}`,
    (l, v) => `peux-tu ouvrir ${l} autour de ${v.ville}${v.code ? ` (${v.code})` : ''} stp`,
  ];
  const formulesRecherche = [
    (l) => `on a quoi sur ${l} ?`,
    (l) => `je voudrais des infos sur la couche ${l}`,
    (l) => `tu connais ${l} dans Atlas ?`,
    (l) => `où trouver ${l} dans le catalogue ?`,
    (l) => `montre-moi les couches liées à ${l}`,
  ];
  const formulesAction = [
    (l) => `trace ${l} sur la carte`,
    (l) => `sors-moi ${l} sur la carte`,
    (l) => `superpose ${l} à la carte`,
    (l) => `rends ${l} visible sur la carte`,
    (l) => `mets-moi ${l} sur la carte`,
  ];
  const formulesSelection = [
    (l) => `prends la couche ${l} dans la sélection`,
    (l) => `surbrille ${l}`,
    (l) => `ajoute ${l} à la sélection`,
    (l) => `coche ${l} dans la liste`,
    (l) => `mets la couche ${l} dans ma sélection`,
  ];
  const formulesAffichageZone = [
    (l, d) => `affiche-moi ${l} sur ${d}`,
    (l, d) => `je peux voir ${l} dans ${d} ?`,
    (l, d) => `charge ${l} sur ${d}`,
    (l, d) => `ouvre ${l} pour ${d}`,
    (l, d) => `trace ${l} dans ${d}`,
  ];
  const formulesGlobe = [
    (l) => `place le globe sur ${l}`,
    (l) => `zoome sur ${l} avec le globe`,
    (l) => `amène le globe vers ${l}`,
    (l) => `cadre-moi ${l}`,
  ];
  const formulesCarteFrame = [
    (l) => `recadre la carte sur ${l}`,
    (l) => `place le cadre sur ${l}`,
    (l) => `centre la carte sur ${l}`,
  ];
  const formulesGeocode = [
    (l) => `position de ${l}`,
    (l) => `où est ${l} ?`,
    (l) => `géolocalise ${l}`,
    (l) => `lat lon de ${l}`,
    (l) => `donne-moi les coordonnées GPS de ${l}`,
  ];
  const formulesPlace = [
    (l) => `présente-moi ${l}`,
    (l) => `donne-moi des infos sur ${l}`,
    (l) => `décris-moi ${l}`,
    (l) => `infos ${l} stp`,
    (l) => `qu’est-ce que tu sais sur ${l} ?`,
  ];
  const couchesPool = couches.filter((c) => c.id && c.label);
  for (let i = 0; i < 30 && i < couchesPool.length; i += 1) {
    const couche = couchesPool[(i * 7 + 3) % couchesPool.length];
    const label = String(couche.label || couche.id).trim();
    const lieu = prendre(communes, 'lecture', couche.id, i);
    if (communes.length && lieu) {
      const v = villeDe(lieu);
      ajouter('lecture-couche', formulesLecture[i % formulesLecture.length](label, v), 'atlas_read_layer', couche.id, { layer: String(couche.id), place: lieu });
    }
  }
  for (let i = 0; i < 25 && i < couchesPool.length; i += 1) {
    const couche = couchesPool[(i * 5 + 11) % couchesPool.length];
    const label = String(couche.label || couche.id).trim();
    ajouter('recherche-couches', formulesRecherche[i % formulesRecherche.length](label), 'atlas_search_layers', couche.id, { q: label });
  }
  for (let i = 0; i < 8 && i < couchesPool.length; i += 1) {
    const couche = couchesPool[(i * 9 + 23) % couchesPool.length];
    const label = String(couche.label || couche.id).trim();
    ajouter('action-carte', formulesAction[i % formulesAction.length](label), 'atlas_map', couche.id, { action: 'showLayer', layerId: String(couche.id) });
    ajouter('selection-couche', formulesSelection[i % formulesSelection.length](label), 'atlas_select_layer', couche.id, { layerId: String(couche.id) });
  }
  const couchesZone = couchesPool.filter((c) => (Array.isArray(c.catalogues) ? c.catalogues : []).some((x) => x === 'wfs-zone' || x === 'zone-flux'));
  for (let i = 0; i < 20 && i < couchesZone.length; i += 1) {
    const couche = couchesZone[(i * 3 + 1) % couchesZone.length];
    const label = String(couche.label || couche.id).trim();
    const dep = prendre(territoires.departements, 'zone-v5', couche.id, i);
    if (!dep) continue;
    const catalogue = Array.isArray(couche.catalogues) ? couche.catalogues : [];
    const outil = catalogue.includes('wfs-zone') ? 'atlas_wfs_zone' : 'atlas_zone_flux';
    ajouter('affichage-zone', formulesAffichageZone[i % formulesAffichageZone.length](label, dep), outil, couche.id, { layer: String(couche.id), place: dep });
  }
  const lieux = [...territoires.departements, ...communes];
  for (let i = 0; i < 8 && i < lieux.length; i += 1) {
    const lieu = lieux[(i * 11 + 5) % lieux.length];
    ajouter('cadrage', formulesGlobe[i % formulesGlobe.length](lieu), 'atlas_globe_focus', null, { place: lieu });
    ajouter('fiche-lieu', formulesPlace[i % formulesPlace.length](lieu), 'atlas_place', null, { place: lieu });
    ajouter('geocodage', formulesGeocode[i % formulesGeocode.length](lieu), 'atlas_geocode', null, { q: lieu });
    ajouter('cadrage', formulesCarteFrame[i % formulesCarteFrame.length](lieu), 'atlas_map', null, { action: 'frameZone', place: lieu });
  }

  /* 4. Liste des couches et référentiels : formulations libres. */
  const formulesListe = [
    'je peux voir toutes les couches ?',
    'donne-moi l’inventaire des couches',
    'tu as la liste complète des couches ?',
    'quelles couches existent dans Atlas ?',
    'sors-moi le catalogue',
    'affiche tout le catalogue',
    'montre le catalogue complet',
    'ouvre le catalogue complet',
    'donne le catalogue complet',
    'catalogue complet stp',
    'affiche le catalogue',
    'le catalogue complet s’il te plaît',
    'je veux tout le catalogue',
    'sors-moi toutes les couches',
    'balance toutes les couches',
    'liste-moi tout ce que tu as comme couches',
    'tu peux me sortir les couches dispo ?',
    'combien de couches tu as ?',
    'quelles couches tu proposes ?',
    'je voudrais voir les couches disponibles',
  ];
  for (const demande of formulesListe) ajouter('liste-couches', demande, 'atlas_list_layers', null, {});

  const formulesRef = [
    (n) => `c’est quoi la table ${n} ?`,
    (n) => `les valeurs d’${n} stp`,
    (n) => `affiche ${n}`,
    (n) => `table ${n} ?`,
    (n) => `donne-moi ${n}`,
    (n) => `tu as le référentiel ${n} ?`,
    (n) => `je veux le référentiel ${n}`,
    (n) => `sors-moi le réf ${n} stp`,
    (n) => `donne la nomenclature ${n}`,
    (n) => `montre-moi la table ${n}`,
    (n) => `référentiel ${n} svp`,
    (n) => `tu peux me donner les codes ${n} ?`,
    (n) => `c’est quoi les valeurs du référentiel ${n} ?`,
    (n) => `il me faut le référentiel ${n}`,
    (n) => `sort le référentiel ${n}`,
    (n) => `montre ${n}`,
    (n) => `ouvre ${n}`,
    (n) => `valeurs ${n}`,
    (n) => `quelles valeurs pour ${n} ?`,
    (n) => `explique la table ${n}`,
  ];
  for (let i = 0; i < Math.max(20, formulesRef.length); i += 1) {
    const nom = ZONE_REFERENTIAL_NAMES[i % ZONE_REFERENTIAL_NAMES.length];
    if (!nom) continue;
    const demande = formulesRef[i % formulesRef.length](nom);
    ajouter('referentiels', demande, 'atlas_zone_referentials', null, { name: nom });
  }

  /* 5. Cas, simulation et trajets. */
  const secteurs = territoires.secteurs;
  const formulesCas = [
    (s) => `montre-moi des exemples pour ${s}`,
    (s) => `je cherche des cas dans le secteur ${s}`,
    (s) => `des cas sur ${s} ?`,
    (s) => `tu as des cas d’usage en ${s} ?`,
  ];
  for (let i = 0; i < 8 && secteurs.length; i += 1) {
    const secteur = secteurs[(i * 3 + 2) % secteurs.length];
    ajouter('cas-recherche', formulesCas[i % formulesCas.length](secteur), 'atlas_cases', null, { q: secteur });
  }
  const formulesSimulationCas = [
    (id) => `ouvre le cas ${id}`,
    (id) => `simulation ${id}`,
    (id) => `recharge le cas ${id}`,
    (id) => `résultat pour ${id}`,
  ];
  for (let i = 0; i < 8 && territoires.casIds.length; i += 1) {
    const id = territoires.casIds[(i + 4) % territoires.casIds.length];
    ajouter('simulation-cas', formulesSimulationCas[i % formulesSimulationCas.length](id), 'atlas_simulation', null, { cas: id });
  }
  const formulesTrajet = [
    (a, b) => `route de ${a} à ${b}`,
    (a, b) => `distance entre ${a} et ${b}`,
    (a, b) => `comment rejoindre ${b} depuis ${a} ?`,
    (a, b) => `aller de ${a} vers ${b}`,
    (a, b) => `calculer le trajet de ${a} à ${b}`,
    (a, b) => `itinéraire ${a} -> ${b}`,
    (a, b) => `trajet ${a} → ${b}`,
    (a, b) => `je veux aller de ${a} à ${b}`,
  ];
  for (let i = 0; i < 8 && communes.length >= 6; i += 1) {
    const a = communes[(i * 2 + 3) % communes.length];
    const b = communes[(i * 2 + 8) % communes.length];
    if (!a || !b || a === b) continue;
    ajouter('trajet', formulesTrajet[i % formulesTrajet.length](a, b), 'atlas_zone_travel', null, { from: a, to: b });
  }

  const texte = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
  const sha256 = createHash('sha256').update(texte).digest('hex');
  const familles = {};
  for (const row of rows) familles[row.famille] = (familles[row.famille] || 0) + 1;
  const manifest = {
    version: HORS_GABARITS_V5_VERSION,
    seed,
    total: rows.length,
    familles: Object.fromEntries(Object.entries(familles).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    outils: [...new Set(rows.map((r) => r.attendu.outil))].sort(),
    sha256,
    fichier: HORS_GABARITS_V5_CHEMIN,
  };
  return { rows, manifest, texte };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { manifest, texte } = await genererValidationHorsGabaritsV5();
  const fichier = path.join(ROOT, HORS_GABARITS_V5_CHEMIN);
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(fichier, texte);
  console.log(JSON.stringify({ ...manifest, ecrit: path.relative(ROOT, fichier).split(path.sep).join('/') }, null, 2));
}
