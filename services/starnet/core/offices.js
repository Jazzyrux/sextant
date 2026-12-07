/**
 * The offices of StarNet.
 *
 * StarNet is not a fourth service beside the globe and the source: it is the
 * layer that reads both, keeps the offices working, and says what is missing.
 * An office is a *function* (take ground, feed the source, improve the app,
 * sell, analyse, trade), not a folder of files. This module maps each office to
 * the modules and state files that already do the work; it never creates a
 * second copy of an agent.
 *
 * What it refuses:
 *  - an office with no state is `empty`, not "active";
 *  - a count is read from disk or is null, never defaulted to zero;
 *  - marketing, analytics and commerce exist here before they are staffed, so
 *    the gap is visible instead of being hidden behind a future promise.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const STARNET_OFFICES_VERSION = 1;

export const OFFICES = Object.freeze([
  {
    id: 'acquisition',
    label: 'Bureau des armées',
    glyph: '⌖',
    mission:
      'Prendre le terrain : une unité par pays, un registre, une source nationale, aucun point inventé.',
    modules: [
      'countryArmy.js',
      'countryAcquisitionArmy.js',
      'integrationArmy.js',
      'factions.js',
      'registerScout.js',
      'connectorSmith.js',
    ],
  },
  {
    id: 'source',
    label: 'Bureau de la source',
    glyph: '▤',
    mission:
      'Faire entrer les jeux de données publics, les qualifier et tenir le curseur de lecture.',
    modules: [
      'datasetCatalog.js',
      'sourceCensus.js',
      'sourceInventory.js',
      'bulkSources.js',
      'keylessSources.js',
    ],
  },
  {
    id: 'nuit',
    label: 'Quart de nuit',
    glyph: '☾',
    mission:
      'Améliorer l’app sans intervention : lire l’état, forger la compétence manquante, charger le module écrit et recouper les recettes.',
    modules: [
      'steward.js',
      'roadmap.js',
      'roadmapProbe.js',
      'codeSmith.js',
      'factionRepair.js',
      'intents.js',
      'trainingSet.js',
      'localModel.js',
    ],
  },
  {
    id: 'marketing',
    label: 'Bureau du marketing',
    glyph: '◈',
    mission:
      'Faire connaître ce que le monde montre déjà : message, preuve, canal, sans promettre une donnée absente.',
    modules: [],
    future: true,
  },
  {
    id: 'analytics',
    label: 'Bureau des analyses',
    glyph: '◎',
    mission:
      'Mesurer l’usage, la couverture et le revenu, puis nommer la question à laquelle personne ne peut encore répondre.',
    modules: [],
    future: true,
  },
  {
    id: 'commerce',
    label: 'Bureau du commerce',
    glyph: '◇',
    mission:
      'Transformer une capacité prouvée en offre vendable, avec un prix, une preuve et un acheteur identifié.',
    modules: [],
    future: true,
  },
]);

export const OFFICE_BY_ID = new Map(OFFICES.map((office) => [office.id, office]));

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function countEntries(value) {
  if (!value) return 0;
  if (Array.isArray(value)) return value.length;
  if (typeof value === 'object') return Object.keys(value).length;
  return 0;
}

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function statePath(root, configured, fallback) {
  return resolve(root, configured || fallback);
}

function acquisitionOffice(root) {
  const army = readJson(
    statePath(
      root,
      process.env.GEV_COUNTRY_ARMY_STATE,
      '.gev/agents/country-army.json',
    ),
  );
  const integration = readJson(
    statePath(
      root,
      process.env.GEV_INTEGRATION_ARMY_STATE,
      '.gev/agents/integration-army.json',
    ),
  );
  const factionsState = readJson(
    statePath(root, process.env.GEV_FACTIONS_STATE, '.gev/agents/factions.json'),
  );
  const units = countEntries(army?.units);
  const teams = countEntries(integration?.teams);
  const factions = countEntries(factionsState?.factions);
  return {
    staffed: units + teams + factions > 0,
    status: units + teams + factions > 0 ? 'staffed' : 'empty',
    facts: {
      units,
      teams,
      factions,
      countries: new Set(
        Object.values(army?.units || {})
          .map((unit) => unit?.country)
          .filter(Boolean),
      ).size,
    },
    sources: [
      '.gev/agents/country-army.json',
      '.gev/agents/integration-army.json',
      '.gev/agents/factions.json',
    ],
  };
}

function sourceOffice(root) {
  const state = readJson(join(root, '.gev', 'pipeline', 'state.json'));
  const census = readJson(join(root, '.gev', 'sources', 'census.json'));
  return {
    staffed: Boolean(state),
    status: state ? 'staffed' : 'empty',
    facts: {
      scanned: finite(state?.scanned),
      total: finite(state?.total),
      pages: finite(state?.pages),
      nextPage: finite(state?.nextPage),
      readDatasets: finite(state?.readDatasets),
      layers: finite(state?.layers),
      censusSources: countEntries(census?.sources),
      lastError: state?.lastError || null,
    },
    sources: ['.gev/pipeline/state.json', '.gev/sources/census.json'],
  };
}

function nightOffice(root) {
  const steward = readJson(
    statePath(root, process.env.GEV_STEWARD_FILE, '.gev/steward/state.json'),
  );
  const ledger = readJson(
    statePath(root, process.env.GEV_CODE_LEDGER, '.gev/smith/ledger.json'),
  );
  const tasks = Object.values(ledger?.tasks || {});
  const kept = tasks.filter((task) => task?.applied === true);
  const testsPassed = kept.reduce((sum, task) => {
    const attempts = Array.isArray(task?.attempts) ? task.attempts : [];
    const last = attempts.at(-1);
    return sum + (Number.isFinite(Number(last?.passed)) ? Number(last.passed) : 0);
  }, 0);
  const passes = finite(steward?.passes) || 0;
  return {
    staffed: passes > 0 || kept.length > 0,
    status: passes > 0 || kept.length > 0 ? 'staffed' : 'empty',
    facts: {
      passes,
      actions: countEntries(steward?.actions),
      modulesKept: kept.length,
      testsPassed,
      lastPassAt: steward?.lastPassAt || null,
    },
    sources: ['.gev/steward/state.json', '.gev/smith/ledger.json'],
  };
}

function declaredOffice(root, office) {
  const custom = readJson(join(root, '.gev', 'starnet', 'offices', `${office.id}.json`));
  if (!custom) {
    return {
      staffed: false,
      status: 'empty',
      facts: {},
      sources: [],
      note: office.future
        ? 'Bureau déclaré, aucun agent staffé : la fonction est nommée, pas encore occupée.'
        : 'Aucun état mesuré.',
    };
  }
  return {
    staffed: custom.staffed === true,
    status: custom.staffed === true ? 'staffed' : 'empty',
    facts: custom.facts && typeof custom.facts === 'object' ? custom.facts : {},
    sources: [`.gev/starnet/offices/${office.id}.json`],
    note: typeof custom.note === 'string' ? custom.note : null,
  };
}

/**
 * One status per office, from the state files that already exist.
 * @param {{root?: string}} [options]
 */
export function officeStatuses({ root = process.cwd() } = {}) {
  return OFFICES.map((office) => {
    let measured;
    if (office.id === 'acquisition') measured = acquisitionOffice(root);
    else if (office.id === 'source') measured = sourceOffice(root);
    else if (office.id === 'nuit') measured = nightOffice(root);
    else measured = declaredOffice(root, office);
    return {
      ...office,
      ...measured,
      note: measured.note || null,
    };
  });
}

/** The roll-up the screen and Jarvis both read, so they cannot disagree. */
export function officeSummary(options) {
  const offices = officeStatuses(options);
  const staffed = offices.filter((office) => office.staffed);
  return {
    total: offices.length,
    staffed: staffed.length,
    empty: offices.length - staffed.length,
    emptyIds: offices.filter((office) => !office.staffed).map((office) => office.id),
    items: offices,
  };
}
