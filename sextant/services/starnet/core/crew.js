/**
 * La crew RÉELLE de StarNet, lue dans le workspace du harness.
 *
 * Ce n'est pas le registre Sextant : c'est `agent.roster.json`, la liste que
 * StarNet pousse au moteur pour exécuter ses agents. Une faction sans entrée
 * ici n'est pas migrée, même si elle apparaît dans le registre.
 *
 * Une faction est une cellule : un chef, ses rôles métier, son unité pays, son
 * équipe d'intégration et les rôles de cette équipe. Les équipes
 * internationales et le quart de nuit sont des cellules hors pays.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function iso(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(n)) return null;
  const date = new Date(n < 1e12 ? n * 1000 : n);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const idOf = (row) => String(row?.agentId || '');

function cellOf(id) {
  const value = String(id || '');
  if (value.startsWith('faction-')) return value.split('-').slice(0, 2).join('-');
  if (value.startsWith('integration-')) return value.split('-').slice(0, 2).join('-');
  if (value.startsWith('night-')) return 'nuit';
  if (value === 'agent') return '';
  return value ? 'autres' : '';
}

function kindOf(id) {
  const value = String(id || '');
  if (value === 'agent') return 'hero';
  if (/^faction-[a-z0-9]{1,8}$/.test(value)) return 'lead';
  if (value.startsWith('night-')) return 'night';
  if (value.includes('-role-')) return 'role';
  if (value.endsWith('-unit')) return 'unit';
  if (value.includes('-team-')) return 'teamRole';
  if (value.endsWith('-team')) return 'team';
  if (value.startsWith('integration-')) return 'team';
  return 'other';
}

export function crewRoster({
  root = process.cwd(),
  workspace = process.env.STARNET_WORKSPACE || join(root, '.starnet-workspace'),
} = {}) {
  const roster = readJson(join(workspace, 'agent.roster.json'));
  const evidence = readJson(join(root, '.gev', 'starnet', 'migration-factions.json'));
  const rows = Array.isArray(roster?.agents) ? roster.agents : null;
  if (!rows) {
    return {
      version: 2,
      available: false,
      source: '.starnet-workspace/agent.roster.json',
      asOf: null,
      total: null,
      heroes: null,
      factions: null,
      factionIds: [],
      roles: null,
      units: null,
      teams: null,
      teamRoles: null,
      night: null,
      cells: null,
      runnable: null,
      providers: [],
      byFaction: {},
      migration: null,
    };
  }

  const byFaction = {};
  const cells = new Set();
  const providers = new Set();
  let roles = 0;
  let units = 0;
  let teams = 0;
  let teamRoles = 0;
  let night = 0;
  let runnable = 0;

  for (const row of rows) {
    const id = idOf(row);
    const kind = kindOf(id);
    const cell = cellOf(id);
    if (cell) cells.add(cell);
    if (kind === 'role') roles += 1;
    if (kind === 'unit') units += 1;
    if (kind === 'team') teams += 1;
    if (kind === 'teamRole') teamRoles += 1;
    if (kind === 'night') night += 1;
    if (String(row?.provider || '').trim()) providers.add(String(row.provider).trim());
    if (String(row?.provider || '').trim() && String(row?.model || '').trim()) runnable += 1;
    if (kind === 'lead') {
      byFaction[id] = {
        id,
        name: row.name || id,
        total: 0,
        roles: 0,
        unit: false,
        team: false,
        teamRoles: 0,
      };
    }
    if (cell && kind !== 'hero') {
      if (!byFaction[cell]) {
        byFaction[cell] = {
          id: cell,
          name: cell,
          total: 0,
          roles: 0,
          unit: false,
          team: false,
          teamRoles: 0,
        };
      }
      byFaction[cell].total += 1;
      if (kind === 'role') byFaction[cell].roles += 1;
      if (kind === 'unit') byFaction[cell].unit = true;
      if (kind === 'team') byFaction[cell].team = true;
      if (kind === 'teamRole') byFaction[cell].teamRoles += 1;
    }
  }

  const factionIds = rows
    .map(idOf)
    .filter((id) => kindOf(id) === 'lead');

  return {
    version: 2,
    available: true,
    source: '.starnet-workspace/agent.roster.json',
    asOf: iso(roster?.updatedAt),
    total: rows.length,
    heroes: rows.filter(
      (row) => String(row?.role || '') === 'orchestrator' || idOf(row) === 'agent',
    ).length,
    factions: factionIds.length,
    factionIds,
    roles,
    units,
    teams,
    teamRoles,
    night,
    cells: cells.size,
    runnable,
    providerReady: runnable > 0,
    providers: [...providers].sort(),
    byFaction,
    migration: evidence
      ? {
          version: Number(evidence.version) || 1,
          createdAt: iso(evidence.createdAt),
          checkedAt: iso(evidence.checkedAt),
          source: evidence.source || null,
          sourceAsOf: iso(evidence.sourceAsOf),
          sourceTotal: Number.isFinite(Number(evidence.sourceTotal))
            ? Number(evidence.sourceTotal)
            : null,
          created: Number.isFinite(Number(evidence.created))
            ? Number(evidence.created)
            : null,
          createdThisRun: Number.isFinite(Number(evidence.createdThisRun))
            ? Number(evidence.createdThisRun)
            : null,
          skipped: Number.isFinite(Number(evidence.skipped))
            ? Number(evidence.skipped)
            : null,
          counts: evidence.counts || null,
          provider: evidence.provider || null,
        }
      : null,
  };
}
