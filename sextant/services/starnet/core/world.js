/**
 * The world as StarNet can see it — and the limits of that sight.
 *
 * A global Jarvis is only useful if it can say where each fact comes from. This
 * module builds one read model from four already-persisted sources (World Bank
 * macro snapshot, pipeline journal, office state, local model) and answers
 * questions by matching those facts. It is deliberately not a language model:
 * it does not improvise a revenue, a country count or a source.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const STARNET_WORLD_VERSION = 1;

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function macroDir(root) {
  const configured = process.env.GEV_MACRO_DIR;
  return configured && configured.trim()
    ? resolve(root, configured.trim())
    : join(root, '.gev', 'macro');
}

export function readGlobeFacts({ root = process.cwd() } = {}) {
  const snapshot = readJson(join(macroDir(root), 'world-snapshot.json'));
  const state = readJson(join(macroDir(root), 'world-state.json'));
  const countries = Array.isArray(snapshot?.countries) ? snapshot.countries.length : null;
  return {
    available: Boolean(snapshot),
    countries,
    indicators: Array.isArray(snapshot?.indicators) ? snapshot.indicators.length : null,
    generatedAt: snapshot?.generatedAt || null,
    withPosition: finite(state?.withPosition),
    withNationalData: finite(state?.withNationalData),
    portals: finite(state?.portals),
    source: snapshot?.source || 'World Bank WDI',
    licence: snapshot?.licence || null,
    path: '.gev/macro/world-snapshot.json',
  };
}

export function readSourceFacts({ root = process.cwd() } = {}) {
  const state = readJson(join(root, '.gev', 'pipeline', 'state.json'));
  return {
    available: Boolean(state),
    scanned: finite(state?.scanned),
    total: finite(state?.total),
    pages: finite(state?.pages),
    nextPage: finite(state?.nextPage),
    readDatasets: finite(state?.readDatasets),
    layers: finite(state?.layers),
    lastLoopAt: state?.lastLoopAt || null,
    lastError: state?.lastError || null,
    path: '.gev/pipeline/state.json',
  };
}

export function readMlFacts({ root = process.cwd() } = {}) {
  const model = readJson(
    resolve(root, process.env.GEV_TRAINING_DIR || '.gev/training', 'model.json'),
  );
  return {
    available: Boolean(model),
    accuracy: finite(model?.accuracy),
    baseline: finite(model?.baseline?.share),
    trainedAt: model?.trainedAt || model?.at || null,
    path: '.gev/training/model.json',
  };
}

/**
 * @param {{
 *   root?: string,
 *   offices: object,
 *   goal: object,
 *   revenue: object,
 * }} input
 */
export function buildWorldView({ root = process.cwd(), offices, goal, revenue }) {
  const globe = readGlobeFacts({ root });
  const source = readSourceFacts({ root });
  const ml = readMlFacts({ root });
  const acquisition = offices.items.find((office) => office.id === 'acquisition');
  return {
    version: STARNET_WORLD_VERSION,
    asOf: new Date().toISOString(),
    globe,
    source,
    acquisition: {
      countries: finite(acquisition?.facts?.countries),
      units: finite(acquisition?.facts?.units),
      teams: finite(acquisition?.facts?.teams),
    },
    offices: {
      total: offices.total,
      staffed: offices.staffed,
      empty: offices.empty,
      emptyIds: offices.emptyIds,
    },
    revenue: {
      available: revenue?.available === true,
      grossUsd: revenue?.available === true ? finite(revenue.grossUsd) : null,
      currency: revenue?.currency || 'usd',
      charges: revenue?.available === true ? finite(revenue.charges) : null,
      complete: revenue?.complete === true,
      observedAt: revenue?.observedAt || null,
      source: revenue?.source || null,
      reason: revenue?.reason || null,
    },
    goal,
    ml,
    rule:
      'Chaque valeur porte sa source. Une valeur absente vaut null, jamais zéro.',
  };
}

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function usd(value) {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function has(question, ...words) {
  return words.some((word) => question.includes(word));
}

/**
 * Answer from the facts above. Unknown questions are refused with the list of
 * what can be answered, rather than filled with prose.
 * @param {string} question
 * @param {object} view
 */
export function answerWorld(question, view) {
  const q = normalize(question);
  const revenue = view?.revenue || {};
  const goal = view?.goal || {};
  const globe = view?.globe || {};
  const source = view?.source || {};
  const offices = view?.offices || {};
  const sources = [];
  const addSource = (label, ref) => {
    if (label || ref) sources.push({ label, ref });
  };

  if (has(q, 'objectif', 'million', 'revenu', 'argent', 'chiffre d', '10m', '10 m')) {
    addSource(revenue.source || 'Stripe', 'STRIPE_SECRET_KEY');
    if (revenue.available) {
      return {
        answer: `Objectif : ${usd(goal.targetUsd)}. Revenu observé : ${usd(revenue.grossUsd)} (${revenue.charges ?? '?'} charge(s) réussie(s), ${revenue.observedAt || 'date inconnue'}). Reste ${usd(goal.remainingUsd)}.`,
        sources,
        measured: true,
        kind: 'goal',
      };
    }
    return {
      answer:
        `Objectif : ${usd(goal.targetUsd)}. Revenu observé : non mesuré. ${revenue.reason || 'Aucune source de revenu branchée.'} La cible n’est pas un résultat.`,
      sources,
      measured: false,
      kind: 'goal',
    };
  }

  if (has(q, 'pays', 'monde', 'globe', 'couverture')) {
    addSource(globe.source, globe.path);
    if (globe.countries != null) {
      return {
        answer: `Le monde chargé contient ${globe.countries} pays ou économies (${globe.source}, ${globe.generatedAt || 'date inconnue'}). ${view.acquisition?.countries ?? '?'} ont une unité d’acquisition.`,
        sources,
        measured: true,
        kind: 'globe',
      };
    }
    return {
      answer: 'Le snapshot mondial n’est pas chargé : je ne connais pas le nombre de pays.',
      sources,
      measured: false,
      kind: 'globe',
    };
  }

  if (has(q, 'source', 'catalogue', 'donnees', 'jeu', 'jeux', 'lecture')) {
    addSource('Journal de la source', source.path);
    if (source.available) {
      return {
        answer: `Source : ${source.scanned ?? '?'} / ${source.total ?? '?'} jeux scannés, page ${source.nextPage ?? '?'} / ${source.pages ?? '?'}, ${source.readDatasets ?? '?'} jeux lus, ${source.layers ?? '?'} couches. Dernier passage : ${source.lastLoopAt || 'inconnu'}.${source.lastError ? ` Dernière erreur : ${source.lastError}` : ''}`,
        sources,
        measured: true,
        kind: 'source',
      };
    }
    return {
      answer: 'La source n’a pas encore écrit son journal : je ne peux pas compter ses jeux.',
      sources,
      measured: false,
      kind: 'source',
    };
  }

  if (has(q, 'agent', 'bureau', 'armee', 'armees', 'nuit', 'marketing', 'commerce', 'analyse')) {
    addSource('Registre des bureaux StarNet', 'services/starnet/core/offices.js');
    return {
      answer: `${offices.staffed ?? '?'} bureau(x) staffé(s) sur ${offices.total ?? '?'}. Non staffés : ${offices.emptyIds?.length ? offices.emptyIds.join(', ') : 'aucun'}.`,
      sources,
      measured: true,
      kind: 'offices',
    };
  }

  if (has(q, 'modele', 'ml', 'entrainement', 'precision')) {
    addSource('Modèle local', view.ml?.path);
    if (view.ml?.available) {
      return {
        answer: `Le modèle local atteint ${(view.ml.accuracy * 100).toFixed(1)} % sur la validation, contre ${(view.ml.baseline * 100).toFixed(1)} % pour la classe majoritaire. Ce n’est pas un LLM : c’est un classifieur entraîné sur nos traces.`,
        sources,
        measured: true,
        kind: 'ml',
      };
    }
    return {
      answer: 'Aucun modèle local entraîné n’est persisté : je ne peux pas annoncer de précision.',
      sources,
      measured: false,
      kind: 'ml',
    };
  }

  return {
    answer:
      'Je réponds seulement sur ce qui est mesuré ici : l’objectif et le revenu Stripe, les pays du snapshot mondial, le journal de la source, les bureaux StarNet et le modèle local. Pose une question sur l’un de ces objets.',
    sources: [],
    measured: false,
    kind: 'unknown',
  };
}
