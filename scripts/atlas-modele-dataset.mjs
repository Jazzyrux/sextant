#!/usr/bin/env node
/**
 * ATLAS — générateur du jeu d’entraînement du modèle personnel (politique
 * d’appel d’outils).
 *
 *   node scripts/atlas-modele-dataset.mjs
 *   node scripts/atlas-modele-dataset.mjs --seed 20261218 --out .gev/training/atlas-policy
 *
 * Aucune réponse n’est écrite dans ce script : chaque exemple est construit à
 * partir des référentiels réels du dépôt (catalogue des couches, sources,
 * 10 000 cas et corpus de cas supplémentaires présents s’il y en a, routes et
 * outils exposés). Le corpus d’invention v2 est lu via son index (passes JSONL),
 * en français seulement, avec ses champs métier réels (acteur, contraintes,
 * décision, zone, type de calcul). La graine rend la génération reproductible.
 *
 * Sortie :
 *   train.jsonl / validation.jsonl / manifest.json
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { aiChargerCatalogueCouches } from './atlas-ai-outils.mjs';
import { AI_ROUTE_WHITELIST } from './site-worker.mjs';
import { ZONE_REFERENTIAL_NAMES } from './atlas-zone-flux.mjs';
import { COMPUTE_ROUTES } from './atlas-compute.mjs';

export const DATASET_VERSION = 1;
export const DATASET_SEED_DEFAUT = 20261218;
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
          const text = readFileSync(file, 'utf8');
          return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
        }
      },
    },
  };
}

/** Corpus de cas supplémentaires (chat 96ab2fe4 ou autre) : découverte sans nom imposé. */
function chargerCorpusSupplementaires(root, exclus) {
  const dossierAtlas = path.join(root, 'public/atlas');
  const fichiers = [];
  const cas = [];
  if (existsSync(dossierAtlas)) for (const entree of readdirSync(dossierAtlas)) {
    const complet = path.join(dossierAtlas, entree);
    let candidats = [];
    if (statSync(complet).isDirectory()) {
      if (entree === 'catalogue-cas' || exclus.has(complet)) continue;
      if (!/cas|corpus|usage/i.test(entree)) continue;
      candidats = readdirSync(complet)
        .filter((nom) => /\.json$/i.test(nom) && !/^index\.json$/i.test(nom))
        .map((nom) => path.join(complet, nom));
    } else if (/\.json$/i.test(entree) && /cas|corpus|usage/i.test(entree)) {
      candidats = [complet];
    }
    for (const fichier of candidats) {
      try {
        const data = lireJson(fichier);
        const lignes = Array.isArray(data) ? data : Array.isArray(data?.cases) ? data.cases : Array.isArray(data?.cas) ? data.cas : null;
        if (!lignes || !lignes.length) continue;
        const valides = lignes.filter((ligne) => ligne && typeof ligne === 'object' && (ligne.decision || ligne.demande || ligne.request || ligne.prompt || ligne.intention));
        if (!valides.length) continue;
        fichiers.push(path.relative(root, fichier).split(path.sep).join('/'));
        for (const ligne of valides) cas.push({ ...ligne, _corpus: path.basename(fichier) });
      } catch {
        // un fichier non JSON ou d’un autre format n’est pas un corpus de cas
      }
    }
  }
  /* Corpus d’invention ATLAS (JSONL, ex. chat 96ab2fe4) sous data/atlas/invention. */
  const dossierInvention = path.join(root, 'data/atlas/invention');
  if (existsSync(dossierInvention)) {
    let fichiersInvention = [];
    try {
      const index = lireJson(path.join(dossierInvention, 'index.json'));
      fichiersInvention = (Array.isArray(index?.passes) ? index.passes : [])
        .map((passe) => String(passe?.file || '').trim())
        .filter((nom) => /^[a-zA-Z0-9._-]+\.jsonl$/.test(nom));
    } catch {
      fichiersInvention = [];
    }
    if (!fichiersInvention.length) {
      fichiersInvention = readdirSync(dossierInvention).filter((nom) => /\.jsonl$/i.test(nom)).sort();
    }
    for (const nom of fichiersInvention) {
      const fichier = path.join(dossierInvention, nom);
      if (!existsSync(fichier)) continue;
      const lignes = readFileSync(fichier, 'utf8').split('\n').map((ligne) => ligne.trim()).filter(Boolean).map((ligne) => {
        try { return JSON.parse(ligne); } catch { return null; }
      }).filter((ligne) => ligne && typeof ligne === 'object' && (ligne.demande || ligne.decision || ligne.request));
      if (!lignes.length) continue;
      const relatif = path.relative(root, fichier).split(path.sep).join('/');
      fichiers.push(relatif);
      for (const ligne of lignes) {
        cas.push({ ...ligne, _corpus: relatif, _invention: Boolean(ligne.type_calcul) });
      }
    }
  }
  return { fichiers, cas };
}

function chargerLiveSourcesSample(root, seed, limite = 90) {
  const index = lireJson(path.join(root, 'public/data/live-sources/index.json'));
  const shards = Array.isArray(index?.shards) ? index.shards : [];
  if (!shards.length) return [];
  const debut = hashFnv(`${seed}|live`) % shards.length;
  const lus = [];
  const out = [];
  for (let pas = 0; pas < Math.min(shards.length, 6) && out.length < limite; pas += 1) {
    const shard = shards[(debut + pas) % shards.length];
    const nom = String(shard?.nom || '').trim();
    if (!/^live-sources\/[a-zA-Z0-9_-]+$/.test(nom)) continue;
    const fichier = path.join(root, 'public/data', `${nom}.json`);
    if (!existsSync(fichier)) continue;
    const data = lireJson(fichier);
    const sources = Array.isArray(data?.sources) ? data.sources : [];
    lus.push({ shard: nom, count: sources.length });
    for (const source of sources) {
      if (out.length >= limite) break;
      const nomSource = String(source?.name || source?.label || source?.id || '').trim();
      if (!nomSource) continue;
      out.push({
        id: String(source?.id || '').trim() || null,
        nom: nomSource,
        family: String(source?.family || '').trim() || null,
        geometry: String(source?.geom || '').trim() || null,
        shard: nom,
      });
    }
  }
  return out;
}

/**
 * Génère les exemples. Chaque exemple porte une demande et la suite attendue
 * d’appels d’outils (un appel suffit ici : les outils renvoient déjà les
 * actions carte et les données ; la séquence décrit l’ordre prévu quand
 * l’outil de recherche précède la lecture).
 */
export async function genererDatasetAtlas({
  root = ROOT,
  seed = DATASET_SEED_DEFAUT,
  ecrire = true,
  dossier = path.join(root, '.gev/training/atlas-policy'),
} = {}) {
  const catalog = lireJson(path.join(root, 'public/atlas/ai/catalog.json'));
  const couchesCatalogue = await aiChargerCatalogueCouches(assetEnvRacine(root), 'https://atlas.local/', { catalogue: catalog });
  const couches = couchesCatalogue.layers;

  const casIndex = lireJson(path.join(root, 'public/atlas/catalogue-cas/index.json'));
  const dossierCas = path.join(root, 'public/atlas/catalogue-cas');
  const cas = [];
  for (const shard of casIndex.shards || []) {
    const fichier = path.join(dossierCas, shard.file);
    if (!existsSync(fichier)) continue;
    const rows = lireJson(fichier);
    if (Array.isArray(rows)) cas.push(...rows);
  }
  const supplementaires = chargerCorpusSupplementaires(root, new Set([dossierCas]));
  for (const ligne of supplementaires.cas) {
    cas.push({
      id: ligne.id || ligne.caseId || ligne.cas || `EXTRA-${cas.length + 1}`,
      langue: ligne.langue || ligne.language || null,
      famille: ligne.famille || ligne.family || '',
      secteur: ligne.secteur || ligne.sector || '',
      acteur: ligne.acteur || ligne.actor || '',
      decision: ligne.decision || ligne.demande || ligne.request || ligne.prompt || ligne.intention || '',
      territoire: ligne.territoire || ligne.territory || ligne.zone || '',
      zone: ligne.zone || ligne.territoire || '',
      zone_code: ligne.zone_code || '',
      niveau: ligne.niveau || '',
      scope: ligne.scope || '',
      type_demande: ligne.type_demande || '',
      contrainte_determinante: ligne.contrainte_determinante || '',
      contraintes_metier: Array.isArray(ligne.contraintes_metier) ? ligne.contraintes_metier : [],
      contraintes: Array.isArray(ligne.contraintes) ? ligne.contraintes : [],
      sortie_attendue: ligne.sortie_attendue || '',
      rendu: ligne.rendu || '',
      sources: Array.isArray(ligne.sources) ? ligne.sources : [],
      difficulte: ligne.difficulte || '',
      type_calcul: ligne.type_calcul || (ligne._invention ? ligne.type : null) || null,
      methode: ligne.methode || ligne.method || ligne.type_calcul || '',
      simulation: ligne.simulation || (ligne.type || ligne.type_calcul ? { type: ligne.type || ligne.type_calcul, parametres: { zone: ligne.zone || ligne.territoire || '' } } : null),
      _corpus: ligne._corpus,
      _invention: Boolean(ligne._invention || ligne.type_calcul),
    });
  }

  const territoiresMap = new Map();
  const secteurs = new Set();
  const familles = new Set();
  for (const entree of cas) {
    if (!entree) continue;
    const label = String(entree.territoire || entree.simulation?.parametres?.zone || '').trim();
    if (label) {
      if (!territoiresMap.has(label)) {
        territoiresMap.set(label, {
          label,
          code: String(entree.territoire_code || '').trim() || null,
          niveau: String(entree.simulation?.parametres?.niveau || '').trim() || null,
        });
      }
    }
    if (entree.secteur) secteurs.add(String(entree.secteur).trim());
    if (entree.famille) familles.add(String(entree.famille).trim());
  }
  const territoires = [...territoiresMap.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  const territoiresCommune = territoires.filter((t) => t.niveau === 'commune');
  const territoiresDepartement = territoires.filter((t) => t.niveau === 'departement');
  const choisirTerritoire = (graine, pool = territoires) => {
    if (!pool.length) return null;
    return pool[hashFnv(`${seed}|${graine}`) % pool.length];
  };
  const pays = (Array.isArray(casIndex.territoires?.pays) ? casIndex.territoires.pays : [])
    .map((entree) => String(entree?.pays || '').trim())
    .filter(Boolean);
  const typesSimulation = new Map((casIndex.simulationTypes || []).map((entree) => [entree.id, entree]));
  const sourcesCas = Array.isArray(casIndex.sources) ? casIndex.sources : [];
  const liveSources = chargerLiveSourcesSample(root, seed, 90);

  const exemples = [];
  const variantesInvention = [];
  const variantesGeneriques = [];
  const vus = new Map();
  const conflits = [];
  let doublons = 0;
  const ajouterGenerique = (famille, source, demande, outil, couche, parametres) => {
    const texte = String(demande || '').replace(/\s+/g, ' ').trim();
    if (!texte || !outil) return;
    variantesGeneriques.push({ famille, source, demande: texte, outil, couche: couche || null, parametres: parametres || {} });
  };
  const detailCommune = (label) => {
    const match = String(label || '').match(/^Commune de (.+?) \((\d+)\)$/);
    return match ? { ville: match[1], code: match[2] } : { ville: String(label || ''), code: '' };
  };
  const ajouter = (famille, source, demande, outil, couche, parametres, sequence = null) => {
    const texte = String(demande || '').replace(/\s+/g, ' ').trim();
    if (!texte || !outil) return;
    const params = {};
    for (const [cle, valeur] of Object.entries(parametres || {})) {
      if (valeur === undefined || valeur === null || valeur === '') continue;
      params[cle] = valeur;
    }
    const cle = normaliser(texte);
    const signature = `${outil}|${couche || '-'}|${JSON.stringify(params)}`;
    const existant = vus.get(cle);
    if (existant) {
      if (existant.signature === signature) {
        doublons += 1;
        return;
      }
      conflits.push({ demande: texte, garde: existant.signature, ecarte: signature });
      return;
    }
    const record = {
      id: `atl-policy-${String(exemples.length + 1).padStart(6, '0')}`,
      demande: texte,
      famille,
      source,
      attendu: {
        outil,
        couche: couche || null,
        parametres: params,
        sequence: Array.isArray(sequence) && sequence.length ? sequence : [{ outil, parametres: params }],
      },
    };
    vus.set(cle, { signature, record });
    exemples.push(record);
  };

  /* 1. Les cas d’usage (10 000 existants + corpus supplémentaires éventuels). */
  let nbCasSimulation = 0;
  let nbCasRecherche = 0;
  let nbCasTypeZone = 0;
  let nbCasInvention = 0;
  const languesInvention = new Set();
  const typesInvention = new Set();
  const decisionsInvention = new Set();
  const secteursInvention = new Set();
  const acteursInvention = new Set();
  const contraintesInvention = new Set();
  for (let index = 0; index < cas.length; index += 1) {
    const entree = cas[index];
    if (!entree?.id) continue;
    const base = entree._corpus ? `corpus:${entree._corpus}` : 'public/atlas/catalogue-cas';
    if (entree._invention && entree.type_calcul) {
      /* Corpus v2 : situations métier en français uniquement. On écarte toute
       * autre langue si un corpus futur en contient ; la cible est le type de
       * calcul et la zone réels du cas, jamais une table écrite en dur. */
      if (entree.langue && entree.langue !== 'fr') continue;
      const texte = String(entree.demande || entree.decision || '').trim();
      const params = { type: String(entree.type_calcul), zone: String(entree.zone || entree.territoire || '') };
      if (texte) {
        ajouter('simulation-invention', base, texte, 'atlas_simulation', null, params);
        nbCasInvention += 1;
        languesInvention.add(String(entree.langue || 'fr'));
        typesInvention.add(params.type);
        if (entree.type_demande) decisionsInvention.add(String(entree.type_demande));
        if (entree.secteur) secteursInvention.add(String(entree.secteur));
        if (entree.acteur) acteursInvention.add(String(entree.acteur));
        for (const contrainte of entree.contraintes_metier || []) {
          const cle = String(contrainte?.libelle || contrainte?.code || '').trim();
          if (cle) contraintesInvention.add(`${entree.secteur}|${cle}`);
        }
        /* Variantes d’entraînement dérivées des champs réels du cas : le type
         * de calcul est découpé en mots et le libellé de sortie est conservé,
         * sans table écrite à la main. Elles vont uniquement au train pour
         * garder la validation sur les demandes réelles du corpus. */
        const sortie = String(entree.sortie_attendue || '').trim();
        const typeMots = params.type.replace(/_/g, ' ');
        const secteur = String(entree.secteur || '').trim();
        const acteur = String(entree.acteur || '').trim();
        const contrainte = String(entree.contraintes_metier?.[0]?.libelle || '').trim();
        const contrainteEffet = String(entree.contraintes_metier?.[0]?.effet || '').trim();
        const autresContraintes = (entree.contraintes_metier || []).slice(1)
          .map((c) => String(c?.libelle || '').trim()).filter(Boolean);
        if (sortie && params.zone) {
          const forme = `Prépare « ${sortie} » (${typeMots})${secteur ? ` pour ${secteur}` : ''} sur ${params.zone}${acteur ? ` pour ${acteur}` : ''}.`;
          variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme, outil: 'atlas_simulation', couche: null, parametres: params });
          const forme2 = `Lance une simulation ${typeMots} — ${sortie} — dans ${params.zone}${contrainte ? `, avec la contrainte : ${contrainte}` : ''}.`;
          variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme2, outil: 'atlas_simulation', couche: null, parametres: params });
          if (acteur) {
            const forme3 = `${acteur} : ${sortie} (${typeMots}) sur ${params.zone}${secteur ? `, secteur ${secteur}` : ''}.`;
            variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme3, outil: 'atlas_simulation', couche: null, parametres: params });
          }
          const forme4 = `${sortie} (${typeMots}) sur ${params.zone}.`;
          variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme4, outil: 'atlas_simulation', couche: null, parametres: params });
          const forme5 = `Simulation ${typeMots} « ${sortie} » — ${params.zone}.`;
          variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme5, outil: 'atlas_simulation', couche: null, parametres: params });
          const contexteContrainte = [contrainte, contrainteEffet, ...autresContraintes].filter(Boolean).join(' ; ');
          if (contexteContrainte) {
            const forme6 = `Besoin « ${sortie} » (${typeMots}) sur ${params.zone}${secteur ? `, ${secteur}` : ''} — contrainte métier : ${contexteContrainte}.`;
            variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme6, outil: 'atlas_simulation', couche: null, parametres: params });
          }
          const forme7 = `Peux-tu lancer une simulation ${typeMots} sur ${params.zone} pour « ${sortie} »${acteur ? ` (${acteur})` : ''} ?`;
          variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme7, outil: 'atlas_simulation', couche: null, parametres: params });
          const forme8 = `${params.zone} : ${typeMots}${secteur ? `, ${secteur}` : ''}, résultat « ${sortie} »${contrainte ? `, ${contrainte}` : ''}.`;
          variantesInvention.push({ famille: 'simulation-invention', source: base, demande: forme8, outil: 'atlas_simulation', couche: null, parametres: params });
        }
      }
      continue;
    }
    const decision = String(entree.decision || `Cas ${entree.id}`).slice(0, 240);
    if (decision) {
      ajouter('simulation-cas', base, `Lance la simulation du cas ${entree.id} : ${decision}`, 'atlas_simulation', null, { cas: entree.id });
      nbCasSimulation += 1;
      if (index % 20 === 0) {
        ajouter('simulation-cas', base, `Relance la simulation ${entree.id} stp`, 'atlas_simulation', null, { cas: entree.id });
      }
    }
    if (index % 3 === 0 && entree.secteur) {
      const territoire = entree.territoire ? ` dans ${entree.territoire}` : '';
      const variante = hashFnv(`${seed}|cas-search|${entree.id}`) % 3;
      if (variante === 0) {
        ajouter('cas-recherche', base, `Trouve des cas d’usage pour le secteur ${entree.secteur}${territoire}`, 'atlas_cases', null, { q: entree.secteur });
      } else if (variante === 1 && entree.famille) {
        ajouter('cas-recherche', base, `Cherche les cas de la famille ${entree.famille}${territoire}`, 'atlas_cases', null, { q: entree.famille });
      } else {
        ajouter('cas-recherche', base, `Liste les cas du secteur ${entree.secteur}${territoire}`, 'atlas_cases', null, { secteur: entree.secteur });
      }
      if (index % 12 === 0) {
        ajouter('cas-recherche', base, `Exemples de cas pour le secteur ${entree.secteur}`, 'atlas_cases', null, { q: entree.secteur });
      }
      nbCasRecherche += 1;
    }
    if (index % 4 === 0 && entree.simulation?.type && entree.territoire) {
      const typeId = String(entree.simulation.type);
      const typeLabel = typesSimulation.get(typeId)?.label || typeId;
      ajouter('simulation-parametres', base, `Simule ${typeLabel} sur ${entree.territoire}`, 'atlas_simulation', null, { type: typeId, zone: entree.territoire });
      nbCasTypeZone += 1;
    }
  }

  /* 2. Le catalogue réel des couches (inventaire, index, connecteurs, flux, MCP). */
  for (const couche of couches) {
    const id = String(couche.id || '').trim();
    if (!id) continue;
    const label = String(couche.label || id).trim();
    const catalogue = Array.isArray(couche.catalogues) ? couche.catalogues : [];
    const estWfs = catalogue.includes('wfs-zone');
    const estZoneFlux = catalogue.includes('zone-flux');
    const territoire = choisirTerritoire(`layer|${id}`, territoiresDepartement.length ? territoiresDepartement : territoires);
    const poolCommune = territoiresCommune.length ? territoiresCommune : territoires;
    const commune = choisirTerritoire(`layer-read|${id}`, poolCommune);
    const commune2 = choisirTerritoire(`layer-read2|${id}`, poolCommune);
    for (const demande of [
      `Cherche les couches pour ${label}`,
      `Quelles couches contiennent ${label} ?`,
      `Trouve les couches liées à ${label}`,
      `Liste les couches correspondant à ${label}`,
      `Montre les couches qui contiennent ${label}`,
      `C’est quoi comme couche ${label} ?`,
      `Y a-t-il une couche ${label} ?`,
      `As-tu des infos sur ${label} ?`,
      `Quelles couches pour ${label} stp ?`,
    ]) {
      ajouter('recherche-couches', `catalogue:${id}`, demande, 'atlas_search_layers', id, { q: label });
    }
    const lieuxLecture = [commune, commune2].filter(Boolean).filter((lieu, index, liste) => liste.findIndex((autre) => autre.label === lieu.label) === index);
    for (const lieu of lieuxLecture) {
      for (const demande of [
        `Lis la couche ${label} autour de ${lieu.label}`,
        `Lecture de la couche ${label} autour de ${lieu.label}`,
        `Ouvre la couche ${label} pour ${lieu.label}`,
        `Donne-moi la couche ${label} autour de ${lieu.label}`,
        `Récupère la couche ${label} sur ${lieu.label}`,
        `Montre les données ${label} pour ${lieu.label}`,
        `Sors les données ${label} sur ${lieu.label}`,
        `Donne-moi ${label} à ${lieu.label}`,
      ]) {
        ajouter('lecture-couche', `catalogue:${id}`, demande, 'atlas_read_layer', id, { layer: id, place: lieu.label });
      }
      const v = detailCommune(lieu.label);
      for (const demande of [
        `Je veux voir ${label} à ${v.ville}${v.code ? ` (${v.code})` : ''} stp`,
        `Tu peux me donner ${label} sur la commune de ${v.ville}${v.code ? ` (${v.code})` : ''} ?`,
        `J’aimerais ${label} autour de ${lieu.label}`,
        `Peux-tu ouvrir ${label} pour la commune de ${v.ville}${v.code ? ` (${v.code})` : ''} ?`,
        `Tu me sors ${label} pour ${v.ville}${v.code ? ` (${v.code})` : ''} ?`,
        `Explore ${label} à ${v.ville}${v.code ? ` (${v.code})` : ''}`,
        `J’ai besoin de ${label} sur la commune de ${v.ville}${v.code ? ` (${v.code})` : ''}`,
      ]) {
        ajouterGenerique('lecture-couche', `catalogue:${id}`, demande, 'atlas_read_layer', id, { layer: id, place: lieu.label });
      }
    }
    for (const demande of [
      `C’est quoi la couche ${label} ?`,
      `Tu as des données sur ${label} ?`,
      `Je cherche ${label} dans le catalogue`,
      `Existe-t-il une couche ${label} ?`,
      `Quelles données pour ${label} ?`,
      `On a quoi sur ${label} ?`,
      `Tu connais ${label} dans Atlas ?`,
      `Je voudrais des infos sur la couche ${label}`,
      `Montre-moi les couches liées à ${label}`,
      `Où trouver ${label} dans le catalogue ?`,
    ]) {
      ajouterGenerique('recherche-couches', `catalogue:${id}`, demande, 'atlas_search_layers', id, { q: label });
    }
    for (const demande of [
      `Fais apparaître ${label} sur la carte`,
      `Trace ${label} sur la carte`,
      `Mets la couche ${label} sur la carte`,
      `Charge ${label} sur la carte`,
      `Je veux voir ${label} sur la carte`,
      `Fais voir ${label} sur la carte`,
      `Affiche-moi ${label} sur la carte`,
      `Montre-moi ${label} sur la carte`,
    ]) {
      ajouterGenerique('action-carte', `catalogue:${id}`, demande, 'atlas_map', id, { action: 'showLayer', layerId: id });
    }
    for (const demande of [
      `Sélectionne ${label} dans la liste`,
      `Mets ${label} en surbrillance`,
      `Choisis la couche ${label}`,
      `Ajoute la couche ${label} à la sélection`,
      `Coche ${label} dans la sélection`,
      `Surbrille ${label}`,
      `Mets la couche ${label} en surbrillance`,
      `Prends la couche ${label} dans la sélection`,
      `Choisis ${label}`,
      `Ajoute ${label} à la sélection`,
    ]) {
      ajouterGenerique('selection-couche', `catalogue:${id}`, demande, 'atlas_select_layer', id, { layerId: id });
    }
    ajouter('action-carte', `catalogue:${id}`, `Affiche la couche ${label}`, 'atlas_map', id, { action: 'showLayer', layerId: id });
    ajouter('action-carte', `catalogue:${id}`, `Montre la couche ${label}`, 'atlas_map', id, { action: 'showLayer', layerId: id });
    ajouter('action-carte', `catalogue:${id}`, `Affiche ${label} sur la carte`, 'atlas_map', id, { action: 'showLayer', layerId: id });
    ajouter('action-carte', `catalogue:${id}`, `Affiche la couche ${label} sur la carte`, 'atlas_map', id, { action: 'showLayer', layerId: id });
    ajouter('action-carte', `catalogue:${id}`, `Charge le jeu de données ${label}`, 'atlas_map', id, { action: 'loadDataset', layerId: id });
    ajouter('action-carte', `catalogue:${id}`, `Ajoute ${label} à la carte`, 'atlas_map', id, { action: 'showLayer', layerId: id });
    ajouter('action-carte', `catalogue:${id}`, `Superpose ${label} sur la carte`, 'atlas_map', id, { action: 'showLayer', layerId: id });
    ajouter('selection-couche', `catalogue:${id}`, `Sélectionne la couche ${label}`, 'atlas_select_layer', id, { layerId: id });
    ajouter('selection-couche', `catalogue:${id}`, `Active la couche ${label} dans la sélection`, 'atlas_select_layer', id, { layerId: id });
    ajouter('selection-couche', `catalogue:${id}`, `Coche la couche ${label}`, 'atlas_select_layer', id, { layerId: id });
    if (estWfs || estZoneFlux) {
      const outil = estWfs ? 'atlas_wfs_zone' : 'atlas_zone_flux';
      const court = label.split(' (')[0].trim().toLowerCase();
      const deps = territoiresDepartement.length ? territoiresDepartement : territoires;
      for (let index = 0; index < deps.length; index += 1) {
        const departement = deps[index];
        const variante = hashFnv(`${seed}|zone|${id}|${departement.label}`) % 2;
        const demande = variante === 0
          ? `Affiche la couche ${label} dans ${departement.label}`
          : `Affiche ${court} dans ${departement.label}`;
        ajouter('affichage-zone', `catalogue:${id}`, demande, outil, id, { layer: id, place: departement.label });
        ajouter('affichage-zone', `catalogue:${id}`, `Montre ${label} sur ${departement.label}`, outil, id, { layer: id, place: departement.label });
        ajouter('affichage-zone', `catalogue:${id}`, `Affiche la couche ${label} sur ${departement.label}`, outil, id, { layer: id, place: departement.label });
        const lieuSansCode = departement.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
        if (lieuSansCode && lieuSansCode !== departement.label) {
          ajouter('affichage-zone', `catalogue:${id}`, `Affiche les ${court} dans le ${lieuSansCode}`, outil, id, { layer: id, place: departement.label });
        }
        ajouter('action-carte', `catalogue:${id}`, `Cadre ${departement.label} et affiche ${label}`, 'atlas_map', id, { action: 'frameZone', layerId: id, place: departement.label });
        for (const demande of [
          `sur ${departement.label}, je veux voir ${label}`,
          `${label} — zone ${departement.label}, stp`,
          `Affiche-moi ${label} dans ${departement.label}`,
        ]) {
          ajouterGenerique('affichage-zone', `catalogue:${id}`, demande, outil, id, { layer: id, place: departement.label });
        }
      }
      if (territoire) {
        ajouter('affichage-zone', `catalogue:${id}`, `Montre ${label} sur ${territoire.label}`, outil, id, { layer: id, place: territoire.label });
        ajouter('action-carte', `catalogue:${id}`, `Cadre ${territoire.label} et affiche ${label}`, 'atlas_map', id, { action: 'frameZone', layerId: id, place: territoire.label });
      }
    }
    const geometry = couche.geometryClass || couche.geometry;
    if (geometry) {
      ajouter('recherche-couches', `catalogue:${id}`, `Cherche les couches de géométrie ${geometry} comme ${label}`, 'atlas_search_layers', id, { geometry: String(geometry) });
    }
  }

  /* 3. Les sources réelles (catalogue des cas, connecteurs, MCP, live-sources). */
  for (const source of sourcesCas) {
    const nom = String(source?.nom || source?.libelle || source?.id || '').trim();
    if (!nom) continue;
    const libelle = String(source?.libelle || nom).trim();
    ajouter('recherche-sources', 'public/atlas/catalogue-cas/index.json', `Cherche la source ${nom}`, 'atlas_search_sources', null, { q: nom });
    ajouter('recherche-sources', 'public/atlas/catalogue-cas/index.json', `Trouve la source ${nom}`, 'atlas_search_sources', null, { q: nom });
    if (libelle !== nom) {
      ajouter('recherche-sources', 'public/atlas/catalogue-cas/index.json', `Où trouver la source ${libelle} ?`, 'atlas_search_sources', null, { q: nom });
      ajouter('recherche-sources', 'public/atlas/catalogue-cas/index.json', `Cherche la source ${libelle}`, 'atlas_search_sources', null, { q: nom });
    }
  }
  for (const source of liveSources) {
    ajouter('recherche-sources', `public/data/${source.shard}.json`, `Cherche la source ${source.nom}`, 'atlas_search_sources', null, { q: source.nom });
    ajouter('recherche-sources', `public/data/${source.shard}.json`, `Trouve la source ${source.nom}`, 'atlas_search_sources', null, { q: source.nom });
    if (source.family) {
      ajouter('recherche-sources', `public/data/${source.shard}.json`, `Sources de la famille ${source.family} dont ${source.nom}`, 'atlas_search_sources', null, { family: source.family });
    }
  }
  for (const connecteur of Array.isArray(catalog.connectors) ? catalog.connectors : []) {
    const id = String(connecteur?.id || '').trim();
    if (!id) continue;
    const label = String(connecteur.label || id).trim();
    ajouter('connecteur', 'public/atlas/ai/catalog.json', `Ouvre le connecteur ${label}`, 'atlas_connector', null, { id });
    ajouter('recherche-sources', 'public/atlas/ai/catalog.json', `Cherche la source ${label}`, 'atlas_search_sources', null, { q: label });
  }
  for (const serveur of Array.isArray(catalog.mcp) ? catalog.mcp : []) {
    const id = String(serveur?.id || '').trim();
    if (!id) continue;
    const label = String(serveur.label || id).trim();
    ajouter('mcp', 'public/atlas/ai/catalog.json', `Liste les outils du serveur MCP ${label}`, 'atlas_mcp', null, { server: id });
  }

  /* 4. Familles d’outils : géocodage, référentiels, trajets, fiche de lieu, routes, calculs, skills. */
  for (const territoire of territoires) {
    ajouter('geocodage', 'public/atlas/catalogue-cas', `Géocode ${territoire.label}`, 'atlas_geocode', null, { q: territoire.label });
    ajouter('geocodage', 'public/atlas/catalogue-cas', `Localise ${territoire.label}`, 'atlas_geocode', null, { q: territoire.label });
    ajouter('geocodage', 'public/atlas/catalogue-cas', `Coordonnées de ${territoire.label}`, 'atlas_geocode', null, { q: territoire.label });
    ajouter('geocodage', 'public/atlas/catalogue-cas', `Où se trouve ${territoire.label} ?`, 'atlas_geocode', null, { q: territoire.label });
    ajouter('geocodage', 'public/atlas/catalogue-cas', `Situe ${territoire.label}`, 'atlas_geocode', null, { q: territoire.label });
    ajouter('fiche-lieu', 'public/atlas/catalogue-cas', `Fiche du lieu ${territoire.label}`, 'atlas_place', null, { place: territoire.label });
    ajouter('fiche-lieu', 'public/atlas/catalogue-cas', `Que sais-tu de ${territoire.label} ?`, 'atlas_place', null, { place: territoire.label });
    ajouter('fiche-lieu', 'public/atlas/catalogue-cas', `Parle-moi un peu de ${territoire.label}`, 'atlas_place', null, { place: territoire.label });
    ajouter('fiche-lieu', 'public/atlas/catalogue-cas', `Que peux-tu me dire sur ${territoire.label} ?`, 'atlas_place', null, { place: territoire.label });
    ajouter('cadrage', 'public/atlas/catalogue-cas', `Cadre la zone ${territoire.label}`, 'atlas_map', null, { action: 'frameZone', place: territoire.label });
    ajouter('cadrage', 'public/atlas/catalogue-cas', `Cadre ${territoire.label} sur la carte`, 'atlas_map', null, { action: 'frameZone', place: territoire.label });
    ajouter('cadrage', 'public/atlas/catalogue-cas', `Ramène le globe sur ${territoire.label}`, 'atlas_globe_focus', null, { place: territoire.label });
    ajouter('cadrage', 'public/atlas/catalogue-cas', `Centre le globe sur ${territoire.label}`, 'atlas_globe_focus', null, { place: territoire.label });
    ajouter('cadrage', 'public/atlas/catalogue-cas', `Vise ${territoire.label} sur le globe`, 'atlas_globe_focus', null, { place: territoire.label });
    ajouter('cadrage', 'public/atlas/catalogue-cas', `Focus globe sur ${territoire.label}`, 'atlas_globe_focus', null, { place: territoire.label });
    for (const demande of [
      `Fiche de ${territoire.label} stp`,
      `Résume-moi ${territoire.label}`,
      `Présente-moi ${territoire.label}`,
      `Décris-moi ${territoire.label}`,
      `Donne-moi des infos sur ${territoire.label}`,
    ]) {
      ajouterGenerique('fiche-lieu', 'public/atlas/catalogue-cas', demande, 'atlas_place', null, { place: territoire.label });
    }
    for (const demande of [
      `Géo ${territoire.label} stp`,
      `Géolocalise ${territoire.label}`,
      `Où est ${territoire.label} ?`,
      `Position de ${territoire.label}`,
    ]) {
      ajouterGenerique('geocodage', 'public/atlas/catalogue-cas', demande, 'atlas_geocode', null, { q: territoire.label });
    }
    for (const demande of [
      `Place le globe sur ${territoire.label}`,
      `Amène le globe sur ${territoire.label}`,
      `Cadre-moi ${territoire.label}`,
      `Mets le globe sur ${territoire.label}`,
      `Recentrer le globe sur ${territoire.label}`,
    ]) {
      ajouterGenerique('cadrage', 'public/atlas/catalogue-cas', demande, 'atlas_globe_focus', null, { place: territoire.label });
    }
    for (const demande of [
      `Recadre la carte sur ${territoire.label}`,
      `Place le cadre sur ${territoire.label}`,
      `Centre la carte sur ${territoire.label}`,
      `Recadre sur ${territoire.label}`,
      `Cadre la carte sur ${territoire.label}`,
    ]) {
      ajouterGenerique('cadrage', 'public/atlas/catalogue-cas', demande, 'atlas_map', null, { action: 'frameZone', place: territoire.label });
    }
  }
  for (const nation of pays) {
    ajouter('sources-zone', 'public/atlas/catalogue-cas/index.json', `Quelles sources dans ${nation} ?`, 'atlas_zone_sources', null, { country: nation });
  }
  for (const nom of ZONE_REFERENTIAL_NAMES) {
    for (const demande of [
      `Affiche le référentiel ${nom}`,
      `Donne-moi le référentiel ${nom}`,
      `Lis le référentiel ${nom}`,
      `Montre le référentiel ${nom}`,
      `Quel est le référentiel ${nom} ?`,
      `Charge le référentiel ${nom}`,
      `Récupère le référentiel ${nom}`,
      `Affiche les valeurs du référentiel ${nom}`,
      `Liste les entrées du référentiel ${nom}`,
      `Donne les données du référentiel ${nom}`,
      `Référentiel ${nom}`,
      `Je veux voir le référentiel ${nom}`,
      `Ouvre le référentiel ${nom}`,
      `Affiche le contenu du référentiel ${nom}`,
      `Quelles valeurs dans le référentiel ${nom} ?`,
      `Présente le référentiel ${nom}`,
      `C’est quoi comme table ${nom} ?`,
      `As-tu le référentiel ${nom} ?`,
      `Donne les valeurs du référentiel ${nom}`,
      `Je veux la table ${nom}`,
      `Sors le référentiel ${nom}`,
      `Nomenclature ${nom} ?`,
      `Montre les codes du référentiel ${nom}`,
      `Table ${nom} stp`,
      `Combien d’entrées dans le référentiel ${nom} ?`,
      `Explique le référentiel ${nom}`,
      `Quelles sont les valeurs du référentiel ${nom} ?`,
      `Affiche les codes ${nom}`,
      `Donne-moi la table ${nom}`,
      `Récupère les valeurs ${nom}`,
      `Il me faut la table ${nom}`,
      `Montre-moi les entrées ${nom}`,
      `Référentiel ${nom} stp`,
      `Je cherche le référentiel ${nom}`,
      `Quel est le contenu du référentiel ${nom} ?`,
      `Liste les valeurs ${nom}`,
      `Fais voir le référentiel ${nom}`,
      `Donne la table ${nom}`,
      `J’ai besoin du référentiel ${nom}`,
      `Charge les valeurs du référentiel ${nom}`,
    ]) {
      ajouter('referentiels', 'scripts/atlas-zone-flux.mjs', demande, 'atlas_zone_referentials', null, { name: nom });
    }
    for (const demande of [
      `C’est quoi la table ${nom} ?`,
      `Les valeurs de ${nom} stp`,
      `Affiche ${nom}`,
      `Table ${nom} ?`,
      `Donne-moi ${nom}`,
      `Tu as le référentiel ${nom} ?`,
      `Je veux le référentiel ${nom}`,
      `Sors-moi le réf ${nom} stp`,
      `Donne la nomenclature ${nom}`,
      `Montre-moi la table ${nom}`,
      `Référentiel ${nom} svp`,
      `Tu peux me donner les codes ${nom} ?`,
      `C’est quoi les valeurs du référentiel ${nom} ?`,
      `Il me faut le référentiel ${nom}`,
      `Sort le référentiel ${nom}`,
      `Montre ${nom}`,
      `Ouvre ${nom}`,
      `Valeurs ${nom}`,
      `Quelles valeurs pour ${nom} ?`,
      `Explique la table ${nom}`,
      `C’est quoi comme table, ${nom} ?`,
      `${nom} : c’est quoi comme table ?`,
      `Comme table ${nom}, c’est quoi ?`,
      `C’est une table ${nom} ?`,
      `La table ${nom}, c’est quoi ?`,
      `Les valeurs de la table ${nom} stp`,
      `Valeurs de la table ${nom}`,
      `Donne la table ${nom} stp`,
      `Sors la table ${nom}`,
      `Table des ${nom} ?`,
      `Affiche-moi ${nom}`,
      `Afficher ${nom}`,
      `Affiche les valeurs ${nom}`,
      `Affiche la table ${nom}`,
      `Sors-moi ${nom}`,
      `Montre-moi ${nom}`,
      `Donne-moi les valeurs ${nom}`,
      `C’est quoi le référentiel ${nom} ?`,
      `Donne les codes ${nom}`,
      `Liste les valeurs de ${nom}`,
    ]) {
      ajouterGenerique('referentiels', 'scripts/atlas-zone-flux.mjs', demande, 'atlas_zone_referentials', null, { name: nom });
    }
  }
  const poolTrajet = territoiresCommune.length >= 4 ? territoiresCommune : territoires;
  const pasDepart = 7;
  for (let index = 0; index < poolTrajet.length; index += 1) {
    const depart = poolTrajet[index];
    const arrivee = poolTrajet[(index + pasDepart) % poolTrajet.length];
    if (!depart || !arrivee || depart.label === arrivee.label) continue;
    ajouter('trajet', 'public/atlas/catalogue-cas', `Trajet de ${depart.label} à ${arrivee.label}`, 'atlas_zone_travel', null, { from: depart.label, to: arrivee.label });
    ajouter('trajet', 'public/atlas/catalogue-cas', `Itinéraire de ${depart.label} vers ${arrivee.label}`, 'atlas_zone_travel', null, { from: depart.label, to: arrivee.label });
  }
  for (const index of poolTrajet.keys()) {
    for (const pas of [1, 5, 11]) {
      const depart = poolTrajet[index];
      const arrivee = poolTrajet[(index + pas) % poolTrajet.length];
      if (!depart || !arrivee || depart.label === arrivee.label) continue;
      const a = depart.label;
      const b = arrivee.label;
      for (const demande of [
        `Comment aller de ${a} à ${b} ?`,
        `Route de ${a} à ${b}`,
        `Trajet ${a} -> ${b}`,
        `Itinéraire entre ${a} et ${b}`,
        `Distance entre ${a} et ${b}`,
        `Comment rejoindre ${b} depuis ${a} ?`,
        `Aller de ${a} vers ${b}`,
      ]) {
        ajouterGenerique('trajet', 'public/atlas/catalogue-cas', demande, 'atlas_zone_travel', null, { from: a, to: b });
      }
    }
  }
  for (const route of AI_ROUTE_WHITELIST) {
    ajouter('route', 'scripts/site-worker.mjs', `Lis la route ${route}`, 'atlas_route', null, { path: route });
  }
  for (const route of COMPUTE_ROUTES) {
    ajouter('calcul', 'scripts/atlas-compute.mjs', `Calcule sur ${route}`, 'atlas_compute', null, { path: route });
  }
  for (const skill of Array.isArray(catalog.skills) ? catalog.skills : []) {
    const id = String(skill?.id || '').trim();
    if (!id) continue;
    const nom = String(skill.name || id).trim();
    for (const demande of [
      `Exécute le skill ${nom}`,
      `Lance le skill ${nom}`,
      `Appelle le skill ${nom}`,
      `Démarre le skill ${nom}`,
      `Utilise le skill ${nom}`,
      `Ouvre le skill ${nom}`,
      `Applique le skill ${nom}`,
      `Active le skill ${nom}`,
      `Exécute ${nom}`,
      `Lance ${nom}`,
      `Applique ${nom}`,
      `Utilise ${nom}`,
      `Déclenche ${nom}`,
    ]) {
      ajouter('skill', 'public/atlas/ai/catalog.json', demande, 'atlas_skill', null, { id });
    }
    for (const demande of [
      `Peux-tu lancer ${nom} ?`,
      `J’ai besoin de ${nom}`,
      `Fais-moi tourner ${nom}`,
      `Fais tourner ${nom}`,
      `Tu peux me faire tourner ${nom} ?`,
    ]) {
      ajouterGenerique('skill', 'public/atlas/ai/catalog.json', demande, 'atlas_skill', null, { id });
    }
  }
  for (const formulation of [
    'Liste les couches disponibles',
    'Quelles couches sont disponibles ?',
    'Montre-moi la liste des couches',
    'Liste les identifiants de couches réels',
    'Liste toutes les couches',
    'Quelles couches existent ?',
    'Liste les couches du catalogue',
    'Affiche toutes les couches disponibles',
    'Montre toutes les couches',
    'Donne-moi la liste des couches',
    'Quel est le catalogue des couches ?',
    'Affiche le catalogue des couches',
    'Liste les couches réelles',
    'Liste les couches et leurs identifiants',
    'Quels sont les identifiants des couches ?',
    'Combien de couches sont disponibles ?',
    'Donne les couches disponibles',
    'Présente les couches disponibles',
    'Liste les couches du référentiel',
    'Quelles sont les couches disponibles ?',
    'Montre la liste complète des couches',
    'Liste les thèmes de couches',
    'Quelles couches puis-je utiliser ?',
    'Liste les couches publiées',
    'Affiche la liste des couches réelles',
    'Quelles couches sont dans le catalogue ?',
    'Liste les couches et leurs thèmes',
    'Trouve la liste des couches',
    'Explique quelles couches sont disponibles',
    'Liste toutes les couches réelles',
    'Donne le catalogue des couches',
    'Quelles couches sont proposées ?',
    'Liste les identifiants réels des couches',
    'Quels sont les identifiants réels des couches ?',
    'Donne-moi les identifiants des couches réelles',
    'Liste les identifiants des couches disponibles',
    'Affiche les identifiants des couches',
    'Montre les identifiants des couches réelles',
    'Quelles couches réelles sont disponibles ?',
    'Liste les couches et leurs identifiants réels',
    'Liste les identifiants des couches du catalogue',
    'Liste toutes les couches du catalogue',
    'Quelles couches sont dans le référentiel ?',
    'Liste les couches avec leur thème',
    'Montre le catalogue complet des couches',
    'Liste les couches accessibles',
    'Quelles couches sont accessibles ?',
    'Donne la liste complète des couches',
    'Affiche les couches par thème',
    'Liste les couches par thème',
    'Combien y a-t-il de couches ?',
    'Quel est le nombre de couches disponibles ?',
    'Liste des couches',
    'Couches disponibles',
    'Liste couches',
    'Affiche les couches',
    'Montre les couches disponibles',
    'Liste les noms des couches',
    'Quels sont les noms des couches ?',
    'Liste les clés des couches',
    'Tu peux me lister les couches disponibles ?',
    'Combien de couches dans le catalogue ?',
    'C’est quoi les couches disponibles ?',
    'Montre toutes les couches stp',
    'Je veux voir la liste des couches',
    'Liste-moi les couches stp',
    'Balance-moi la liste des couches',
    'Quelles couches puis-je utiliser ?',
    'Fais-moi la liste complète des couches',
    'Y a quoi comme couches disponibles ?',
    'Couches disponibles stp ?',
    'Tu as combien de couches au total ?',
    'Donne-moi toutes les couches stp',
    'Je voudrais la liste des couches',
    'Catalogue des couches stp',
    'Tu peux afficher la liste des couches ?',
    'Montre-moi toutes les couches du catalogue',
    'Quel est le nombre total de couches ?',
    'Combien de couches sont dans le catalogue ?',
    'Liste-moi toutes les couches disponibles',
    'Donne la liste des couches du catalogue',
    'Affiche la liste complète des couches',
    'Quelles sont toutes les couches disponibles ?',
    'Présente la liste des couches',
    'Je cherche la liste des couches',
    'Où est la liste des couches ?',
    'Tu peux me montrer les couches disponibles ?',
    'Montre la liste des couches du catalogue',
    'Liste les couches disponibles stp',
    'Affiche-moi les couches disponibles',
    'Donne-moi les couches du catalogue',
    'Quelles couches sont accessibles dans le catalogue ?',
    'Combien de couches au total dans Atlas ?',
    'Liste tous les identifiants de couches',
    'Montre tous les identifiants de couches',
    'Affiche tous les identifiants de couches',
    'Quels identifiants de couches existent ?',
    'Liste les noms des couches disponibles',
    'Montre les noms des couches',
    'Quelles couches du catalogue puis-je afficher ?',
    'Liste des couches disponibles stp',
    'Catalogue complet des couches',
    'Montre le catalogue des couches stp',
    'Affiche le catalogue complet',
    'Quelles couches sont publiées dans Atlas ?',
    'Tu peux lister le catalogue des couches ?',
    'Lister les couches disponibles',
    'Lister toutes les couches',
    'Liste couches disponibles',
    'Montre-moi la liste des couches',
    'Donne-moi la liste complète des couches',
    'Quel est le catalogue des couches disponibles ?',
    'Combien y a-t-il de couches au catalogue ?',
    'Quelles couches sont proposées par Atlas ?',
    'Liste les thèmes et les couches',
    'Affiche les couches et leurs thèmes',
    'Montre les couches et leurs identifiants',
  ]) {
    ajouter('liste-couches', 'scripts/atlas-ai-outils.mjs', formulation, 'atlas_list_layers', null, {});
  }
  for (const formulation of [
    'C’est quoi les couches dispo ?',
    'Y a quoi comme couches ?',
    'Catlogue des couches stp',
    'Affiche tout le catalogue',
    'Montre le catalogue complet',
    'Ouvre le catalogue complet',
    'Donne le catalogue complet',
    'Catalogue complet stp',
    'Affiche le catalogue',
    'Le catalogue complet s’il te plaît',
    'Je veux tout le catalogue',
    'Sors-moi toutes les couches',
    'Balance toutes les couches',
    'Liste-moi tout ce que tu as comme couches',
    'Tu peux me sortir les couches dispo ?',
    'Combien de couches tu as ?',
    'Quelles couches tu proposes ?',
    'Je voudrais voir les couches disponibles',
    'Donne-moi le catalogue des couches stp',
    'Afficher la liste des couches',
    'Voir toutes les couches',
    'Montre la liste des couches dispo',
    'Liste des couches dispo ?',
    'Quel est ton catalogue ?',
    'Catalogue des couches ?',
    'Tu as un catalogue de couches ?',
    'Combien de couches au catalogue ?',
    'Liste complète des couches',
    'Affiche toutes les couches du catalogue',
    'Montre-moi le catalogue',
    'Ouvre la liste des couches',
    'Y a quoi comme couche ?',
    'Il y a quoi comme couches ?',
    'Y a-t-il quoi comme couches ?',
    'Y a quoi en couches ?',
    'Affiche le catalogue complet des couches',
    'Affiche-moi le catalogue',
    'Affiche-moi tout le catalogue',
    'Affiche le catalogue complet stp',
    'Affiche le catalogue s’il te plaît',
    'Afficher le catalogue',
    'Tu peux afficher le catalogue ?',
    'Montre-moi tout le catalogue',
    'Sors le catalogue complet',
    'Donne-moi tout le catalogue',
    'Quelles couches proposes-tu ?',
    'Tu proposes quelles couches ?',
    'Quelles sont les couches que tu proposes ?',
    'Liste-moi tout ce que tu as',
    'Liste tout ce que tu as',
    'Liste-moi toutes les couches que tu as',
    'Combien de couches au total ?',
    'Je veux la liste complète des couches',
    'Voir le catalogue complet',
    'Ouvre le catalogue',
    'Catalogue des couches complet',
  ]) {
    ajouterGenerique('liste-couches', 'scripts/atlas-ai-outils.mjs', formulation, 'atlas_list_layers', null, {});
  }
  for (const secteur of [...secteurs].sort((a, b) => a.localeCompare(b, 'fr'))) {
    for (const demande of [
      `Je veux des exemples dans ${secteur}`,
      `Montre-moi des cas pour ${secteur}`,
      `Des cas d’usage sur ${secteur} ?`,
      `Je cherche des cas dans le secteur ${secteur}`,
    ]) {
      ajouterGenerique('cas-recherche', 'public/atlas/catalogue-cas', demande, 'atlas_cases', null, { q: secteur });
    }
  }
  const casSimples = cas.filter((entree) => entree?.id && !(entree._invention && entree.type_calcul));
  for (let index = 0; index < casSimples.length; index += 40) {
    const id = String(casSimples[index].id);
    for (const demande of [
      `Rejoue le cas ${id}`,
      `Relance ${id} stp`,
      `Je veux le résultat du cas ${id}`,
      `Résultat pour ${id}`,
      `Simulation ${id}`,
      `Ouvre le cas ${id}`,
    ]) {
      ajouterGenerique('simulation-cas', 'public/atlas/catalogue-cas', demande, 'atlas_simulation', null, { cas: id });
    }
  }

  /* 5. Découpe déterministe entraînement / validation, sans doublon de demande.
   * Un exemple de validation dont une étiquette (outil, couche, cible) n’apparaît
   * dans aucun exemple d’entraînement est replacé dans l’entraînement : on
   * mesure la politique sur des étiquettes connues, pas la devinette d’un
   * vocabulaire jamais vu. */
  const clesExemple = (exemple) => {
    const out = [`outil:${exemple.attendu.outil}`];
    if (exemple.attendu.couche) out.push(`couche:${exemple.attendu.couche}`);
    const params = exemple.attendu.parametres || {};
    const cles = Object.keys(params).sort();
    let rang = 0;
    for (const cle of cles) {
      if (cle === 'layer' || cle === 'layerId' || cle === 'cas') continue;
      const valeur = String(params[cle]);
      if (/^ATL-\d{5}$/.test(valeur)) continue;
      out.push(`cible:${exemple.attendu.outil}:${rang}:${valeur}`);
      rang += 1;
    }
    return out;
  };
  let train = [];
  let validation = [];
  for (const exemple of exemples) {
    const tirage = hashFnv(`${seed}|split|${normaliser(exemple.demande)}`) % 100;
    if (tirage < 15) validation.push(exemple);
    else train.push(exemple);
  }
  const clesTrain = new Set();
  for (const exemple of train) for (const cle of clesExemple(exemple)) clesTrain.add(cle);
  let deplaces = 0;
  const validationFinale = [];
  for (const exemple of validation) {
    const cles = clesExemple(exemple);
    if (cles.some((cle) => !clesTrain.has(cle))) {
      train.push(exemple);
      for (const cle of cles) clesTrain.add(cle);
      deplaces += 1;
    } else {
      validationFinale.push(exemple);
    }
  }
  validation = validationFinale;

  /* Variantes d’invention dérivées du corpus : ajoutées au train seulement,
   * sans doublon de demande, pour garder la validation sur les cas réels. */
  /* Clé de garde insensible à la ponctuation et aux apostrophes : les jeux de
   * validation hors gabarits ne doivent jamais entrer dans le train, même si
   * seuls des guillemets, tirets ou apostrophes changent. */
  const cleGarde = (texte) => normaliser(texte).replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  const textesBase = new Set(exemples.map((row) => cleGarde(row.demande)));
  for (const rel of ['public/data/atlas-policy/validation-hors-gabarits.jsonl', 'public/data/atlas-policy/validation-hors-gabarits-v5.jsonl']) {
    const fichier = path.join(root, rel);
    if (!existsSync(fichier)) continue;
    for (const ligne of readFileSync(fichier, 'utf8').split('\n')) {
      const texte = ligne.trim();
      if (!texte) continue;
      try {
        const row = JSON.parse(texte);
        if (row?.demande) textesBase.add(cleGarde(row.demande));
      } catch {
        // ligne illisible ignorée
      }
    }
  }
  const vuesVariantes = new Set();
  const variantesRetenues = [];
  let variantesInventionRetenues = 0;
  for (const variante of variantesInvention) {
    const cle = cleGarde(variante.demande);
    if (!cle || textesBase.has(cle) || vuesVariantes.has(cle)) continue;
    vuesVariantes.add(cle);
    variantesRetenues.push(variante);
    variantesInventionRetenues += 1;
  }
  let variantesGeneriquesRetenues = 0;
  for (const variante of variantesGeneriques) {
    const cle = cleGarde(variante.demande);
    if (!cle || textesBase.has(cle) || vuesVariantes.has(cle)) continue;
    vuesVariantes.add(cle);
    variantesRetenues.push(variante);
    variantesGeneriquesRetenues += 1;
  }
  for (let index = 0; index < variantesRetenues.length; index += 1) {
    const variante = variantesRetenues[index];
    train.push({
      id: `atl-policy-train-${String(index + 1).padStart(6, '0')}`,
      demande: variante.demande.replace(/\s+/g, ' ').trim(),
      famille: variante.famille,
      source: variante.source,
      variante: true,
      attendu: {
        outil: variante.outil,
        couche: variante.couche,
        parametres: variante.parametres,
        sequence: [{ outil: variante.outil, parametres: variante.parametres }],
      },
    });
  }
  train.sort((a, b) => a.id.localeCompare(b.id));
  validation.sort((a, b) => a.id.localeCompare(b.id));
  const tous = [...train, ...validation];

  const compter = (rows, selecteur) => {
    const out = {};
    for (const row of rows) {
      const cle = selecteur(row);
      out[cle] = (out[cle] || 0) + 1;
    }
    return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  };
  const texteTrain = train.map((row) => JSON.stringify(row)).join('\n') + (train.length ? '\n' : '');
  const texteValidation = validation.map((row) => JSON.stringify(row)).join('\n') + (validation.length ? '\n' : '');
  const sha256 = (texte) => createHash('sha256').update(texte).digest('hex');
  const fichesSources = {
    couches: 'public/data/atlas-zones/inventory.json + public/data/layers/index.json + public/atlas/ai/catalog.json + flux zone/WFS',
    cas: 'public/atlas/catalogue-cas/index.json + shards + data/atlas/invention/index.json + passes JSONL',
    corpusSupplementaires: supplementaires.fichiers,
    casSupplementaires: supplementaires.cas.length,
    liveSources: 'public/data/live-sources/index.json + shards échantillonnés',
    routes: 'scripts/site-worker.mjs (AI_ROUTE_WHITELIST)',
    referentiels: 'scripts/atlas-zone-flux.mjs (ZONE_REFERENTIAL_NAMES)',
    calculs: 'scripts/atlas-compute.mjs (COMPUTE_ROUTES)',
  };
  const manifest = {
    version: DATASET_VERSION,
    seed,
    total: tous.length,
    train: train.length,
    validation: validation.length,
    doublonsIgnores: doublons,
    conflitsIgnores: conflits.length,
    validesReplacesEnTrain: deplaces,
    exemplesConflit: conflits.slice(0, 5),
    familles: compter(tous, (row) => row.famille),
    outils: compter(tous, (row) => row.attendu.outil),
    couches: new Set(tous.map((row) => row.attendu.couche).filter(Boolean)).size,
    compteurs: {
      exemplesBase: exemples.length,
      variantesInvention: variantesInventionRetenues,
      variantesGeneriques: variantesGeneriquesRetenues,
      cas: cas.length,
      casSimulation: nbCasSimulation,
      casRecherche: nbCasRecherche,
      casTypeZone: nbCasTypeZone,
      casInvention: nbCasInvention,
      languesInvention: [...languesInvention].sort(),
      typesInvention: typesInvention.size,
      decisionsInvention: decisionsInvention.size,
      secteursInvention: secteursInvention.size,
      acteursInvention: acteursInvention.size,
      contraintesInvention: contraintesInvention.size,
      couchesCatalogue: couches.length,
      sourcesCas: sourcesCas.length,
      liveSources: liveSources.length,
      skills: (catalog.skills || []).length,
    },
    sources: fichesSources,
    sha256: { train: sha256(texteTrain), validation: sha256(texteValidation) },
  };

  if (ecrire) {
    mkdirSync(dossier, { recursive: true });
    writeFileSync(path.join(dossier, 'train.jsonl'), texteTrain);
    writeFileSync(path.join(dossier, 'validation.jsonl'), texteValidation);
    writeFileSync(path.join(dossier, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return { train, validation, manifest, dossier, textes: { train: texteTrain, validation: texteValidation } };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({
    options: {
      seed: { type: 'string', default: String(DATASET_SEED_DEFAUT) },
      out: { type: 'string', default: '.gev/training/atlas-policy' },
    },
  });
  const resultat = await genererDatasetAtlas({
    seed: Number(values.seed) || DATASET_SEED_DEFAUT,
    dossier: path.resolve(ROOT, values.out),
  });
  console.log(JSON.stringify({
    dossier: path.relative(ROOT, resultat.dossier),
    total: resultat.manifest.total,
    train: resultat.manifest.train,
    validation: resultat.manifest.validation,
    outils: resultat.manifest.outils,
    familles: resultat.manifest.familles,
    compteurs: resultat.manifest.compteurs,
    sha256: resultat.manifest.sha256,
  }, null, 2));
}
