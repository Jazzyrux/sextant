#!/usr/bin/env node
/**
 * Génère le catalogue structuré de 10 000 cas d'usage B2B ATLAS (pièce 1).
 *
 *   node scripts/atlas-cases-build.mjs
 *
 * Sortie (déterministe, sans aléatoire) :
 *   public/atlas/catalogue-cas/index.json      métadonnées, facets, shards
 *   public/atlas/catalogue-cas/cases-01.json   shards de 1 000 cas
 *
 * Unicité : secteur + décision + territoire + méthode (clé partagée avec
 * src/layers/atlas/caseCatalogue.js). 80 secteurs × 5 décisions × 4 méthodes
 * = 1 600 combinaisons ; 400 reçoivent 7 territoires et 1 200 en reçoivent 6,
 * soit exactement 10 000 cas.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { caseKey } from '../src/layers/atlas/caseCatalogue.js';
import { ARCHETYPES } from './atlas-cases-archetypes.mjs';
import { FAMILIES } from './atlas-cases-familles.mjs';
import { METHODS } from './atlas-cases-methodes.mjs';
import { MONDE_SOURCES, SOURCES, SOURCE_BY_NAME } from './atlas-cases-sources.mjs';
import { TERRITOIRES } from './atlas-cases-territoires.mjs';

export const CASE_CATALOGUE_TARGET = 10000;
export const CASE_CATALOGUE_SHARDS = 10;
export const CASE_CATALOGUE_GENERATED_AT = '2026-12-17';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CASE_CATALOGUE_DIR = path.join(ROOT, 'public/atlas/catalogue-cas');

const RENDER_LABELS = {
  carte_choroplethe: 'carte choroplèthe',
  isochrones: 'isochrones',
  cercles: 'cercles proportionnels',
  heatmap: 'heatmap',
  reseau: 'carte de réseau',
  tableau_classe: 'tableau classé',
  tournee: 'tournée',
};

const TERRITORY_STEP = 73; // premier avec 205 (gcd = 1) : balaie tous les territoires

function hash01(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (key in vars ? String(vars[key]) : match));
}

function pickThreshold(spec, seed) {
  if (!Array.isArray(spec)) return spec;
  const [min, max, step = 1] = spec;
  const raw = min + (max - min) * hash01(seed);
  const rounded = Math.round(raw / step) * step;
  const clamped = Math.max(min, Math.min(max, rounded));
  const decimals = String(step).includes('.') ? String(step).split('.')[1].length : 0;
  return Number(clamped.toFixed(decimals));
}

function seuilsFor(method, seed) {
  const out = {};
  for (const [key, spec] of Object.entries(method.seuils || {})) {
    out[key] = pickThreshold(spec, `${seed}|${key}`);
  }
  return out;
}

function formatList(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  if (list.length === 2) return `${list[0]} et ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} et ${list[list.length - 1]}`;
}

function formatPrice(value) {
  const rounded = Math.round(value / 50) * 50;
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} € HT`;
}

function sourcesFor(sector, method, scope) {
  const methodSources = (method.sources || []).filter((name) => scope !== 'etranger' || MONDE_SOURCES.has(name));
  const base = scope === 'etranger' ? sector.sourcesMonde : sector.sourcesFr;
  const add = (out, name) => {
    if (!SOURCE_BY_NAME.has(name)) throw new Error(`Source inconnue : ${name}`);
    if (!out.includes(name) && out.length < 6) out.push(name);
  };
  const out = [];
  for (const name of base.slice(0, 4)) add(out, name);
  for (const name of methodSources) add(out, name);
  for (const name of base.slice(4)) add(out, name);
  if (out.length < 3) {
    for (const name of SOURCES.map((s) => s.nom)) {
      if (scope === 'etranger' && !MONDE_SOURCES.has(name)) continue;
      add(out, name);
      if (out.length >= 3) break;
    }
  }
  return out;
}

function territoryCoefficient(territory) {
  if (territory.scope === 'etranger') return 1.3;
  if (territory.scope === 'dom') return 1.18;
  if (territory.niveau === 'commune' || /^(FR-DEP-(75|92|93|94))$/.test(territory.code)) return 1.1;
  return 1;
}

function buildCombos() {
  const sectors = [];
  for (const family of FAMILIES) {
    family.sectors.forEach((sector, familySectorIndex) => {
      sectors.push({ family, sector, familySectorIndex, sectorIndex: sectors.length });
    });
  }
  // Répartition équilibrée des méthodes : pour chaque décision, on retient
  // les 4 méthodes du pool de l'archétype les moins utilisées jusqu'ici
  // (départage déterministe par rotation). Chaque type de simulation reste
  // ainsi couvert et aucun ne concentre le catalogue.
  const usage = new Map(Object.keys(METHODS).map((id) => [id, 0]));
  const rotations = new Map();
  const combos = [];
  for (const { family, sector, familySectorIndex } of sectors) {
    const archetypeIds = family.archetypes.filter((_, index) => index !== familySectorIndex % family.archetypes.length);
    if (archetypeIds.length !== 5) throw new Error(`La famille ${family.id} doit produire 5 décisions par secteur`);
    for (let decisionIndex = 0; decisionIndex < archetypeIds.length; decisionIndex += 1) {
      const archetypeId = archetypeIds[decisionIndex];
      const archetype = ARCHETYPES[archetypeId];
      if (!archetype) throw new Error(`Archétype inconnu : ${archetypeId}`);
      const pool = archetype.methodes;
      const rotation = rotations.get(archetypeId) || 0;
      rotations.set(archetypeId, rotation + 1);
      const ranked = pool
        .map((id, index) => ({ id, index, count: usage.get(id) || 0 }))
        .sort((a, b) => a.count - b.count
          || ((a.index - rotation + pool.length) % pool.length) - ((b.index - rotation + pool.length) % pool.length));
      const chosen = ranked.slice(0, 4).map((row) => row.id);
      for (const id of chosen) {
        if (!METHODS[id]) throw new Error(`Méthode inconnue : ${id}`);
        usage.set(id, (usage.get(id) || 0) + 1);
      }
      for (let methodIndex = 0; methodIndex < chosen.length; methodIndex += 1) {
        const methodId = chosen[methodIndex];
        const method = METHODS[methodId];
        combos.push({ family, sector, archetypeId, archetype, methodId, method, decisionIndex, methodIndex });
      }
    }
  }
  return combos;
}

export function buildCatalogueCases() {
  const combos = buildCombos();
  const territoryCount = TERRITOIRES.length;
  if (territoryCount % TERRITORY_STEP === 0) throw new Error('Le pas territorial doit être premier avec le nombre de territoires');
  const expected = combos.length * 6 + Math.ceil(combos.length / 4);
  if (expected !== CASE_CATALOGUE_TARGET) {
    throw new Error(`Combinaisons ${combos.length} : total calculé ${expected} au lieu de ${CASE_CATALOGUE_TARGET}`);
  }
  const cases = [];
  let cursor = 0;
  let comboOrdinal = 0;
  for (const combo of combos) {
    const { family, sector, archetype, method } = combo;
    const variants = comboOrdinal % 4 === 0 ? 7 : 6;
    for (let variant = 0; variant < variants; variant += 1) {
      const territory = TERRITOIRES[(cursor * TERRITORY_STEP) % territoryCount];
      cursor += 1;
      const caseNumber = cases.length + 1;
      const id = `ATL-${String(caseNumber).padStart(5, '0')}`;
      const seed = `${id}|${family.id}|${sector.secteur}|${territory.code}|${combo.methodId}`;
      const rendu = method.rendus[Math.floor(hash01(`${seed}|rendu`) * method.rendus.length) % method.rendus.length];
      const renduLabel = RENDER_LABELS[rendu] || rendu;
      const sources = sourcesFor(sector, method, territory.scope);
      const vars = {
        projet: sector.projet,
        secteur: sector.secteur.toLowerCase(),
        activite: sector.activite,
        unite: territory.unite,
        uniteProjet: 'sites',
        echelle: territory.echelle,
        zone: territory.label,
        rendu: renduLabel,
        methode: method.titre,
        dans: territory.dans,
      };
      const decision = fill(archetype.decision, vars);
      const sortieBase = fill(method.sortie, vars);
      const sortie = `${sortieBase} (${renduLabel}).`;
      const critere = fill(method.critere, vars);
      const seuils = seuilsFor(method, seed);
      const filtres = { activite: sector.activite, taille: sector.taille, maille: territory.maille, periode: '2021-2026' };
      const sourcesPhrase = formatList(sources.slice(0, 4));
      const pourquoi = `Google Maps affiche des lieux et des itinéraires, mais ${method.pourquoi} ; pour le territoire « ${territory.label} », il ne croise pas ${sourcesPhrase}.`;
      const livrable = `${archetype.livrable} ; ${method.livrable}.`;
      const clients = sector.clients;
      const client = clients[(caseNumber * 7 + variant * 3 + combo.methodIndex) % clients.length];
      const prix = archetype.prixBase * sector.prixCoef * method.prixCoef * territoryCoefficient(territory);
      cases.push({
        id,
        famille: family.famille,
        secteur: sector.secteur,
        client,
        decision,
        sortie,
        sources,
        pourquoi_pas_maps: pourquoi,
        livrable,
        prix_indicatif: formatPrice(prix),
        territoire: territory.label,
        territoire_code: territory.code,
        methode: method.titre,
        simulation: {
          type: combo.methodId,
          parametres: {
            zone: territory.label,
            niveau: territory.niveau,
            critere_score: critere,
            seuils,
            filtres,
            rendu,
          },
        },
      });
    }
    comboOrdinal += 1;
  }
  if (cases.length !== CASE_CATALOGUE_TARGET) throw new Error(`Catalogue généré : ${cases.length} cas`);
  return cases;
}

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (Array.isArray(key)) {
      for (const k of key) counts.set(k, (counts.get(k) || 0) + 1);
    } else counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

export function buildCatalogueIndex(cases) {
  const familyCounts = countBy(cases, (c) => c.famille);
  const sectorCounts = countBy(cases, (c) => c.secteur);
  const typeCounts = countBy(cases, (c) => c.simulation.type);
  const sourceCounts = countBy(cases, (c) => c.sources);
  const territoryCounts = countBy(cases, (c) => c.territoire);
  const scopeByTerritory = new Map(TERRITOIRES.map((t) => [t.label, t.scope]));
  const niveauByTerritory = new Map(TERRITOIRES.map((t) => [t.label, t.niveau]));
  const scopeCounts = { metropole: 0, dom: 0, etranger: 0 };
  const niveauCounts = {};
  for (const [label, count] of territoryCounts) {
    const scope = scopeByTerritory.get(label);
    const niveau = niveauByTerritory.get(label);
    if (scope) scopeCounts[scope] += count;
    if (niveau) niveauCounts[niveau] = (niveauCounts[niveau] || 0) + count;
  }
  const countries = countBy(cases, (c) => {
    const territory = TERRITOIRES.find((t) => t.label === c.territoire);
    return territory?.pays || 'Inconnu';
  });
  const shards = [];
  for (let i = 0; i < CASE_CATALOGUE_SHARDS; i += 1) {
    shards.push({
      file: `cases-${String(i + 1).padStart(2, '0')}.json`,
      count: Math.ceil(cases.length / CASE_CATALOGUE_SHARDS),
      first: cases[i * (cases.length / CASE_CATALOGUE_SHARDS)]?.id || null,
      last: cases[(i + 1) * (cases.length / CASE_CATALOGUE_SHARDS) - 1]?.id || null,
    });
  }
  return {
    version: 1,
    generatedAt: CASE_CATALOGUE_GENERATED_AT,
    total: cases.length,
    shards,
    families: FAMILIES.map((f) => ({ id: f.id, label: f.famille, count: familyCounts.get(f.famille) || 0 })),
    sectors: FAMILIES.flatMap((f) => f.sectors.map((s) => ({ label: s.secteur, famille: f.famille, count: sectorCounts.get(s.secteur) || 0 }))),
    simulationTypes: Object.entries(METHODS).map(([id, method]) => ({
      id,
      label: method.titre,
      rendus: method.rendus,
      count: typeCounts.get(id) || 0,
    })),
    sources: SOURCES.map((source) => ({
      id: source.id,
      nom: source.nom,
      libelle: source.libelle,
      statut: source.statut,
      portee: source.portee,
      layerId: source.layerId || null,
      raison: source.raison || null,
      count: sourceCounts.get(source.nom) || 0,
    })),
    territoires: {
      total: territoryCounts.size,
      cases: { metropole: scopeCounts.metropole, dom: scopeCounts.dom, etranger: scopeCounts.etranger },
      niveaux: niveauCounts,
      pays: [...countries.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(([pays, count]) => ({ pays, count })),
    },
  };
}

export async function writeCatalogue({ root = ROOT } = {}) {
  const cases = buildCatalogueCases();
  const index = buildCatalogueIndex(cases);
  const outDir = path.join(root, 'public/atlas/catalogue-cas');
  await mkdir(outDir, { recursive: true });
  const perShard = cases.length / CASE_CATALOGUE_SHARDS;
  for (let i = 0; i < CASE_CATALOGUE_SHARDS; i += 1) {
    const slice = cases.slice(i * perShard, (i + 1) * perShard);
    await writeFile(path.join(outDir, index.shards[i].file), JSON.stringify(slice));
  }
  await writeFile(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return { cases, index, outDir };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { cases, index, outDir } = await writeCatalogue();
  const keys = new Set(cases.map(caseKey));
  console.log(JSON.stringify({
    outDir: path.relative(ROOT, outDir),
    cases: cases.length,
    uniqueKeys: keys.size,
    families: index.families.length,
    sectors: index.sectors.length,
    simulationTypes: index.simulationTypes.length,
    sources: index.sources.filter((s) => s.count > 0).length,
    territoires: index.territoires,
    shards: index.shards.length,
  }, null, 2));
}
