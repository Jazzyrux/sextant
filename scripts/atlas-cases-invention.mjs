/* ATLAS — générateur déterministe de nouveaux cas d'usage B2B.
 *
 * Les 10 000 cas `ATL-*` sont des exemples. Ce module produit, à partir des
 * référentiels existants (secteurs, archétypes, méthodes, territoires,
 * sources) et du référentiel métier `atlas-cases-metiers.mjs`, des situations
 * d'exploitation réelles : un acteur précis, les contraintes propres à son
 * métier, une zone réelle et une décision à prendre. Un cas est une question
 * structurée, jamais une réponse : aucun résultat, score ou seuil calculé.
 *
 * Une seule version par situation, en français. Aucune déclinaison de langue,
 * de style ou de faute de frappe. La clé de dédoublonnage exprime la situation
 * logique : secteur + acteur + contrainte déterminante + décision + zone.
 */
import { normalizeText } from '../src/layers/atlas/caseCatalogue.js';
import { ARCHETYPES } from './atlas-cases-archetypes.mjs';
import { FAMILIES } from './atlas-cases-familles.mjs';
import { METHODS } from './atlas-cases-methodes.mjs';
import { METIERS } from './atlas-cases-metiers.mjs';
import { MONDE_SOURCES, SOURCES, SOURCE_BY_NAME } from './atlas-cases-sources.mjs';
import { TERRITOIRES } from './atlas-cases-territoires.mjs';

export const INVENTION_ID_PREFIX = 'ATLX-';
export const INVENTION_VERSION = 2;
export const INVENTION_DEFAULT_SEED = 'atlas-invention-v2';
export const INVENTION_DEFAULT_COUNT = 3200;
export const INVENTION_GENERATED_AT = '2026-12-18';
export const INVENTION_LANGUAGE = 'fr';
export const DECISIONS_PER_SITUATION = 2;

export const DIFFICULTIES = Object.freeze(['facile', 'moyenne', 'exigeante']);

export const FORBIDDEN_ANSWER_FIELDS = Object.freeze([
  'reponse', 'réponse', 'resultat', 'résultat', 'result', 'answer', 'solution',
  'score', 'valeur', 'valeur_calculee', 'prix', 'prix_indicatif', 'seuils',
  'livrable', 'simulation', 'classement', 'recommandation',
]);

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(list, seed) {
  return list[hashString(seed) % list.length];
}

const SECTORS = FAMILIES.flatMap((family) =>
  family.sectors.map((sector) => {
    const metier = METIERS[sector.secteur];
    if (!metier || !metier.length) throw new Error(`Référentiel métier absent : ${sector.secteur}`);
    return { family, sector, metier };
  }),
);

/** Capacité totale du générateur (tous couples de décisions confondus). */
export const INVENTION_CAPACITY = SECTORS.reduce(
  (total, { family, sector, metier }) =>
    total + metier.length * sector.clients.length * family.archetypes.length,
  0,
);

function sourcesFor(sector, method, scope) {
  const base = scope === 'etranger' ? sector.sourcesMonde : sector.sourcesFr;
  const methodSources = (method.sources || []).filter((name) => scope !== 'etranger' || MONDE_SOURCES.has(name));
  const out = [];
  const add = (name) => {
    if (!SOURCE_BY_NAME.has(name)) throw new Error(`Source inconnue : ${name}`);
    if (SOURCE_BY_NAME.get(name).statut !== 'présente') return;
    if (!out.includes(name) && out.length < 6) out.push(name);
  };
  for (const name of base.slice(0, 4)) add(name);
  for (const name of methodSources) add(name);
  for (const name of base.slice(4)) add(name);
  if (out.length < 3) {
    for (const source of SOURCES) {
      if (source.statut !== 'présente') continue;
      if (scope === 'etranger' && !MONDE_SOURCES.has(source.nom)) continue;
      add(source.nom);
      if (out.length >= 3) break;
    }
  }
  return out;
}

function difficultyFor(sources, territory, method) {
  let load = sources.length;
  if (territory.scope !== 'metropole') load += 1;
  if (Object.keys(method.seuils || {}).length >= 3) load += 1;
  if (load <= 6) return 'facile';
  if (load <= 7) return 'moyenne';
  return 'exigeante';
}

function lowerFirst(text) {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** Clé du problème logique, sans la zone : sert à refuser deux fois le même problème. */
export function inventionProblemKey(item) {
  return [
    item?.secteur ?? '',
    item?.acteur ?? '',
    item?.contrainte_determinante ?? '',
    item?.type_demande ?? '',
  ].map(normalizeText).join('|');
}

/** Clé de déduplication complète d'un nouveau cas (situation logique + zone). */
export function inventionKey(item) {
  return `${inventionProblemKey(item)}|${normalizeText(item?.zone_code ?? '')}`;
}

/** Clé d'un cas existant `ATL-*` (secteur + type de simulation + code territoire). */
export function catalogueDedupKey(item) {
  const sector = item?.secteur ?? '';
  const method = item?.simulation?.type ?? item?.type_calcul ?? '';
  const zone = item?.territoire_code ?? item?.zone_code ?? '';
  return [sector, method, zone].map(normalizeText).join('|');
}

function renderDemand({ actor, sector, territory, primary, secondary, archetype, method }) {
  const contexte = `Je suis ${lowerFirst(actor)} et je prépare ${sector.projet} ${territory.dans}.`;
  const contrainte = `Contrainte structurante : ${primary.libelle}. Effet sur l’arbitrage : ${primary.effet}.`;
  const autre = `Autre contrainte du métier : ${secondary.libelle}.`;
  const decision = archetype.decision
    .replaceAll('{projet}', sector.projet)
    .replaceAll('{secteur}', sector.secteur)
    .replaceAll('{dans}', territory.dans)
    .replaceAll('{methode}', method.titre);
  return `${contexte} ${contrainte} ${autre} ${decision}`;
}

/**
 * Produit `count` nouveaux cas déterministes, dans l'ordre des secteurs, des
 * contraintes, des acteurs et des décisions. Une passe couvre une paire
 * d'archétypes par situation ; les passes suivantes couvrent les paires
 * restantes, sans jamais réutiliser un problème logique.
 */
export function buildInventionCases({
  seed = INVENTION_DEFAULT_SEED,
  pass = 1,
  count = INVENTION_DEFAULT_COUNT,
  existingKeys = new Set(),
  existingProblems = new Set(),
  catalogueKeys = new Set(),
  startOrdinal = 1,
} = {}) {
  if (!Number.isInteger(pass) || pass < 1) throw new Error(`Passe invalide : ${pass}`);
  if (!Number.isInteger(count) || count < 1) throw new Error(`Nombre invalide : ${count}`);
  if (count > INVENTION_DEFAULT_COUNT) {
    throw new Error(`Capacité par passe dépassée : ${count} > ${INVENTION_DEFAULT_COUNT}`);
  }
  const usedKeys = new Set(existingKeys);
  const usedProblems = new Set(existingProblems);
  const usedDemands = new Set();
  const cases = [];
  let rejectedDuplicates = 0;

  for (const { family, sector, metier } of SECTORS) {
    for (let ci = 0; ci < metier.length; ci += 1) {
      const primary = metier[ci];
      const secondary = metier[(ci + 1) % metier.length];
      for (const actor of sector.clients) {
        const base = `${seed}|${sector.secteur}|${primary.code}|${actor}`;
        const pairCount = Math.floor(family.archetypes.length / DECISIONS_PER_SITUATION);
        const pairIndex = ((hashString(`${base}|pair`) % pairCount) + (pass - 1)) % pairCount;
        for (let d = 0; d < DECISIONS_PER_SITUATION; d += 1) {
          if (cases.length >= count) break;
          const archetypeId = family.archetypes[(pairIndex * DECISIONS_PER_SITUATION + d) % family.archetypes.length];
          const archetype = ARCHETYPES[archetypeId];
          if (!archetype) throw new Error(`Archétype inconnu : ${archetypeId}`);
          const methodId = pick(archetype.methodes, `${base}|${archetypeId}|method`);
          const method = METHODS[methodId];
          if (!method) throw new Error(`Méthode inconnue : ${methodId}`);
          const skeleton = { secteur: sector.secteur, acteur: actor, contrainte_determinante: primary.code, type_demande: archetypeId };
          const problemKey = inventionProblemKey(skeleton);
          if (usedProblems.has(problemKey)) {
            rejectedDuplicates += 1;
            continue;
          }
          const start = hashString(`${base}|${archetypeId}|zone|${pass}`) % TERRITOIRES.length;
          let territory = null;
          for (let offset = 0; offset < TERRITOIRES.length; offset += 1) {
            const candidate = TERRITOIRES[(start + offset) % TERRITOIRES.length];
            const catKey = [sector.secteur, methodId, candidate.code].map(normalizeText).join('|');
            if (catalogueKeys.has(catKey)) continue;
            const keyCandidate = inventionKey({ ...skeleton, zone_code: candidate.code });
            if (usedKeys.has(keyCandidate)) continue;
            territory = candidate;
            break;
          }
          if (!territory) {
            rejectedDuplicates += 1;
            continue;
          }
          const demande = renderDemand({ actor, sector, territory, primary, secondary, archetype, method });
          const normalizedDemand = normalizeText(demande);
          if (usedDemands.has(normalizedDemand)) {
            rejectedDuplicates += 1;
            continue;
          }
          const rendu = pick(method.rendus, `${base}|${archetypeId}|rendu`);
          const sources = sourcesFor(sector, method, territory.scope);
          const ordinal = startOrdinal + cases.length;
          const item = {
            id: `${INVENTION_ID_PREFIX}${String(ordinal).padStart(6, '0')}`,
            passe: pass,
            langue: INVENTION_LANGUAGE,
            demande,
            acteur: actor,
            famille: family.famille,
            secteur: sector.secteur,
            activite: sector.activite,
            pays: territory.pays,
            zone: territory.label,
            zone_code: territory.code,
            niveau: territory.niveau,
            scope: territory.scope,
            type_demande: archetypeId,
            contrainte_determinante: primary.code,
            contraintes_metier: [primary, secondary].map((constraint) => ({ ...constraint })),
            contraintes: [primary.code, secondary.code],
            type_calcul: methodId,
            sortie_attendue: method.titre,
            rendu,
            sources,
            difficulte: difficultyFor(sources, territory, method),
          };
          usedProblems.add(problemKey);
          usedKeys.add(inventionKey(item));
          usedDemands.add(normalizedDemand);
          cases.push(item);
        }
      }
    }
  }
  if (cases.length < count) {
    throw new Error(`Génération incomplète : ${cases.length}/${count} cas disponibles pour la passe ${pass}`);
  }
  return {
    cases,
    stats: { seed, pass, count: cases.length, attempts: cases.length + rejectedDuplicates, rejectedDuplicates },
  };
}

/** Vérifie qu'un cas neuf respecte le contrat (sans réponse ni résultat). */
export function validateInventionCase(item) {
  const errors = [];
  if (!item || typeof item !== 'object') return ['cas non objet'];
  if (!/^ATLX-\d{6}$/.test(item.id || '')) errors.push(`id hors format ATLX-000001 : ${item.id}`);
  for (const field of ['langue', 'demande', 'acteur', 'famille', 'secteur', 'activite', 'pays', 'zone', 'zone_code', 'type_demande', 'contrainte_determinante', 'type_calcul', 'sortie_attendue', 'rendu', 'difficulte']) {
    if (typeof item[field] !== 'string' || !item[field].trim()) errors.push(`champ texte manquant : ${field}`);
  }
  if (item.langue !== INVENTION_LANGUAGE) errors.push(`langue refusée (une seule version française attendue) : ${item.langue}`);
  if (!TERRITOIRES.some((t) => t.code === item.zone_code && t.label === item.zone && t.pays === item.pays)) {
    errors.push(`zone hors référentiel : ${item.zone_code}`);
  }
  const sectorEntry = SECTORS.find((entry) => entry.sector.secteur === item.secteur);
  if (!sectorEntry) errors.push(`secteur inconnu : ${item.secteur}`);
  else {
    if (sectorEntry.family.famille !== item.famille) errors.push(`famille incohérente : ${item.secteur}`);
    if (!sectorEntry.sector.clients.includes(item.acteur)) errors.push(`acteur hors secteur : ${item.acteur}`);
    if (!sectorEntry.family.archetypes.includes(item.type_demande)) errors.push(`décision hors famille : ${item.type_demande}`);
    const primary = sectorEntry.metier.find((c) => c.code === item.contrainte_determinante);
    if (!primary) errors.push(`contrainte déterminante hors métier : ${item.contrainte_determinante}`);
    else if (typeof item.demande === 'string' && !item.demande.includes(primary.libelle)) {
      errors.push(`demande sans la contrainte déterminante : ${item.id}`);
    }
    if (!Array.isArray(item.contraintes_metier) || !item.contraintes_metier.length) {
      errors.push('contraintes métier absentes');
    } else {
      for (const applied of item.contraintes_metier) {
        const known = sectorEntry.metier.find((c) => c.code === applied?.code && c.libelle === applied?.libelle && c.effet === applied?.effet);
        if (!known) errors.push(`contrainte métier inconnue : ${applied?.code}`);
      }
      if (primary && item.contraintes_metier[0]?.code !== primary.code) errors.push('contrainte déterminante en tête attendue');
    }
    if (!Array.isArray(item.contraintes) || !item.contraintes.length) errors.push('codes de contrainte absents');
    else for (const code of item.contraintes) {
      if (!sectorEntry.metier.some((c) => c.code === code)) errors.push(`code de contrainte inconnu : ${code}`);
    }
  }
  if (!METHODS[item.type_calcul]) errors.push(`type de calcul inconnu : ${item.type_calcul}`);
  else if (!METHODS[item.type_calcul].rendus.includes(item.rendu)) errors.push(`rendu non autorisé : ${item.rendu}`);
  if (!ARCHETYPES[item.type_demande]) errors.push(`type de demande inconnu : ${item.type_demande}`);
  if (!DIFFICULTIES.includes(item.difficulte)) errors.push(`difficulté inconnue : ${item.difficulte}`);
  if (!Array.isArray(item.sources) || item.sources.length < 3) errors.push('moins de 3 sources');
  else for (const name of item.sources) {
    if (!SOURCE_BY_NAME.has(name)) errors.push(`source inconnue : ${name}`);
    else if (SOURCE_BY_NAME.get(name).statut !== 'présente') errors.push(`source non branchable : ${name}`);
  }
  for (const key of Object.keys(item)) {
    if (FORBIDDEN_ANSWER_FIELDS.includes(normalizeText(key))) errors.push(`champ de réponse interdit : ${key}`);
  }
  return errors;
}
