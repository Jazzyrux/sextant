#!/usr/bin/env node
/* STARNET BATTALION TOWER — every country office becomes a real team.
 *
 * The first tower migration put one chief, one desk and one bay in each of the
 * 224 cells. That was a false picture: a country cell has a chief and nine
 * measured roles. This migration keeps the same 255 rooms and 8 floors, but
 * rebuilds the 28 offices of each floor as 9×6 rooms (7 columns × 4 rows) and
 * gives every country office:
 *
 *   - its chief (already in the save);
 *   - the nine real role agents from agent.roster.json
 *     (veille, recensement, collecte, enrichissement, juridictions,
 *      connecteurs, sources, macro, contrôle);
 *   - one desk per agent, typed by the role's family, plus the chief's bay and
 *     one files cabinet. No skill is invented: roster skills are empty and stay
 *     empty; the differentiation is the real role, its family/weight and the
 *     measured role state from .gev/agents/factions.json.
 *
 * The four non-country cells (EU, FORGE, GLOBAL, NUIT) keep their single
 * existing agent and their four existing props; they are not countries and
 * must not be filled with a fake national squad.
 *
 * Geometry (one floor):
 *   7 × 4 offices of 9×6, an L-shaped corridor, one lift, one facility, and,
 *   on their floors, the four forums and the two cores.
 *   28 offices + corridor + lift + facility + (forum/core) = 32 rooms/floor,
 *   except the two floors that also carry a core; the whole tower stays at 255.
 *
 * Router admission currently caps props at 2048; this tower needs 2 767, so
 * station-store's private admission bound is raised to 3072. The build-share
 * importer's own prop cap is 3000, still above the tower.
 *
 * Usage:
 *   node services/starnet/migrations/buildBattalionTower.mjs            # dry run
 *   node services/starnet/migrations/buildBattalionTower.mjs --write    # backup + write
 */
import fs from 'node:fs';
import path from 'node:path';
import { FACTION_ROLES } from '../agents/factions.js';

const ROOT = process.cwd();
const SAVE = path.resolve(ROOT, '.starnet-workspace/agent.save.json');
const ROSTER = path.resolve(ROOT, '.starnet-workspace/agent.roster.json');
const FACTIONS = path.resolve(ROOT, '.gev/agents/factions.json');
const FLOORS = 8;
const CELLS_PER_FLOOR = 28;
const COLS = 7;
const ROWS = 4;
const CELL_W = 9;
const CELL_H = 6;
const GAP_X = 2;
const GAP_Y = 1;
const X0 = 24;
const SPECIAL = new Set(['EU', 'FORGE', 'GLOBAL', 'NUIT']);
const WRITE = process.argv.includes('--write');

const HOME_RECT = { x1: 0, y1: 0, x2: 17, y2: 10 };
const CORRIDOR_RECTS = [
  { x1: 18, y1: 0, x2: 23, y2: 28 },
  { x1: 24, y1: 27, x2: 99, y2: 28 },
];
const LIFT = { x1: 100, y1: 0, x2: 105, y2: 28 };
const FACILITY = { x1: 24, y1: 29, x2: 39, y2: 34 };
const FORUM = { x1: 42, y1: 29, x2: 47, y2: 33 };
const CORE = { x1: 50, y1: 29, x2: 55, y2: 34 };
const DESK_SLOTS = [
  [0, 0], [2, 0], [4, 0],
  [0, 2], [2, 2], [4, 2],
  [0, 4], [2, 4], [4, 4], [6, 4],
];
const KIND_LABEL = { local: 'local', supervision: 'supervision', network: 'réseau' };
const VISUAL = {
  chief: { color: '#ffd34a', skin: 'blank_amber', desk: 'desk' },
  veille: { color: '#7df0ff', skin: 'blank_blue', desk: 'console' },
  recensement: { color: '#7df08a', skin: 'blank_green', desk: 'desk2' },
  collecte: { color: '#ff8a5a', skin: 'blank_amber', desk: 'pixelrig' },
  enrichissement: { color: '#e0a0ff', skin: 'blank', desk: 'pixelrig' },
  juridictions: { color: '#ff6a9a', skin: 'blank_red', desk: 'pixelrig' },
  connecteurs: { color: '#5affd0', skin: 'blank_green', desk: 'pixelrig' },
  sources: { color: '#5ad0ff', skin: 'blank_blue', desk: 'console' },
  macro: { color: '#ffd45a', skin: 'blank_amber', desk: 'desk2' },
  controle: { color: '#d8e0ff', skin: 'blank', desk: 'console' },
  unite: { color: '#b8b8ff', skin: 'blank', desk: 'desk2' },
  equipe: { color: '#ffb8d0', skin: 'blank', desk: 'console' },
};

if (!fs.existsSync(SAVE)) {
  console.error('missing save:', SAVE);
  process.exit(1);
}
if (!fs.existsSync(ROSTER)) {
  console.error('missing roster:', ROSTER);
  process.exit(1);
}

const save = JSON.parse(fs.readFileSync(SAVE, 'utf8'));
const doc = save && save.doc;
const station = doc && doc.station;
if (!station || !station.rooms || !Array.isArray(station.order)) {
  console.error('save has no doc.station');
  process.exit(1);
}
if (!station.meta || !station.meta.city || station.meta.city.tower !== true) {
  console.error('run buildTowerStation.mjs first: this is not the 8-floor tower');
  process.exit(1);
}
if (station.meta.city.battalion === true) {
  console.log('already a battalion tower — nothing to do');
  process.exit(0);
}

const rooms = station.rooms;
const oldOrder = station.order.slice();
const oldProps = Array.isArray(station.props) ? station.props.slice() : [];
const roster = JSON.parse(fs.readFileSync(ROSTER, 'utf8')).agents || [];
const rosterById = new Map();
for (const row of roster) if (row && row.agentId) rosterById.set(String(row.agentId), row);
const factionState = fs.existsSync(FACTIONS)
  ? JSON.parse(fs.readFileSync(FACTIONS, 'utf8')).factions || {}
  : {};
const roleById = new Map(FACTION_ROLES.map((role) => [role.id, role]));

const roomLevel = (room) => (Number.isInteger(room?.level) ? room.level : 0);
const propLevel = (prop) => (Number.isInteger(prop?.level) ? prop.level : 0);
const contains = (rect, prop) =>
  prop.x >= rect.x1 && prop.x <= rect.x2 && prop.y >= rect.y1 && prop.y <= rect.y2;
const codeOf = (name) => String(name || '').split('·').pop().trim().toUpperCase();
const countryCode = (code) => String(code || '').trim().toLowerCase();

function cellRect(index) {
  const col = index % COLS;
  const row = Math.floor(index / COLS);
  const x = X0 + col * (CELL_W + GAP_X);
  const y = row * (CELL_H + GAP_Y);
  return { x1: x, y1: y, x2: x + CELL_W - 1, y2: y + CELL_H - 1 };
}

function translatePaint(room, dx, dy) {
  if (!room.floorPaint || typeof room.floorPaint !== 'object') return;
  const next = {};
  for (const key of Object.keys(room.floorPaint)) {
    const [x, y] = key.split(',').map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    next[`${x + dx},${y + dy}`] = room.floorPaint[key];
  }
  room.floorPaint = next;
}

function placeRoom(room, rect, level) {
  const old = room.rects && room.rects[0];
  const dx = old ? rect.x1 - old.x1 : 0;
  const dy = old ? rect.y1 - old.y1 : 0;
  room.rects = [{ ...rect }];
  room.level = level;
  translatePaint(room, dx, dy);
  return { dx, dy };
}

function placeCorridor(room, level) {
  room.rects = CORRIDOR_RECTS.map((rect) => ({ ...rect }));
  room.level = level;
  room.floorPaint = {};
  return { dx: 0, dy: 0 };
}

const cellIds = oldOrder.filter((id) => /^BUREAU\s/.test(rooms[id]?.name || ''));
if (cellIds.length !== 224) {
  console.error('expected 224 office cells, found', cellIds.length);
  process.exit(1);
}
const countryCells = cellIds.filter((id) => !SPECIAL.has(codeOf(rooms[id].name)));
const specialCells = cellIds.filter((id) => SPECIAL.has(codeOf(rooms[id].name)));
if (countryCells.length !== 220 || specialCells.length !== 4) {
  console.error('expected 220 country cells + 4 special cells, found', countryCells.length, specialCells.length);
  process.exit(1);
}

// A prop belongs to the room on ITS OWN floor, not merely to the first room
// whose rectangle contains the coordinate (all floors reuse the same columns).
const propRoom = new Map();
for (const prop of oldProps) {
  const level = propLevel(prop);
  const rid = oldOrder.find((id) => roomLevel(rooms[id]) === level && (rooms[id].rects || []).some((rect) => contains(rect, prop)));
  if (rid) propRoom.set(prop.id, rid);
}

const byFloor = Array.from({ length: FLOORS }, () => []);
for (const id of cellIds) byFloor[roomLevel(rooms[id])].push(id);
for (let level = 0; level < FLOORS; level++) {
  if (byFloor[level].length !== CELLS_PER_FLOOR) {
    console.error(`floor ${level + 1}: expected 28 cells, found ${byFloor[level].length}`);
    process.exit(1);
  }
  byFloor[level].sort((left, right) => String(rooms[left].name).localeCompare(String(rooms[right].name), 'fr'));
}

const moves = new Map();          // room id -> {dx, dy}; home has no delta
const placedCells = new Map();    // room id -> {level, index, rect}
for (let level = 0; level < FLOORS; level++) {
  byFloor[level].forEach((rid, index) => {
    const room = rooms[rid];
    const rect = cellRect(index);
    const delta = placeRoom(room, rect, level);
    const code = codeOf(room.name);
    room.name = `BUREAU ${String(index + 1).padStart(2, '0')} · ${code}`;
    moves.set(rid, delta);
    placedCells.set(rid, { level, index, rect, code, special: SPECIAL.has(code) });
  });
}

// Non-cell rooms: keep the same ids and props, move them to the new layout.
const byNameAndLevel = (name, level) =>
  oldOrder.find((id) => rooms[id]?.name === name && roomLevel(rooms[id]) === level);
const facilityNames = [
  'SALLE ML / MCP',
  'CENTRE D’ENTRAÎNEMENT',
  'QUARTIERS DE REPOS',
  'ARCHIVES',
  'INFIRMERIE',
  'FORGE / FABRICATION',
  'OBSERVATOIRE',
  'PLAZA / COULOIRS',
];
facilityNames.forEach((name, level) => {
  const rid = byNameAndLevel(name, level);
  if (!rid) throw new Error('missing facility ' + name + ' on floor ' + (level + 1));
  moves.set(rid, placeRoom(rooms[rid], FACILITY, level));
});

const forumIds = oldOrder
  .filter((id) => /^FORUM [A-D]$/.test(rooms[id]?.name || ''))
  .sort((left, right) => String(rooms[left].name).localeCompare(String(rooms[right].name), 'fr'));
forumIds.forEach((rid, level) => {
  moves.set(rid, placeRoom(rooms[rid], FORUM, level));
});

for (const rid of oldOrder) {
  const name = rooms[rid]?.name || '';
  if (/JARVIS/.test(name) && /·\s*CŒUR$/.test(name)) moves.set(rid, placeRoom(rooms[rid], CORE, 0));
  if (/ULTRON/.test(name) && /·\s*CŒUR$/.test(name)) moves.set(rid, placeRoom(rooms[rid], CORE, FLOORS - 1));
}

for (const rid of oldOrder) {
  if (rooms[rid]?.kind !== 'corridor') continue;
  const level = roomLevel(rooms[rid]);
  moves.set(rid, placeCorridor(rooms[rid], level));
}

for (const rid of oldOrder) {
  if (rooms[rid]?.kind !== 'elevator') continue;
  const level = roomLevel(rooms[rid]);
  moves.set(rid, placeRoom(rooms[rid], LIFT, level));
}

rooms[station.meta.spawnRoomId] && (rooms[station.meta.spawnRoomId].rects = [{ ...HOME_RECT }]);

function roleDefFor(agentId) {
  const id = String(agentId || '');
  const match = id.match(/-role-([a-z]+)$/);
  if (match && roleById.has(match[1])) return roleById.get(match[1]);
  if (id.endsWith('-unit')) {
    return { id: 'unite', label: 'Unité', kind: 'supervision', weight: null, mission: 'prendre le terrain pour la cellule pays' };
  }
  if (id.includes('-team-')) {
    return { id: 'equipe', label: 'Équipe', kind: 'network', weight: null, mission: 'intégrer les sources et les candidats du pays' };
  }
  if (id.endsWith('-team')) {
    return { id: 'equipe', label: 'Équipe', kind: 'network', weight: null, mission: 'coordonner l’équipe d’intégration du pays' };
  }
  return { id: 'membre', label: 'Membre', kind: 'local', weight: null, mission: 'tenir le rôle de la cellule pays' };
}

function visualFor(roleId) {
  return VISUAL[roleId] || VISUAL.unite;
}
const isWorkstation = (prop) => /^(desk|desk2|console|consoleL|pixelrig|bench)$/.test(String(prop.t || ''));

function measuredRole(code, roleId) {
  const faction = factionState[code] || factionState[String(code).toLowerCase()];
  return faction?.roles?.[roleId] || null;
}

function stateBrief(code, def, agentName) {
  const bits = [def.label, `famille ${KIND_LABEL[def.kind] || def.kind || 'rôle'}`];
  if (Number.isFinite(def.weight)) bits.push(`poids ${def.weight}`);
  const state = measuredRole(code, def.id);
  if (state) {
    if (state.status) bits.push(String(state.status));
    if (Number.isFinite(state.attempts)) bits.push(`${state.attempts} tentative(s)`);
    if (Number.isFinite(state.failures)) bits.push(`${state.failures} échec(s)`);
    if (state.lastResult) bits.push(String(state.lastResult));
    if (state.lastError) bits.push(`erreur : ${state.lastError}`);
  }
  return bits.join(' · ').slice(0, 2000);
}

function chiefBrief(code, memberCount, chiefName) {
  const bits = ['Chef de cellule', `${memberCount + 1} agents rattachés`];
  const faction = factionState[code] || factionState[String(code).toLowerCase()];
  if (Number.isFinite(faction?.cycle)) bits.push(`cycle ${faction.cycle}`);
  if (faction?.mission?.text) bits.push(String(faction.mission.text));
  return bits.join(' · ').slice(0, 2000);
}

function makeAgent(row, def, countryName, code) {
  const id = String(row.agentId);
  const system = String(row.system || '').trim();
  const identity = system.split('\n').map((line) => line.trim()).find(Boolean) || `Agent ${def.label} de la cellule ${countryName}.`;
  const context = [
    `Cellule ${countryName} (${code})`,
    stateBrief(code, def, row.name),
  ].filter(Boolean).join(' · ');
  const visual = visualFor(def.id);
  return {
    id,
    name: row.name || id,
    color: visual.color,
    skin: visual.skin,
    model: row.model || null,
    provider: row.provider || null,
    reasoningEffort: row.reasoningEffort ?? null,
    personaId: 'worker-homie',
    role: 'specialist',
    voiceTraits: null,
    customVoice: '',
    approvalMode: row.approvalMode || 'ask',
    executionProfile: row.executionProfile || 'station-gear',
    workshop: false,
    purpose: def.mission,
    specialtyId: null,
    docs: {
      identity: identity.slice(0, 240),
      purpose: def.mission,
      manual: def.mission,
      context: context.slice(0, 1600),
    },
    // The roster's own skills array is empty. Never fill it with a made-up
    // package: the real differentiation is role, family, weight and measured state.
    skills: [],
    stats: null,
  };
}

const docAgents = Array.isArray(doc.agents) ? doc.agents.slice() : [];
const docAgentById = new Map(docAgents.filter((agent) => agent && agent.id).map((agent) => [String(agent.id), agent]));
const rosterRowsFor = (code) => roster.filter((row) => String(row.agentId || '').startsWith(`faction-${countryCode(code)}`));

function countrySquad(code) {
  const prefix = `faction-${countryCode(code)}`;
  const chiefId = prefix;
  const chiefRow = rosterById.get(chiefId) || null;
  const used = new Set([chiefId]);
  const picked = [];
  for (const def of FACTION_ROLES) {
    const row = rosterById.get(`${prefix}-role-${def.id}`);
    if (!row || used.has(row.agentId)) continue;
    used.add(row.agentId);
    picked.push({ row, def });
  }
  const extras = rosterRowsFor(code)
    .filter((row) => row.agentId !== chiefId && !used.has(row.agentId))
    .sort((left, right) => {
      const rank = (id) => (String(id).endsWith('-unit') ? 0 : String(id).includes('-team-') ? 1 : String(id).endsWith('-team') ? 2 : 3);
      return rank(left.agentId) - rank(right.agentId) || String(left.agentId).localeCompare(String(right.agentId));
    });
  for (const row of extras) {
    if (picked.length >= 9) break;
    if (used.has(row.agentId)) continue;
    used.add(row.agentId);
    picked.push({ row, def: roleDefFor(row.agentId) });
  }
  return { chiefRow, members: picked.slice(0, 9) };
}

let nid = Math.max(
  Number(station._nid) || 0,
  ...oldProps.map((prop) => {
    const match = String(prop.id || '').match(/^p(\d+)$/);
    return match ? Number(match[1]) : 0;
  }),
) + 1;
const nextPropId = () => `p${nid++}`;

const nextProps = [];
for (const prop of oldProps) {
  const rid = propRoom.get(prop.id);
  if (!rid) {
    nextProps.push({ ...prop, level: propLevel(prop) });
    continue;
  }
  if (countryCells.includes(rid) || specialCells.includes(rid)) continue; // country cells are rebuilt; special cells are kept below
  const delta = moves.get(rid) || { dx: 0, dy: 0 };
  nextProps.push({ ...prop, x: prop.x + delta.dx, y: prop.y + delta.dy, level: propLevel(prop) });
}

const deskCounts = new Map();
for (const rid of countryCells) {
  const placed = placedCells.get(rid);
  const code = placed.code;
  const squad = countrySquad(code);
  if (!squad.chiefRow) throw new Error('no chief roster row for ' + code);
  if (squad.members.length !== 9) {
    throw new Error(`${code}: expected 9 role agents, found ${squad.members.length}`);
  }
  if (!docAgentById.has(squad.chiefRow.agentId)) {
    const chief = makeAgent(squad.chiefRow, {
      id: 'chief', label: 'Chef de cellule', kind: 'supervision', weight: null,
      mission: `coordonner la cellule ${squad.chiefRow.name || code}`,
    }, squad.chiefRow.name || code, code);
    docAgents.push(chief);
    docAgentById.set(chief.id, chief);
  }
  const people = [{ row: squad.chiefRow, def: { id: 'chief', label: 'Chef de cellule', kind: 'supervision', weight: null, mission: 'coordonner la cellule' } }]
    .concat(squad.members);
  const rect = placed.rect;
  const level = placed.level;
  const chief = people[0];
  const chiefName = chief.row.name || chief.row.agentId;
  const chiefDesk = DESK_SLOTS[3];
  const roleSlots = DESK_SLOTS.filter((slot, index) => index !== 3);
  for (let i = 0; i < people.length; i++) {
    const { row, def } = people[i];
    const agentId = String(row.agentId);
    if (!docAgentById.has(agentId)) {
      const agent = makeAgent(row, def, chiefName, code);
      docAgents.push(agent);
      docAgentById.set(agentId, agent);
    }
    const slot = i === 0 ? chiefDesk : roleSlots[i - 1];
    if (!slot) throw new Error(`${code}: no desk slot for ${agentId}`);
    const visual = visualFor(def.id);
    nextProps.push({
      id: nextPropId(),
      t: visual.desk,
      x: rect.x1 + slot[0],
      y: rect.y1 + slot[1],
      w: 2,
      h: 1,
      level,
      agentId,
      role: def.id,
      label: String(row.name || agentId).slice(0, 48),
      brief: def.id === 'chief' ? chiefBrief(code, people.length - 1, chiefName) : stateBrief(code, def, row.name),
    });
    deskCounts.set(code, (deskCounts.get(code) || 0) + 1);
  }
  nextProps.push({
    id: nextPropId(),
    t: 'bay',
    x: rect.x1 + 7,
    y: rect.y1,
    w: 2,
    h: 2,
    level,
    agentId: String(squad.chiefRow.agentId),
    role: 'chef',
    label: chiefName.slice(0, 48),
    brief: chiefBrief(code, people.length - 1, chiefName),
  });
  nextProps.push({
    id: nextPropId(),
    t: 'war_intelcab',
    x: rect.x1 + 7,
    y: rect.y1 + 2,
    w: 1,
    h: 2,
    level,
  });
  if (people.length !== 10) throw new Error(`${code}: expected 10 people, found ${people.length}`);
}

// The four special cells keep their existing props and agents, translated
// into the larger room. They are not given a fake national squad.
for (const rid of specialCells) {
  const delta = moves.get(rid) || { dx: 0, dy: 0 };
  for (const prop of oldProps) {
    if (propRoom.get(prop.id) !== rid) continue;
    nextProps.push({ ...prop, x: prop.x + delta.dx, y: prop.y + delta.dy, level: propLevel(prop) });
  }
}

doc.agents = docAgents;
doc.station.props = nextProps;
doc.station._nid = nid;
doc.station.meta = Object.assign({}, doc.station.meta, {
  name: 'STARNET · TOUR 8 ÉTAGES · BATAIL LONS',
});
doc.station.meta.city = Object.assign({}, doc.station.meta.city || {}, {
  version: 3,
  tower: true,
  battalion: true,
  battalionSize: 10,
  countryBattalions: countryCells.length,
  specialCells: specialCells.length,
  cells: cellIds.length,
  cellRooms: cellIds.length,
  cellsPerFloor: CELLS_PER_FLOOR,
  floors: FLOORS,
  desks: nextProps.filter(isWorkstation).length,
  bays: nextProps.filter((prop) => prop.t === 'bay').length,
  assigned: nextProps.filter((prop) => prop.t === 'bay' && prop.agentId).length,
  desksPerCell: 10,
  agentsPerCell: 10,
  facilities: facilityNames.length,
  forums: forumIds.length,
  cores: 2,
  corridors: FLOORS,
  elevators: FLOORS,
  bounds: { w: 106, h: 35 },
  levelNames: station.meta.levelNames || station.meta.city.levelNames || [],
});
doc.station.links = null;
if (!doc.station.belts || typeof doc.station.belts !== 'object') doc.station.belts = {};

// ---------- validation ----------
const errs = [];
const roomCount = Object.keys(rooms).length;
const bayProps = nextProps.filter((prop) => prop.t === 'bay');
const deskProps = nextProps.filter(isWorkstation);
if (roomCount !== 255) errs.push(`room count ${roomCount} != 255`);
if (doc.station.order.length !== 255) errs.push(`order count ${doc.station.order.length} != 255`);
if (bayProps.length !== 224) errs.push(`bays ${bayProps.length} != 224`);
if (deskProps.length !== 2208) errs.push(`desks ${deskProps.length} != 2208`);
if (docAgents.length !== 2205) errs.push(`agents ${docAgents.length} != 2205`);
if (nextProps.length !== 2767) errs.push(`props ${nextProps.length} != 2767`);
if (new Set(nextProps.map((prop) => prop.id)).size !== nextProps.length) errs.push('duplicate prop ids');
if (new Set(docAgents.map((agent) => agent.id)).size !== docAgents.length) errs.push('duplicate agent ids');

for (let level = 0; level < FLOORS; level++) {
  const floorCells = [...placedCells.values()].filter((cell) => cell.level === level);
  if (floorCells.length !== CELLS_PER_FLOOR) errs.push(`floor ${level + 1}: ${floorCells.length} cells`);
}
for (const prop of nextProps) {
  if (!Number.isInteger(prop.level) && prop.level !== 0) errs.push(`prop ${prop.id} level ${prop.level}`);
  const onFloor = doc.station.order.some((id) => roomLevel(rooms[id]) === propLevel(prop) && (rooms[id].rects || []).some((rect) => contains(rect, prop)));
  if (!onFloor) errs.push(`prop outside its floor: ${prop.id} ${prop.t} @${prop.x},${prop.y} L${propLevel(prop) + 1}`);
  if (prop.agentId && !docAgentById.has(String(prop.agentId))) errs.push(`prop ${prop.id} names unknown agent ${prop.agentId}`);
}
for (const rid of countryCells) {
  const code = placedCells.get(rid).code;
  const own = nextProps.filter((prop) => prop.level === placedCells.get(rid).level && (rooms[rid].rects || []).some((rect) => contains(rect, prop)));
  const desks = own.filter(isWorkstation);
  const bays = own.filter((prop) => prop.t === 'bay');
  const intel = own.filter((prop) => prop.t === 'war_intelcab');
  if (desks.length !== 10) errs.push(`${code}: ${desks.length} desks`);
  if (bays.length !== 1) errs.push(`${code}: ${bays.length} bays`);
  if (intel.length !== 1) errs.push(`${code}: ${intel.length} intel cabinets`);
  if (new Set(desks.map((prop) => prop.agentId)).size !== 10) errs.push(`${code}: desk agents are not unique`);
}
for (const rid of specialCells) {
  const code = placedCells.get(rid).code;
  const own = nextProps.filter((prop) => prop.level === placedCells.get(rid).level && (rooms[rid].rects || []).some((rect) => contains(rect, prop)));
  if (own.filter(isWorkstation).length !== 1) errs.push(`${code}: special cell should keep one desk`);
}
const perLevel = Array.from({ length: FLOORS }, () => []);
for (const id of doc.station.order) {
  for (const rect of rooms[id].rects || []) perLevel[roomLevel(rooms[id])].push({ id, rect });
}
for (let level = 0; level < FLOORS; level++) {
  const list = perLevel[level];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const left = list[i].rect;
      const right = list[j].rect;
      if (left.x1 <= right.x2 && left.x2 >= right.x1 && left.y1 <= right.y2 && left.y2 >= right.y1) {
        errs.push(`overlap floor ${level + 1}: ${list[i].id} / ${list[j].id}`);
      }
    }
  }
}

const summary = {
  rooms: roomCount,
  props: nextProps.length,
  bays: bayProps.length,
  desks: deskProps.length,
  agents: docAgents.length,
  countryBattalions: countryCells.length,
  specialCells: specialCells.length,
  floors: FLOORS,
  cellsPerFloor: CELLS_PER_FLOOR,
  desksPerCountry: [...deskCounts.entries()].slice(0, 3),
  bounds: doc.station.meta.city.bounds,
};
console.log(JSON.stringify(summary, null, 2));

if (errs.length) {
  console.error('\nVALIDATION FAILED:\n - ' + errs.slice(0, 40).join('\n - '));
  if (errs.length > 40) console.error(` … ${errs.length - 40} more`);
  process.exit(2);
}
console.log('\nvalidation ok');

if (WRITE) {
  const backup = SAVE.replace(/\.json$/, '.pre-battalion.json');
  if (!fs.existsSync(backup)) fs.copyFileSync(SAVE, backup);
  fs.writeFileSync(SAVE, JSON.stringify(save, null, 2));
  console.log('wrote', SAVE, '| backup', backup);
} else {
  console.log('dry run — pass --write to apply');
}
