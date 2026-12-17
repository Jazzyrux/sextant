#!/usr/bin/env node
/**
 * Vérification du catalogue de 10 000 cas d'usage B2B ATLAS (pièce 1).
 *
 *   node scripts/verify-atlas-cases.mjs
 *
 * Contrôles : exactement 10 000 cas, ids uniques, clés d'unicité
 * secteur + décision + territoire + méthode uniques, champs obligatoires,
 * 3 sources connues minimum, bloc simulation complet et cohérent, 42 types de
 * simulation couverts, 20 familles / 80 secteurs, territoires métropolitains
 * (départements, communes, EPCI), DOM et étrangers, index cohérent avec les
 * shards. Sortie chiffrée, code 1 au premier échec.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  CASE_CATALOGUE_LIMIT,
  caseKey,
  normalizeText,
} from '../src/layers/atlas/caseCatalogue.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CASE_CATALOGUE_DIR_REL = 'public/atlas/catalogue-cas';
const REQUIRED_TEXT_FIELDS = [
  'id',
  'famille',
  'secteur',
  'client',
  'decision',
  'sortie',
  'pourquoi_pas_maps',
  'livrable',
  'prix_indicatif',
  'territoire',
  'territoire_code',
  'methode',
];

/** Lit index.json et tous ses shards depuis le disque. */
export async function loadCatalogueFiles(root = ROOT) {
  const dir = path.join(root, CASE_CATALOGUE_DIR_REL);
  const index = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8'));
  const shards = [];
  const cases = [];
  for (const shard of index.shards || []) {
    const rows = JSON.parse(await readFile(path.join(dir, shard.file), 'utf8'));
    shards.push({ file: shard.file, count: rows.length, declared: shard.count });
    if (Array.isArray(rows)) cases.push(...rows);
  }
  return { index, cases, shards };
}

function addError(errors, message) {
  if (errors.length < 120) errors.push(message);
}

/** Vérifie en mémoire des cas et leur index ; renvoie un rapport chiffré. */
export function verifyCatalogue(cases, index) {
  const errors = [];
  const list = Array.isArray(cases) ? cases : [];
  if (list.length !== CASE_CATALOGUE_LIMIT) {
    addError(errors, `Nombre de cas : ${list.length} au lieu de ${CASE_CATALOGUE_LIMIT}`);
  }
  if (!index || typeof index !== 'object') {
    return { ok: false, errors: ['Index absent ou invalide'], cases: list.length };
  }
  if (Number(index.total) !== list.length) {
    addError(errors, `index.total=${index.total} diffère de ${list.length} cas lus`);
  }
  const declaredShards = Array.isArray(index.shards) ? index.shards : [];
  const declaredShardTotal = declaredShards.reduce((sum, s) => sum + Number(s.count || 0), 0);
  if (!declaredShards.length || declaredShardTotal !== list.length) {
    addError(errors, `Somme des shards déclarés ${declaredShardTotal} diffère de ${list.length}`);
  }

  const typeMeta = new Map((index.simulationTypes || []).map((t) => [t.id, t]));
  const typeRendus = new Map((index.simulationTypes || []).map((t) => [t.id, new Set(t.rendus || [])]));
  const sourceMeta = new Map((index.sources || []).map((s) => [s.nom, s]));
  const allRendus = new Set();
  for (const t of index.simulationTypes || []) for (const r of t.rendus || []) allRendus.add(r);

  const ids = new Set();
  const keys = new Set();
  const duplicateKeys = [];
  const duplicateIds = [];
  const families = new Map();
  const sectors = new Map();
  const types = new Map();
  const sourcesUsed = new Map();
  const territories = new Map();
  const scopes = { metropole: 0, dom: 0, etranger: 0, inconnu: 0 };
  const levels = new Map();
  const countries = new Map();
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  let renderedTypes = 0;
  let sourcesMin = Infinity;
  let sourcesMax = 0;

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    const ref = item?.id || `#${i + 1}`;
    if (!item || typeof item !== 'object') {
      addError(errors, `${ref} : cas non objet`);
      continue;
    }
    for (const field of REQUIRED_TEXT_FIELDS) {
      if (typeof item[field] !== 'string' || !item[field].trim()) {
        addError(errors, `${ref} : champ obligatoire manquant ou vide : ${field}`);
      }
    }
    if (typeof item.id === 'string') {
      if (!/^ATL-\d{5}$/.test(item.id)) addError(errors, `${ref} : id hors format ATL-00001`);
      if (ids.has(item.id)) {
        duplicateIds.push(item.id);
        addError(errors, `${ref} : id en double`);
      }
      ids.add(item.id);
    }
    if (typeof item.decision === 'string' && !item.decision.includes('?')) {
      addError(errors, `${ref} : décision sans question (« ? »)`);
    }
    if (typeof item.pourquoi_pas_maps === 'string') {
      if (!/google maps/i.test(item.pourquoi_pas_maps)) {
        addError(errors, `${ref} : pourquoi_pas_maps ne mentionne pas Google Maps`);
      }
      if (item.pourquoi_pas_maps.length < 70) {
        addError(errors, `${ref} : pourquoi_pas_maps trop court (${item.pourquoi_pas_maps.length})`);
      }
    }
    if (typeof item.prix_indicatif === 'string') {
      const match = /^([\d\s\u202f]+) € HT$/.exec(item.prix_indicatif);
      const value = match ? Number(match[1].replace(/[\s\u202f]/g, '')) : NaN;
      if (!Number.isFinite(value) || value <= 0 || !Number.isInteger(value / 50)) {
        addError(errors, `${ref} : prix_indicatif invalide : ${item.prix_indicatif}`);
      } else {
        if (value < minPrice) minPrice = value;
        if (value > maxPrice) maxPrice = value;
      }
    }
    const key = caseKey(item);
    if (keys.has(key)) {
      duplicateKeys.push(key);
      addError(errors, `${ref} : clé d'unicité en double (${key})`);
    }
    keys.add(key);

    const type = item.simulation?.type;
    const params = item.simulation?.parametres;
    if (!type || !typeMeta.has(type)) {
      addError(errors, `${ref} : type de simulation inconnu : ${type}`);
    } else {
      types.set(type, (types.get(type) || 0) + 1);
    }
    if (typeof item.methode === 'string' && typeMeta.has(type)) {
      const expected = typeMeta.get(type)?.label;
      if (expected && item.methode !== expected) {
        addError(errors, `${ref} : méthode « ${item.methode} » différente du type « ${expected} »`);
      }
    }
    if (!params || typeof params !== 'object') {
      addError(errors, `${ref} : simulation.parametres absent`);
    } else {
      if (!params.zone || typeof params.zone !== 'string') addError(errors, `${ref} : parametres.zone vide`);
      if (params.zone !== item.territoire) addError(errors, `${ref} : zone différente du territoire`);
      if (!params.critere_score || typeof params.critere_score !== 'string' || params.critere_score.length < 12) {
        addError(errors, `${ref} : critere_score vide ou trop court`);
      }
      if (!params.seuils || typeof params.seuils !== 'object' || Array.isArray(params.seuils) || !Object.keys(params.seuils).length) {
        addError(errors, `${ref} : seuils absents`);
      } else {
        for (const [name, value] of Object.entries(params.seuils)) {
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            addError(errors, `${ref} : seuil ${name} non numérique`);
          }
        }
      }
      if (!params.filtres || typeof params.filtres !== 'object') {
        addError(errors, `${ref} : filtres absents`);
      } else {
        for (const field of ['activite', 'taille', 'maille', 'periode']) {
          if (typeof params.filtres[field] !== 'string' || !params.filtres[field].trim()) {
            addError(errors, `${ref} : filtre ${field} manquant`);
          }
        }
      }
      if (!params.rendu || !allRendus.has(params.rendu)) {
        addError(errors, `${ref} : rendu inconnu : ${params.rendu}`);
      } else if (type && typeRendus.has(type) && !typeRendus.get(type).has(params.rendu)) {
        addError(errors, `${ref} : rendu ${params.rendu} non prévu pour le type ${type}`);
      } else {
        renderedTypes += 1;
      }
    }

    const itemSources = Array.isArray(item.sources) ? item.sources : [];
    if (itemSources.length < 3) addError(errors, `${ref} : ${itemSources.length} source(s), minimum 3`);
    if (new Set(itemSources).size !== itemSources.length) addError(errors, `${ref} : sources en double`);
    if (itemSources.length < sourcesMin) sourcesMin = itemSources.length;
    if (itemSources.length > sourcesMax) sourcesMax = itemSources.length;
    for (const name of itemSources) {
      const meta = sourceMeta.get(name);
      if (!meta) addError(errors, `${ref} : source inconnue de l'index : ${name}`);
      sourcesUsed.set(name, (sourcesUsed.get(name) || 0) + 1);
    }

    const territoryInfo = territoryInfoFor(item, sourceMeta, itemSources);
    if (territoryInfo.errors.length) for (const e of territoryInfo.errors) addError(errors, `${ref} : ${e}`);
    scopes[territoryInfo.scope] += 1;
    if (territoryInfo.scope !== 'inconnu') {
      territories.set(item.territoire, (territories.get(item.territoire) || 0) + 1);
      levels.set(territoryInfo.niveau, (levels.get(territoryInfo.niveau) || 0) + 1);
      if (territoryInfo.pays) countries.set(territoryInfo.pays, (countries.get(territoryInfo.pays) || 0) + 1);
    }

    families.set(item.famille, (families.get(item.famille) || 0) + 1);
    sectors.set(item.secteur, (sectors.get(item.secteur) || 0) + 1);
  }

  const expectedIds = new Set(Array.from({ length: list.length }, (_, i) => `ATL-${String(i + 1).padStart(5, '0')}`));
  for (const id of expectedIds) if (!ids.has(id)) addError(errors, `id séquentiel manquant : ${id}`);

  const declaredFamilies = Array.isArray(index.families) ? index.families : [];
  const declaredSectors = Array.isArray(index.sectors) ? index.sectors : [];
  if (declaredFamilies.length !== 20) addError(errors, `Familles déclarées : ${declaredFamilies.length} au lieu de 20`);
  if (declaredSectors.length !== 80) addError(errors, `Secteurs déclarés : ${declaredSectors.length} au lieu de 80`);
  for (const row of declaredFamilies) {
    if ((families.get(row.label) || 0) !== Number(row.count)) {
      addError(errors, `Compteur famille incohérent pour ${row.label}`);
    }
  }
  for (const row of declaredSectors) {
    if ((sectors.get(row.label) || 0) !== Number(row.count)) {
      addError(errors, `Compteur secteur incohérent pour ${row.label}`);
    }
  }
  for (const row of index.simulationTypes || []) {
    const actual = types.get(row.id) || 0;
    if (actual !== Number(row.count)) addError(errors, `Compteur type incohérent pour ${row.id}`);
    if (actual <= 0) addError(errors, `Type de simulation non couvert : ${row.id}`);
  }
  if ((index.simulationTypes || []).length < 30 || (index.simulationTypes || []).length > 50) {
    addError(errors, `Nombre de types de simulation hors 30–50 : ${(index.simulationTypes || []).length}`);
  }
  for (const type of types.keys()) {
    if (!typeMeta.has(type)) addError(errors, `Type utilisé absent de l'index : ${type}`);
  }
  for (const row of index.sources || []) {
    const actual = sourcesUsed.get(row.nom) || 0;
    if (actual !== Number(row.count)) addError(errors, `Compteur source incohérent pour ${row.nom}`);
    if (actual <= 0) addError(errors, `Source jamais utilisée : ${row.nom}`);
  }
  if (![...types.keys()].length) addError(errors, 'Aucun type de simulation dans les cas');

  const renderedSet = new Set();
  for (const row of index.simulationTypes || []) for (const r of row.rendus || []) renderedSet.add(r);
  if (!renderedSet.size) addError(errors, 'Aucun mode de rendu déclaré');

  const territoryReport = {
    distincts: territories.size,
    declares: Number(index.territoires?.total ?? 0),
    casesParScope: scopes,
    niveaux: Object.fromEntries([...levels.entries()].sort((a, b) => b[1] - a[1])),
    pays: countries.size,
    minCasParTerritoire: territories.size ? Math.min(...territories.values()) : 0,
    maxCasParTerritoire: territories.size ? Math.max(...territories.values()) : 0,
  };
  if (territoryReport.declares !== territoryReport.distincts) {
    addError(errors, `index.territoires.total=${territoryReport.declares} diffère de ${territoryReport.distincts} territoires distincts`);
  }
  for (const scope of ['metropole', 'dom', 'etranger']) {
    if (!scopes[scope]) addError(errors, `Aucun cas pour le périmètre ${scope}`);
  }
  for (const niveau of ['departement', 'commune', 'epci']) {
    if (!levels.get(niveau)) addError(errors, `Aucun cas pour le niveau ${niveau}`);
  }
  if (countries.size < 20) addError(errors, `Pays étrangers couverts : ${countries.size} au lieu de 20 minimum`);
  if (scopes.inconnu) addError(errors, `${scopes.inconnu} cas sans périmètre territorial reconnu`);

  const report = {
    ok: errors.length === 0,
    errors,
    cases: list.length,
    uniqueIds: ids.size,
    uniqueKeys: keys.size,
    duplicateKeys: duplicateKeys.length,
    duplicateIds: duplicateIds.length,
    families: families.size,
    sectors: sectors.size,
    simulationTypes: types.size,
    simulationTypesDeclared: (index.simulationTypes || []).length,
    simulationTypesCovered: [...types.keys()].length,
    renderModes: renderedSet.size,
    renderedCases: renderedTypes,
    sourcesDeclared: (index.sources || []).length,
    sourcesUsed: sourcesUsed.size,
    sourcesMin,
    sourcesMax: sourcesMax || 0,
    prix: { min: Number.isFinite(minPrice) ? minPrice : null, max: Number.isFinite(maxPrice) ? maxPrice : null },
    territoires: territoryReport,
    repartition: {
      familles: Object.fromEntries([...families.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))),
      types: Object.fromEntries([...types.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))),
    },
  };
  return report;
}

function territoryInfoFor(item, sourceMeta, itemSources) {
  const errors = [];
  const level = item.simulation?.parametres?.niveau || '';
  let scope = 'inconnu';
  let pays = null;
  if (level === 'departement' || level === 'commune' || level === 'epci') {
    if (String(item.territoire_code || '').startsWith('FR-DOM-')) scope = 'dom';
    else if (String(item.territoire_code || '').startsWith('FR-')) scope = 'metropole';
  } else if (level === 'region') {
    scope = 'etranger';
    pays = String(item.territoire || '').split(' — ')[0].trim();
  }
  if (scope === 'inconnu') {
    errors.push(`périmètre territorial non reconnu (niveau ${level || '—'}, code ${item.territoire_code || '—'})`);
  }
  if (scope === 'dom' && !String(item.territoire_code || '').startsWith('FR-DOM-')) {
    errors.push('territoire DOM sans code FR-DOM-*');
  }
  if (scope === 'etranger') {
    if (!/^INT-[A-Z0-9-]+$/.test(String(item.territoire_code || ''))) {
      errors.push('territoire étranger sans code INT-*');
    }
    for (const name of itemSources) {
      const meta = sourceMeta.get(name);
      if (meta && meta.portee === 'France') {
        errors.push(`source française « ${name} » utilisée hors France`);
      }
    }
  }
  return { scope, niveau: level || 'inconnu', pays, errors };
}

/** Point d'entrée CLI : lit les fichiers, vérifie et imprime le rapport. */
export const BRANCHED_SOURCE_LAYERS = [
  'dpe-ademe', 'hubeau-nappes', 'bruit-paris', 'air-qualite', 'dechets-dechetteries',
  'reseaux-energie-iris', 'marches-publics-boamp', 'subventions-associations', 'securite-ssmsi',
  'prix-indices-insee', 'ecoles-education', 'gtfs-local', 'cadastre-local-pluto',
  'foncier-local-nyc', 'urbanisme-local-uk', 'sante-locale-nhs',
];

function seededOrder(count, seedText) {
  let state = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    state ^= seedText.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  const indices = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices;
}

/** Vérifie les 16 sources branchées, l'échantillon aléatoire de 100 nbval et la source non branchable. */
export async function verifyBranchedSources(root = ROOT) {
  const errors = [];
  const index = JSON.parse(await readFile(path.join(root, CASE_CATALOGUE_DIR_REL, 'index.json'), 'utf8'));
  const layersIndex = JSON.parse(await readFile(path.join(root, 'public/data/layers/index.json'), 'utf8'));
  const branchReport = JSON.parse(await readFile(path.join(root, 'public/data/atlas-sources-branch.json'), 'utf8'));
  const sources = Array.isArray(index.sources) ? index.sources : [];
  const present = sources.filter((source) => source.statut === 'présente');
  const nonBranchable = sources.filter((source) => source.statut === 'non branchable');
  const aBrancher = sources.filter((source) => source.statut === 'à brancher');
  if (sources.length !== 52) addError(errors, `Sources catalogue : ${sources.length} au lieu de 52`);
  if (present.length !== 51) addError(errors, `Sources présentes : ${present.length} au lieu de 51`);
  if (nonBranchable.length !== 1) addError(errors, `Sources non branchables : ${nonBranchable.length} au lieu de 1`);
  if (aBrancher.length) addError(errors, `${aBrancher.length} source(s) restent « à brancher »`);
  for (const source of nonBranchable) {
    if (!source.raison || !/\d/.test(source.raison)) addError(errors, `Source non branchable ${source.nom} sans raison chiffrée`);
    if (source.layerId) addError(errors, `Source non branchable ${source.nom} avec layerId`);
  }
  const reportByLayer = new Map((branchReport.sources || []).filter((entry) => entry.layerId).map((entry) => [entry.layerId, entry]));
  const samples = [];
  let sampledValues = 0;
  for (const layerId of BRANCHED_SOURCE_LAYERS) {
    const source = sources.find((entry) => entry.layerId === layerId);
    if (!source) { addError(errors, `Source branchée sans entrée catalogue : ${layerId}`); continue; }
    if (source.statut !== 'présente') addError(errors, `Source ${source.nom} statut ${source.statut} au lieu de présente`);
    const entry = (layersIndex.layers || []).find((item) => item.id === layerId);
    if (!entry) { addError(errors, `Couche absente de index.json : ${layerId}`); continue; }
    let layer;
    try {
      layer = JSON.parse(await readFile(path.join(root, 'public/data/layers', `${layerId}.json`), 'utf8'));
    } catch (error) {
      addError(errors, `Couche ${layerId} illisible : ${error.message}`);
      continue;
    }
    const points = Array.isArray(layer.points) ? layer.points : [];
    const records = Array.isArray(layer.records) ? layer.records : [];
    const rows = [...points, ...records];
    if (layer.id !== layerId) addError(errors, `Couche ${layerId} : id interne ${layer.id}`);
    if (layer.ok !== true) addError(errors, `Couche ${layerId} : ok différent de true`);
    if (!Number.isFinite(layer.readAt)) addError(errors, `Couche ${layerId} : readAt invalide`);
    if (!layer.sourceUrl || !layer.license || !layer.unit) addError(errors, `Couche ${layerId} : sourceUrl/license/unit manquant`);
    const declared = Number(layer.count);
    if (rows.length !== declared || Number(entry.count) !== declared || Number(entry.points) !== points.length || Number(entry.records) !== records.length) {
      addError(errors, `Couche ${layerId} : compteurs incohérents (${rows.length}/${declared}, index ${entry.count}/${entry.points}/${entry.records})`);
    }
    if (rows.length < 100) addError(errors, `Couche ${layerId} : seulement ${rows.length} valeurs (< 100)`);
    const invalid = rows.findIndex((row) => typeof row?.nbval !== 'number' || !Number.isFinite(row.nbval));
    if (invalid >= 0) addError(errors, `Couche ${layerId} : nbval non numérique à l'index ${invalid}`);
    const order = seededOrder(rows.length, layerId);
    const sample = order.slice(0, 100).map((rowIndex) => ({ rowIndex, nbval: rows[rowIndex]?.nbval }));
    if (sample.length !== 100) addError(errors, `Couche ${layerId} : échantillon ${sample.length} au lieu de 100`);
    const badSample = sample.find((item) => typeof item.nbval !== 'number' || !Number.isFinite(item.nbval));
    if (badSample) addError(errors, `Couche ${layerId} : nbval non numérique dans l'échantillon (index ${badSample.rowIndex})`);
    sampledValues += sample.length;
    const sampleValues = sample.map((item) => item.nbval).filter((value) => Number.isFinite(value));
    samples.push({
      layerId, rows: rows.length, sample: sample.length,
      min: sampleValues.length ? Math.min(...sampleValues) : null,
      max: sampleValues.length ? Math.max(...sampleValues) : null,
      distinct: new Set(sampleValues).size,
    });
    const reportEntry = reportByLayer.get(layerId);
    if (!reportEntry || reportEntry.status !== 'branché') addError(errors, `Rapport de branchement sans succès pour ${layerId}`);
  }
  for (const source of sources) {
    if (source.statut === 'présente' && source.layerId && !(layersIndex.layers || []).some((item) => item.id === source.layerId)) {
      addError(errors, `Source ${source.nom} : couche ${source.layerId} absente de index.json`);
    }
  }
  const failedReads = (branchReport.sources || []).filter((entry) => entry.status === 'bloqué');
  if (failedReads.length) addError(errors, `${failedReads.length} source(s) bloquée(s) lors du branchement`);
  if (Number(branchReport.branched) !== BRANCHED_SOURCE_LAYERS.length) addError(errors, `Rapport branches=${branchReport.branched} au lieu de ${BRANCHED_SOURCE_LAYERS.length}`);
  if (Number(branchReport.blocked) !== 1) addError(errors, `Rapport blocked=${branchReport.blocked} au lieu de 1`);
  return {
    ok: errors.length === 0,
    errors,
    sourceTotal: sources.length,
    presentes: present.length,
    nonBranchables: nonBranchable.length,
    aBrancher: aBrancher.length,
    newlyBranched: BRANCHED_SOURCE_LAYERS.length,
    layersPublished: samples.length,
    sampledValues,
    nonBranchableList: nonBranchable.map((source) => ({ nom: source.nom, raison: source.raison })),
    samples,
  };
}

/** Point d'entrée CLI : lit les fichiers, vérifie et imprime le rapport. */
export async function verifyAtlasCases({ root = ROOT } = {}) {
  const { index, cases, shards } = await loadCatalogueFiles(root);
  const report = verifyCatalogue(cases, index);
  const branches = await verifyBranchedSources(root);
  if (!branches.ok) {
    for (const error of branches.errors) addError(report.errors, error);
    report.ok = false;
  }
  return { ...report, shards: shards.length, shardsDeclared: index.shards?.length || 0, branches };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootFlag = process.argv.indexOf('--root');
  const root = rootFlag >= 0 && process.argv[rootFlag + 1] ? path.resolve(process.argv[rootFlag + 1]) : ROOT;
  const report = await verifyAtlasCases({ root });
  const { repartition, ...summary } = report;
  console.log(JSON.stringify(summary, null, 2));
  if (repartition) {
    console.log('Répartition par famille :');
    for (const [name, count] of Object.entries(repartition.familles)) console.log(`  ${name} : ${count}`);
    console.log('Répartition par type de simulation :');
    for (const [name, count] of Object.entries(repartition.types)) console.log(`  ${name} : ${count}`);
  }
  console.log(report.ok
    ? `OK · ${report.cases} cas · ${report.uniqueKeys} clés uniques · ${report.families} familles · ${report.sectors} secteurs · ${report.simulationTypes} types de simulation · ${report.sourcesUsed} sources · ${report.territoires.distincts} territoires`
    : `ÉCHEC · ${report.errors.length} erreur(s)`);
  if (!report.ok) {
    for (const error of report.errors) console.error(`  - ${error}`);
    process.exitCode = 1;
  }
}
