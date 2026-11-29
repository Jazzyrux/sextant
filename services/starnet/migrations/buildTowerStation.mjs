#!/usr/bin/env node
/* STARNET TOWER MIGRATION — 8 floors, one elevator each, 28 offices per floor.
 *
 * Old compact station: 224 CELLULE rooms on a single deck + 8 facilities + 4 forums +
 * 2 cores + 6 corridors + HOME = 245 rooms, 1 000 props.
 *
 * New tower: the SAME 224 cells and the SAME desks/bays/agents, redistributed
 * 28 per floor, plus one elevator and one corridor per floor, one facility per floor,
 * the 4 forums on floors 1–4 and the 2 cores on floors 1 and 8.
 *     224 cells + 8 facilities + 4 forums + 2 cores + 8 corridors + 8 elevators + HOME
 *   = 255 rooms (the routing compiler's cap is 256).
 *
 * Rules:
 *   - room ids are preserved, so every bay/desk agent binding survives;
 *   - each cell moves as a 4×3 block and its 4 props translate with it;
 *   - facilities/forums/cores keep their 16×6 or 6×5 footprint and their props;
 *   - corridor decor is dropped (one floor light), elevator racks are added;
 *   - every room and prop gets a 0-based `level`;
 *   - no belts exist in the source station, so `doc.belts` stays empty.
 *
 * Usage:
 *   node services/starnet/migrations/buildTowerStation.mjs            # dry run
 *   node services/starnet/migrations/buildTowerStation.mjs --write    # backup + write
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SAVE = path.resolve(ROOT, '.starnet-workspace/agent.save.json');
const FLOORS = 8;
const CELLS_PER_FLOOR = 28;
const X0 = 24;                 // first office column
const CORRIDOR = { x1: 18, y1: 6, x2: 87, y2: 7 };
const LIFT = { x1: 88, y1: 0, x2: 93, y2: 7 };
const FACILITY = { x1: 24, y1: 8, x2: 39, y2: 13 };
const FORUM = { x1: 42, y1: 8, x2: 47, y2: 12 };
const CORE = { x1: 50, y1: 8, x2: 55, y2: 12 };
const FLOOR_NAMES = ['ACCUEIL', 'OPÉRATIONS', 'RECHERCHE', 'ARCHIVES', 'SANTÉ', 'FABRICATION', 'OBSERVATOIRE', 'DIRECTION'];

const write = process.argv.includes('--write');
if (!fs.existsSync(SAVE)) {
  console.error('missing save:', SAVE);
  process.exit(1);
}

const save = JSON.parse(fs.readFileSync(SAVE, 'utf8'));
const doc = save && save.doc && save.doc.station;
if (!doc || !doc.rooms || !Array.isArray(doc.order)) {
  console.error('save has no doc.station');
  process.exit(1);
}
if (doc.meta && doc.meta.city && doc.meta.city.tower) {
  console.log('already a tower — nothing to do');
  process.exit(0);
}

const rooms = doc.rooms;
const oldOrder = doc.order.slice();
const oldProps = Array.isArray(doc.props) ? doc.props.slice() : [];
const roomOfProp = new Map();

function contains(r, p) {
  return p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2;
}
for (const p of oldProps) {
  const rid = oldOrder.find(id => (rooms[id].rects || []).some(r => contains(r, p)));
  if (rid) roomOfProp.set(p.id, rid);
}

const byName = name => oldOrder.find(id => rooms[id].name === name);
const cells = oldOrder.filter(id => /^CELLULE\s/.test(rooms[id].name || ''));
const facilities = oldOrder.filter(id => ['SALLE ML / MCP', 'CENTRE D’ENTRAÎNEMENT', 'QUARTIERS DE REPOS', 'ARCHIVES', 'INFIRMERIE', 'FORGE / FABRICATION', 'OBSERVATOIRE', 'PLAZA / COULOIRS'].includes(rooms[id].name));
const forums = oldOrder.filter(id => /^FORUM [A-D]$/.test(rooms[id].name || ''));
const cores = oldOrder.filter(id => /· CŒUR$/.test(rooms[id].name || ''));
const corridors = oldOrder.filter(id => rooms[id].kind === 'corridor');

if (cells.length !== 224) throw new Error('expected 224 cells, found ' + cells.length);
if (facilities.length !== 8) throw new Error('expected 8 facilities, found ' + facilities.length);
if (forums.length !== 4) throw new Error('expected 4 forums, found ' + forums.length);
if (cores.length !== 2) throw new Error('expected 2 cores, found ' + cores.length);
if (corridors.length < 6) throw new Error('expected at least 6 corridors, found ' + corridors.length);

// Deterministic office order: the alphabetical cell code, so a re-run is identical.
cells.sort((a, b) => String(rooms[a].name).localeCompare(String(rooms[b].name), 'fr'));

function cellRect(i) {
  const col = i % 14, row = Math.floor(i / 14);
  const x = X0 + col * 4 + Math.floor(col / 4) * 2;
  const y = row * 3;
  return { x1: x, y1: y, x2: x + 3, y2: y + 2 };
}
function movePropsOf(rid, dx, dy, level, out) {
  for (const p of oldProps) {
    if (roomOfProp.get(p.id) !== rid) continue;
    out.push(Object.assign({}, p, { x: p.x + dx, y: p.y + dy, level }));
  }
}
function translatePaint(rm, dx, dy) {
  if (!rm.floorPaint) return;
  const next = {};
  for (const k in rm.floorPaint) {
    const [x, y] = k.split(',').map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    next[(x + dx) + ',' + (y + dy)] = rm.floorPaint[k];
  }
  rm.floorPaint = next;
}
function placeRoom(rm, rect, level) {
  const old = rm.rects[0];
  const dx = rect.x1 - old.x1, dy = rect.y1 - old.y1;
  rm.rects = [{ x1: rect.x1, y1: rect.y1, x2: rect.x2, y2: rect.y2 }];
  rm.level = level;
  translatePaint(rm, dx, dy);
  return { dx, dy };
}

const nextProps = [];
const levelCounts = [];
let nid = Number(doc._nid) || (oldOrder.length + oldProps.length + 1);

// ---------- HOME: ground floor, untouched ----------
const home = byName('HOME');
if (!home) throw new Error('HOME room missing');
rooms[home].level = 0;
rooms[home].name = 'HOME · ACCUEIL';
for (const p of oldProps) if (roomOfProp.get(p.id) === home) nextProps.push(Object.assign({}, p, { level: 0 }));

// ---------- offices, 28 per floor ----------
for (let floor = 0; floor < FLOORS; floor++) {
  const slice = cells.slice(floor * CELLS_PER_FLOOR, (floor + 1) * CELLS_PER_FLOOR);
  levelCounts.push(slice.length);
  slice.forEach((rid, i) => {
    const rm = rooms[rid];
    const r = cellRect(i);
    const { dx, dy } = placeRoom(rm, r, floor);
    rm.name = String(rm.name).replace(/^CELLULE\s/, 'BUREAU ' + String(floor + 1).padStart(2, '0') + ' · ');
    movePropsOf(rid, dx, dy, floor, nextProps);
  });
}

// ---------- one facility per floor ----------
const facilityOrder = ['SALLE ML / MCP', 'CENTRE D’ENTRAÎNEMENT', 'QUARTIERS DE REPOS', 'ARCHIVES', 'INFIRMERIE', 'FORGE / FABRICATION', 'OBSERVATOIRE', 'PLAZA / COULOIRS'];
facilityOrder.forEach((name, floor) => {
  const rid = byName(name);
  const rm = rooms[rid];
  const { dx, dy } = placeRoom(rm, FACILITY, floor);
  movePropsOf(rid, dx, dy, floor, nextProps);
});

// ---------- forums on floors 1–4 ----------
forums.sort((a, b) => String(rooms[a].name).localeCompare(String(rooms[b].name), 'fr'));
forums.forEach((rid, i) => {
  const rm = rooms[rid];
  const { dx, dy } = placeRoom(rm, FORUM, i);
  movePropsOf(rid, dx, dy, i, nextProps);
});

// ---------- cores: JARVIS on 1, ULTRON on 8 ----------
const jarvis = cores.find(id => /JARVIS/.test(rooms[id].name));
const ultron = cores.find(id => /ULTRON/.test(rooms[id].name));
for (const [rid, floor] of [[jarvis, 0], [ultron, FLOORS - 1]]) {
  const rm = rooms[rid];
  const { dx, dy } = placeRoom(rm, CORE, floor);
  movePropsOf(rid, dx, dy, floor, nextProps);
}

// ---------- corridors: reuse six, add two ----------
for (let floor = 0; floor < FLOORS; floor++) {
  let rid = corridors[floor];
  let rm;
  if (rid) {
    rm = rooms[rid];
    // corridor decor is decorative and would collide with the new elevator run
    placeRoom(rm, CORRIDOR, floor);
  } else {
    rid = 'r' + (nid++);
    rm = {
      id: rid, kind: 'corridor', name: 'COULOIR', rects: [{ x1: CORRIDOR.x1, y1: CORRIDOR.y1, x2: CORRIDOR.x2, y2: CORRIDOR.y2 }],
      floorStyle: 'corridor', floorMat: 'spine', wallStyle: null, wallMat: null, hullStyle: null, hullMat: null, tier: 0, floorPaint: {}, level: floor
    };
    rooms[rid] = rm;
    doc.order.push(rid);
  }
  rm.name = 'COULOIR · É' + (floor + 1);
}

// ---------- elevators: one per floor, with a rack ----------
for (let floor = 0; floor < FLOORS; floor++) {
  const rid = 'r' + (nid++);
  rooms[rid] = {
    id: rid, kind: 'elevator', name: 'ASCENSEUR · É' + (floor + 1),
    rects: [{ x1: LIFT.x1, y1: LIFT.y1, x2: LIFT.x2, y2: LIFT.y2 }],
    floorStyle: 'cobalt', floorMat: 'panel', wallStyle: null, wallMat: null, hullStyle: null, hullMat: null, tier: 0, floorPaint: {}, level: floor
  };
  doc.order.push(rid);
  nextProps.push({ id: 'p' + (nid++), t: 'rack', x: LIFT.x1 + 2, y: LIFT.y1 + 2, w: 2, h: 1, level: floor });
}

doc.props = nextProps;
doc._nid = nid;
doc.meta = Object.assign({}, doc.meta, {
  name: 'STARNET · TOUR 8 ÉTAGES',
  levels: FLOORS,
  levelNames: FLOOR_NAMES.slice(),
  spawnRoomId: home,
  trunkRoomId: home,
});
doc.meta.city = Object.assign({}, doc.meta.city || {}, {
  version: 2,
  floors: FLOORS,
  cells: cells.length,
  cellsPerFloor: CELLS_PER_FLOOR,
  cellRooms: cells.length,
  elevators: FLOORS,
  corridors: FLOORS,
  facilities: facilities.length,
  forums: forums.length,
  cores: cores.length,
  desks: 224,
  bays: 224,
  assigned: 224,
  compact: false,
  tower: true,
  bounds: { w: 94, h: 14 },
  levelNames: FLOOR_NAMES.slice(),
});
doc.links = null;
if (!doc.belts || typeof doc.belts !== 'object') doc.belts = {};

// ---------- validation ----------
const errs = [];
if (Object.keys(rooms).length !== 255) errs.push('room count ' + Object.keys(rooms).length + ' != 255');
if (doc.order.length !== 255) errs.push('order count ' + doc.order.length + ' != 255');
if (levelCounts.some(n => n !== CELLS_PER_FLOOR)) errs.push('cells per floor: ' + levelCounts.join(','));
const bays = doc.props.filter(p => p.t === 'bay');
const desks = doc.props.filter(p => p.t === 'desk');
if (bays.length !== 224) errs.push('bays ' + bays.length);
if (desks.length < 224) errs.push('desks ' + desks.length);   // 224 offices + the hero's HOME desk
if (doc.props.some(p => !Number.isInteger(p.level) || p.level < 0 || p.level >= FLOORS)) errs.push('prop without a valid level');
for (const id of doc.order) {
  const rm = rooms[id];
  if (!Number.isInteger(rm.level) || rm.level < 0 || rm.level >= FLOORS) errs.push(id + ' without a valid level');
}
// no two rooms on the same floor may overlap
const perLevel = Array.from({ length: FLOORS }, () => []);
for (const id of doc.order) for (const r of rooms[id].rects) perLevel[rooms[id].level].push({ id, r });
for (let lv = 0; lv < FLOORS; lv++) {
  const list = perLevel[lv];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i].r, b = list[j].r;
    if (a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1) errs.push('overlap L' + (lv + 1) + ': ' + list[i].id + ' / ' + list[j].id);
  }
}
// every prop must stand inside a room on its own floor
for (const p of doc.props) {
  const ok = doc.order.some(id => rooms[id].level === p.level && rooms[id].rects.some(r => contains(r, p)));
  if (!ok) errs.push('prop outside its floor: ' + p.id + ' ' + p.t + ' @' + p.x + ',' + p.y + ' L' + (p.level + 1));
}

const summary = {
  rooms: Object.keys(rooms).length,
  props: doc.props.length,
  bays: bays.length,
  desks: desks.length,
  levels: FLOORS,
  cellsPerFloor: levelCounts,
  elevators: FLOORS,
};
console.log(JSON.stringify(summary, null, 2));

if (errs.length) {
  console.error('\nVALIDATION FAILED:\n - ' + errs.slice(0, 30).join('\n - '));
  if (errs.length > 30) console.error(' … ' + (errs.length - 30) + ' more');
  process.exit(2);
}
console.log('\nvalidation ok');

if (write) {
  const backup = SAVE.replace(/\.json$/, '.pre-tower.json');
  if (!fs.existsSync(backup)) fs.copyFileSync(SAVE, backup);
  save.doc.station = doc;
  fs.writeFileSync(SAVE, JSON.stringify(save, null, 2));
  console.log('wrote', SAVE, '| backup', backup);
} else {
  console.log('dry run — pass --write to apply');
}
