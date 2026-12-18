#!/usr/bin/env node
/**
 * ATLAS — jeu de validation « hors gabarits » du modèle personnel.
 *
 *   node scripts/atlas-modele-hors-gabarits.mjs
 *
 * Formulations libres (français naturel, abréviations, ordres variés) sur des
 * entrées réelles du catalogue et des référentiels. Aucune table de réponses
 * écrite à la main : les étiquettes sont dérivées de l’outil et des paramètres
 * réels de l’entrée choisie dans le catalogue, le corpus ou les référentiels.
 * Ce jeu sert uniquement à la validation : il n’est jamais ajouté au train.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { aiChargerCatalogueCouches } from './atlas-ai-outils.mjs';
import { ZONE_REFERENTIAL_NAMES } from './atlas-zone-flux.mjs';

export const HORS_GABARITS_VERSION = 1;
export const HORS_GABARITS_SEED = 20261218;
export const HORS_GABARITS_CHEMIN = 'public/data/atlas-policy/validation-hors-gabarits.jsonl';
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
      if (casIds.length < 8 && row?.id) casIds.push(String(row.id).trim());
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
  if (!passes.length) passes = readdirSync(dossier).filter((nom) => /\.jsonl$/i.test(nom)).sort();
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

export async function genererValidationHorsGabarits({ root = ROOT, seed = HORS_GABARITS_SEED } = {}) {
  const catalog = lireJson(path.join(root, 'public/atlas/ai/catalog.json'));
  const couches = (await aiChargerCatalogueCouches(assetEnvRacine(root), 'https://atlas.local/', { catalogue: catalog })).layers
    .slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const territoires = chargerTerritoires(root);
  const invention = chargerInvention(root);
  const skills = (Array.isArray(catalog.skills) ? catalog.skills : [])
    .filter((s) => s?.id && s?.name)
    .slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const rows = [];
  const vus = new Set();
  const h = (...parties) => hashFnv([seed, ...parties].join('|'));
  const prendre = (liste, ...cles) => (liste.length ? liste[h(...cles) % liste.length] : null);
  const etale = (liste, combien) => {
    if (!liste.length) return [];
    const pas = Math.max(1, Math.floor(liste.length / combien));
    const out = [];
    for (let i = 0; i < liste.length && out.length < combien; i += pas) out.push(liste[i]);
    return out;
  };
  const ajouter = (famille, demande, outil, couche, parametres) => {
    const texte = String(demande || '').replace(/\s+/g, ' ').trim();
    if (!texte || !outil) return;
    const cle = normaliser(texte);
    if (vus.has(cle)) return;
    vus.add(cle);
    const params = {};
    for (const [k, v] of Object.entries(parametres || {})) {
      if (v === undefined || v === null || v === '') continue;
      params[k] = v;
    }
    rows.push({
      id: `hors-gabarits-${String(rows.length + 1).padStart(5, '0')}`,
      demande: texte,
      famille,
      source: 'scripts/atlas-modele-hors-gabarits.mjs',
      attendu: {
        outil,
        couche: couche || null,
        parametres: params,
        sequence: [{ outil, parametres: params }],
      },
    });
  };

  /* 1. Skills réels : 24 repo + 4 atlas, formulations libres. */
  const skillsRepo = etale(skills.filter((s) => String(s.id).startsWith('repo:')), 24);
  const skillsAtlas = etale(skills.filter((s) => !String(s.id).startsWith('repo:')), 4);
  const formulesSkill = [
    (nom) => `tu peux lancer ${nom} ?`,
    (nom) => `j'ai besoin du skill « ${nom} », merci`,
    (nom) => `utilise ${nom} svp`,
    (nom) => `lance ${nom} et montre-moi le résultat`,
    (nom) => `est-ce que tu peux exécuter ${nom} ?`,
    (nom) => `go pour le skill ${nom}`,
    (nom) => `${nom} stp`,
    (nom) => `applique ${nom} pour moi`,
  ];
  [...skillsRepo, ...skillsAtlas].forEach((skill, index) => {
    const nom = String(skill.name);
    const formule = formulesSkill[h('skill', nom) % formulesSkill.length];
    ajouter('skill', formule(nom), 'atlas_skill', null, { id: skill.id });
  });

  /* 2. Lecture de couche : 20 couches réelles, communes réelles, sans « Lis la couche ». */
  const formulesLecture = [
    (label, lieu) => `${label} autour de ${lieu} ?`,
    (label, lieu, lieuCourt) => `tu peux me donner ${label} sur la commune de ${lieuCourt.ville}${lieuCourt.code ? ` (${lieuCourt.code})` : ''} ?`,
    (label, lieu, lieuCourt) => `je veux voir ${label} à ${lieuCourt.ville}${lieuCourt.code ? ` (${lieuCourt.code})` : ''} stp`,
    (label, lieu) => `couche ${label}, secteur ${lieu} : sors les données stp`,
    (label, lieu) => `peux-tu ouvrir ${label} pour ${lieu} ?`,
    (label, lieu) => `${lieu} : montre-moi la couche ${label}`,
  ];
  for (const couche of etale(couches, 20)) {
    const lieu = prendre(territoires.communes, 'lecture', couche.id);
    if (!lieu) continue;
    const formule = formulesLecture[h('lecture-forme', couche.id) % formulesLecture.length];
    ajouter('lecture-couche', formule(String(couche.label || couche.id), lieu, villeDe(lieu)), 'atlas_read_layer', couche.id, { layer: couche.id, place: lieu });
  }

  /* 3. Recherche de couches : 15 libellés réels, formulations libres. */
  const formulesRecherche = [
    (label) => `c'est quoi la couche ${label} ?`,
    (label) => `je cherche ${label} dans le catalogue`,
    (label) => `tu as des données sur ${label} ?`,
    (label) => `quelles couches pour ${label} svp ?`,
    (label) => `existe-t-il une couche ${label} ?`,
  ];
  for (const couche of etale(couches, 15)) {
    const label = String(couche.label || couche.id);
    const formule = formulesRecherche[h('recherche-forme', couche.id) % formulesRecherche.length];
    ajouter('recherche-couches', formule(label), 'atlas_search_layers', couche.id, { q: label });
  }

  /* 4. Affichage par zone : 15 couches WFS/flux réelles et départements réels. */
  const formulesAffichage = [
    (label, court, dep) => `tu peux montrer ${label} dans ${dep}`,
    (label, court, dep) => `affiche-moi ${court} sur ${dep}`,
    (label, court, dep) => `sur ${dep}, je veux voir ${label}`,
    (label, court, dep) => `${label} — zone ${dep}, stp`,
    (label, court, dep) => `peux-tu charger ${label} pour ${dep} ?`,
  ];
  const couchesZone = couches.filter((c) => (c.catalogues || []).includes('wfs-zone') || (c.catalogues || []).includes('zone-flux'));
  for (const couche of etale(couchesZone, 15)) {
    const dep = prendre(territoires.departements, 'affichage', couche.id);
    if (!dep) continue;
    const label = String(couche.label || couche.id);
    const court = label.split(' (')[0].trim().toLowerCase();
    const estWfs = (couche.catalogues || []).includes('wfs-zone');
    const outil = estWfs ? 'atlas_wfs_zone' : 'atlas_zone_flux';
    const formule = formulesAffichage[h('affichage-forme', couche.id) % formulesAffichage.length];
    ajouter('affichage-zone', formule(label, court, dep), outil, couche.id, { layer: couche.id, place: dep });
  }

  /* 5. Simulation d’invention : un cas réel par type de calcul, paraphrase libre. */
  const parType = new Map();
  for (const row of invention) {
    if (!parType.has(row.type_calcul)) parType.set(row.type_calcul, []);
    parType.get(row.type_calcul).push(row);
  }
  for (const type of [...parType.keys()].sort((a, b) => a.localeCompare(b, 'fr'))) {
    const groupe = parType.get(type).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const cas = prendre(groupe, 'invention', type);
    if (!cas) continue;
    const premier = Array.isArray(cas.contraintes_metier) ? cas.contraintes_metier[0] : null;
    const libelle = String(premier?.libelle || '').trim();
    const effet = String(premier?.effet || '').trim();
    const typeMots = String(cas.type_calcul).replace(/_/g, ' ');
    const sortie = String(cas.sortie_attendue || cas.type_calcul).trim();
    const zoneCourte = zoneNaturelle(cas.zone);
    const formules = [
      `${cas.acteur} — ${cas.secteur}. « ${sortie} » (${typeMots}) pour ${cas.zone} : que regarder avec « ${libelle} » ?`,
      `${cas.secteur}, ${zoneCourte} : ${libelle}. Tu ferais quel calcul pour « ${sortie} » (${typeMots}) ?`,
      `Salut, ${String(cas.acteur).toLowerCase()}. Contrainte : ${libelle}. Sur ${cas.zone}, besoin de « ${sortie} » — ${typeMots} svp.`,
      `${cas.acteur} (${cas.secteur}) : ${effet}. Pour ${zoneCourte}, comment calculer « ${sortie} » — ${typeMots} ?`,
    ];
    ajouter('simulation-invention', formules[h('invention-forme', cas.id) % formules.length], 'atlas_simulation', null, { type: cas.type_calcul, zone: cas.zone });
  }

  /* 6. Liste des couches : 15 formulations libres. */
  for (const demande of [
    'tu peux me lister les couches dispo ?',
    'combien de couches au catalogue ?',
    "c'est quoi les couches dispo ?",
    'montre toutes les couches svp',
    "j'veux voir la liste des couches",
    'liste les couches stp',
    'balance la liste des couches',
    'quelles couches je peux utiliser ?',
    'fais-moi la liste des couches',
    'y a quoi comme couches ?',
    'couches dispos ?',
    'tu as combien de couches ?',
    'donne-moi toutes les couches',
    'je voudrais la liste complète des couches',
    'catlogue des couches stp',
  ]) ajouter('liste-couches', demande, 'atlas_list_layers', null, {});

  /* 7. Référentiels réels : formulations libres sur naf et effectif. */
  const formulesRef = [
    (nom) => `c'est quoi la table ${nom} ?`,
    (nom) => `tu as le référentiel ${nom} ?`,
    (nom) => `sors-moi le réf ${nom} stp`,
    (nom) => `les valeurs d'${nom} stp`,
    (nom) => `donne la nomenclature ${nom}`,
    (nom) => `affiche ${nom}`,
    (nom) => `il me faut le référentiel ${nom}`,
    (nom) => `montre-moi la table ${nom}`,
    (nom) => `référentiel ${nom} svp`,
    (nom) => `tu peux me donner les codes ${nom} ?`,
    (nom) => `donne-moi ${nom}`,
    (nom) => `c'est quoi les valeurs du référentiel ${nom} ?`,
    (nom) => `je veux le référentiel ${nom}`,
    (nom) => `sort le référentiel ${nom}`,
    (nom) => `table ${nom} ?`,
  ];
  formulesRef.forEach((formule, index) => {
    const nom = ZONE_REFERENTIAL_NAMES[index % ZONE_REFERENTIAL_NAMES.length];
    ajouter('referentiels', formule(nom), 'atlas_zone_referentials', null, { name: nom });
  });

  /* 8. Quelques autres familles réelles pour la couverture. */
  const lieux = etale([...territoires.communes.slice(0, 20), ...territoires.departements.slice(0, 10)], 8);
  const formulesGeo = [(l) => `c'est où ${l} ?`, (l) => `coordonnées de ${l} svp`, (l) => `localise-moi ${l}`, (l) => `géo ${l} stp`];
  const formulesPlace = [(l) => `parle-moi de ${l}`, (l) => `qu'est-ce que tu sais sur ${l} ?`, (l) => `fiche de ${l} stp`, (l) => `résume-moi ${l}`];
  const formulesGlobe = [(l) => `recentre le globe sur ${l}`, (l) => `va voir ${l} sur le globe`, (l) => `globe sur ${l} stp`, (l) => `cadre ${l} sur le globe`];
  lieux.slice(0, 4).forEach((lieu, index) => {
    ajouter('geocodage', formulesGeo[index](lieu), 'atlas_geocode', null, { q: lieu });
    ajouter('fiche-lieu', formulesPlace[index](lieu), 'atlas_place', null, { place: lieu });
    ajouter('cadrage', formulesGlobe[index](lieu), 'atlas_globe_focus', null, { place: lieu });
  });
  const formulesCarte = [(l) => `fais voir ${l} sur la carte`, (l) => `montre ${l} sur la carte`, (l) => `fais apparaître ${l} sur la carte`, (l) => `je veux voir ${l} sur la carte`];
  const formulesSelect = [(l) => `sélectionne ${l}`, (l) => `prends ${l} dans la sélection`, (l) => `mets ${l} en surbrillance`, (l) => `choisis la couche ${l}`];
  couches.slice(0, 4).forEach((couche, index) => {
    const label = String(couche.label || couche.id);
    ajouter('action-carte', formulesCarte[index](label), 'atlas_map', couche.id, { action: 'showLayer', layerId: couche.id });
    ajouter('selection-couche', formulesSelect[index](label), 'atlas_select_layer', couche.id, { layerId: couche.id });
  });
  const secteurs = etale(territoires.secteurs, 4);
  secteurs.forEach((secteur, index) => {
    const demandes = [`des cas pour ${secteur} ?`, `je veux des exemples dans ${secteur}`, `trouve-moi des cas ${secteur} svp`, `cas d'usage ${secteur} ?`];
    ajouter('cas-recherche', demandes[index % demandes.length], 'atlas_cases', null, { q: secteur });
  });
  territoires.casIds.slice(0, 4).forEach((id, index) => {
    const demandes = [`rejoue le cas ${id}`, `relance ${id} stp`, `simulation du cas ${id}`, `je veux le résultat du cas ${id}`];
    ajouter('simulation-cas', demandes[index % demandes.length], 'atlas_simulation', null, { cas: id });
  });
  const communesTrajet = territoires.communes.slice(0, 6);
  for (let i = 0; i < Math.min(3, communesTrajet.length - 1); i += 1) {
    const a = communesTrajet[i];
    const b = communesTrajet[(i + 2) % communesTrajet.length];
    const demandes = [`comment aller de ${a} à ${b} ?`, `trajet ${a} -> ${b}`, `itinéraire entre ${a} et ${b}`];
    ajouter('trajet', demandes[i % demandes.length], 'atlas_zone_travel', null, { from: a, to: b });
  }

  const texte = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
  const sha256 = createHash('sha256').update(texte).digest('hex');
  const familles = {};
  for (const row of rows) familles[row.famille] = (familles[row.famille] || 0) + 1;
  const manifest = {
    version: HORS_GABARITS_VERSION,
    seed,
    total: rows.length,
    familles: Object.fromEntries(Object.entries(familles).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    outils: [...new Set(rows.map((r) => r.attendu.outil))].sort(),
    sha256,
    fichier: HORS_GABARITS_CHEMIN,
  };
  return { rows, manifest, texte };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { rows, manifest, texte } = await genererValidationHorsGabarits();
  const fichier = path.join(ROOT, HORS_GABARITS_CHEMIN);
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(fichier, texte);
  console.log(JSON.stringify({ ...manifest, ecrit: path.relative(ROOT, fichier).split(path.sep).join('/') }, null, 2));
}
