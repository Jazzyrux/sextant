#!/usr/bin/env node
/* STARNET COUNTRY ROOMS — one office per service, not an open space.
 *
 * The country floors currently hold ONE 9x6 room ("FACTION · AF"). The city
 * model says a country floor is diegetic: a chief's office, one room per role,
 * the acquisition unit, the integration room, the night shift, a meeting room,
 * JARVIS, rest, training — and now an atrium with a fountain and amusements.
 *
 * This migration REBUILDS each of the 224 office floors around a central
 * corridor and re-homes the props that already exist (matched by agentId, then
 * by their old room). It invents NO data: room names and role rooms come from
 * the station's factions and the city model; furniture is decor, not a claim.
 * The 8 facilities, 4 forums, 2 cores and the home floor are untouched.
 *
 * Layout (country floor, 12x10 rooms):
 *   y  3..12   9 rooms        BUREAU · 9 RÔLES
 *   y 13..14   corridor
 *   y 15..24   9 rooms        CONNECTEURS · UNITÉ · ÉQUIPE · NUIT ·
 *                             CONCERTATION · JARVIS · REPOS · ENTRAÎNEMENT · ATRIUM
 * x = 3 + i*14, width 12 (gap 2), i = 0..8
 *
 * Support floors (FORGE/GLOBAL/NUIT/EU) get 7 rooms: bureau, concertation,
 * JARVIS, repos, entraînement, atrium, quart de nuit.
 *
 * Usage:
 *   node services/starnet/migrations/buildCountryRooms.mjs            # report only
 *   node services/starnet/migrations/buildCountryRooms.mjs --write    # write country-station-rooms.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readJson as readJsonText } from '../../shared/readers.js';

function readJson(file) {
  try {
    return readJsonText(file);
  } catch (error) {
    fail(`illisible : ${file} (${error.message})`);
  }
}

const require = createRequire(import.meta.url);
const WM = require('../../../starnet-harness/frontend/app/worldmodel.js');

const ROOT = process.cwd();
const SOURCE_ARG = process.argv.find((arg) => arg.startsWith('--source='));
const DEFAULT_SOURCE = path.resolve(ROOT, '.starnet-workspace/country-station.json');
const SAVE = SOURCE_ARG ? path.resolve(ROOT, SOURCE_ARG.split('=').slice(1).join('=')) : (fs.existsSync(DEFAULT_SOURCE) ? DEFAULT_SOURCE : path.resolve(ROOT, '.starnet-workspace/agent.save.json'));
const FACTIONS = path.resolve(ROOT, '.gev/agents/factions.json');
const OUT = path.resolve(ROOT, '.starnet-workspace/country-station-rooms.json');
const REPORT = path.resolve(ROOT, '.gev/starnet/country-rooms-report.json');
const WRITE = process.argv.includes('--write');

const SUPPORT = new Set(['EU', 'FORGE', 'GLOBAL', 'NUIT']);
const ROOM_W = 12;
const ROOM_H = 10;
const PITCH = 14;
const ROW_TOP = 2;      // top rooms: 2..11, then the 1-tile wall/threshold row
const ROW_BOTTOM = 16;  // threshold row 15, bottom rooms 16..25
const CORRIDOR_Y = 13;
const FLOOR_W = 130;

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

const STYLE_BY_KIND = {
  bridge: { floorStyle: 'cobalt', floorMat: 'panel', wallStyle: 'cobalt' },
  lab: { floorStyle: 'sterile', floorMat: 'tile', wallStyle: 'sterile' },
  factory: { floorStyle: 'rust', floorMat: 'cargo', wallStyle: 'rust' },
  quarters: { floorStyle: 'verdant', floorMat: 'plank', wallStyle: 'verdant' },
  corridor: { floorStyle: 'corridor', floorMat: 'runner', wallStyle: 'corridor' },
};

/* What each room is furnished with. Types are real catalog props; `null` in a
   slot means "skip", so a small room degrades instead of overflowing. */
const DECOR = {
  office: [
    ['bridge_tacticaltable', 4, 2],
    ['screens', 2, 1],
    ['desk', 2, 1],
    ['plant', 1, 1],
    ['deskterminal', 1, 1],
  ],
  lab: [
    ['desk', 2, 1],
    ['deskterminal', 1, 1],
    ['plant', 1, 1],
    ['shelf', 2, 1],
  ],
  factory: [
    ['workbench', 2, 1],
    ['fabricator', 2, 1],
    ['industrial_supplycart', 1, 1],
    ['crate', 1, 1],
  ],
  meeting: [
    ['longtable', 3, 2],
    ['chair', 1, 1],
    ['chair', 1, 1],
    ['screens', 2, 1],
    ['whiteboard', 2, 1],
  ],
  jarvis: [
    ['console', 2, 1],
    ['screens', 2, 1],
    ['comms_dish', 1, 1],
    ['gigs_servercart', 1, 1],
  ],
  rest: [
    ['couch', 2, 1],
    ['rug_large', 3, 2],
    ['lowtable', 2, 1],
    ['tv', 2, 1],
    ['fishtank', 2, 1],
    ['plant', 1, 1],
  ],
  training: [
    ['punchbag', 1, 1],
    ['benchpress', 2, 1],
    ['industrial_locker', 2, 1],
    ['industrial_bench', 2, 1],
  ],
  atrium: [
    ['fountain', 3, 2],
    ['arcade', 1, 1],
    ['pinball', 1, 2],
    ['quarters_pooltable', 2, 1],
    ['jukebox', 1, 1],
    ['coffee', 1, 1],
    ['industrial_bench', 2, 1],
    ['industrial_bench', 2, 1],
    ['tallplant', 1, 1],
    ['monstera', 1, 1],
    ['terrarium', 1, 1],
  ],
  night: [
    ['desk', 2, 1],
    ['deskterminal', 1, 1],
    ['coffee', 1, 1],
    ['plant', 1, 1],
  ],
  unit: [
    ['desk', 2, 1],
    ['workbench', 2, 1],
    ['crate', 1, 1],
    ['plant', 1, 1],
  ],
  team: [
    ['longtable', 3, 2],
    ['chair', 1, 1],
    ['chair', 1, 1],
    ['whiteboard', 2, 1],
    ['shelf', 2, 1],
  ],
};

function fail(message) {
  console.error('REFUS : ' + message);
  process.exit(1);
}
function codeOf(name) {
  const parts = String(name || '').split('·');
  return (parts.length > 1 ? parts.pop() : '').trim().toUpperCase();
}
function countryName(code) { return String(factions[code]?.name || code).trim(); }

const raw = readJson(SAVE);
const save = raw && raw.doc ? raw : { doc: { station: raw } };
const station = save?.doc?.station;
if (!station || !station.rooms || !Array.isArray(station.order)) fail('agent.save.json n’a pas de doc.station');
const factions = readJson(FACTIONS).factions || {};

const rooms = station.rooms;
const order = station.order;
const originalProps = station.props || [];
const officeIds = order.filter((id) => /^(FACTION|SUPPORT) · /.test(String(rooms[id]?.name || '')));
const countryIds = officeIds.filter((id) => !SUPPORT.has(codeOf(rooms[id].name)));
const supportIds = officeIds.filter((id) => SUPPORT.has(codeOf(rooms[id].name)));
if (countryIds.length !== 220 || supportIds.length !== 4) {
  fail(`attendu 220 bureaux pays + 4 support, trouvé ${countryIds.length} + ${supportIds.length}`);
}
if (station.meta?.countryRooms === true || station.meta?.city?.countryRooms === true) {
  console.log('déjà migré : les étages pays ont leurs salles.');
  process.exit(0);
}

let nid = Number(station._nid) || 0;
let pid = (station.props || []).reduce((max, prop) => Math.max(max, Number(String(prop.id).replace(/\D/g, '')) || 0), 0);

function newRoomId() {
  let id;
  do { id = 'r' + (++nid); } while (rooms[id]);
  return id;
}
function newPropId() { return 'p' + (++pid); }

function roomRecord(id, kind, name, rect, level, extra = {}) {
  const style = STYLE_BY_KIND[kind] || STYLE_BY_KIND.lab;
  return {
    id,
    kind,
    name,
    rects: [rect],
    floorStyle: extra.floorStyle || style.floorStyle,
    floorMat: extra.floorMat || style.floorMat,
    wallStyle: extra.wallStyle || style.wallStyle,
    wallMat: null,
    hullStyle: null,
    hullMat: null,
    tier: 0,
    floorPaint: {},
    level,
    ...extra,
  };
}

/* occupancy per room: props may not overlap, block the door band or the aisle */
function makeGrid(rect) {
  const w = rect.x2 - rect.x1 + 1;
  const h = rect.y2 - rect.y1 + 1;
  const cells = new Array(w * h).fill(false);
  const blocked = (x, y) => {
    const gx = x - rect.x1;
    const gy = y - rect.y1;
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return true;
    return cells[gy * w + gx];
  };
  const mark = (x, y, pw, ph, value) => {
    for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
      const gx = x - rect.x1 + i;
      const gy = y - rect.y1 + j;
      if (gx >= 0 && gy >= 0 && gx < w && gy < h) cells[gy * w + gx] = value;
    }
  };
  return { rect, w, h, blocked, mark };
}

function reserveRoomLines(grid, kind) {
  const { rect } = grid;
  // both long walls are kept clear: a room on the north row opens on its bottom
  // edge, a room on the south row opens on its top edge.
  for (let x = rect.x1; x <= rect.x2; x++) {
    grid.mark(x, rect.y1, 1, 1, true);
    grid.mark(x, rect.y2, 1, 1, true);
  }
  const aisleX = rect.x1 + Math.floor((rect.x2 - rect.x1) / 2) - 1;
  for (let y = rect.y1; y <= rect.y2; y++) { grid.mark(aisleX, y, 2, 1, true); }
}
function place(grid, type, w, h, prop) {
  const { rect } = grid;
  for (let y = rect.y1 + 1; y + h - 1 <= rect.y2 - 1; y++) {
    for (let x = rect.x1 + 1; x + w - 1 <= rect.x2 - 1; x++) {
      let free = true;
      for (let j = 0; j < h && free; j++) for (let i = 0; i < w; i++) {
        if (grid.blocked(x + i, y + j)) { free = false; break; }
      }
      if (!free) continue;
      grid.mark(x, y, w, h, true);
      const out = { id: newPropId(), t: type, x, y, w, h, level: prop.level };
      if (prop.agentId) out.agentId = prop.agentId;
      if (prop.label) out.label = prop.label;
      return out;
    }
  }
  return null;
}

function furnish(grid, kind, level, target) {
  const list = DECOR[kind] || DECOR.lab;
  const added = [];
  for (const [type, w, h] of list) {
    const prop = { level };
    const out = place(grid, type, w, h, prop);
    if (out) added.push(out);
  }
  return added;
}

const corridors = order.filter((id) => rooms[id]?.kind === 'corridor');
const elevators = order.filter((id) => rooms[id]?.kind === 'elevator');
if (corridors.length !== 8 || elevators.length !== 8) fail('couloirs/ascenseurs de service introuvables');

/* ---- capture the old floors before anything moves ---- */
const oldByLevel = new Map();
for (const id of officeIds) oldByLevel.set(Number(rooms[id].level) || 0, { id, room: { ...rooms[id], rects: (rooms[id].rects || []).map((r) => ({ ...r })) } });
const oldProps = new Map();
for (const prop of station.props || []) {
  const level = Number(prop.level) || 0;
  const entry = oldByLevel.get(level);
  if (!entry) continue;
  if (!oldProps.has(level)) oldProps.set(level, []);
  oldProps.get(level).push(prop);
}

const roomsByLevel = new Map();
const propTargets = new Map();
const decorProps = [];
let created = 0;
let decorAdded = 0;

for (const [level, entry] of [...oldByLevel.entries()].sort((a, b) => a[0] - b[0])) {
  const code = codeOf(entry.room.name);
  const isSupport = SUPPORT.has(code);
  const country = isSupport ? code : countryName(code);
  const roleKeys = isSupport ? [] : Object.keys(factions[code]?.roles || ROLE_LABELS);
  const roleList = (roleKeys.length ? roleKeys : []).map((key) => ({ key, label: ROLE_LABELS[key] || key.toUpperCase() }));

  const plan = [];
  plan.push({ key: 'office', kind: 'bridge', name: entry.room.name });
  for (const role of roleList) plan.push({ key: 'role:' + role.key, kind: 'lab', name: `${code} · ${role.label}` });
  if (!isSupport) {
    plan.push({ key: 'unit', kind: 'factory', name: `${code} · UNITÉ D’ACQUISITION` });
    plan.push({ key: 'team', kind: 'lab', name: `${code} · INTÉGRATION` });
    plan.push({ key: 'night', kind: 'lab', name: `${code} · QUART DE NUIT` });
  }
  plan.push({ key: 'meeting', kind: 'bridge', name: `${code} · CONCERTATION` });
  plan.push({ key: 'jarvis', kind: 'lab', name: `${code} · ANNEXE JARVIS` });
  plan.push({ key: 'rest', kind: 'quarters', name: `${code} · REPOS`, floorMat: 'soft' });
  plan.push({ key: 'training', kind: 'factory', name: `${code} · ENTRAÎNEMENT` });
  plan.push({ key: 'atrium', kind: 'quarters', name: `${code} · ATRIUM · FONTAINE`, floorStyle: 'verdant', floorMat: 'turf', wallStyle: 'verdant' });
  if (isSupport) plan.push({ key: 'night', kind: 'lab', name: `${code} · QUART DE NUIT` });

  /* geometry: 9 + 9 country rooms, 4 + 3 support rooms, centered */
  const startX = isSupport ? 38 : 3;
  const topCount = isSupport ? 4 : 9;
  const top = plan.slice(0, topCount);
  const bottom = plan.slice(topCount);
  const createdRooms = [];
  top.forEach((item, i) => {
    const rect = { x1: startX + i * PITCH, y1: ROW_TOP, x2: startX + i * PITCH + ROOM_W - 1, y2: ROW_TOP + ROOM_H - 1 };
    createdRooms.push({ item, rect, slot: i });
  });
  bottom.forEach((item, i) => {
    const rect = { x1: startX + i * PITCH, y1: ROW_BOTTOM, x2: startX + i * PITCH + ROOM_W - 1, y2: ROW_BOTTOM + ROOM_H - 1 };
    createdRooms.push({ item, rect, slot: top.length + i });
  });

  const corridorRect = {
    x1: Math.min(...createdRooms.map((r) => r.rect.x1)),
    y1: CORRIDOR_Y,
    x2: Math.max(...createdRooms.map((r) => r.rect.x2)),
    y2: CORRIDOR_Y + 1,
  };
  const corridorId = newRoomId();
  rooms[corridorId] = roomRecord(corridorId, 'corridor', `${code} · COULOIR`, corridorRect, level);
  created++;
  const levelRooms = [corridorId];

  const keyToRoom = new Map();
  for (const entryRoom of createdRooms) {
    const item = entryRoom.item;
    let id;
    if (item.key === 'office') id = entry.id;
    else { id = newRoomId(); created++; }
    rooms[id] = roomRecord(id, item.kind, item.name, entryRoom.rect, level, item.floorMat ? { floorMat: item.floorMat } : {});
    keyToRoom.set(item.key, id);
    levelRooms.push(id);
  }

  /* A 2-tile THRESHOLD between every room and the corridor. Without it the room
     and the corridor share a 12-tile seam and the bake opens the whole frontage
     (an open space). The threshold is a real little corridor room: the room's
     wall is solid except for a 2-tile doorway, and the corridor is entered the
     same way — a door, not a missing wall. */
  for (const entryRoom of createdRooms) {
    const rect = entryRoom.rect;
    const x1 = rect.x1 + Math.floor(ROOM_W / 2) - 1;
    const y = rect.y1 === ROW_TOP ? CORRIDOR_Y - 1 : ROW_BOTTOM - 1;
    const sasId = newRoomId();
    const sas = { x1, y1: y, x2: x1 + 1, y2: y };
    rooms[sasId] = roomRecord(sasId, 'corridor', `${code} · SEUIL`, sas, level);
    levelRooms.push(sasId);
    created++;
  }
  roomsByLevel.set(level, levelRooms);

  /* re-home the props that already exist on this floor */
  const gridByRoom = new Map();
  const gridFor = (id) => {
    if (!gridByRoom.has(id)) {
      const g = makeGrid(rooms[id].rects[0]);
      if (rooms[id].kind !== 'corridor') reserveRoomLines(g, rooms[id].kind);
      else for (let x = g.rect.x1; x <= g.rect.x2; x++) g.mark(x, g.rect.y1, 1, 1, true);
      gridByRoom.set(id, g);
    }
    return gridByRoom.get(id);
  };
  const targetFor = (prop) => {
    const aid = String(prop.agentId || '');
    const m = aid.match(/-role-([a-z-]+)$/);
    if (m && keyToRoom.has('role:' + m[1])) return keyToRoom.get('role:' + m[1]);
    if (aid === `faction-${code.toLowerCase()}` || aid === `support-${code.toLowerCase()}`) return keyToRoom.get('office');
    return keyToRoom.get('office');
  };

  for (const prop of oldProps.get(level) || []) {
    const targetId = targetFor(prop);
    const grid = gridFor(targetId);
    const out = place(grid, prop.t, Number(prop.w) || 1, Number(prop.h) || 1, { level, agentId: prop.agentId, label: prop.label });
    if (out) {
      out.id = prop.id; // keep the prop's identity
      propTargets.set(prop.id, out);
    }
  }

  /* furnish every new room — decor, never a claim about the world */
  for (const [key, id] of keyToRoom.entries()) {
    const grid = gridFor(id);
    const kind = key === 'office' ? 'office' : key === 'atrium' ? 'atrium' : key.startsWith('role:') ? 'lab' : key;
    const addedProps = furnish(grid, DECOR[kind] ? kind : 'lab', level, {});
    for (const p of addedProps) { decorProps.push(p); decorAdded++; }
  }

  /* corridor life: planters and a bench on the north row, the south row stays a
     clear walking lane (the corridor is 2 tiles tall, so the generic allocator's
     wall margin would never fit anything there). */
  for (let x = corridorRect.x1 + 4; x <= corridorRect.x2 - 5; x += 23) {
    decorProps.push({ id: newPropId(), t: 'industrial_planter', x, y: corridorRect.y1, w: 2, h: 1, level });
    decorProps.push({ id: newPropId(), t: 'industrial_bench', x: x + 9, y: corridorRect.y1, w: 2, h: 1, level });
    decorAdded += 2;
  }
}

/* ---- rebuild the order: home, every office floor, then the rest untouched ---- */
const specialIds = order.filter((id) => !officeIds.includes(id));
const homeId = station.meta?.spawnRoomId || 'r1';
if (!rooms[homeId]) fail('salle d’accueil introuvable');
const newOrder = [homeId];
for (const level of [...roomsByLevel.keys()].sort((a, b) => a - b)) {
  newOrder.push(...roomsByLevel.get(level));
}
for (const id of specialIds) if (id !== homeId) newOrder.push(id);
if (new Set(newOrder).size !== newOrder.length) fail('ordre : doublon de salle');

/* ---- rebuild props: re-homed props, untouched special floors, this run's decor ---- */
const seen = new Set();
const assembled = [];
const push = (p) => { if (p && !seen.has(p.id)) { seen.add(p.id); assembled.push(p); } };
for (const p of propTargets.values()) push(p);
for (const p of originalProps) {
  if (propTargets.has(p.id)) continue;
  if (oldByLevel.has(Number(p.level) || 0)) continue; // its old room is gone
  push(p);
}
for (const p of decorProps) push(p);
station.props = assembled;

station._nid = nid;
station.order = newOrder;
station.meta = station.meta || {};
station.meta.levels = Math.max(...newOrder.map((id) => Number(rooms[id].level) || 0)) + 1;
station.meta.countryRooms = true;
station.meta.name = 'STARNET · CITÉ DES PAYS — 18 SALLES PAR ÉTAGE';
  station.meta.city = {
    countryRooms: true,
  ...(station.meta.city || {}),
  version: 5,
  builtAt: new Date().toISOString(),
  floors: station.meta.levels,
  roomsPerCountryFloor: 18,
  roomsPerSupportFloor: 7,
  corridors: corridors.length,
  elevators: elevators.length,
  levelNames: station.meta.levelNames,
  floorsMode: 'rooms-around-a-corridor',
};

/* ---- validation ---- */
let bad = 0;
const byLevel = new Map();
for (const id of station.order) {
  const room = rooms[id];
  if (!room) { bad++; continue; }
  const level = Number(room.level) || 0;
  if (!byLevel.has(level)) byLevel.set(level, []);
  byLevel.get(level).push(id);
}
const propByLevel = new Map();
for (const prop of station.props) {
  const level = Number(prop.level) || 0;
  if (!propByLevel.has(level)) propByLevel.set(level, []);
  propByLevel.get(level).push(prop);
}
for (const [level, props] of propByLevel) {
  const list = byLevel.get(level) || [];
  for (const prop of props) {
    const inside = list.some((id) => (rooms[id].rects || []).some((r) => prop.x >= r.x1 && prop.x <= r.x2 && prop.y >= r.y1 && prop.y <= r.y2));
    if (!inside) { bad++; if (bad < 6) console.error('hors salle :', prop.id, prop.t, 'niveau', level, prop.x, prop.y); }
  }
}
if (bad) fail(`${bad} meuble(s) hors salle après migration`);

let overlaps = 0;
for (const props of propByLevel.values()) {
  for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) {
    const a = props[i], b = props[j];
    if (a.x < b.x + (Number(b.w) || 1) && b.x < a.x + (Number(a.w) || 1) &&
        a.y < b.y + (Number(b.h) || 1) && b.y < a.y + (Number(a.h) || 1)) overlaps++;
  }
}
if (overlaps) fail(`${overlaps} paire(s) de meubles se chevauchent`);

let world;
try { world = WM.deserialize(station); }
catch (error) { fail('le modèle refuse la station : ' + error.message); }
const levels = world.levels();
if (levels.count !== station.meta.levels) fail(`niveaux incohérents : ${levels.count} vs ${station.meta.levels}`);
const floor1 = (byLevel.get(1) || []).length; // 18 rooms + 18 thresholds + the corridor
const floor224 = (byLevel.get(224) || []).length; // 7 rooms + 7 thresholds + the corridor
if (floor1 !== 37) fail(`étage 1 : ${floor1} salles au lieu de 18 salles + 18 seuils + couloir`);
if (floor224 !== 15) fail(`étage 224 (support) : ${floor224} salles au lieu de 7 salles + 7 seuils + couloir`);

const report = {
  asOf: new Date().toISOString(),
  levels: levels.count,
  rooms: newOrder.length,
  props: station.props.length,
  propsAdded: decorAdded,
  countries: countryIds.length,
  support: supportIds.length,
  roomsPerCountryFloor: 18,
  roomsPerSupportFloor: 7,
  roomLevels: Object.fromEntries([...byLevel.entries()].slice(0, 6).map(([k, v]) => [k, v.length])),
  fountain: station.props.filter((p) => p.t === 'fountain').length,
  arcade: station.props.filter((p) => p.t === 'arcade' || p.t === 'pinball' || p.t === 'quarters_pooltable').length,
};
console.log(JSON.stringify(report, null, 2));
if (WRITE) {
  fs.writeFileSync(OUT, JSON.stringify(station));
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log('écrit : ' + OUT);
  console.log('écrit : ' + REPORT);
} else {
  console.log('(rapport seul — relancer avec --write pour produire country-station-rooms.json)');
}
