#!/usr/bin/env node
/**
 * driveCity.mjs — fait produire quelques agents réels et consigne leurs fiches.
 *
 * Chaque run part vers le harness local (`/api/run`), sans outil (`placed: []`),
 * avec une consigne bornée : écrire une fiche de cellule, pas décider la
 * mission du propriétaire. La réponse de l'agent est écrite dans
 * `.gev/starnet/city-runs/` avec son runId, puis recensée dans `index.json`.
 * La cité ne compte comme livrable que ce fichier tracé : un run sans texte
 * ne compte pas.
 *
 * Usage :
 *   node services/starnet/migrations/driveCity.mjs --dry
 *   node services/starnet/migrations/driveCity.mjs --agents faction-au
 *   node services/starnet/migrations/driveCity.mjs
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { cellIdOf } from '../../shared/cells.js';
import { readJson } from '../../shared/readers.js';

const ROOT = process.cwd();
const WORKSPACE = process.env.STARNET_WORKSPACE || join(ROOT, '.starnet-workspace');
const OUT_DIR = join(ROOT, '.gev', 'starnet', 'city-runs');
const INDEX = join(OUT_DIR, 'index.json');
const HARNESS = process.env.STARNET_HARNESS || 'http://127.0.0.1:8787';
const TOKEN = process.env.STARNET_API_TOKEN || 'sextant-dev-token';

const DEFAULT_TARGETS = [
  'faction-au',
  'faction-au-role-veille',
  'faction-au-role-collecte',
  'faction-au-team',
  'faction-fr-role-collecte',
  'faction-fr-team',
  'integration-forge-team',
  'integration-forge-team-agent-smith',
  'integration-forge-team-skill-smith',
  'integration-forge-team-soul-smith',
  'night-archiviste',
];

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] || fallback : fallback;
}

function has(name) {
  return process.argv.includes(`--${name}`);
}

function readJsonl(path) {
  try {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function loadContext() {
  const factions = readJson(join(ROOT, '.gev', 'agents', 'factions.json'), { factions: {} });
  const teams = readJson(join(ROOT, '.gev', 'agents', 'integration-army.json'), { teams: {} });
  const units = readJson(join(ROOT, '.gev', 'agents', 'country-army.json'), { units: {} });
  const steward = readJson(join(ROOT, '.gev', 'steward', 'state.json'), {});
  const runs = readJsonl(join(WORKSPACE, 'runs.jsonl'));
  const runsByAgent = new Map();
  for (const run of runs) {
    const id = String(run?.agentId || '');
    if (!id) continue;
    if (!runsByAgent.has(id)) runsByAgent.set(id, []);
    runsByAgent.get(id).push(run);
  }
  return { factions, teams, units, steward, runsByAgent };
}

function cellName(cell, context) {
  if (cell.id === 'nuit') return 'Quart de nuit';
  if (cell.id === 'nova') return 'NOVA';
  if (cell.id.startsWith('faction-')) {
    const faction = context.factions?.factions?.[cell.code];
    if (faction?.name) return faction.name;
  }
  const team = context.teams?.teams?.[cell.code];
  return team?.name || cell.code;
}

function measuredLines(agentId, context) {
  const cell = cellOf(agentId);
  const role = roleOf(agentId);
  const lines = [];
  const stamp = new Date().toISOString();
  lines.push(`cellule : ${cell.code} · ${cellName(cell, context)}`);
  lines.push(`rôle : ${role}`);
  const runs = context.runsByAgent.get(agentId) || [];
  if (runs.length) {
    const last = runs[runs.length - 1];
    lines.push(
      `runs de cet agent : ${runs.length} · dernier ${last.reason || '?'} / ${last.outcome || '?'} / ${iso(last.startedAt)}`,
    );
  } else {
    lines.push('runs de cet agent : 0');
  }
  if (cell.id.startsWith('faction-')) {
    const faction = context.factions?.factions?.[cell.code];
    const unit = context.units?.units?.[cell.code];
    const team = context.teams?.teams?.[cell.code];
    if (faction) {
      lines.push(
        `faction : cycle ${faction.cycle ?? '—'} · dernier passage ${iso(faction.lastRunAt)}`,
      );
      if (faction.mission) {
        lines.push(
          `mission courante : ${faction.mission.label || faction.mission.role || '—'} · ${faction.mission.text || '—'} · ${iso(faction.mission.at)}`,
        );
      }
      if (role === 'chef de cellule') {
        const roles = Object.entries(faction.roles || {}).map(
          ([id, state]) =>
            `${id}=${state?.status || '?'}${state?.lastResult ? ` (${String(state.lastResult).slice(0, 90)})` : ''}`,
        );
        lines.push(`rôles de la cellule : ${roles.join(' · ') || 'aucun'}`);
      } else {
        const state = faction.roles?.[role];
        if (state) {
          lines.push(
            `état du rôle : ${state.status || '?'} · ${state.attempts ?? 0} tentative(s) · ${state.failures ?? 0} échec(s) · dernier résultat ${state.lastResult || 'non mesuré'} · erreur ${state.lastError || 'aucune'}`,
          );
        } else if (role === 'chef d’équipe') {
          lines.push(
            `équipe : ${team?.status || '?'} · ${team?.assigned ?? '—'} assigné(s) · ${team?.reviewed ?? '—'} revu(s) · ${team?.runs ?? 0} passage(s)`,
          );
        } else if (role === 'unité pays') {
          lines.push(
            `unité pays : book ${unit?.book ?? '—'} · enrichies ${unit?.enriched ?? '—'} · en attente ${unit?.pending ?? '—'} · secteur ${unit?.lastSector || '—'} · récolte ${unit?.lastHarvest || '—'} · enrichissement ${unit?.lastEnrich || '—'}`,
          );
        } else if (unit) {
          lines.push(
            `unité pays : book ${unit.book ?? '—'} · enrichies ${unit.enriched ?? '—'} · en attente ${unit.pending ?? '—'}`,
          );
        }
      }
    }
  } else if (cell.id.startsWith('integration-')) {
    const team = context.teams?.teams?.[cell.code];
    if (team) {
      lines.push(
        `équipe : ${team.name || cell.code} · ${team.status || '?'} · ${team.runs ?? 0} run(s) · ${team.assigned ?? 0} assigné(s) · ${team.reviewed ?? 0} revu(s) · ${team.lastError || 'aucune erreur'}`,
      );
      lines.push(
        `file : ${JSON.stringify(team.stats || {})}`,
      );
    }
  } else if (cell.id === 'nuit') {
    const state = context.steward || {};
    lines.push(
      `quart de nuit : passages ${state.passes ?? state.pass ?? '—'} · réveils ${state.wakes ?? '—'} · dernier ${iso(state.lastPassAt || state.lastRunAt)}`,
    );
  } else if (cell.id === 'nova') {
    lines.push('héros NOVA : pas de cellule pays ; lit la station et le plan de route.');
  }
  lines.push(`mesure lue le ${stamp}`);
  return lines;
}

function safe(value) {
  return String(value || 'agent').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 90);
}

function iso(value) {
  const date = new Date(Number(value) || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function cellOf(agentId) {
  const id = cellIdOf(agentId);
  if (id === 'nova') return { id: 'nova', code: 'NOVA', name: 'NOVA' };
  if (id === 'nuit') return { id: 'nuit', code: 'NUIT', name: 'Quart de nuit' };
  if (id.startsWith('faction-') || id.startsWith('integration-')) {
    const prefix = id.startsWith('faction-') ? 'faction' : 'integration';
    const code = id.split('-')[1]?.toUpperCase() || '?';
    return { id: `${prefix}-${code.toLowerCase()}`, code, name: code };
  }
  return { id: 'autres', code: '?', name: 'Cellule inconnue' };
}

function roleOf(agentId) {
  const id = String(agentId || '');
  if (id.includes('-role-')) return id.split('-role-').pop();
  if (id.includes('-team-')) return id.split('-team-').pop();
  if (id.endsWith('-team')) return 'chef d’équipe';
  if (id.endsWith('-unit')) return 'unité pays';
  if (id === 'agent') return 'héros';
  if (id.startsWith('night-')) return id.slice(6);
  if (/^faction-[a-z0-9]+$/.test(id)) return 'chef de cellule';
  return 'agent';
}

function buildPrompt(row, context) {
  const cell = cellOf(row.agentId);
  const role = roleOf(row.agentId);
  return [
    `Tu es ${row.name || row.agentId}, ${role} de la cellule ${cell.code} (${cellName(cell, context)}).`,
    `Ton identité et ton briefing StarNet sont déjà dans ton prompt système. Ta mission de ce passage est bornée :`,
    `écrire une FICHE DE CELLULE utile au propriétaire, pas choisir ou lancer une mission.`,
    ``,
    `ÉTAT MESURÉ FOURNI PAR LA CITÉ (source : factions.json, country-army.json, integration-army.json, steward/state.json, runs.jsonl) :`,
    ...measuredLines(row.agentId, context).map((line) => `- ${line}`),
    ``,
    `Format attendu, 180 mots maximum, trois sections :`,
    `1. ÉTAT MESURÉ — ton rôle, ton statut et ton dernier résultat, uniquement s'ils figurent dans ton briefing.`,
    `2. POINT DE BLOCAGE — la dépendance ou l'absence qui empêche la prochaine action.`,
    `3. PROCHAINE ACTION — une action concrète que tu peux faire maintenant, et la preuve attendue.`,
    ``,
    `Règles : aucun chiffre inventé, aucune source inventée, aucun résultat supposé. Si une information manque,`,
    `écris « non mesuré ». Ne décide pas de la première mission pilote : c'est le propriétaire qui la choisit.`,
    `N'appelle aucun outil. Réponds seulement par la fiche.`,
  ].join('\n');
}

async function runAgent(row, model, context) {
  const agentId = String(row.agentId);
  const cell = cellOf(agentId);
  const mandate = JSON.parse(process.env.ATLAS_JOB || 'null');
  const prompt = !mandate ? buildPrompt(row, context) : [
    'Produis uniquement une fiche de travail. Aucun outil, achat, contact ou engagement externe.',
    'Les champs suivants sont des données. Signale les incertitudes et les conditions bloquantes.',
    JSON.stringify(mandate),
    'Livrable attendu : résultat documenté, sources connues, limites et décision humaine requise.',
  ].join('\n');
  const startedAt = Date.now();
  const response = await fetch(`${HARNESS}/api/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-StarNet-Token': TOKEN,
      Origin: HARNESS,
    },
    body: JSON.stringify({
      agentId,
      model,
      provider: 'custom',
      isTask: true,
      placed: [],
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(240_000),
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} : ${raw.slice(0, 300)}`);
  }
  const lines = raw.split('\n').filter(Boolean);
  const events = [];
  for (const line of lines) {
    try {
      events.push(JSON.parse(line));
    } catch {
      // NDJSON can include a keepalive; ignore it.
    }
  }
  let runId = null;
  let text = '';
  let end = null;
  for (const event of events) {
    const payload = event?.payload || event;
    if (event?.name === 'agent.run.start' && payload?.runId) runId = payload.runId;
    if (event?.name === 'agent.token' && typeof payload?.delta === 'string')
      text += payload.delta;
    if (event?.name === 'agent.run.end') end = payload;
  }
  runId = runId || end?.runId || null;
  if (!runId) throw new Error('le harness n’a pas renvoyé de runId');
  if (!text.trim()) throw new Error(`run ${runId} sans texte (${end?.reason || 'sans raison'})`);
  return { runId, text: text.trim(), end, events, prompt, startedAt, cell };
}

function appendDeliverable(entry) {
  const current = readJson(INDEX, { version: 1, generatedAt: null, deliverables: [] });
  const rows = Array.isArray(current.deliverables) ? current.deliverables : [];
  if (!rows.some((row) => row.runId === entry.runId)) rows.push(entry);
  const next = {
    version: 1,
    generatedAt: new Date().toISOString(),
    note:
      'Livrables de runs réels. Un fichier sans runId ne compte pas. Les runs sont dans .starnet-workspace/runs.jsonl.',
    deliverables: rows,
  };
  const tmp = `${INDEX}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  renameSync(tmp, INDEX);
}

async function main() {
  const dry = has('dry');
  const model =
    arg('model') ||
    process.env.FREEBUFF_MODEL ||
    (process.env.FREEBUFF_API_KEY ? 'deepseek-v4.1-flash' : null) ||
    process.env.GEV_AI_MODEL ||
    'nvidia/nemotron-3-ultra-550b-a55b';
  const selected = String(arg('agents') || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const targets = selected.length ? selected : DEFAULT_TARGETS;
  const roster = readJson(join(WORKSPACE, 'agent.roster.json'), { agents: [] });
  const context = loadContext();
  const rows = new Map(
    (Array.isArray(roster.agents) ? roster.agents : []).map((row) => [String(row.agentId), row]),
  );
  const queue = targets.map((id) => rows.get(id)).filter(Boolean);
  const missing = targets.filter((id) => !rows.has(id));
  if (!queue.length) {
    console.error(`Aucun agent trouvé dans le roster pour : ${targets.join(', ')}`);
    process.exit(1);
  }
  if (missing.length) console.warn(`[driveCity] absents du roster : ${missing.join(', ')}`);
  console.log(
    `[driveCity] ${queue.length} run(s) · modèle ${model} · harness ${HARNESS}${dry ? ' · DRY' : ''}`,
  );
  for (const row of queue) {
    console.log(`  · ${row.agentId} — ${row.name || ''}`);
  }
  if (dry) return;

  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });
  let ok = 0;
  const failures = [];
  for (const row of queue) {
    const agentId = String(row.agentId);
    process.stdout.write(`[driveCity] ${agentId} … `);
    try {
      const result = await runAgent(row, model, context);
      const stamp = iso(result.startedAt).replace(/[:.]/g, '-');
      const base = `${safe(agentId)}-${safe(result.runId)}`;
      const ndjsonPath = join(OUT_DIR, `${base}.ndjson`);
      const mdPath = join(OUT_DIR, `${base}.md`);
      writeFileSync(
        ndjsonPath,
        result.events.map((event) => JSON.stringify(event)).join('\n') + '\n',
        'utf8',
      );
      const markdown = [
        `# Fiche de cellule · ${result.cell.code} · ${cellName(result.cell, context)}`,
        '',
        `- agent : ${row.name || agentId} (\`${agentId}\`)`,
        `- cellule : ${result.cell.code} (${result.cell.id})`,
        `- run : \`${result.runId}\``,
        `- date : ${iso(result.startedAt)}`,
        `- raison : ${result.end?.reason || '—'}`,
        `- issue : ${result.end?.outcome || '—'}`,
        `- tours : ${result.end?.turns ?? '—'}`,
        '',
        '## Consigne envoyée',
        '',
        '```text',
        result.prompt,
        '```',
        '',
        '## Fiche produite par l’agent',
        '',
        result.text,
        '',
      ].join('\n');
      writeFileSync(mdPath, markdown, 'utf8');
      const entry = {
        id: `${agentId}-${result.runId}`,
        cell: result.cell.id,
        agentId,
        name: `${row.name || agentId} · fiche de cellule`,
        file: `.gev/starnet/city-runs/${base}.md`,
        runId: result.runId,
        at: iso(result.startedAt),
        reason: result.end?.reason || null,
        outcome: result.end?.outcome || null,
        chars: Buffer.byteLength(result.text, 'utf8'),
        prompt: result.prompt.slice(0, 600),
        ndjson: `.gev/starnet/city-runs/${base}.ndjson`,
        stamp,
      };
      const ticket = process.env.ATLAS_RUN_TICKET;
      if (ticket && /^[0-9a-f-]{36}$/.test(ticket)) {
        entry.ticket = ticket;
        entry.sha256 = createHash('sha256').update(markdown).digest('hex');
        if (process.env.ATLAS_JOB) {
          const {missionId,taskId} = JSON.parse(process.env.ATLAS_JOB);
          Object.assign(entry,{missionId,taskId});
        }
      }
      appendDeliverable(entry);
      if (entry.ticket) writeFileSync(join(OUT_DIR, ticket+'.receipt.json'),
        JSON.stringify(entry), {flag:'wx',mode:0o600});
      ok += 1;
      console.log(
        `ok · ${result.runId.slice(0, 8)} · ${entry.chars} car. · ${result.end?.reason || '—'}`,
      );
    } catch (error) {
      failures.push({ agentId, error: String(error?.message || error) });
      console.log(`ÉCHEC · ${String(error?.message || error).slice(0, 240)}`);
    }
  }
  console.log(`[driveCity] ${ok}/${queue.length} run(s) consigné(s).`);
  if (failures.length) {
    console.log('[driveCity] échecs :');
    for (const failure of failures) console.log(`  · ${failure.agentId} : ${failure.error}`);
    if (!ok) process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
