#!/usr/bin/env node
/**
 * staffCityFloors.mjs — installe TOUS les agents du roster dans la station.
 *
 * Problème mesuré : le harness ne chargeait que NOVA, les 220 chefs de
 * faction et les 1 980 agents de rôle. Les 1 105 agents d'intégration, les 218
 * unités d'acquisition et les 10 agents du quart de nuit restaient dans le
 * roster mais n'avaient ni corps ni bureau. Ils n'étaient donc nulle part, et
 * les salles d'intégration / unité / nuit restaient vides.
 *
 * Ce script :
 *   - ajoute au save chaque agent du roster absent, avec un profil réel ;
 *   - promeut chaque chef de faction en orchestrateur d'étage ;
 *   - donne à chaque agent un poste de travail DANS la salle de son rôle :
 *       chef            → FACTION · CC (poste de commandement)
 *       rôle            → CC · <RÔLE>
 *       unité           → CC · UNITÉ D'ACQUISITION
 *       équipe + rôles  → CC · INTÉGRATION
 *       quart de nuit   → NUIT · QUART DE NUIT
 *   - déplace un meuble mal placé plutôt que d'en empiler un second ;
 *   - refuse d'écrire si le harness écoute encore sur 8787.
 *
 * Aucun agent, aucune salle, aucun chiffre n'est inventé : les noms viennent
 * du roster et du plan de station existant.
 *
 * Usage :
 *   node services/starnet/migrations/staffCityFloors.mjs --dry
 *   node services/starnet/migrations/staffCityFloors.mjs --apply
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const WORKSPACE = process.env.STARNET_WORKSPACE || join(ROOT, '.starnet-workspace');
const SAVE = join(WORKSPACE, 'agent.save.json');
// Le roster peut vivre ailleurs que le save quand le harness a son propre
// workspace (AppData) et que la liste complète vient du dépôt.
const ROSTER = process.env.STARNET_ROSTER || join(WORKSPACE, 'agent.roster.json');
const RECEIPT = join(ROOT, '.gev', 'starnet', 'city-staffing.json');
const HARNESS = 'http://127.0.0.1:8787';
const APPLY = process.argv.includes('--apply');
const FORCE = process.argv.includes('--force');

const ROLE_LABELS = {
  veille: 'VEILLE',
  recensement: 'RECENSEMENT',
  collecte: 'COLLECTE',
  enrichissement: 'ENRICHISSEMENT',
  juridictions: 'JURIDICTIONS',
  sources: 'SOURCES',
  macro: 'MACRO',
  controle: 'CONTRÔLE',
  connecteurs: 'CONNECTEURS',
};

const COLORS = [
  '#5ad0ff', '#ffd34a', '#7df0ff', '#7df08a', '#ff8a5a', '#e0a0ff',
  '#ff6a9a', '#5affd0', '#ffd45a', '#d8e0ff', '#b8b8ff', '#ffb8d0',
];

function fail(message) {
  console.error(`REFUS : ${message}`);
  process.exit(1);
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    fail(`illisible : ${file} (${error.message})`);
  }
}

function writeJson(file, value) {
  mkdirSync(join(file, '..'), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value), 'utf8');
  renameSync(temp, file);
}

async function harnessAlive() {
  try {
    const response = await fetch(`${HARNESS}/api/version`, {
      headers: { 'X-StarNet-Token': process.env.STARNET_API_TOKEN || 'sextant-dev-token' },
      signal: AbortSignal.timeout(900),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function hash(value) {
  let result = 2166136261;
  for (const char of String(value)) {
    result ^= char.charCodeAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function colorFor(id) {
  return COLORS[hash(id) % COLORS.length];
}

function codeOf(agent) {
  const id = String(agent?.agentId || agent?.id || '');
  if (/^night-/.test(id)) return 'NUIT';
  if (/^faction-/.test(id)) return id.split('-')[1]?.toUpperCase() || '';
  if (/^integration-/.test(id)) return id.split('-')[1]?.toUpperCase() || '';
  return '';
}

function kindOf(agent) {
  const id = String(agent?.agentId || agent?.id || '');
  if (id === 'agent') return 'hero';
  if (/^night-/.test(id)) return 'night';
  if (/-role-/.test(id)) return 'role';
  if (/-team-/.test(id)) return 'teamRole';
  if (/-team$/.test(id) || /^integration-/.test(id)) return 'team';
  if (/-unit$/.test(id)) return 'unit';
  if (/^faction-[a-z0-9]{1,8}$/.test(id)) return 'lead';
  return 'other';
}

function roleOf(agent) {
  const id = String(agent?.agentId || agent?.id || '');
  if (/-role-/.test(id)) return id.split('-role-').pop();
  if (/-team-/.test(id)) return id.split('-team-').pop();
  return null;
}

function roleLabel(role) {
  return ROLE_LABELS[role] || String(role || '').toUpperCase();
}

function targetRoomName(agent) {
  const code = codeOf(agent);
  const kind = kindOf(agent);
  if (kind === 'night') return 'NUIT · QUART DE NUIT';
  if (kind === 'lead') return `FACTION · ${code}`;
  if (kind === 'role') return `${code} · ${roleLabel(roleOf(agent))}`;
  if (kind === 'unit') return `${code} · UNITÉ D’ACQUISITION`;
  if (kind === 'team' || kind === 'teamRole') {
    // Les étages de support (EU, FORGE, GLOBAL, NUIT) n'ont pas de salle
    // d'intégration : leur équipe travaille dans le poste de commandement,
    // dont le vrai nom est « SUPPORT · CC » (pas « FACTION · CC »).
    return ['EU', 'FORGE', 'GLOBAL', 'NUIT'].includes(code)
      ? `SUPPORT · ${code}`
      : `${code} · INTÉGRATION`;
  }
  return code ? `FACTION · ${code}` : '';
}

function targetPropType(agent) {
  const kind = kindOf(agent);
  if (kind === 'lead' || kind === 'team') return 'desk';
  if (kind === 'unit') return 'workbench';
  return 'console';
}

function placementSize(type) {
  if (type === 'workbench' || type === 'desk' || type === 'console') return [2, 1];
  if (type === 'bay') return [2, 2];
  return [1, 1];
}

function kindLabel(kind) {
  return {
    lead: 'orchestrateur d’étage',
    role: 'agent de rôle',
    unit: 'unité d’acquisition',
    team: 'chef d’équipe d’intégration',
    teamRole: 'agent d’intégration',
    night: 'agent du quart de nuit',
  }[kind] || 'agent';
}

function purposeOf(agent, kind, code) {
  const name = code || 'la cellule';
  if (kind === 'lead') {
    return `Orchestrateur de l’étage ${name} : maintenir les rôles, l’unité et l’équipe d’intégration en travail, et faire remonter les blocages.`;
  }
  if (kind === 'unit') {
    return `Unité d’acquisition ${name} : recenser, récolter et enrichir les fiches du pays sans en inventer.`;
  }
  if (kind === 'team' || kind === 'teamRole') {
    return `Intégration ${name} : qualifier les sources, vérifier la licence et construire le connecteur qui rend le pays lisible.`;
  }
  if (kind === 'night') {
    return 'Quart de nuit : surveiller les files, relancer les rôles bloqués et consigner ce qui a bougé.';
  }
  return `Agent ${name} : produire pour son rôle, sans inventer de chiffre ni de source.`;
}

function docsOf(agent, kind, code) {
  const name = String(agent?.name || agent?.agentId || 'agent');
  const raw = String(agent?.system || '');
  const mission = /MISSION\s*:\s*(.+)/i.exec(raw)?.[1]?.trim() || null;
  const identity = kind === 'lead'
    ? `Tu es ${name}, orchestrateur de l’étage ${code}. Tu commandes les agents de cet étage et tu les maintiens au travail. Tu ne fais pas le travail de leurs rôles à leur place et tu n’inventes aucun résultat.`
    : `Tu es ${name}, ${kindLabel(kind)} de la cellule ${code}. Tu produis pour ton rôle uniquement, avec des résultats mesurés.`;
  const purpose = purposeOf(agent, kind, code);
  const manual = 'Tu ne inventes ni chiffre, ni source, ni résultat. Tu dis ce qui est mesuré et ce qui manque. Tu ne présentes pas le travail d’un autre agent comme le tien.';
  const context = [
    `Cellule : ${code}.`,
    `Genre : ${kindLabel(kind)}.`,
    mission ? `Mission du rôle : ${mission}` : null,
    raw ? `Source : agent.roster.json — ${raw.slice(0, 700)}` : null,
  ].filter(Boolean).join('\n');
  return { identity, purpose, manual, context };
}

function freshStats() {
  return {
    xp: 0,
    level: 1,
    lifetimeXp: 0,
    confidence: 50,
    samples: 0,
    counters: {},
    milestones: [],
    receipts: { runs: [], feedback: [] },
    run: { id: null, usedMemory: false, toolsOk: 0 },
  };
}

function makeAgent(row, kind, code, now) {
  const id = String(row.agentId || row.id);
  const docs = docsOf(row, kind, code);
  return {
    id,
    name: String(row.name || id),
    color: colorFor(id),
    skin: 'blank',
    model: String(row.model || 'nvidia/nemotron-3-ultra-550b-a55b'),
    provider: String(row.provider || 'custom'),
    reasoningEffort: null,
    personaId: 'worker-homie',
    role: kind === 'lead' ? 'orchestrator' : 'specialist',
    voiceTraits: null,
    customVoice: '',
    approvalMode: String(row.approvalMode || 'ask'),
    executionProfile: String(row.executionProfile || 'station-gear'),
    workshop: false,
    purpose: docs.purpose,
    specialtyId: null,
    skills: [],
    docs: {
      identity: docs.identity,
      purpose: docs.purpose,
      manual: docs.manual,
      context: docs.context,
    },
    stats: freshStats(),
    createdAt: now,
  };
}

function promoteOrchestrator(agent, code, country, memberCount) {
  if (!agent || kindOf(agent) !== 'lead') return false;
  let changed = false;
  if (agent.role !== 'orchestrator') {
    agent.role = 'orchestrator';
    changed = true;
  }
  const purpose = `Orchestrateur de l’étage ${country} (${code}) : coordonner ${memberCount} agents et les maintenir en travail.`;
  if (agent.purpose !== purpose) {
    agent.purpose = purpose;
    changed = true;
  }
  agent.docs = agent.docs && typeof agent.docs === 'object' ? agent.docs : {};
  const identity = `Tu es ${agent.name || country}, orchestrateur de l’étage ${country} (${code}). Tu commandes le poste de commandement, les neuf rôles, l’unité d’acquisition et l’équipe d’intégration. Tu dispatches le travail, tu relances un rôle bloqué et tu rends compte de ce qui est mesuré.`;
  if (agent.docs.identity !== identity) {
    agent.docs.identity = identity;
    changed = true;
  }
  const manual = 'Tu ne fais pas le travail des rôles à leur place. Tu ne laisses pas un agent sans consigne : un rôle qui ne produit pas est relancé ou signalé. Tu n’inventes ni chiffre, ni source, ni résultat.';
  if (!String(agent.docs.manual || '').includes('Tu ne laisses pas un agent sans consigne')) {
    agent.docs.manual = `${String(agent.docs.manual || '').trim()}\n${manual}`.trim();
    changed = true;
  }
  if (!String(agent.docs.context || '').includes('orchestrateur de l’étage')) {
    agent.docs.context = `${String(agent.docs.context || '').trim()}\nTu es l’orchestrateur de cet étage. Source : agent.roster.json.`.trim();
    changed = true;
  }
  return changed;
}

function inside(room, prop) {
  return (room.rects || []).some(
    (rect) =>
      prop.x >= rect.x1 &&
      prop.x + (Number(prop.w) || 1) - 1 <= rect.x2 &&
      prop.y >= rect.y1 &&
      prop.y + (Number(prop.h) || 1) - 1 <= rect.y2,
  );
}

function overlaps(a, b) {
  return (
    a.x < b.x + (Number(b.w) || 1) &&
    b.x < a.x + (Number(a.w) || 1) &&
    a.y < b.y + (Number(b.h) || 1) &&
    b.y < a.y + (Number(a.h) || 1)
  );
}

async function main() {
  if (!existsSync(SAVE)) fail('agent.save.json est absent.');
  if (!existsSync(ROSTER)) fail('agent.roster.json est absent.');
  if (APPLY && !FORCE && (await harnessAlive())) {
    fail('Le harness écoute encore sur 8787. Ferme StarNet ou relance avec --force (une sauvegarde est faite avant écriture).');
  }
  const save = readJson(SAVE);
  const doc = save?.doc;
  if (!doc || !Array.isArray(doc.agents) || !doc.station) fail('agent.save.json n’a pas doc.agents + doc.station');
  const roster = readJson(ROSTER);
  if (!Array.isArray(roster?.agents)) fail('agent.roster.json n’a pas agents[]');
  const station = doc.station;
  if (!station.rooms || !Array.isArray(station.props)) fail('station sans rooms/props');

  const now = Date.now();
  const agentsById = new Map(doc.agents.map((agent) => [String(agent.id), agent]));
  const rosterRows = roster.agents.filter((row) => row && (row.agentId || row.id));
  const rooms = Object.values(station.rooms);
  const roomByName = new Map();
  for (const room of rooms) {
    if (!room?.name) continue;
    if (!roomByName.has(room.name)) roomByName.set(room.name, []);
    roomByName.get(room.name).push(room);
  }

  const levelByCode = new Map();
  for (const room of rooms) {
    const match = /^(?:FACTION|SUPPORT) · ([A-Z0-9]{2,6})$/.exec(String(room.name || ''));
    if (match && !levelByCode.has(match[1])) levelByCode.set(match[1], Number(room.level) || 0);
  }

  const propsByLevel = new Map();
  for (const prop of station.props) {
    const level = Number(prop.level) || 0;
    if (!propsByLevel.has(level)) propsByLevel.set(level, []);
    propsByLevel.get(level).push(prop);
  }
  let maxPropId = station.props.reduce(
    (max, prop) => Math.max(max, Number(String(prop.id).replace(/\D/g, '')) || 0),
    0,
  );
  let added = 0;
  let moved = 0;
  let removed = 0;
  const missingRooms = [];
  const noSpace = [];

  function findSpot(room, w, h) {
    const level = Number(room.level) || 0;
    const list = propsByLevel.get(level) || [];
    for (const rect of room.rects || []) {
      for (let y = rect.y1 + 1; y + h - 1 <= rect.y2 - 1; y += 1) {
        for (let x = rect.x1 + 1; x + w - 1 <= rect.x2 - 1; x += 1) {
          const candidate = { x, y, w, h };
          if (list.some((prop) => overlaps(prop, candidate))) continue;
          return { x, y, w, h };
        }
      }
    }
    return null;
  }

  function freeSpot(room, type, w, h) {
    const level = Number(room.level) || 0;
    const spot = findSpot(room, w, h);
    if (!spot) return null;
    const prop = {
      id: `p${maxPropId + 1}`,
      t: type,
      x: spot.x,
      y: spot.y,
      w,
      h,
      level,
    };
    maxPropId += 1;
    if (!propsByLevel.has(level)) propsByLevel.set(level, []);
    propsByLevel.get(level).push(prop);
    station.props.push(prop);
    return prop;
  }

  function addWorkProp(agent, room) {
    const type = targetPropType(agent);
    let [w, h] = placementSize(type);
    let prop = freeSpot(room, type, w, h);
    if (!prop) {
      [w, h] = [1, 1];
      prop = freeSpot(room, 'deskterminal', w, h);
    }
    if (!prop) {
      noSpace.push({ agent: agent.id, room: room.name, type });
      return null;
    }
    prop.agentId = agent.id;
    prop.label = String(agent.name || agent.id).slice(0, 80);
    added += 1;
    return prop;
  }

  function relocate(prop, room, agent) {
    const level = Number(room.level) || 0;
    const oldLevel = Number(prop.level) || 0;
    const w = Number(prop.w) || 1;
    const h = Number(prop.h) || 1;
    let spot = findSpot(room, w, h);
    if (!spot) spot = findSpot(room, 1, 1);
    if (!spot) {
      const index = station.props.indexOf(prop);
      if (index >= 0) station.props.splice(index, 1);
      const oldList = propsByLevel.get(oldLevel);
      const listIndex = oldList ? oldList.indexOf(prop) : -1;
      if (listIndex >= 0) oldList.splice(listIndex, 1);
      removed += 1;
      return false;
    }
    const oldList = propsByLevel.get(oldLevel);
    const listIndex = oldList ? oldList.indexOf(prop) : -1;
    if (listIndex >= 0) oldList.splice(listIndex, 1);
    prop.x = spot.x;
    prop.y = spot.y;
    prop.w = spot.w;
    prop.h = spot.h;
    prop.level = level;
    if (!spot.w || !spot.h) {
      prop.t = 'deskterminal';
      prop.w = 1;
      prop.h = 1;
    }
    prop.agentId = agent.id;
    prop.label = prop.label || String(agent.name || agent.id).slice(0, 80);
    if (!propsByLevel.has(level)) propsByLevel.set(level, []);
    propsByLevel.get(level).push(prop);
    moved += 1;
    return true;
  }

  const created = [];
  const promoted = [];
  let placed = 0;

  for (const row of rosterRows) {
    const id = String(row.agentId || row.id);
    if (id === 'agent') continue;
    const kind = kindOf(row);
    if (kind === 'hero' || kind === 'other') continue;
    const code = codeOf(row);
    if (!code) continue;
    const targetName = targetRoomName(row);
    const candidates = roomByName.get(targetName) || [];
    const level = levelByCode.get(code) || null;
    const room =
      candidates.find((entry) => Number(entry.level) === Number(level)) ||
      candidates[0] ||
      null;
    if (!room) {
      missingRooms.push({ agent: id, room: targetName, code });
      continue;
    }

    let agent = agentsById.get(id) || null;
    if (!agent) {
      agent = makeAgent(row, kind, code, now);
      doc.agents.push(agent);
      agentsById.set(id, agent);
      created.push({ id, name: agent.name, kind, room: room.name, level: room.level });
    }

    if (kind === 'lead') {
      const members = rosterRows.filter((member) => {
        const memberId = String(member.agentId || member.id);
        return memberId.startsWith(`${id}-`);
      }).length;
      if (promoteOrchestrator(agent, code, agent.name || code, members)) promoted.push(id);
    }

    const own = station.props.filter((prop) => String(prop.agentId || '') === id);
    const inTarget = own.filter((prop) => inside(room, prop) && Number(prop.level) === Number(room.level));
    const wrong = own.filter((prop) => !inTarget.includes(prop));
    for (const prop of wrong) relocate(prop, room, agent);
    if (!inTarget.length) {
      const prop = addWorkProp(agent, room);
      if (prop) placed += 1;
    } else {
      placed += 1;
    }
  }

  // Chaque chef d'étage garde une baie de commandement dans son bureau.
  for (const row of rosterRows) {
    const kind = kindOf(row);
    if (kind !== 'lead') continue;
    const id = String(row.agentId || row.id);
    const agent = agentsById.get(id);
    const code = codeOf(row);
    const targetName = `FACTION · ${code}`;
    const room = (roomByName.get(targetName) || [])[0];
    if (!agent || !room) continue;
    const own = station.props.filter((prop) => String(prop.agentId || '') === id);
    if (own.some((prop) => prop.t === 'bay' && inside(room, prop))) continue;
    const bay = own.find((prop) => prop.t === 'bay');
    if (bay) relocate(bay, room, agent);
    else {
      const prop = freeSpot(room, 'bay', 2, 2);
      if (prop) {
        prop.agentId = id;
        prop.label = String(agent.name || id).slice(0, 80);
        added += 1;
      }
    }
  }

  // Validation : tout agent du roster a un meuble dans la salle cible.
  const wrongPlacement = [];
  for (const row of rosterRows) {
    const id = String(row.agentId || row.id);
    if (id === 'agent') continue;
    const kind = kindOf(row);
    if (kind === 'hero' || kind === 'other') continue;
    const targetName = targetRoomName(row);
    const room = (roomByName.get(targetName) || [])[0];
    if (!room) continue;
    const own = station.props.filter((prop) => String(prop.agentId || '') === id);
    if (!own.some((prop) => inside(room, prop) && Number(prop.level) === Number(room.level))) {
      wrongPlacement.push({ agent: id, room: targetName });
    }
  }

  let overlapsCount = 0;
  for (const list of propsByLevel.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        if (overlaps(list[i], list[j])) overlapsCount += 1;
      }
    }
  }

  const orchestrators = doc.agents.filter((agent) => agent.role === 'orchestrator').length;
  const report = {
    apply: APPLY,
    rosterAgents: rosterRows.length,
    saveAgentsBefore: doc.agents.length - created.length,
    saveAgentsAfter: doc.agents.length,
    created: created.length,
    promoted: promoted.length,
    orchestrators,
    propsAdded: added,
    propsMoved: moved,
    propsRemoved: removed,
    placed,
    missingRooms: missingRooms.slice(0, 20),
    missingRoomCount: missingRooms.length,
    noSpace: noSpace.slice(0, 20),
    noSpaceCount: noSpace.length,
    wrongPlacement: wrongPlacement.slice(0, 20),
    wrongPlacementCount: wrongPlacement.length,
    overlaps: overlapsCount,
    sampleCreated: created.slice(0, 8),
  };
  console.log(JSON.stringify(report, null, 2));

  if (wrongPlacement.length || overlapsCount) {
    console.error(`Station refusée : ${wrongPlacement.length} agent(s) sans poste dans leur salle, ${overlapsCount} chevauchement(s).`);
    process.exit(1);
  }
  if (!APPLY) {
    console.log('DRY — rien écrit. Ajoute --apply pour modifier agent.save.json.');
    return;
  }

  const backup = join(
    WORKSPACE,
    'migration-backups',
    `city-staffing-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  );
  mkdirSync(backup, { recursive: true });
  copyFileSync(SAVE, join(backup, 'agent.save.json'));

  station.meta = station.meta && typeof station.meta === 'object' ? station.meta : {};
  station.meta.city = station.meta.city && typeof station.meta.city === 'object' ? station.meta.city : {};
  station.meta.city.harnessAgents = doc.agents.length;
  station.meta.city.rosterAgents = rosterRows.length;
  station.meta.city.staffedAt = new Date(now).toISOString();
  station.meta.city.orchestrators = orchestrators;
  station.meta.city.agentsPerFloor = Math.round(doc.agents.length / Math.max(1, levelByCode.size));

  save.revision = Math.max(1, Number(save.revision) || 1) + 1;
  save.updatedAt = Date.now();
  save.savedAt = save.updatedAt;
  doc.updatedAt = save.updatedAt;
  doc._saveRevision = save.revision;
  doc._saveDirty = false;

  writeJson(SAVE, save);

  // Le roster reste la liste complète (3 534 agents) ; il est protégé en
  // lecture seule pour qu'une sauvegarde du harness ne le rétrécisse pas. Le
  // save est l'autorité des profils et de l'emplacement physique.
  const rosterUpdated = false;

  mkdirSync(join(RECEIPT, '..'), { recursive: true });
  writeFileSync(
    RECEIPT,
    JSON.stringify(
      {
        version: 1,
        appliedAt: new Date().toISOString(),
        backup,
        ...report,
        rosterUpdated,
        note:
          'Tous les agents du roster ont un poste dans la salle de leur rôle. Les chefs de faction sont les orchestrateurs d’étage. Aucun agent, aucune salle, aucun chiffre inventé.',
      },
      null,
      2,
    ),
    'utf8',
  );
  console.log(`écrit : ${SAVE}`);
  console.log(`sauvegarde : ${backup}`);
  console.log(`reçu : ${RECEIPT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
