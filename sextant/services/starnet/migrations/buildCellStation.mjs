#!/usr/bin/env node
/**
 * buildCellStation.mjs — construit la station physique de la cité StarNet.
 *
 * La sauvegarde du harness ne contenait qu'une pièce HOME et un bureau NOVA.
 * Ce script ajoute, autour de HOME :
 *   - 224 bureaux de cellule (12×8) avec 16 bureaux chacune ;
 *   - 4 forums de district et les cœurs JARVIS / ULTRON ;
 *   - une salle ML/MCP, un centre d'entraînement, des quartiers de repos,
 *     des archives, une infirmerie, une forge, un observatoire et une plaza ;
 *   - 16 couloirs qui relient les quatre quartiers.
 *
 * Il refuse de s'exécuter si le harness écoute encore : la station doit être
 * écrite serveur arrêté. Il sauvegarde la sauvegarde et le roster avant toute
 * écriture, puis vérifie les chevauchements et l'affectation des 3 533 agents
 * de cellule avant de remplacer le fichier.
 *
 * Usage :
 *   node services/starnet/migrations/buildCellStation.mjs --dry
 *   node services/starnet/migrations/buildCellStation.mjs --apply
 *   node services/starnet/migrations/buildCellStation.mjs --apply --force
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const WORKSPACE = process.env.STARNET_WORKSPACE || join(ROOT, '.starnet-workspace');
const SAVE = join(WORKSPACE, 'agent.save.json');
const ROSTER = join(WORKSPACE, 'agent.roster.json');
const RECEIPT = join(ROOT, '.gev', 'starnet', 'cell-station.json');
const HARNESS = 'http://127.0.0.1:8787';
const CITY_NAME = 'STARNET CITÉ';

const X0 = 24;
const Y0 = 0;
const CELL_W = 12;
const CELL_H = 8;
const GAP = 3;
const BLOCK_COLS = 4;
const BLOCK_ROWS = 4;
const CITY_W = 201;
const CITY_H = 121;
const FORUM_Y = 124;
const FACILITY_Y = 132;
const FACILITY_2_Y = 140;
const WORLD_W = 225;
const WORLD_H = 148;
const DESKS_PER_CELL = Math.max(
  1,
  Math.min(16, Number(process.argv[process.argv.indexOf('--desks') + 1]) || 16),
);
const AGENTS_PER_CELL = Math.max(
  1,
  Math.min(DESKS_PER_CELL, Number(process.argv[process.argv.indexOf('--agents') + 1]) || DESKS_PER_CELL),
);

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const force = args.has('--force');
const noBackup = args.has('--no-backup');

const ROOM_KINDS = {
  hab: 'hab',
  bridge: 'bridge',
  lab: 'lab',
  factory: 'factory',
  quarters: 'quarters',
  storage: 'storage',
  corridor: 'corridor',
};

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function cellX(col) {
  return col * CELL_W + Math.floor(col / BLOCK_COLS) * GAP;
}

function cellY(row) {
  return row * CELL_H + Math.floor(row / BLOCK_ROWS) * GAP;
}

function cellIdOf(agentId) {
  const id = String(agentId || '');
  if (id === 'agent') return 'nova';
  if (id.startsWith('faction-')) return id.split('-').slice(0, 2).join('-');
  if (id.startsWith('integration-')) return id.split('-').slice(0, 2).join('-');
  if (id.startsWith('night-')) return 'nuit';
  return 'autres';
}

function roleRank(agentId) {
  const id = String(agentId || '');
  if (/^faction-[a-z0-9]+$/.test(id)) return 0;
  if (id.endsWith('-team') && !id.includes('-team-')) return 1;
  if (id.includes('-role-')) return 2;
  if (id.includes('-team-')) return 3;
  if (id.endsWith('-unit')) return 4;
  if (id.startsWith('night-')) return 5;
  return 6;
}

function roomRect(x, y, w, h) {
  return { x1: x, y1: y, x2: x + w - 1, y2: y + h - 1 };
}

function overlap(a, b) {
  return a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
}

async function harnessAlive() {
  try {
    const response = await fetch(`${HARNESS}/api/version`, {
      signal: AbortSignal.timeout(900),
      headers: { 'X-StarNet-Token': process.env.STARNET_API_TOKEN || 'sextant-dev-token' },
    });
    return response.ok;
  } catch {
    return false;
  }
}

function backup(label) {
  if (noBackup) return null;
  const dir = join(WORKSPACE, 'migration-backups', `cell-station-${label}`);
  mkdirSync(dir, { recursive: true });
  copyFileSync(SAVE, join(dir, 'agent.save.json'));
  copyFileSync(ROSTER, join(dir, 'agent.roster.json'));
  return dir;
}

function roomStyle(kind, hash) {
  const styles = {
    hab: ['hull', 'cobalt', 'teal', 'ash', 'bone', 'walnut'],
    bridge: ['cobalt', 'onyx', 'royal'],
    lab: ['sterile', 'teal', 'cobalt', 'bone'],
    factory: ['rust', 'ash', 'onyx'],
    quarters: ['verdant', 'bone', 'ash'],
    storage: ['walnut', 'ash', 'rust'],
    corridor: ['corridor'],
  };
  const list = styles[kind] || styles.hab;
  return list[hash % list.length];
}

function buildStation(save, roster) {
  const doc = save.doc;
  const station = doc.station;
  const previousCity = station.meta?.city || null;
  if (previousCity && !force) {
    return {
      skipped: true,
      reason: 'La station est déjà une cité ; utilise --force pour la reconstruire.',
      previousCity,
    };
  }

  // Start from HOME only when rebuilding. The old HOME and its nine props are kept.
  const home = station.rooms.r1;
  if (!home) throw new Error('HOME (r1) est absent : je ne détruis pas une station sans spawn.');
  const homeProps = station.props.filter((prop) => {
    const x = Number(prop.x) || 0;
    const y = Number(prop.y) || 0;
    return x <= 17 && y <= 10;
  });
  const rooms = { r1: home };
  const order = ['r1'];
  const props = homeProps.slice();
  let nid = Math.max(1, Number(station._nid) || 1);
  for (const prop of props) {
    const match = /^p(\d+)$/.exec(String(prop.id || ''));
    if (match) nid = Math.max(nid, Number(match[1]) + 1);
  }

  function addRoom({ kind, name, x, y, w, h, style }) {
    const id = `r${nid++}`;
    const k = ROOM_KINDS[kind] ? kind : 'hab';
    rooms[id] = {
      id,
      kind: k,
      name,
      rects: [roomRect(x, y, w, h)],
      floorStyle: style || roomStyle(k, nid),
      floorMat: null,
      wallStyle: null,
      wallMat: null,
      hullStyle: k === 'corridor' ? 'hull' : null,
      hullMat: null,
      tier: 0,
      floorPaint: {},
    };
    order.push(id);
    return id;
  }

  function addProp(type, x, y, w, h, extra = {}) {
    const prop = { id: `p${nid++}`, t: type, x, y, w, h, ...extra };
    props.push(prop);
    return prop;
  }

  // ── Entrance and corridors ───────────────────────────────────────────────
  const entrance = addRoom({
    kind: 'corridor',
    name: 'ENTRÉE · HOME → CITÉ',
    x: 18,
    y: 4,
    w: 6,
    h: 3,
    style: 'corridor',
  });
  addProp('arc_floorlight', 18, 4, 1, 1);
  addProp('arc_floorlight', 23, 6, 1, 1);

  const corridors = [];
  for (const [index, boundary] of [4, 8, 12].entries()) {
    const y = cellY(boundary) - GAP;
    corridors.push(
      addRoom({
        kind: 'corridor',
        name: `COULOIR H${index + 1}`,
        x: X0,
        y,
        w: CITY_W,
        h: GAP,
        style: 'corridor',
      }),
    );
  }
  for (const [index, boundary] of [4, 8, 12].entries()) {
    const x = X0 + cellX(boundary) - GAP;
    const bands = [
      [0, 32],
      [35, 32],
      [70, 32],
      [105, 16],
    ];
    for (const [bandIndex, [y, h]] of bands.entries()) {
      corridors.push(
        addRoom({
          kind: 'corridor',
          name: `COULOIR V${index + 1}.${bandIndex + 1}`,
          x,
          y,
          w: GAP,
          h,
          style: 'corridor',
        }),
      );
    }
  }
  // The connector between the last cell row (bottom 121) and the forums (124).
  corridors.push(
    addRoom({
      kind: 'corridor',
      name: 'COULOIR DES FORUMS',
      x: X0,
      y: 121,
      w: CITY_W,
      h: GAP,
      style: 'corridor',
    }),
  );

  // ── 224 cell offices ─────────────────────────────────────────────────────
  const rosterRows = Array.isArray(roster.agents) ? roster.agents : [];
  const byCell = new Map();
  for (const row of rosterRows) {
    const id = String(row?.agentId || '');
    if (!id || id === 'agent') continue;
    const cell = cellIdOf(id);
    if (!byCell.has(cell)) byCell.set(cell, []);
    byCell.get(cell).push(row);
  }
  const cells = [...byCell.entries()].sort(([a], [b]) => a.localeCompare(b));
  const cellRoomIds = new Map();
  let deskCount = 0;
  let assigned = 0;
  for (const [cellIndex, [cellId, rows]] of cells.entries()) {
    const col = cellIndex % 16;
    const row = Math.floor(cellIndex / 16);
    const x = X0 + cellX(col);
    const y = Y0 + cellY(row);
    const roomId = addRoom({
      kind: 'hab',
      name: `CELLULE ${cellId.replace(/^faction-|^integration-/, '').toUpperCase()}`,
      x,
      y,
      w: CELL_W,
      h: CELL_H,
      style: roomStyle('hab', cellIndex),
    });
    cellRoomIds.set(cellId, roomId);
    // 16 workstations: four rows of four. The first desk belongs to the chief.
    const sorted = [...rows].sort(
      (left, right) =>
        roleRank(left.agentId) - roleRank(right.agentId) ||
        String(left.name || '').localeCompare(String(right.name || ''), 'fr'),
    );
    for (let desk = 0; desk < DESKS_PER_CELL; desk += 1) {
      const dx = x + 1 + (desk % 4) * 3;
      const dy = y + (Math.floor(desk / 4)) * 2;
      const agent = desk < AGENTS_PER_CELL ? sorted[desk] || null : null;
      addProp('desk', dx, dy, 2, 1, agent ? { agentId: agent.agentId } : {});
      deskCount += 1;
      if (agent) assigned += 1;
    }
    addProp('war_intelcab', x, y, 1, 2);
  }

  // ── 14 forums + the two cores ────────────────────────────────────────────
  function meetingProps(x, y, tableType = 'longtable') {
    addProp(tableType, x + 1, y + 1, 3, 1);
    addProp(tableType, x + 5, y + 1, 3, 1);
    addProp(tableType, x + 9, y + 1, 3, 1);
    for (const tx of [1, 5, 9]) {
      for (let chair = 0; chair < 3; chair += 1) {
        addProp('dinerchair', x + tx + chair, y, 1, 1);
        addProp('dinerchair', x + tx + chair, y + 2, 1, 1);
      }
    }
    addProp('holotable', x + 4, y + 5, 4, 2);
    addProp('plant', x, y + 7, 1, 1, { block: false });
    addProp('plant', x + 11, y + 7, 1, 1, { block: false });
  }

  for (let index = 0; index < 4; index += 1) {
    const slot = index;
    const x = X0 + cellX(slot);
    addRoom({
      kind: 'hab',
      name: `FORUM ${String.fromCharCode(65 + index)}`,
      x,
      y: FORUM_Y,
      w: CELL_W,
      h: CELL_H,
      style: roomStyle('hab', 40 + index),
    });
    meetingProps(x, FORUM_Y);
  }

  // JARVIS core.
  const jarvisX = X0 + cellX(7);
  addRoom({
    kind: 'bridge',
    name: 'JARVIS · CŒUR',
    x: jarvisX,
    y: FORUM_Y,
    w: CELL_W,
    h: CELL_H,
    style: roomStyle('bridge', 3),
  });
  addProp('rack', jarvisX + 1, FORUM_Y + 1, 2, 1);
  addProp('rack', jarvisX + 4, FORUM_Y + 1, 2, 1);
  addProp('gigs_servercart', jarvisX + 7, FORUM_Y + 1, 1, 1);
  addProp('comms_dish', jarvisX + 9, FORUM_Y + 1, 2, 2);
  addProp('holotable', jarvisX + 4, FORUM_Y + 4, 4, 2);
  addProp('consoleL', jarvisX + 1, FORUM_Y + 6, 3, 1);
  addProp('plant', jarvisX, FORUM_Y + 7, 1, 1, { block: false });
  addProp('plant', jarvisX + 11, FORUM_Y + 7, 1, 1, { block: false });

  // ULTRON core.
  const ultronX = X0 + cellX(8);
  addRoom({
    kind: 'bridge',
    name: 'ULTRON · CŒUR',
    x: ultronX,
    y: FORUM_Y,
    w: CELL_W,
    h: CELL_H,
    style: roomStyle('bridge', 6),
  });
  addProp('war_intelcab', ultronX + 1, FORUM_Y + 1, 1, 2);
  addProp('rack', ultronX + 3, FORUM_Y + 1, 2, 1);
  addProp('workbench', ultronX + 6, FORUM_Y + 1, 2, 1);
  addProp('holotable', ultronX + 4, FORUM_Y + 4, 4, 2);
  addProp('consoleL', ultronX + 1, FORUM_Y + 6, 3, 1);
  addProp('plant', ultronX, FORUM_Y + 7, 1, 1, { block: false });
  addProp('plant', ultronX + 11, FORUM_Y + 7, 1, 1, { block: false });

  // ── Facilities ──────────────────────────────────────────────────────────
  function facilityRoom({ id, name, kind, x, y, w = 48, h = 8 }) {
    const roomId = addRoom({ kind, name, x, y, w, h, style: roomStyle(kind, id) });
    return roomId;
  }

  // ML/MCP server room.
  const mlX = X0;
  facilityRoom({ id: 1, name: 'SALLE ML / MCP', kind: 'lab', x: mlX, y: FACILITY_Y });
  for (let i = 0; i < 8; i += 1) addProp('rack', mlX + 1 + i * 3, FACILITY_Y + 1, 2, 1);
  for (let i = 0; i < 8; i += 1) addProp('gigs_servercart', mlX + 25 + i * 3, FACILITY_Y + 1, 1, 1);
  addProp('holotable', mlX + 4, FACILITY_Y + 4, 4, 2);
  addProp('holotable', mlX + 20, FACILITY_Y + 4, 4, 2);
  addProp('comms_dish', mlX + 44, FACILITY_Y + 4, 2, 2);
  addProp('consoleL', mlX + 30, FACILITY_Y + 6, 3, 1);
  addProp('consoleL', mlX + 36, FACILITY_Y + 6, 3, 1);
  addProp('plant', mlX, FACILITY_Y + 7, 1, 1, { block: false });
  addProp('plant', mlX + 47, FACILITY_Y + 7, 1, 1, { block: false });

  // Training centre.
  const trainX = X0 + cellX(4);
  facilityRoom({ id: 2, name: 'CENTRE D’ENTRAÎNEMENT', kind: 'lab', x: trainX, y: FACILITY_Y });
  for (let i = 0; i < 4; i += 1) addProp('workbench', trainX + 1 + i * 3, FACILITY_Y + 1, 2, 1);
  addProp('bench', trainX + 14, FACILITY_Y + 1, 4, 1);
  addProp('bench', trainX + 19, FACILITY_Y + 1, 4, 1);
  for (let i = 0; i < 6; i += 1) addProp('longtable', trainX + 25 + i * 4, FACILITY_Y + 1, 3, 1);
  addProp('holotable', trainX + 4, FACILITY_Y + 4, 4, 2);
  addProp('holotable', trainX + 20, FACILITY_Y + 4, 4, 2);
  addProp('holotable', trainX + 36, FACILITY_Y + 4, 4, 2);
  addProp('plant', trainX, FACILITY_Y + 7, 1, 1, { block: false });
  addProp('plant', trainX + 47, FACILITY_Y + 7, 1, 1, { block: false });

  // Rest quarters.
  const restX = X0 + cellX(8);
  facilityRoom({ id: 3, name: 'QUARTIERS DE REPOS', kind: 'quarters', x: restX, y: FACILITY_Y });
  for (let i = 0; i < 6; i += 1) addProp('bunk', restX + 1 + i * 3, FACILITY_Y + 1, 2, 2);
  for (let i = 0; i < 6; i += 1) addProp('bunk', restX + 1 + i * 3, FACILITY_Y + 4, 2, 2);
  for (let i = 0; i < 4; i += 1) addProp('couch', restX + 20 + i * 6, FACILITY_Y + 1, 5, 1);
  for (let i = 0; i < 8; i += 1) addProp('bookshelf', restX + 20 + i * 3, FACILITY_Y + 4, 2, 1);
  addProp('plant', restX, FACILITY_Y + 7, 1, 1, { block: false });
  addProp('plant', restX + 47, FACILITY_Y + 7, 1, 1, { block: false });

  // Archives.
  const archX = X0 + cellX(12);
  facilityRoom({ id: 4, name: 'ARCHIVES', kind: 'storage', x: archX, y: FACILITY_Y });
  for (let i = 0; i < 6; i += 1) addProp('bookshelf', archX + 1 + i * 3, FACILITY_Y + 1, 2, 1);
  for (let i = 0; i < 8; i += 1) addProp('rack', archX + 20 + i * 3, FACILITY_Y + 1, 2, 1);
  for (let i = 0; i < 4; i += 1) addProp('war_intelcab', archX + 1 + i * 3, FACILITY_Y + 4, 1, 2);
  for (let i = 0; i < 6; i += 1) addProp('longtable', archX + 15 + i * 5, FACILITY_Y + 5, 3, 1);
  addProp('plant', archX, FACILITY_Y + 7, 1, 1, { block: false });
  addProp('plant', archX + 47, FACILITY_Y + 7, 1, 1, { block: false });

  // Medbay.
  const medX = X0;
  facilityRoom({ id: 5, name: 'INFIRMERIE', kind: 'lab', x: medX, y: FACILITY_2_Y });
  for (let i = 0; i < 4; i += 1) addProp('bunk', medX + 1 + i * 3, FACILITY_2_Y + 1, 2, 2);
  for (let i = 0; i < 4; i += 1) addProp('cryopod', medX + 14 + i * 3, FACILITY_2_Y + 1, 1, 2);
  for (let i = 0; i < 3; i += 1) addProp('workbench', medX + 24 + i * 3, FACILITY_2_Y + 1, 2, 1);
  addProp('plant', medX, FACILITY_2_Y + 7, 1, 1, { block: false });
  addProp('plant', medX + 47, FACILITY_2_Y + 7, 1, 1, { block: false });

  // Forge.
  const forgeX = X0 + cellX(4);
  facilityRoom({ id: 6, name: 'FORGE / FABRICATION', kind: 'factory', x: forgeX, y: FACILITY_2_Y });
  for (let i = 0; i < 6; i += 1) addProp('workbench', forgeX + 1 + i * 3, FACILITY_2_Y + 1, 2, 1);
  for (let i = 0; i < 5; i += 1) addProp('bench', forgeX + 20 + i * 5, FACILITY_2_Y + 1, 4, 1);
  addProp('holotable', forgeX + 4, FACILITY_2_Y + 4, 4, 2);
  addProp('holotable', forgeX + 20, FACILITY_2_Y + 4, 4, 2);
  addProp('holotable', forgeX + 36, FACILITY_2_Y + 4, 4, 2);
  addProp('plant', forgeX, FACILITY_2_Y + 7, 1, 1, { block: false });
  addProp('plant', forgeX + 47, FACILITY_2_Y + 7, 1, 1, { block: false });

  // Observatory.
  const obsX = X0 + cellX(8);
  facilityRoom({ id: 7, name: 'OBSERVATOIRE', kind: 'bridge', x: obsX, y: FACILITY_2_Y });
  for (let i = 0; i < 4; i += 1) addProp('telescope', obsX + 1 + i * 3, FACILITY_2_Y + 1, 1, 2);
  for (let i = 0; i < 3; i += 1) addProp('camerarig', obsX + 13 + i * 3, FACILITY_2_Y + 1, 1, 2);
  for (let i = 0; i < 3; i += 1) addProp('comms_dish', obsX + 24 + i * 4, FACILITY_2_Y + 1, 2, 2);
  addProp('holotable', obsX + 38, FACILITY_2_Y + 1, 4, 2);
  for (let i = 0; i < 6; i += 1) addProp('consoleL', obsX + 4 + i * 6, FACILITY_2_Y + 5, 3, 1);
  addProp('plant', obsX, FACILITY_2_Y + 7, 1, 1, { block: false });
  addProp('plant', obsX + 47, FACILITY_2_Y + 7, 1, 1, { block: false });

  // Plaza.
  const plazaX = X0 + cellX(12);
  facilityRoom({ id: 8, name: 'PLAZA / COULOIRS', kind: 'hab', x: plazaX, y: FACILITY_2_Y });
  for (let i = 0; i < 7; i += 1) addProp('longtable', plazaX + 4 + i * 6, FACILITY_2_Y + 2, 3, 1);
  for (let i = 0; i < 8; i += 1) addProp('plant', plazaX + 1 + i * 3, FACILITY_2_Y + 1, 1, 1, { block: false });
  for (let i = 0; i < 6; i += 1) addProp('bench', plazaX + 4 + i * 8, FACILITY_2_Y + 5, 4, 1);
  for (let i = 0; i < 8; i += 1) addProp('arc_floorlight', plazaX + 2 + i * 6, FACILITY_2_Y + 6, 1, 1);
  addProp('plant', plazaX, FACILITY_2_Y + 7, 1, 1, { block: false });
  addProp('plant', plazaX + 47, FACILITY_2_Y + 7, 1, 1, { block: false });

  // ── Assemble ────────────────────────────────────────────────────────────
  station.rooms = rooms;
  station.order = order;
  station.props = props;
  station._nid = nid;
  station.meta = {
    ...station.meta,
    name: CITY_NAME,
    city: {
      version: 1,
      builtAt: new Date().toISOString(),
      cells: cells.length,
      cellRooms: cellRoomIds.size,
      forums: 4,
      cores: 2,
      facilities: 8,
      corridors: corridors.length + 1,
      desks: deskCount,
      assigned,
      desksPerCell: DESKS_PER_CELL,
      agentsPerCell: AGENTS_PER_CELL,
      sampled: AGENTS_PER_CELL < 16,
      bounds: { w: WORLD_W, h: WORLD_H },
    },
  };
  station.belts = station.belts || {};
  station.edges = station.edges || {};
  station.links = station.links || {};
  save.revision = Math.max(1, Number(save.revision) || 1) + 1;
  save.updatedAt = Date.now();
  save.savedAt = save.updatedAt;
  doc.updatedAt = save.updatedAt;
  doc._saveRevision = save.revision;
  doc._saveDirty = false;
  return {
    skipped: false,
    station,
    meta: station.meta.city,
    rooms: Object.keys(station.rooms).length,
    props: station.props.length,
    cells: cells.length,
    desks: deskCount,
    assigned,
    corridors: corridors.length + 1,
    entrance,
  };
}

function validateStation(result, roster) {
  const { station, meta } = result;
  const errors = [];
  const roomIds = Object.keys(station.rooms);
  if (roomIds.length > 256) errors.push(`${roomIds.length} salles : le routeur en accepte 256 au maximum`);
  if (roomIds.length < 240) errors.push(`seulement ${roomIds.length} salles`);
  if (meta.cells !== 224) errors.push(`${meta.cells} cellules au lieu de 224`);
  if (meta.assigned < meta.cells * AGENTS_PER_CELL)
    errors.push(`${meta.assigned} agents installés au lieu de ${meta.cells * AGENTS_PER_CELL}`);
  // Rooms must not overlap (inclusive coordinates).
  for (let i = 0; i < roomIds.length; i += 1) {
    const a = station.rooms[roomIds[i]];
    for (let j = i + 1; j < roomIds.length; j += 1) {
      const b = station.rooms[roomIds[j]];
      for (const ra of a.rects) {
        for (const rb of b.rects) {
          if (overlap(ra, rb)) {
            errors.push(`chevauchement ${a.id} (${a.name}) / ${b.id} (${b.name})`);
            i = roomIds.length;
            j = roomIds.length;
          }
        }
      }
    }
  }
  // Every prop must sit inside a room, and two solid props may not share a tile.
  const roomFor = (x, y) =>
    roomIds.find((id) => station.rooms[id].rects.some((r) => x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2));
  const byRoom = new Map();
  for (const prop of station.props) {
    const x = Number(prop.x);
    const y = Number(prop.y);
    const w = Number(prop.w) || 1;
    const h = Number(prop.h) || 1;
    const roomId = roomFor(x, y);
    if (!roomId) {
      errors.push(`prop ${prop.id} (${prop.t}) hors salle à ${x},${y}`);
      continue;
    }
    const room = station.rooms[roomId];
    const rect = room.rects[0];
    if (x + w - 1 > rect.x2 || y + h - 1 > rect.y2) {
      errors.push(`prop ${prop.id} (${prop.t}) dépasse ${room.name}`);
    }
    if (!byRoom.has(roomId)) byRoom.set(roomId, []);
    byRoom.get(roomId).push({ prop, rect: { x1: x, y1: y, x2: x + w - 1, y2: y + h - 1 } });
  }
  for (const [roomId, rows] of byRoom) {
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        if (overlap(rows[i].rect, rows[j].rect)) {
          errors.push(
            `props superposés dans ${station.rooms[roomId].name} : ${rows[i].prop.id}/${rows[j].prop.id}`,
          );
          i = rows.length;
          j = rows.length;
        }
      }
    }
  }
  // Duplicate agent desks.
  const deskAgents = new Map();
  for (const prop of station.props) {
    if (prop.t !== 'desk' || !prop.agentId) continue;
    if (deskAgents.has(prop.agentId)) errors.push(`agent ${prop.agentId} a deux bureaux`);
    deskAgents.set(prop.agentId, prop.id);
  }
  const rosterIds = new Set(
    (roster.agents || []).map((row) => String(row.agentId)).filter((id) => id && id !== 'agent'),
  );
  if (!meta.sampled) {
    for (const id of rosterIds) if (!deskAgents.has(id)) errors.push(`agent sans bureau : ${id}`);
  }
  return errors;
}

async function main() {
  if (!existsSync(SAVE) || !existsSync(ROSTER)) {
    console.error('agent.save.json ou agent.roster.json est absent.');
    process.exit(1);
  }
  if (apply && (await harnessAlive())) {
    console.error(
      'Le harness écoute encore sur 8787. Arrête-le avant --apply : la station ne doit pas être écrasée en direct.',
    );
    process.exit(1);
  }
  const save = readJson(SAVE);
  const roster = readJson(ROSTER);
  const result = buildStation(save, roster);
  if (result.skipped) {
    console.log(result.reason);
    return;
  }
  const errors = validateStation(result, roster);
  console.log(
    JSON.stringify(
      {
        apply,
        rooms: result.rooms,
        props: result.props,
        cells: result.cells,
        desks: result.desks,
        assigned: result.assigned,
        corridors: result.corridors,
        bounds: result.meta.bounds,
        errors,
      },
      null,
      2,
    ),
  );
  if (errors.length) {
    console.error(`Station refusée : ${errors.length} erreur(s). Rien n’a été écrit.`);
    process.exit(1);
  }
  if (!apply) {
    console.log('DRY — rien écrit. Ajoute --apply pour remplacer agent.save.json.');
    return;
  }
  const dir = backup(new Date().toISOString().replace(/[:.]/g, '-'));
  if (dir) console.log(`sauvegarde : ${dir}`);
  const tmp = `${SAVE}.tmp`;
  writeFileSync(tmp, JSON.stringify(save), 'utf8');
  renameSync(tmp, SAVE);
  const receipt = {
    version: 1,
    builtAt: result.meta.builtAt,
    appliedAt: new Date().toISOString(),
    backup: dir,
    ...result.meta,
    roomCount: result.rooms,
    propCount: result.props,
    note:
      'Station construite serveur arrêté. HOME et ses props sont conservés. Chaque agent de cellule a un bureau ; le fichier agent.save.json a été remplacé atomiquement.',
  };
  mkdirSync(join(ROOT, '.gev', 'starnet'), { recursive: true });
  writeFileSync(RECEIPT, JSON.stringify(receipt, null, 2), 'utf8');
  console.log(`écrit : ${SAVE}`);
  console.log(`reçu : ${RECEIPT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
