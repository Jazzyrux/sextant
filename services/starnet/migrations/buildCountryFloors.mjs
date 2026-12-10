#!/usr/bin/env node
/* STARNET COUNTRY FLOORS — one floor per country office, no invented room.
 *
 * The battalion tower packed 28 country offices on each of 8 floors. The owner
 * never asked for 8 floors: the city has 224 country/support offices, so the
 * station must have one floor per office. This migration only REDISTRIBUTES the
 * 255 rooms and 2 767 props that already exist:
 *
 *   level 0            HOME · ACCUEIL
 *   levels 1..224      one country/support office per level (220 countries + 4 support)
 *   levels 225..232    the 8 real facilities (ML/MCP, training, rest, archives,
 *                      infirmary, forge, observatory, plaza), each with one of the
 *                      8 existing corridors and one of the 8 existing elevators
 *   levels 233..236    the 4 forums
 *   levels 237..238    JARVIS and ULTRON cores
 *
 * Every office is moved to the same 9x6 rectangle; its props shift with it and
 * carry its level. Facilities, forums and cores keep their coordinates. No room
 * is cloned, no prop is invented, and the total stays 255 rooms / 2 767 props.
 *
 * Usage:
 *   node services/starnet/migrations/buildCountryFloors.mjs            # report only
 *   node services/starnet/migrations/buildCountryFloors.mjs --write    # write country-station.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { readJson as readJsonText } from '../../shared/readers.js';

function readJson(file) {
  try {
    return readJsonText(file);
  } catch (error) {
    fail(`illisible : ${file} (${error.message})`);
  }
}

const ROOT = process.cwd();
const SAVE = path.resolve(ROOT, '.starnet-workspace/agent.save.json');
const FACTIONS = path.resolve(ROOT, '.gev/agents/factions.json');
const OUT = path.resolve(ROOT, '.starnet-workspace/country-station.json');
const REPORT = path.resolve(ROOT, '.starnet-workspace/country-floors-report.json');
const WRITE = process.argv.includes('--write');

const OFFICE = { x1: 24, y1: 0, x2: 32, y2: 5 };
const SPECIAL = new Set(['EU', 'FORGE', 'GLOBAL', 'NUIT']);
const FACILITIES = [
  'SALLE ML / MCP',
  'CENTRE D’ENTRAÎNEMENT',
  'QUARTIERS DE REPOS',
  'ARCHIVES',
  'INFIRMERIE',
  'FORGE / FABRICATION',
  'OBSERVATOIRE',
  'PLAZA / COULOIRS',
];

function fail(message) {
  console.error('REFUS : ' + message);
  process.exit(1);
}
function codeOf(name) {
  return String(name || '').split('·').pop().trim().toUpperCase();
}
function contains(rect, prop) {
  return prop.x >= rect.x1 && prop.x <= rect.x2 && prop.y >= rect.y1 && prop.y <= rect.y2;
}
function shiftPaint(room, dx, dy) {
  if (!dx && !dy) return;
  if (!room.floorPaint || typeof room.floorPaint !== 'object') return;
  const next = {};
  for (const key of Object.keys(room.floorPaint)) {
    const [x, y] = key.split(',').map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    next[`${x + dx},${y + dy}`] = room.floorPaint[key];
  }
  room.floorPaint = next;
}
function truncate(text, max) {
  return String(text).slice(0, max);
}

const save = readJson(SAVE);
const station = save && save.doc && save.doc.station;
if (!station || !station.rooms || !Array.isArray(station.order)) fail('agent.save.json n’a pas de doc.station');
const rooms = station.rooms;
const order = station.order;
if (station.meta && station.meta.city && station.meta.city.countryFloors === true) {
  console.log('déjà migré : un étage par bureau pays.');
  process.exit(0);
}

const factions = (readJson(FACTIONS).factions) || {};
const countryName = (code) => String(factions[code]?.name || code).trim();

const officeIds = order.filter((id) => /^(FACTION|SUPPORT) · /.test(rooms[id]?.name || ''));
const countryIds = officeIds.filter((id) => !SPECIAL.has(codeOf(rooms[id].name)));
const supportIds = officeIds.filter((id) => SPECIAL.has(codeOf(rooms[id].name)));
if (countryIds.length !== 220 || supportIds.length !== 4) {
  fail(`attendu 220 bureaux pays + 4 support, trouvé ${countryIds.length} + ${supportIds.length}`);
}

const facilityIds = FACILITIES.map((name) => order.find((id) => rooms[id]?.name === name));
if (facilityIds.some((id) => !id)) fail('un service réel manque : ' + FACILITIES.filter((_, i) => !facilityIds[i]).join(', '));
const forumIds = order
  .filter((id) => /^FORUM [A-D]$/.test(rooms[id]?.name || ''))
  .sort((left, right) => String(rooms[left].name).localeCompare(String(rooms[right].name), 'fr'));
if (forumIds.length !== 4) fail('attendu 4 forums, trouvé ' + forumIds.length);
const coreIds = order
  .filter((id) => /^(JARVIS|ULTRON) · CŒUR$/.test(rooms[id]?.name || ''))
  .sort((left, right) => String(rooms[left].name).localeCompare(String(rooms[right].name), 'fr'));
if (coreIds.length !== 2) fail('attendu 2 cœurs JARVIS/ULTRON, trouvé ' + coreIds.length);
const corridorIds = order.filter((id) => rooms[id]?.kind === 'corridor');
const elevatorIds = order.filter((id) => rooms[id]?.kind === 'elevator');
if (corridorIds.length !== 8 || elevatorIds.length !== 8) {
  fail(`attendu 8 couloirs + 8 ascenseurs, trouvé ${corridorIds.length} + ${elevatorIds.length}`);
}
const homeId = station.meta?.spawnRoomId || 'r1';
if (!rooms[homeId]) fail('salle d’accueil introuvable');

countryIds.sort((left, right) => countryName(codeOf(rooms[left].name)).localeCompare(countryName(codeOf(rooms[right].name)), 'fr'));
supportIds.sort((left, right) => codeOf(rooms[left].name).localeCompare(codeOf(rooms[right].name), 'fr'));
const officeOrder = [...countryIds, ...supportIds];

const assign = new Map();
const levelNames = [];
levelNames[0] = 'ACCUEIL · STARNET';
assign.set(homeId, { level: 0 });

officeOrder.forEach((id, index) => {
  const level = index + 1;
  const room = rooms[id];
  const old = room.rects && room.rects[0] ? room.rects[0] : OFFICE;
  const dx = OFFICE.x1 - old.x1;
  const dy = OFFICE.y1 - old.y1;
  const code = codeOf(room.name);
  const label = SPECIAL.has(code) ? `SUPPORT · ${code}` : `PAYS · ${countryName(code).toUpperCase()}`;
  levelNames[level] = truncate(label, 40);
  assign.set(id, { level, dx, dy, office: true });
});

const FACILITY_LEVEL = 225;
facilityIds.forEach((id, index) => {
  const level = FACILITY_LEVEL + index;
  levelNames[level] = truncate('SERVICE · ' + rooms[id].name, 40);
  assign.set(id, { level });
});
const FORUM_LEVEL = 233;
forumIds.forEach((id, index) => {
  const level = FORUM_LEVEL + index;
  levelNames[level] = truncate('FORUM · ' + rooms[id].name.replace(/^FORUM /, ''), 40);
  assign.set(id, { level });
});
const CORE_LEVEL = 237;
coreIds.forEach((id, index) => {
  const level = CORE_LEVEL + index;
  levelNames[level] = truncate('CŒUR · ' + rooms[id].name.replace(/ · CŒUR$/, ''), 40);
  assign.set(id, { level });
});
corridorIds.forEach((id, index) => {
  assign.set(id, { level: FACILITY_LEVEL + index });
  rooms[id].name = `COULOIR · SERVICE ${String(index + 1).padStart(2, '0')}`;
});
elevatorIds.forEach((id, index) => {
  assign.set(id, { level: FACILITY_LEVEL + index });
  rooms[id].name = `ASCENSEUR · SERVICE ${String(index + 1).padStart(2, '0')}`;
});

if (assign.size !== order.length) fail(`toutes les salles ne sont pas affectées : ${assign.size}/${order.length}`);
const levelCount = levelNames.length;
if (levelCount !== 239) fail('attendu 239 niveaux, calculé ' + levelCount);

// Every prop is matched to its OLD room before anything moves.
const oldRects = new Map();
const oldLevels = new Map();
for (const id of order) {
  oldRects.set(id, (rooms[id].rects || []).map((rect) => ({ ...rect })));
  oldLevels.set(id, Number(rooms[id].level) || 0);
}
const propRoom = new Map();
for (const prop of station.props || []) {
  const level = Number(prop.level) || 0;
  const rid = order.find((id) => oldLevels.get(id) === level && (oldRects.get(id) || []).some((rect) => contains(rect, prop)));
  if (!rid) fail('meuble hors salle : ' + prop.id + ' (' + prop.t + ')');
  propRoom.set(prop.id, rid);
}

// Apply the room moves.
for (const id of order) {
  const room = rooms[id];
  const move = assign.get(id);
  if (move.office) {
    const old = room.rects && room.rects[0] ? room.rects[0] : OFFICE;
    shiftPaint(room, OFFICE.x1 - old.x1, OFFICE.y1 - old.y1);
    room.rects = [{ ...OFFICE }];
  }
  room.level = move.level;
  if (!room.level) delete room.level;
}

// Apply the prop moves.
for (const prop of station.props || []) {
  const move = assign.get(propRoom.get(prop.id));
  if (!move) fail('salle introuvable pour le meuble ' + prop.id);
  prop.x += move.dx || 0;
  prop.y += move.dy || 0;
  prop.level = move.level;
  if (!prop.level) delete prop.level;
}

station.order = [
  homeId,
  ...officeOrder,
  ...facilityIds,
  ...forumIds,
  ...coreIds,
  ...corridorIds,
  ...elevatorIds,
];
station.meta = station.meta || {};
station.meta.levels = levelCount;
station.meta.levelNames = levelNames.slice();
station.meta.countryFloors = true;
station.meta.spawnRoomId = homeId;
station.meta.trunkRoomId = station.meta.trunkRoomId && rooms[station.meta.trunkRoomId] ? station.meta.trunkRoomId : homeId;
station.meta.name = 'STARNET · CITÉ DES PAYS — 224 ÉTAGES';
station.meta.city = {
  ...(station.meta.city || {}),
  version: 4,
  builtAt: new Date().toISOString(),
  floors: levelCount,
  cellsPerFloor: 1,
  countryFloors: levelCount - 1,
  countryBattalions: countryIds.length,
  specialCells: supportIds.length,
  cells: officeIds.length,
  cellRooms: officeIds.length,
  facilities: facilityIds.length,
  forums: forumIds.length,
  cores: coreIds.length,
  corridors: corridorIds.length,
  elevators: elevatorIds.length,
  levelNames,
  floorsMode: 'one-country-office-per-floor',
};

const roomLevels = {};
for (const id of station.order) {
  const level = Number(rooms[id].level) || 0;
  roomLevels[level] = (roomLevels[level] || 0) + 1;
}
const report = {
  asOf: new Date().toISOString(),
  levelCount,
  rooms: station.order.length,
  props: (station.props || []).length,
  countries: countryIds.length,
  support: supportIds.length,
  facilities: facilityIds.length,
  forums: forumIds.length,
  cores: coreIds.length,
  corridors: corridorIds.length,
  elevators: elevatorIds.length,
  firstLevels: levelNames.slice(0, 6),
  lastLevels: levelNames.slice(-6),
  roomsPerLevel: Object.fromEntries(Object.entries(roomLevels).slice(0, 12)),
};

console.log(JSON.stringify(report, null, 2));
if (WRITE) {
  fs.writeFileSync(OUT, JSON.stringify(station));
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log('écrit : ' + OUT);
  console.log('écrit : ' + REPORT);
} else {
  console.log('(rapport seul — relancer avec --write pour produire country-station.json)');
}
