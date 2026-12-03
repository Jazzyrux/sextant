/**
 * Chantier 1 — inventaire StarNet et matrice des responsabilités.
 *
 * C'est le premier P0 du volume 02 de la feuille de route ATLAS / StarNet :
 * recenser les accès et les dépendances réels avant de promettre une mission.
 * Ce module ne décrit pas une organisation théorique : il lit le roster, les
 * fichiers d'état, le provider et les services qui répondent. Une dépendance
 * absente est un échec visible, jamais un zéro inventé.
 *
 * Le chantier est volontairement en lecture seule. Il ne crée aucun agent, ne
 * lance aucun cycle et n'écrit aucun chiffre : il observe ce qui tourne.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import http from 'node:http';
import { crewRoster } from './crew.js';

export const CHANTIER_VERSION = 1;
export const CHANTIER_ID = 'inventaire-starnet';

const DEFAULT_EXPECTED = Object.freeze({
  factions: 220,
  cells: 223,
  forgeAgents: 5,
});

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function fileMeta(root, path) {
  const full = resolve(root, path);
  if (!existsSync(full)) {
    return { path, exists: false, bytes: null, updatedAt: null };
  }
  try {
    const stat = statSync(full);
    return {
      path,
      exists: stat.isFile(),
      bytes: stat.isFile() ? stat.size : null,
      updatedAt: stat.mtime.toISOString(),
    };
  } catch {
    return { path, exists: false, bytes: null, updatedAt: null };
  }
}

function countJsonFiles(root, path) {
  const dir = resolve(root, path);
  if (!existsSync(dir)) return 0;
  try {
    return readdirSync(dir).filter((name) => name.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

/**
 * One local HTTP probe. A service that answers 4xx is reachable (its route is
 * mounted) but not healthy; that distinction is kept in the detail.
 */
export function probeHttp(url, { timeoutMs = 1500 } = {}) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolvePromise({ url, ms: Date.now() - started, ...result });
    };
    const request = http.get(url, (response) => {
      response.resume();
      finish({
        ok: Number(response.statusCode) >= 200 && Number(response.statusCode) < 500,
        status: Number(response.statusCode) || null,
        error: null,
      });
    });
    request.setTimeout(timeoutMs, () => {
      request.destroy();
      finish({ ok: false, status: null, error: `délai dépassé (${timeoutMs} ms)` });
    });
    request.on('error', (error) => {
      finish({ ok: false, status: null, error: String(error?.message || error).slice(0, 180) });
    });
  });
}

function check(id, label, ok, detail, { required = true } = {}) {
  return {
    id,
    label,
    ok: Boolean(ok),
    required: Boolean(required),
    detail: String(detail || ''),
  };
}

function emptyInventory() {
  return {
    version: CHANTIER_VERSION,
    id: CHANTIER_ID,
    generatedAt: new Date().toISOString(),
    status: 'fail',
    statusLabel: 'inventaire indisponible',
    summary: 'Aucun roster StarNet lisible.',
    expected: { ...DEFAULT_EXPECTED },
    totals: { checks: 0, passed: 0, failed: 0 },
    counts: null,
    checks: [],
    access: [],
    dependencies: [],
    matrix: [],
    note: 'Le chantier lit le roster réel ; sans roster, il ne peut rien recenser.',
  };
}

/**
 * @param {{
 *   root?: string,
 *   workspace?: string,
 *   expected?: {factions?: number, cells?: number, forgeAgents?: number},
 *   probe?: (url: string) => Promise<object>,
 * }} [options]
 */
export async function chantierInventory({
  root = process.cwd(),
  workspace = process.env.STARNET_WORKSPACE || join(root, '.starnet-workspace'),
  expected = {},
  probe = (url) => probeHttp(url),
} = {}) {
  const wanted = { ...DEFAULT_EXPECTED, ...expected };
  const crew = crewRoster({ root, workspace });
  const roster = readJson(join(workspace, 'agent.roster.json'));
  const save = readJson(join(workspace, 'agent.save.json'));
  const savedAgents = Array.isArray(save?.doc?.agents) ? save.doc.agents : null;
  const rosterRows = Array.isArray(roster?.agents) ? roster.agents : null;
  if (!rosterRows) return emptyInventory();

  const ids = rosterRows.map((row) => String(row?.agentId || '')).filter(Boolean);
  const uniqueIds = new Set(ids);
  const leadIds = [...new Set(ids.filter((id) => /^faction-[a-z0-9]{1,8}$/i.test(id)))];
  const savedIds = new Set(
    (Array.isArray(savedAgents) ? savedAgents : [])
      .map((agent) => String(agent?.id || ''))
      .filter(Boolean),
  );
  const missingLeads = leadIds.filter((id) => !savedIds.has(id));
  const harnessCoversCells =
    Array.isArray(savedAgents) && savedAgents.length > 0 && missingLeads.length === 0;
  const providerRows = rosterRows.filter(
    (row) => String(row?.provider || '').trim() && String(row?.model || '').trim(),
  );
  const providers = [...new Set(rosterRows.map((row) => String(row?.provider || '').trim()).filter(Boolean))];
  const models = [...new Set(rosterRows.map((row) => String(row?.model || '').trim()).filter(Boolean))];
  const forgeRows = rosterRows.filter((row) => String(row?.agentId || '').startsWith('integration-forge'));
  const forgeCell = crew.byFaction?.['integration-forge'] || null;
  const factionsState = readJson(join(root, '.gev', 'agents', 'factions.json'));
  const teamsState = readJson(join(root, '.gev', 'agents', 'integration-army.json'));
  const goal = readJson(join(root, '.gev', 'starnet', 'goal.json'));
  const forgeTeam = teamsState?.teams?.FORGE || null;
  const roadmapPhases = countJsonFiles(root, 'data/roadmap');

  const businessDbPath = process.env.GEV_BUSINESS_DB || '.gev/business.sqlite';
  const dependencies = [
    fileMeta(root, '.starnet-workspace/agent.roster.json'),
    fileMeta(root, '.starnet-workspace/agent.save.json'),
    fileMeta(root, '.gev/agents/factions.json'),
    fileMeta(root, '.gev/agents/country-army.json'),
    fileMeta(root, '.gev/agents/integration-army.json'),
    fileMeta(root, '.gev/steward/state.json'),
    fileMeta(root, '.gev/starnet/goal.json'),
    fileMeta(root, businessDbPath),
  ];
  const missingFiles = dependencies.filter((entry) => !entry.exists);

  const [starnetProbe, harnessProbe, socleProbe, sourceProbe] = await Promise.all([
    probe('http://127.0.0.1:4180/health'),
    probe('http://127.0.0.1:8787/'),
    probe('http://127.0.0.1:4173/'),
    probe('http://127.0.0.1:4190/'),
  ]);
  const access = [
    { id: 'starnet', label: 'StarNet / API 4180', role: 'lecture et commandes', ...starnetProbe },
    { id: 'harness', label: 'StarNet harness', role: 'crew et runs agents', ...harnessProbe },
    { id: 'socle', label: 'God’s Eye View', role: 'surface cartographique', ...socleProbe, optional: true },
    { id: 'source', label: 'La source', role: 'acquisition', ...sourceProbe, optional: true },
  ];

  const checks = [
    check(
      'roster-lisible',
      'Roster StarNet lisible',
      rosterRows.length > 0,
      `${rosterRows.length} ligne(s) dans agent.roster.json`,
    ),
    check(
      'roster-sans-doublon',
      'Identifiants de roster uniques',
      ids.length === rosterRows.length && uniqueIds.size === ids.length,
      `${ids.length} identifiant(s), ${uniqueIds.size} unique(s)`,
    ),
    check(
      'roster-synchronise',
      'Sauvegarde du harness couvre les cellules',
      harnessCoversCells,
      savedAgents
        ? `${savedAgents.length} agent(s) chargés · ${leadIds.length - missingLeads.length}/${leadIds.length} chef(s) de cellule · ${rosterRows.length} au roster`
        : 'agent.save.json illisible ou sans doc.agents',
    ),
    check(
      'provider-complet',
      'Tous les agents ont un provider et un modèle',
      providerRows.length === rosterRows.length && providerRows.length > 0,
      `${providerRows.length}/${rosterRows.length} exécutables · provider ${providers.join(', ') || 'absent'} · modèle ${models.join(', ') || 'absent'}`,
    ),
    check(
      'provider-non-ollama',
      'Ollama absent du roster',
      !providers.some((value) => value.toLowerCase() === 'ollama') &&
        !models.some((value) => value.toLowerCase().includes('ollama')),
      `providers observés : ${providers.join(', ') || 'aucun'}`,
    ),
    check(
      'cellules-pays',
      'Cellules pays présentes',
      Number(crew.factions) >= Number(wanted.factions),
      `${crew.factions ?? '—'} cellule(s) pays pour ${wanted.factions} attendue(s)`,
    ),
    check(
      'cellules-totales',
      'Cellules totales présentes',
      Number(crew.cells) >= Number(wanted.cells),
      `${crew.cells ?? '—'} cellule(s) pour ${wanted.cells} attendue(s)`,
    ),
    check(
      'equipe-forge',
      'Équipe agents / skills / souls',
      forgeRows.length >= Number(wanted.forgeAgents) && Boolean(forgeTeam),
      forgeRows.length
        ? `${forgeRows.length} agent(s) · ${forgeCell?.teamRoles ?? 0} rôle(s) d’équipe · source ${forgeTeam ? 'integration-army.json' : 'absente'}`
        : 'aucun agent integration-forge dans le roster',
      { required: Number(wanted.forgeAgents) > 0 },
    ),
    check(
      'goal',
      'Objectif propriétaire présent',
      Boolean(goal) && Number(goal?.targetUsd) > 0,
      goal ? `${goal.targetUsd} ${goal.currency || ''} · ${goal.status || 'cible persistée'}` : 'goal.json absent',
    ),
    check(
      'roadmap',
      'Feuille de route lisible',
      roadmapPhases > 0,
      `${roadmapPhases} phase(s) JSON dans data/roadmap`,
      { required: false },
    ),
    check(
      'dependances',
      'Fichiers d’état présents',
      missingFiles.length === 0,
      missingFiles.length
        ? `absent(s) : ${missingFiles.map((entry) => entry.path).join(', ')}`
        : `${dependencies.length}/${dependencies.length} fichier(s) présents`,
    ),
    check(
      'starnet-http',
      'API StarNet 4180 répond',
      starnetProbe.ok,
      `HTTP ${starnetProbe.status ?? '—'} en ${starnetProbe.ms} ms${starnetProbe.error ? ` · ${starnetProbe.error}` : ''}`,
    ),
    check(
      'harness-http',
      'Harness StarNet répond',
      harnessProbe.ok,
      `HTTP ${harnessProbe.status ?? '—'} en ${harnessProbe.ms} ms${harnessProbe.error ? ` · ${harnessProbe.error}` : ''}`,
    ),
    check(
      'store-entreprises',
      'Livre d’entreprises présent',
      Number(dependencies.find((entry) => entry.path === businessDbPath)?.bytes) > 0,
      `${dependencies.find((entry) => entry.path === businessDbPath)?.bytes ?? '—'} octet(s) · ${businessDbPath}`,
    ),
  ];

  const required = checks.filter((entry) => entry.required);
  const failed = required.filter((entry) => !entry.ok);
  const optionalFailed = checks.filter((entry) => !entry.required && !entry.ok);
  const passed = checks.filter((entry) => entry.ok).length;
  const status = failed.length ? 'fail' : optionalFailed.length ? 'partial' : 'pass';
  const statusLabel =
    status === 'pass'
      ? 'inventaire complet'
      : status === 'partial'
        ? 'inventaire partiel'
        : 'dépendance requise absente';

  const matrix = [
    {
      id: 'nova',
      owner: 'NOVA',
      responsibility: 'orchestrer la crew et router les missions',
      agents: 1,
      evidence: '.starnet-workspace/agent.roster.json',
    },
    {
      id: 'factions',
      owner: 'Cellules pays',
      responsibility: 'tenir le pays, ses rôles et son unité',
      agents: Number(crew.factions) || 0,
      evidence: '.gev/agents/factions.json',
    },
    {
      id: 'units',
      owner: 'Unités pays',
      responsibility: 'prendre le terrain et recenser',
      agents: Number(crew.units) || 0,
      evidence: '.gev/agents/country-army.json',
    },
    {
      id: 'integration',
      owner: 'Équipes d’intégration',
      responsibility: 'qualifier les sources et les connecteurs',
      agents: Number(crew.teams) || 0,
      evidence: '.gev/agents/integration-army.json',
    },
    {
      id: 'night',
      owner: 'Quart de nuit',
      responsibility: 'mesurer, réparer et consigner',
      agents: Number(crew.night) || 0,
      evidence: 'services/starnet/agents/steward.js',
    },
    {
      id: 'forge',
      owner: 'FORGE',
      responsibility: 'créer les agents, les skills et les souls',
      agents: forgeRows.length,
      evidence: forgeRows.length ? 'agent.roster.json · integration-army.json' : 'absent',
    },
    {
      id: 'provider',
      owner: 'Exécution',
      responsibility: 'faire tourner les agents',
      agents: providerRows.length,
      evidence: `provider ${providers.join(', ') || 'absent'}`,
    },
  ];

  return {
    version: CHANTIER_VERSION,
    id: CHANTIER_ID,
    generatedAt: new Date().toISOString(),
    status,
    statusLabel,
    summary:
      status === 'pass'
        ? `${passed}/${checks.length} contrôles verts · ${crew.total} agents · ${crew.cells} cellules`
        : `${passed}/${checks.length} contrôles verts · ${failed.length} requis en échec`,
    expected: { ...wanted },
    totals: { checks: checks.length, passed, failed: failed.length },
    counts: {
      agents: crew.total,
      runnable: crew.runnable,
      factions: crew.factions,
      units: crew.units,
      teams: crew.teams,
      teamRoles: crew.teamRoles,
      night: crew.night,
      cells: crew.cells,
      models,
      providers,
    },
    checks,
    access,
    dependencies,
    matrix,
    note:
      'Chantier 1 du volume 02 : recenser les accès et dépendances réels avant de promettre une mission. Aucun owner n’est déclaré staffé par ce module ; il montre seulement ce que le roster et les services répondent.',
    source: {
      roadmap: 'ATLAS / STARNET — Volume 02, P0 « Inventaire Starnet et matrice des responsabilités »',
      roster: 'agent.roster.json',
      factions: '.gev/agents/factions.json',
      teams: '.gev/agents/integration-army.json',
    },
  };
}
