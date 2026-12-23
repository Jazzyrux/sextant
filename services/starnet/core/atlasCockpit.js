/**
 * ATLAS cockpit read model.
 *
 * The four spaces from the design dossier are not four dashboards invented for
 * the occasion: they are four questions answered from files the station can
 * prove. This module reads the coverage report, the StarNet roster, the mission
 * ledger and the commercial plan table. When a file is absent it says so; it
 * never fills the gap with a number.
 *
 * The cockpit is deliberately read-only. A mission is a proposal until a human
 * accepts it; an engagement exists only when the ledger contains one.
 */

import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function readJson(path, fallback = null) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
}

function countBook(file) {
  if (!file || !existsSync(file)) return null;
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return Number(db.prepare('SELECT COUNT(*) AS n FROM companies').get()?.n) || 0;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

function sourceRow(source) {
  return {
    id: source.source,
    label: source.label || source.source,
    country: source.country || null,
    status: source.status || 'unknown',
    coverage: source.declaredCoverage || null,
    licence: source.licence || null,
    censusRows: Number(source.totalInCensus) || 0,
    promotedRows: Number(source.promoted) || 0,
    locatedRows: Number(source.located) || 0,
    measuredRows: Number(source.measuredRows) || 0,
    duplicateNameRows:
      source.duplicateNameRows === null || source.duplicateNameRows === undefined
        ? null
        : Number(source.duplicateNameRows) || 0,
    lastError: source.lastError || null,
  };
}

function missionView(mission) {
  return {
    id: String(mission.id || ''),
    label: String(mission.label || mission.id || 'Mission sans nom'),
    status: String(mission.status || 'draft'),
    objective: String(mission.objective || ''),
    scope: String(mission.scope || ''),
    hypothesis: String(mission.hypothesis || ''),
    owner: String(mission.owner || ''),
    budget: String(mission.budget || ''),
    deadline: String(mission.deadline || ''),
    inputs: Array.isArray(mission.inputs) ? mission.inputs : [],
    outputs: Array.isArray(mission.outputs) ? mission.outputs : [],
    acceptance: Array.isArray(mission.acceptance) ? mission.acceptance : [],
    stopConditions: Array.isArray(mission.stopConditions)
      ? mission.stopConditions
      : [],
    capabilities: Array.isArray(mission.capabilities) ? mission.capabilities : [],
    engagements: Array.isArray(mission.engagements) ? mission.engagements : [],
    evidence: Array.isArray(mission.evidence) ? mission.evidence : [],
    provenance: mission.provenance || null,
  };
}

function plansView(root) {
  const document = readJson(join(root, 'site/public/plans.json'), null);
  const plans = Array.isArray(document)
    ? document
    : Array.isArray(document?.plans)
      ? document.plans
      : null;
  if (!plans) return [];
  return plans.map((plan) => ({
    id: plan.id || plan.name,
    name: plan.name || plan.id,
    priceCents: plan.priceCents ?? null,
    interval: plan.interval || null,
    tagline: plan.tagline || '',
    companies: plan.limits?.companies ?? null,
    queries: plan.limits?.queries ?? null,
  }));
}

/**
 * @param {{root?: string, workspace?: string, asOf?: string}} [options]
 */
export function atlasCockpitSnapshot({
  root = process.cwd(),
  workspace = process.env.STARNET_WORKSPACE || join(root, '.starnet-workspace'),
  asOf = new Date().toISOString(),
  measureBook = false,
} = {}) {
  const reference = readJson(join(root, 'data/atlas/italy-health-reference.json'));
  const folder = join(root, 'data/atlas/idle-it');
  const deliveries = [];
  for (const file of existsSync(folder) ? readdirSync(folder).sort() : []) {
    if (!/^it-\d{2}-(all|0|1)-(rows|towns|max)-20261216\.json$/.test(file)) continue;
    const item = readJson(join(folder, file));
    const o = item?.output;
    if (!o || item.mission !== 'atlas-it-1' || item.author === item.reviewer ||
        ![item.author,item.reviewer].every(i => Number.isInteger(i) && i >= 0 && i < 27) ||
        !item.review || !item.summary || item.id + '.json' !== file ||
        [ 'it', o.region, o.activity, o.measure, '20261216' ].join('-') !== item.id) continue;
    const expected = reference?.regions?.find(r => r.region === o.region)?.stats?.[o.activity];
    if (expected && expected.rows === o.rows && expected[o.measure] === o.value)
      deliveries.push(item);
  }
  const coverage = readJson(join(root, 'docs/dataset-coverage.json'), null);
  const totals = coverage?.totals || {};
  const coverageAt = coverage?.generatedAt || totals.generatedAt || null;
  const roster = readJson(join(workspace, 'agent.roster.json'), null);
  const agents = Array.isArray(roster?.agents) ? roster.agents : [];
  const missionsFile = readJson(join(root, 'data/atlas/missions.json'), {
    missions: [],
  });
  const engagementsFile = readJson(join(root, 'data/atlas/engagements.json'), {
    items: [],
  });
  const missions = (Array.isArray(missionsFile?.missions)
    ? missionsFile.missions
    : []
  ).map(missionView);
  const engagements = Array.isArray(engagementsFile?.items)
    ? engagementsFile.items
    : [];
  const providers = {};
  const models = {};
  for (const agent of agents) {
    const provider = String(agent.provider || 'non renseigné');
    const model = String(agent.model || 'non renseigné');
    providers[provider] = (providers[provider] || 0) + 1;
    models[model] = (models[model] || 0) + 1;
  }
  // Counting 59 M rows takes minutes and blocks Node's only thread. The
  // exporter measures the book once and writes this cache; HTTP reads the
  // cache. An explicit `measureBook` still exists for the exporter and tests.
  const bookCache = readJson(join(root, 'data/atlas/book-count.json'), null);
  const measuredBook = measureBook
    ? countBook(process.env.GEV_BUSINESS_DB)
    : null;
  const cachedBook = Number(bookCache?.rows) || null;
  const reportedBook = Number(totals.bookRows) || null;
  const bookRows = measuredBook ?? cachedBook ?? reportedBook;
  const bookRowsAt = measureBook
    ? asOf
    : bookCache?.measuredAt || null;
  const sources = Array.isArray(coverage?.sources)
    ? coverage.sources.map(sourceRow)
    : [];
  // The published report can predate the last successful import. The army's
  // receipt is a stronger measurement for that one source: it records exactly
  // what was read and written, and whether the run was capped. Never let a
  // stale coverage row understate a register that the receipt proves complete.
  const corps = readJson(join(root, '.gev/agents/census-corps.json'), null);
  let liveSource = null;
  for (const unit of Object.values(corps?.countries || {})) {
    for (const [product, state] of Object.entries(unit?.products || {})) {
      if (product !== 'sirene' || !state || state.status !== 'imported') continue;
      const imported = Number(state.imported) || 0;
      if (!imported) continue;
      const row = sources.find((item) => item.id === 'sirene');
      if (!row) continue;
      row.censusRows = imported;
      row.promotedRows = imported;
      row.measuredRows = Number(state.read) || imported;
      row.status = state.truncated ? 'truncated' : 'complete';
      row.lastError = state.lastError || null;
      row.live = true;
      row.measuredAt = state.finishedAt
        ? new Date(Number(state.finishedAt)).toISOString()
        : null;
      liveSource = row.id;
    }
  }
  const plans = plansView(root);
  const censusRows =
    sources.reduce((sum, row) => sum + (Number(row.censusRows) || 0), 0) ||
    Number(totals.censusRows) ||
    null;

  return {
    schema: 'atlas-cockpit/1',
    asOf,
    coverageAt,
    measuredAt: {
      coverage: coverageAt,
      businessBook: bookRowsAt,
      roster: roster ? asOf : null,
      liveSource,
    },
    summary: {
      bookRows,
      censusRows,
      cnpjRows: Number(totals.cnpjRows) || null,
      locatedRows: Number(totals.bookLocated) || null,
      sources: Number(totals.sources) || sources.length,
      completeSources: Number(totals.complete) || 0,
      truncatedSources: Number(totals.truncated) || 0,
      blockedSources: Number(totals.blocked) || 0,
      absentSources: Number(totals.absent) || 0,
      agents: agents.length,
      missions: missions.length,
      openEngagements: engagements.filter(
        (item) => !['done', 'cancelled', 'annulé'].includes(String(item.status)),
      ).length,
    },
    spaces: {
      observations: {
        id: 'observations',
        label: 'Carte des observations',
        question: 'Où la donnée existe-t-elle, et à quelle date le sait-on ?',
        italyHealth: { reference, deliveries },
        metrics: [
          ...(reference ? [{ label: 'Livrables Idle recoupés', value: deliveries.length }] : []),
          { label: 'Lignes au carnet', value: bookRows },
          { label: 'Lignes au recensement', value: censusRows },
          { label: 'CNPJ (volume séparé)', value: Number(totals.cnpjRows) || null },
          { label: 'Localisées', value: Number(totals.bookLocated) || null },
          { label: 'Sources branchées', value: Number(totals.sources) || sources.length },
        ],
        sources: sources
          .slice()
          .sort((left, right) => right.promotedRows - left.promotedRows)
          .slice(0, 12),
        note:
          'La couverture est un rapport daté, pas une promesse de complétude. ' +
          'Une source absente ou bloquée est nommée, jamais comptée comme acquise.',
        evidence: 'docs/dataset-coverage.json',
      },
      capabilities: {
        id: 'capabilities',
        label: 'Portefeuille des capacités',
        question: 'Qui peut agir, avec quel modèle et sous quelles conditions ?',
        metrics: [
          { label: 'Agents au roster', value: agents.length },
          { label: 'Providers', value: Object.keys(providers).length },
          { label: 'Modèles', value: Object.keys(models).length },
          { label: 'Offres publiées', value: plans.length },
        ],
        agentsByProvider: providers,
        agentsByModel: models,
        plans,
        note:
          'Un agent au roster n’est pas un agent qui a réussi un run. ' +
          'La capacité affichée est une capacité déclarée par le roster.',
        evidence: '.starnet-workspace/agent.roster.json · site/public/plans.json',
      },
      projects: {
        id: 'projects',
        label: 'Atelier des projets',
        question: 'Quelle mission a un objectif, un budget, une preuve et une condition d’arrêt ?',
        missions,
        note:
          missionsFile?.note ||
          'Une mission sans mandant, budget et critère d’acceptation reste une proposition.',
        evidence: 'data/atlas/missions.json',
      },
      engagements: {
        id: 'engagements',
        label: 'Suivi des engagements',
        question: 'Qu’a-t-on promis, à qui, et qu’est-ce qui le prouve ?',
        items: engagements,
        note:
          engagementsFile?.note ||
          'Aucun engagement n’est déduit d’une intention. Seul le registre fait foi.',
        evidence: 'data/atlas/engagements.json',
      },
    },
    mission: missions[0] || null,
  };
}
