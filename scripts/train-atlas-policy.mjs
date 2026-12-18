#!/usr/bin/env node
/**
 * ATLAS — entraîne le modèle personnel de politique d’appel d’outils.
 *
 *   node scripts/train-atlas-policy.mjs
 *   node scripts/train-atlas-policy.mjs --epochs 8 --lr 0.5 --seed 20261218
 *
 * Modèle compact, CPU, sans dépendance : cinq têtes linéaires sur des traits
 * creux hachés (outil, couche, gabarit de paramètres, cible, cible2),
 * entraînées par descente de gradient stochastique sur le jeu généré depuis
 * les catalogues réels. Les métriques avant/après sont mesurées sur le jeu de
 * validation séparé du générateur. Le poids est sérialisé en JSON versionné
 * dans `public/data/atlas-policy/policy-model.json`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  aiFeaturesPolitique,
  aiFeaturesPolitiqueContexte,
  aiPolitiqueDemander,
} from './atlas-ai-outils.mjs';
import { DATASET_SEED_DEFAUT, genererDatasetAtlas } from './atlas-modele-dataset.mjs';
import {
  genererValidationHorsGabarits,
  HORS_GABARITS_CHEMIN,
  HORS_GABARITS_VERSION,
} from './atlas-modele-hors-gabarits.mjs';
import {
  genererValidationHorsGabaritsV5,
  HORS_GABARITS_V5_CHEMIN,
  HORS_GABARITS_V5_VERSION,
} from './atlas-modele-hors-gabarits-v5.mjs';

export const MODELE_NOM = 'atlas-policy';
export const MODELE_VERSION = 'atlas-policy-1.2.0';
export const MODELE_CHEMIN = 'public/data/atlas-policy/policy-model.json';
export const RAPPORT_CHEMIN = 'public/data/atlas-policy/training-report.json';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DIM_DEFAUT = 768;
const EPOCHS_DEFAUT = 24;
const LR_DEFAUT = 0.8;
const SEUIL_DEFAUT = 0.45;

function prng(graine) {
  let a = (Number(graine) >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const norm = (texte) => String(texte ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Extrait le gabarit et les valeurs cibles d’un exemple attendu. */
export function ciblesDeLEntree(attendu) {
  const params = attendu?.parametres && typeof attendu.parametres === 'object' ? attendu.parametres : {};
  const cles = Object.keys(params).sort();
  const gabarit = cles.length ? cles.join('+') : '-';
  const valeurs = [];
  for (const cle of cles) {
    if (cle === 'layer' || cle === 'layerId' || cle === 'cas') continue;
    valeurs.push(String(params[cle]));
  }
  return {
    gabarit,
    cible: valeurs[0] ?? '-',
    cible2: valeurs[1] ?? '-',
  };
}

function indiceMap(labels) {
  return new Map(labels.map((label, index) => [label, index]));
}

function initialiserTete(labels, dim) {
  const classes = labels.length;
  const poids = Array.from({ length: classes }, () => new Float64Array(dim));
  const biais = new Float64Array(classes);
  return { labels, index: indiceMap(labels), poids, biais, classes };
}

function initialiserTetesParOutil(labelsParOutil, dim) {
  const parOutil = {};
  for (const [outil, labels] of Object.entries(labelsParOutil)) {
    if (!labels.length) continue;
    parOutil[outil] = initialiserTete(labels, dim);
  }
  return { parOutil };
}

function entrainerExemple(tete, features, cible, lr) {
  const cibleIndex = tete.index.get(cible);
  if (cibleIndex === undefined) return 0;
  const scores = new Float64Array(tete.classes);
  let max = -Infinity;
  for (let c = 0; c < tete.classes; c += 1) {
    const ligne = tete.poids[c];
    let s = tete.biais[c];
    for (const f of features) s += f.valeur * ligne[f.index];
    scores[c] = s;
    if (s > max) max = s;
  }
  let somme = 0;
  for (let c = 0; c < tete.classes; c += 1) {
    const v = Math.exp(Math.max(-50, Math.min(50, scores[c] - max)));
    scores[c] = v;
    somme += v;
  }
  let perte = 0;
  for (let c = 0; c < tete.classes; c += 1) {
    const prob = somme > 0 ? scores[c] / somme : 0;
    if (c === cibleIndex) perte = -Math.log(Math.max(1e-12, prob));
    const grad = (prob - (c === cibleIndex ? 1 : 0)) * lr;
    if (grad === 0) continue;
    tete.biais[c] -= grad;
    const ligne = tete.poids[c];
    for (const f of features) ligne[f.index] -= grad * f.valeur;
  }
  return perte;
}

function serialiserTete(tete) {
  if (tete?.parOutil) {
    return {
      parOutil: Object.fromEntries(Object.entries(tete.parOutil).map(([outil, enfant]) => [outil, serialiserTete(enfant)])),
    };
  }
  return {
    labels: tete.labels,
    biais: [...tete.biais].map((v) => Number(v.toFixed(4))),
    poids: tete.poids.map((ligne) => [...ligne].map((v) => Number(v.toFixed(4)))),
  };
}

function copierTetePourInference(tete) {
  if (tete?.parOutil) {
    return { parOutil: Object.fromEntries(Object.entries(tete.parOutil).map(([outil, enfant]) => [outil, copierTetePourInference(enfant)])) };
  }
  return { labels: tete.labels, biais: tete.biais, poids: tete.poids };
}

function copierModelePourInference(tetes, dim) {
  const out = { version: MODELE_VERSION, nom: MODELE_NOM, dimension: dim, tetes: {} };
  for (const [nom, tete] of Object.entries(tetes)) out.tetes[nom] = copierTetePourInference(tete);
  return out;
}

const egalJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const trierParams = (params) => Object.fromEntries(Object.entries(params || {}).sort(([a], [b]) => a.localeCompare(b)));

export function evaluerModele(modele, lignes, seuil = SEUIL_DEFAUT) {
  let n = 0;
  let outilOk = 0;
  let coucheTotal = 0;
  let coucheOk = 0;
  let gabaritOk = 0;
  let paramsOk = 0;
  let combineOk = 0;
  let replis = 0;
  const parFamille = {};
  const parOutil = {};
  const erreurs = [];
  for (let i = 0; i < lignes.length; i += 1) {
    const row = lignes[i];
    const attendu = row.attendu || {};
    const resultat = aiPolitiqueDemander(modele, row.demande, { seuilConfiance: seuil });
    const prop = resultat.proposition || {};
    const predOutil = prop.outil;
    const predCouche = prop.couche;
    const predParams = trierParams(prop.parametres || {});
    const attenduParams = trierParams(attendu.parametres || {});
    const cibles = ciblesDeLEntree(attendu);
    const bonOutil = predOutil === attendu.outil;
    const besoinCouche = attendu.couche !== null && attendu.couche !== undefined;
    const bonCouche = !besoinCouche || predCouche === attendu.couche;
    const bonGabarit = (prop.alternatives?.parametres?.[0]?.label || null) === cibles.gabarit
      || (resultat.disponible && (prop.confiance?.parametres ?? null) !== null && JSON.stringify(prop.alternatives?.parametres?.[0]?.label) === JSON.stringify(cibles.gabarit));
    // Le gabarit exact se lit dans les clés reconstruites : on le compare aux clés attendues.
    const clesPred = prop.parametres ? Object.keys(prop.parametres).sort().join('+') || '-' : '-';
    const bonGabaritExact = clesPred === cibles.gabarit;
    const bonParams = egalJson(predParams, attenduParams);
    n += 1;
    if (bonOutil) outilOk += 1;
    if (besoinCouche) {
      coucheTotal += 1;
      if (bonCouche) coucheOk += 1;
    }
    if (bonGabaritExact) gabaritOk += 1;
    if (bonParams) paramsOk += 1;
    const combine = bonOutil && bonCouche && bonParams;
    if (combine) combineOk += 1;
    if (resultat.repli) replis += 1;
    const famille = row.famille || 'autre';
    if (!parFamille[famille]) parFamille[famille] = { n: 0, outil: 0, params: 0, combine: 0 };
    parFamille[famille].n += 1;
    if (bonOutil) parFamille[famille].outil += 1;
    if (bonParams) parFamille[famille].params += 1;
    if (combine) parFamille[famille].combine += 1;
    const outilCle = attendu.outil || 'autre';
    if (!parOutil[outilCle]) parOutil[outilCle] = { n: 0, outil: 0, couche: 0, params: 0, combine: 0 };
    parOutil[outilCle].n += 1;
    if (bonOutil) parOutil[outilCle].outil += 1;
    if (bonCouche) parOutil[outilCle].couche += 1;
    if (bonParams) parOutil[outilCle].params += 1;
    if (combine) parOutil[outilCle].combine += 1;
    if (!combine && erreurs.length < 12) {
      erreurs.push({
        demande: row.demande.slice(0, 140),
        attendu: { outil: attendu.outil, couche: attendu.couche ?? null, parametres: attenduParams },
        predit: { outil: predOutil, couche: predCouche, parametres: predParams, repli: resultat.repli },
      });
    }
  }
  const pct = (a, b) => (b ? Number(((a / b) * 100).toFixed(2)) : 0);
  return {
    exemples: n,
    outil: { justes: outilOk, exactitude: pct(outilOk, n) },
    couche: { justes: coucheOk, demandes: coucheTotal, exactitude: pct(coucheOk, coucheTotal) },
    gabarit: { justes: gabaritOk, exactitude: pct(gabaritOk, n) },
    parametres: { justes: paramsOk, exactitude: pct(paramsOk, n) },
    combine: { justes: combineOk, exactitude: pct(combineOk, n) },
    replis,
    parFamille: Object.fromEntries(Object.entries(parFamille).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, {
      n: v.n, outil: pct(v.outil, v.n), parametres: pct(v.params, v.n), combine: pct(v.combine, v.n),
    }])),
    parOutil: Object.fromEntries(Object.entries(parOutil).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, {
      n: v.n, outil: pct(v.outil, v.n), couche: v.n ? pct(v.couche, v.n) : 0, parametres: pct(v.params, v.n), combine: pct(v.combine, v.n),
    }])),
    erreurs,
  };
}

function evaluer(tetes, dim, lignes, cacheFeatures, seuil = SEUIL_DEFAUT) {
  return evaluerModele(copierModelePourInference(tetes, dim), lignes, seuil);
}

function teteZero(tete) {
  if (tete?.parOutil) {
    return { parOutil: Object.fromEntries(Object.entries(tete.parOutil).map(([outil, enfant]) => [outil, teteZero(enfant)])) };
  }
  return {
    labels: tete.labels,
    biais: tete.labels.map(() => 0),
    poids: tete.labels.map(() => Array(tete.poids[0]?.length || 0).fill(0)),
  };
}

function baselineMajoritaire(lignes) {
  const compter = (selecteur) => {
    const out = {};
    for (const row of lignes) {
      const cle = selecteur(row);
      if (cle === null || cle === undefined) continue;
      out[cle] = (out[cle] || 0) + 1;
    }
    const [label, count] = Object.entries(out).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || [null, 0];
    return { label, count, exactitude: lignes.length ? Number(((count / lignes.length) * 100).toFixed(2)) : 0 };
  };
  return {
    outil: compter((row) => row.attendu?.outil),
    couche: compter((row) => row.attendu?.couche ?? null),
    gabarit: compter((row) => ciblesDeLEntree(row.attendu).gabarit),
  };
}

function construireLabels(lignes) {
  const outil = new Set();
  const couche = new Set();
  const gabarit = new Set();
  const gabaritsParOutil = new Map();
  const ciblesParOutil = new Map();
  const cibles2ParOutil = new Map();
  const estCopie = (valeur) => /^ATL-\d{5}$/.test(String(valeur));
  for (const row of lignes) {
    const attendu = row.attendu || {};
    if (attendu.outil) outil.add(attendu.outil);
    if (attendu.couche) couche.add(attendu.couche);
    const cibles = ciblesDeLEntree(attendu);
    gabarit.add(cibles.gabarit);
    if (!attendu.outil) continue;
    if (!gabaritsParOutil.has(attendu.outil)) gabaritsParOutil.set(attendu.outil, new Set());
    gabaritsParOutil.get(attendu.outil).add(cibles.gabarit);
    if (cibles.cible !== '-' && !estCopie(cibles.cible)) {
      if (!ciblesParOutil.has(attendu.outil)) ciblesParOutil.set(attendu.outil, new Set());
      ciblesParOutil.get(attendu.outil).add(cibles.cible);
    }
    if (cibles.cible2 !== '-' && !estCopie(cibles.cible2)) {
      if (!cibles2ParOutil.has(attendu.outil)) cibles2ParOutil.set(attendu.outil, new Set());
      cibles2ParOutil.get(attendu.outil).add(cibles.cible2);
    }
  }
  const tri = (set) => [...set].sort((a, b) => a.localeCompare(b, 'fr'));
  const mapTries = (map) => Object.fromEntries([...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([outil, set]) => [outil, tri(set)]));
  return { outil: tri(outil), couche: tri(couche), parametres: tri(gabarit), parametresOutil: mapTries(gabaritsParOutil), cible: mapTries(ciblesParOutil), cible2: mapTries(cibles2ParOutil) };
}

function ciblesEntrainement(lignes) {
  return lignes.map((row) => {
    const attendu = row.attendu || {};
    const cibles = ciblesDeLEntree(attendu);
    const besoinCible = cibles.gabarit !== '-' && Object.keys(attendu.parametres || {}).some((cle) => !['layer', 'layerId', 'cas'].includes(cle));
    const valeurs = Object.keys(attendu.parametres || {}).sort()
      .filter((cle) => !['layer', 'layerId', 'cas'].includes(cle))
      .map((cle) => String(attendu.parametres[cle]));
    return {
      outil: attendu.outil,
      couche: attendu.couche || null,
      gabarit: cibles.gabarit,
      cible: besoinCible && valeurs[0] && !/^ATL-\d{5}$/.test(valeurs[0]) ? valeurs[0] : null,
      cible2: valeurs[1] && !/^ATL-\d{5}$/.test(valeurs[1]) ? valeurs[1] : null,
    };
  });
}

export async function entrainerModeleAtlas({
  root = ROOT,
  seed = DATASET_SEED_DEFAUT,
  epochs = EPOCHS_DEFAUT,
  lr = LR_DEFAUT,
  dimension = DIM_DEFAUT,
  seuil = SEUIL_DEFAUT,
  ecrire = true,
  dossierDataset = path.join(root, '.gev/training/atlas-policy'),
  sortie = path.join(root, MODELE_CHEMIN),
  rapport = path.join(root, RAPPORT_CHEMIN),
} = {}) {
  const debut = Date.now();
  const dataset = await genererDatasetAtlas({ root, seed, ecrire, dossier: dossierDataset });
  const { train, validation, manifest } = dataset;
  const labels = construireLabels(train);
  const tetes = {};
  for (const [nom, noms] of Object.entries(labels)) {
    if (nom === 'cible' || nom === 'cible2' || nom === 'parametresOutil') {
      const tete = initialiserTetesParOutil(noms, dimension);
      if (Object.keys(tete.parOutil).length) tetes[nom] = tete;
      continue;
    }
    tetes[nom] = initialiserTete(noms, dimension);
  }
  const ciblesTrain = ciblesEntrainement(train);
  const ciblesValidation = ciblesEntrainement(validation);
  const featuresTrain = train.map((row) => aiFeaturesPolitique(row.demande, dimension));
  const featuresValidation = validation.map((row) => aiFeaturesPolitique(row.demande, dimension));
  const featuresCibleTrain = featuresTrain.map((features, index) => {
    const cible = ciblesTrain[index];
    return aiFeaturesPolitiqueContexte(features, cible.outil, cible.gabarit, dimension);
  });

  const horsGabarits = await genererValidationHorsGabarits({ root, seed });
  const horsLignes = horsGabarits.rows;
  const horsGabaritsV5 = await genererValidationHorsGabaritsV5({ root });
  const horsV5Lignes = horsGabaritsV5.rows;
  const modeleZero = { version: MODELE_VERSION, nom: MODELE_NOM, dimension, tetes: Object.fromEntries(Object.entries(tetes).map(([nom, tete]) => [nom, teteZero(tete)])) };
  const avant = evaluerModele(modeleZero, validation, seuil);
  const avantHors = evaluerModele(modeleZero, horsLignes, seuil);
  const avantHorsV5 = evaluerModele(modeleZero, horsV5Lignes, seuil);
  const baseline = baselineMajoritaire(validation);
  const random = prng(seed);
  const ordre = train.map((_, index) => index);
  const historique = [];
  const cur = { lr };
  /* Pondération générique des classes d’outil : les petites familles
   * (liste, référentiels, trajet…) pèsent davantage que les grosses familles
   * de simulation, sans table ni règle par outil. */
  const comptesOutilsTrain = new Map();
  for (const cible of ciblesTrain) comptesOutilsTrain.set(cible.outil, (comptesOutilsTrain.get(cible.outil) || 0) + 1);
  const moyenneOutils = train.length / Math.max(1, comptesOutilsTrain.size);
  const poidsOutilsTrain = ciblesTrain.map((cible) => {
    const compte = comptesOutilsTrain.get(cible.outil) || 1;
    const poids = Math.pow(moyenneOutils / compte, 0.3);
    return Math.max(0.5, Math.min(3.2, poids));
  });
  for (let epoch = 1; epoch <= epochs; epoch += 1) {
    for (let i = ordre.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [ordre[i], ordre[j]] = [ordre[j], ordre[i]];
    }
    let perte = 0;
    let comptes = 0;
    for (const index of ordre) {
      const features = featuresTrain[index];
      const cible = ciblesTrain[index];
      perte += entrainerExemple(tetes.outil, features, cible.outil, cur.lr * poidsOutilsTrain[index]);
      perte += entrainerExemple(tetes.parametres, features, cible.gabarit, cur.lr);
      const teteGabarit = tetes.parametresOutil?.parOutil?.[cible.outil];
      if (teteGabarit) perte += entrainerExemple(teteGabarit, features, cible.gabarit, cur.lr);
      if (cible.couche) perte += entrainerExemple(tetes.couche, features, cible.couche, cur.lr);
      const featuresCible = featuresCibleTrain[index];
      const teteCible = tetes.cible?.parOutil?.[cible.outil];
      const teteCible2 = tetes.cible2?.parOutil?.[cible.outil];
      if (cible.cible && teteCible) perte += entrainerExemple(teteCible, featuresCible, cible.cible, cur.lr);
      if (cible.cible2 && teteCible2) perte += entrainerExemple(teteCible2, featuresCible, cible.cible2, cur.lr);
      comptes += 1;
    }
    cur.lr *= 0.96;
    const evalEpoch = evaluer(tetes, dimension, validation, featuresValidation, seuil);
    const ligne = {
      epoque: epoch,
      perteMoyenne: Number((perte / Math.max(1, comptes)).toFixed(4)),
      lr: Number(cur.lr.toFixed(4)),
      validation: {
        outil: evalEpoch.outil.exactitude,
        couche: evalEpoch.couche.exactitude,
        parametres: evalEpoch.parametres.exactitude,
        combine: evalEpoch.combine.exactitude,
      },
    };
    historique.push(ligne);
    console.log(`époque ${epoch}/${epochs} · perte ${ligne.perteMoyenne} · outil ${ligne.validation.outil}% · couche ${ligne.validation.couche}% · params ${ligne.validation.parametres}% · combiné ${ligne.validation.combine}%`);
  }
  const tetesSerialisees = Object.fromEntries(Object.entries(tetes).map(([nom, tete]) => [nom, serialiserTete(tete)]));
  const modeleJson = { nom: MODELE_NOM, version: MODELE_VERSION, dimension, tetes: tetesSerialisees };
  const modeleEvalue = JSON.parse(JSON.stringify(modeleJson));
  const apres = evaluerModele(modeleEvalue, validation, seuil);
  const apresHors = evaluerModele(modeleEvalue, horsLignes, seuil);
  const apresHorsV5 = evaluerModele(modeleEvalue, horsV5Lignes, seuil);
  const pctGain = (avantVal, apresVal) => Number((apresVal - avantVal).toFixed(2));
  const construireMetriquesHors = (lignes, manifeste, avantX, apresX) => ({
    fichier: manifeste.fichier,
    version: manifeste.version,
    seed: manifeste.seed,
    exemples: lignes.length,
    familles: manifeste.familles,
    sha256: manifeste.sha256,
    avant: {
      outil: avantX.outil.exactitude,
      couche: avantX.couche.exactitude,
      gabarit: avantX.gabarit.exactitude,
      parametres: avantX.parametres.exactitude,
      combine: avantX.combine.exactitude,
    },
    apres: {
      outil: apresX.outil.exactitude,
      couche: apresX.couche.exactitude,
      gabarit: apresX.gabarit.exactitude,
      parametres: apresX.parametres.exactitude,
      combine: apresX.combine.exactitude,
    },
    gain: {
      outil: pctGain(avantX.outil.exactitude, apresX.outil.exactitude),
      couche: pctGain(avantX.couche.exactitude, apresX.couche.exactitude),
      gabarit: pctGain(avantX.gabarit.exactitude, apresX.gabarit.exactitude),
      parametres: pctGain(avantX.parametres.exactitude, apresX.parametres.exactitude),
      combine: pctGain(avantX.combine.exactitude, apresX.combine.exactitude),
    },
    validation: { exemples: lignes.length, replis: apresX.replis, parFamille: apresX.parFamille, parOutil: apresX.parOutil, erreurs: apresX.erreurs },
  });
  const horsGabaritsMetriques = construireMetriquesHors(horsLignes, {
    ...horsGabarits.manifest,
    fichier: HORS_GABARITS_CHEMIN,
    version: HORS_GABARITS_VERSION,
  }, avantHors, apresHors);
  const horsGabaritsV5Metriques = construireMetriquesHors(horsV5Lignes, {
    ...horsGabaritsV5.manifest,
    fichier: HORS_GABARITS_V5_CHEMIN,
    version: HORS_GABARITS_V5_VERSION,
  }, avantHorsV5, apresHorsV5);
  const model = {
    nom: MODELE_NOM,
    version: MODELE_VERSION,
    entraineLe: new Date().toISOString(),
    architecture: 'six têtes linéaires softmax sur traits creux hachés (unigrammes + bigrammes + 4-grammes + préfixes/suffixes + citations + forme), tête gabarit par outil, SGD, copie lexicale et ordre positionnel pour les cibles',
    dimension,
    hyperparametres: { seed, epochs, lrInitial: lr, seuilConfiance: seuil, l2: 0 },
    source: {
      dataset: 'scripts/atlas-modele-dataset.mjs (catalogues réels du dépôt, graine reproductible)',
      seed,
      train: manifest.train,
      validation: manifest.validation,
      sha256: manifest.sha256,
      corpusSupplementaires: manifest.sources.corpusSupplementaires,
      horsGabarits: {
        fichier: HORS_GABARITS_CHEMIN,
        version: HORS_GABARITS_VERSION,
        exemples: horsLignes.length,
        sha256: horsGabarits.manifest.sha256,
      },
      horsGabaritsV5: {
        fichier: HORS_GABARITS_V5_CHEMIN,
        version: HORS_GABARITS_V5_VERSION,
        exemples: horsV5Lignes.length,
        sha256: horsGabaritsV5.manifest.sha256,
      },
    },
    tetes: tetesSerialisees,
    metriques: {
      avant: {
        outil: avant.outil.exactitude,
        couche: avant.couche.exactitude,
        gabarit: avant.gabarit.exactitude,
        parametres: avant.parametres.exactitude,
        combine: avant.combine.exactitude,
      },
      baselineMajoritaire: baseline,
      apres: {
        outil: apres.outil.exactitude,
        couche: apres.couche.exactitude,
        gabarit: apres.gabarit.exactitude,
        parametres: apres.parametres.exactitude,
        combine: apres.combine.exactitude,
      },
      gain: {
        outil: Number((apres.outil.exactitude - avant.outil.exactitude).toFixed(2)),
        couche: Number((apres.couche.exactitude - avant.couche.exactitude).toFixed(2)),
        parametres: Number((apres.parametres.exactitude - avant.parametres.exactitude).toFixed(2)),
        combine: Number((apres.combine.exactitude - avant.combine.exactitude).toFixed(2)),
      },
      validation: {
        exemples: validation.length,
        sha256: manifest.sha256.validation,
        replis: apres.replis,
        parFamille: apres.parFamille,
        parOutil: apres.parOutil,
        erreurs: apres.erreurs,
      },
      horsGabarits: horsGabaritsMetriques,
      horsGabaritsV5: horsGabaritsV5Metriques,
      courbe: historique,
    },
    limites: [
      'Modèle compact de politique d’appel d’outils, pas un grand modèle de langage : il choisit outil, couche et gabarit de paramètres à partir de la demande.', 'Six têtes (dont le gabarit par outil) et traits de caractère hachés ; poids JSON sous 20 Mo, inférence CPU en quelques millisecondes.',
      'Les identifiants de cas (ATL-xxxxx) sont recopiés depuis la demande (mécanisme de copie) ; les autres cibles viennent du vocabulaire appris sur le train.',
      'Entraîné sur CPU sans PyTorch ni numpy (absents de la machine) ; poids JSON reproductibles par script.',
      'La validation i.i.d. mesure des formulations issues des mêmes générateurs que le train ; la validation hors gabarits (formulations libres, jamais dans le train) est la référence de généralisation.',
    ],
  };
  if (ecrire) {
    mkdirSync(path.dirname(sortie), { recursive: true });
    writeFileSync(sortie, `${JSON.stringify(model)}\n`);
    const rapportJson = {
      version: MODELE_VERSION,
      genereLe: model.entraineLe,
      dureeMs: Date.now() - debut,
      modele: path.relative(root, sortie).split(path.sep).join('/'),
      tailleOctets: Buffer.byteLength(JSON.stringify(model)),
      dataset: {
        total: manifest.total,
        train: manifest.train,
        validation: manifest.validation,
        seed: manifest.seed,
        sha256: manifest.sha256,
        outils: manifest.outils,
        familles: manifest.familles,
        compteurs: manifest.compteurs,
        corpusSupplementaires: manifest.sources.corpusSupplementaires,
        horsGabarits: {
          fichier: HORS_GABARITS_CHEMIN,
          version: HORS_GABARITS_VERSION,
          seed: horsGabarits.manifest.seed,
          exemples: horsLignes.length,
          familles: horsGabarits.manifest.familles,
          sha256: horsGabarits.manifest.sha256,
        },
        horsGabaritsV5: {
          fichier: HORS_GABARITS_V5_CHEMIN,
          version: HORS_GABARITS_V5_VERSION,
          seed: horsGabaritsV5.manifest.seed,
          exemples: horsV5Lignes.length,
          familles: horsGabaritsV5.manifest.familles,
          sha256: horsGabaritsV5.manifest.sha256,
        },
      },
      hyperparametres: model.hyperparametres,
      classes: Object.fromEntries(Object.entries(tetes).map(([nom, tete]) => [nom, tete.classes ?? Object.fromEntries(Object.entries(tete.parOutil || {}).map(([outil, enfant]) => [outil, enfant.classes]))])),
      metriques: model.metriques,
    };
    mkdirSync(path.dirname(rapport), { recursive: true });
    writeFileSync(rapport, `${JSON.stringify(rapportJson, null, 2)}\n`);
  }
  return {
    model,
    rapport: { avant, apres, baseline, historique, horsGabarits: { avant: avantHors, apres: apresHors }, horsGabaritsV5: { avant: avantHorsV5, apres: apresHorsV5 } },
    manifest,
    sortie,
    rapportChemin: rapport,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({
    options: {
      seed: { type: 'string', default: String(DATASET_SEED_DEFAUT) },
      epochs: { type: 'string', default: String(EPOCHS_DEFAUT) },
      lr: { type: 'string', default: String(LR_DEFAUT) },
      dim: { type: 'string', default: String(DIM_DEFAUT) },
      seuil: { type: 'string', default: String(SEUIL_DEFAUT) },
    },
  });
  const resultat = await entrainerModeleAtlas({
    seed: Number(values.seed) || DATASET_SEED_DEFAUT,
    epochs: Math.max(1, Math.min(40, Number(values.epochs) || EPOCHS_DEFAUT)),
    lr: Math.max(0.001, Math.min(5, Number(values.lr) || LR_DEFAUT)),
    dimension: Math.max(32, Math.min(1024, Number(values.dim) || DIM_DEFAUT)),
    seuil: Math.max(0, Math.min(1, Number(values.seuil) || SEUIL_DEFAUT)),
  });
  console.log(JSON.stringify({
    modele: path.relative(ROOT, resultat.sortie),
    rapport: path.relative(ROOT, resultat.rapportChemin),
    avant: resultat.rapport.avant,
    apres: resultat.rapport.apres,
    baseline: resultat.rapport.baseline,
    horsGabarits: resultat.rapport.horsGabarits,
    horsGabaritsV5: resultat.rapport.horsGabaritsV5,
  }, null, 2));
}
