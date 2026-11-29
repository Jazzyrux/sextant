#!/usr/bin/env node
/**
 * buildCompactStation.mjs — la cité physique compacte.
 *
 * 224 cellules réelles (4×3), une par cellule StarNet, avec un bureau de chef ;
 * 4 forums, 2 cœurs JARVIS/ULTRON, 8 facilités et 9 couloirs. La surface reste
 * sous la limite du routeur (256 salles, 240 tuiles de portée) et le harness ne
 * charge que NOVA + les 224 chefs.
 *
 * Usage :
 *   node services/starnet/migrations/buildCompactStation.mjs --dry
 *   node services/starnet/migrations/buildCompactStation.mjs --apply --force
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const WORKSPACE = process.env.STARNET_WORKSPACE || join(ROOT, '.starnet-workspace');
const SAVE = join(WORKSPACE, 'agent.save.json');
const ROSTER = join(WORKSPACE, 'agent.roster.json');
const RECEIPT = join(ROOT, '.gev', 'starnet', 'compact-station.json');
const HARNESS = 'http://127.0.0.1:8787';
const CITY_NAME = 'STARNET CITÉ · COMPACTE';

const X0 = 24;
const Y0 = 0;
const CELL_W = 4;
const CELL_H = 3;
const GAP = 2;
const COLS = 16;
const ROWS = 14;
const CITY_W = COLS * CELL_W + 3 * GAP; // 70
const CITY_H = ROWS * CELL_H + 3 * GAP; // 48
const FORUM_Y = CITY_H + GAP; // 50
const FACILITY_Y = FORUM_Y + 8; // 58
const FACILITY_2_Y = FACILITY_Y + 8; // 66
const WORLD_W = 94;
const WORLD_H = 72;

const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const force = args.has('--force');
const noBackup = args.has('--no-backup');

const ROOM_KINDS = new Set(['hab', 'bridge', 'lab', 'factory', 'quarters', 'storage', 'corridor']);

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function roomRect(x, y, w, h) {
  return { x1: x, y1: y, x2: x + w - 1, y2: y + h - 1 };
}

function overlap(a, b) {
  return a.x1 <= b.x2 && b.x1 <= a.x2 && a.y1 <= b.y2 && b.y1 <= a.y2;
}

function cellX(col) {
  return col * CELL_W + Math.floor(col / 4) * GAP;
}

function cellY(row) {
  return row * CELL_H + Math.floor(row / 4) * GAP;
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
  const dir = join(WORKSPACE, 'migration-backups', `compact-station-${label}`);
  mkdirSync(dir, { recursive: true });
  copyFileSync(SAVE, join(dir, 'agent.save.json'));
  if (existsSync(ROSTER)) copyFileSync(ROSTER, join(dir, 'agent.roster.json'));
  return dir;
}

function buildStation(save, roster) {
  const doc = save.doc;
  const station = doc.station;
  const previous = station.meta?.city || null;
  if (previous && !force) {
    return { skipped: true, reason: 'La station est déjà une cité ; utilise --force.', previous };
  }
  const home = station.rooms.r1;
  if (!home) throw new Error('HOME (r1) est absent.');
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
    const k = ROOM_KINDS.has(kind) ? kind : 'hab';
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

  addRoom({ kind: 'corridor', name: 'ENTRÉE · HOME → CITÉ', x: 18, y: 1, w: 6, h: 2, style: 'corridor' });
  addProp('arc_floorlight', 18, 1, 1, 1);

  // 3 horizontal corridors, 3 vertical corridors, 2 connectors.
  const corridors = [];
  // Three full-height vertical corridors in the block gaps. The cells inside a
  // 4-column block touch each other; the block's edge cell opens on the corridor.
  for (const [index, x] of [40, 58, 76].entries()) {
    corridors.push(
      addRoom({
        kind: 'corridor',
        name: `COULOIR V${index + 1}`,
        x,
        y: 0,
        w: GAP,
        h: CITY_H,
        style: 'corridor',
      }),
    );
  }
  corridors.push(
    addRoom({
      kind: 'corridor',
      name: 'COULOIR DES FORUMS',
      x: X0,
      y: CITY_H,
      w: CITY_W,
      h: GAP,
      style: 'corridor',
    }),
  );
  corridors.push(
    addRoom({
      kind: 'corridor',
      name: 'COULOIR DES ATELIERS',
      x: X0,
      y: FORUM_Y + 5,
      w: CITY_W,
      h: 3,
      style: 'corridor',
    }),
  );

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
  if (cells.length !== 224) throw new Error(`${cells.length} cellules au lieu de 224`);
  let deskCount = 0;
  let bayCount = 0;
  let assigned = 0;
  for (const [cellIndex, [cellId, rows]] of cells.entries()) {
    const col = cellIndex % COLS;
    const row = Math.floor(cellIndex / COLS);
    const x = X0 + cellX(col);
    const y = Y0 + cellY(row);
    addRoom({
      kind: 'hab',
      name: `CELLULE ${cellId.replace(/^faction-|^integration-/, '').toUpperCase()}`,
      x,
      y,
      w: CELL_W,
      h: CELL_H,
      style: roomStyle('hab', cellIndex),
    });
    const sorted = [...rows].sort(
      (left, right) =>
        roleRank(left.agentId) - roleRank(right.agentId) ||
        String(left.name || '').localeCompare(String(right.name || ''), 'fr'),
    );
    const chief = sorted[0] || null;
    addProp('war_intelcab', x, y, 1, 2);
    addProp('desk', x + 1, y + 1, 2, 1, chief ? { agentId: chief.agentId } : {});
    // A `bay` is the routing dock: it is what gives the agent a body at this
    // cell (syncCrewFromPlan). A desk alone only seats it once it works.
    if (chief) addProp('bay', x + 3, y, 1, 1, { agentId: chief.agentId });
    addProp('plant', x + 3, y + 2, 1, 1, { block: false });
    deskCount += 1;
    if (chief) {
      bayCount += 1;
      assigned += 1;
    }
  }

  // 4 forums (A–D), one per district.
  function forumProps(x, y) {
    addProp('longtable', x + 1, y + 2, 3, 1);
    for (let i = 0; i < 3; i += 1) {
      addProp('dinerchair', x + 1 + i, y + 1, 1, 1);
      addProp('dinerchair', x + 1 + i, y + 3, 1, 1);
    }
    addProp('plant', x, y + 4, 1, 1, { block: false });
  }
  for (let index = 0; index < 4; index += 1) {
    const x = X0 + index * 8;
    addRoom({
      kind: 'hab',
      name: `FORUM ${String.fromCharCode(65 + index)}`,
      x,
      y: FORUM_Y,
      w: 6,
      h: 5,
      style: roomStyle('hab', 40 + index),
    });
    forumProps(x, FORUM_Y);
  }

  // Two cores.
  const jarvisX = X0 + 4 * 8;
  addRoom({ kind: 'bridge', name: 'JARVIS · CŒUR', x: jarvisX, y: FORUM_Y, w: 6, h: 5, style: roomStyle('bridge', 3) });
  addProp('rack', jarvisX + 1, FORUM_Y + 1, 2, 1);
  addProp('gigs_servercart', jarvisX + 4, FORUM_Y + 1, 1, 1);
  addProp('holotable', jarvisX + 1, FORUM_Y + 3, 4, 2);
  addProp('plant', jarvisX + 5, FORUM_Y + 4, 1, 1, { block: false });

  const ultronX = jarvisX + 8;
  addRoom({ kind: 'bridge', name: 'ULTRON · CŒUR', x: ultronX, y: FORUM_Y, w: 6, h: 5, style: roomStyle('bridge', 6) });
  addProp('war_intelcab', ultronX + 1, FORUM_Y + 1, 1, 2);
  addProp('workbench', ultronX + 3, FORUM_Y + 1, 2, 1);
  addProp('holotable', ultronX + 1, FORUM_Y + 3, 4, 2);
  addProp('plant', ultronX + 5, FORUM_Y + 4, 1, 1, { block: false });

  // 8 facilities, 16×6, two rows of four.
  function facility({ name, kind, x, y }) {
    addRoom({ kind, name, x, y, w: 16, h: 6, style: roomStyle(kind, nid) });
  }
  const fx = [24, 42, 60, 78];
  facility({ name: 'SALLE ML / MCP', kind: 'lab', x: fx[0], y: FACILITY_Y });
  for (let i = 0; i < 4; i += 1) addProp('rack', fx[0] + 1 + i * 3, FACILITY_Y + 1, 2, 1);
  addProp('gigs_servercart', fx[0] + 13, FACILITY_Y + 1, 1, 1);
  addProp('holotable', fx[0] + 2, FACILITY_Y + 3, 4, 2);
  addProp('plant', fx[0] + 15, FACILITY_Y + 5, 1, 1, { block: false });

  facility({ name: 'CENTRE D’ENTRAÎNEMENT', kind: 'lab', x: fx[1], y: FACILITY_Y });
  for (let i = 0; i < 4; i += 1) addProp('workbench', fx[1] + 1 + i * 3, FACILITY_Y + 1, 2, 1);
  addProp('longtable', fx[1] + 13, FACILITY_Y + 1, 3, 1);
  addProp('holotable', fx[1] + 2, FACILITY_Y + 3, 4, 2);
  addProp('plant', fx[1] + 15, FACILITY_Y + 5, 1, 1, { block: false });

  facility({ name: 'QUARTIERS DE REPOS', kind: 'quarters', x: fx[2], y: FACILITY_Y });
  for (let i = 0; i < 3; i += 1) addProp('bunk', fx[2] + 1 + i * 3, FACILITY_Y + 1, 2, 2);
  addProp('couch', fx[2] + 10, FACILITY_Y + 1, 5, 1);
  addProp('bookshelf', fx[2] + 10, FACILITY_Y + 4, 2, 1);
  addProp('plant', fx[2] + 15, FACILITY_Y + 5, 1, 1, { block: false });

  facility({ name: 'ARCHIVES', kind: 'storage', x: fx[3], y: FACILITY_Y });
  for (let i = 0; i < 4; i += 1) addProp('bookshelf', fx[3] + 1 + i * 3, FACILITY_Y + 1, 2, 1);
  addProp('rack', fx[3] + 13, FACILITY_Y + 1, 2, 1);
  addProp('longtable', fx[3] + 2, FACILITY_Y + 4, 3, 1);
  addProp('plant', fx[3] + 15, FACILITY_Y + 5, 1, 1, { block: false });

  facility({ name: 'INFIRMERIE', kind: 'lab', x: fx[0], y: FACILITY_2_Y });
  addProp('bunk', fx[0] + 1, FACILITY_2_Y + 1, 2, 2);
  addProp('bunk', fx[0] + 4, FACILITY_2_Y + 1, 2, 2);
  addProp('cryopod', fx[0] + 7, FACILITY_2_Y + 1, 1, 2);
  addProp('cryopod', fx[0] + 9, FACILITY_2_Y + 1, 1, 2);
  addProp('workbench', fx[0] + 11, FACILITY_2_Y + 1, 2, 1);
  addProp('plant', fx[0] + 15, FACILITY_2_Y + 5, 1, 1, { block: false });

  facility({ name: 'FORGE / FABRICATION', kind: 'factory', x: fx[1], y: FACILITY_2_Y });
  for (let i = 0; i < 3; i += 1) addProp('workbench', fx[1] + 1 + i * 3, FACILITY_2_Y + 1, 2, 1);
  addProp('bench', fx[1] + 10, FACILITY_2_Y + 1, 4, 1);
  addProp('holotable', fx[1] + 2, FACILITY_2_Y + 3, 4, 2);
  addProp('plant', fx[1] + 15, FACILITY_2_Y + 5, 1, 1, { block: false });

  facility({ name: 'OBSERVATOIRE', kind: 'bridge', x: fx[2], y: FACILITY_2_Y });
  addProp('telescope', fx[2] + 1, FACILITY_2_Y + 1, 1, 2);
  addProp('telescope', fx[2] + 3, FACILITY_2_Y + 1, 1, 2);
  addProp('comms_dish', fx[2] + 6, FACILITY_2_Y + 1, 2, 2);
  addProp('comms_dish', fx[2] + 9, FACILITY_2_Y + 1, 2, 2);
  addProp('consoleL', fx[2] + 12, FACILITY_2_Y + 4, 3, 1);
  addProp('plant', fx[2] + 15, FACILITY_2_Y + 5, 1, 1, { block: false });

  facility({ name: 'PLAZA / COULOIRS', kind: 'hab', x: fx[3], y: FACILITY_2_Y });
  for (let i = 0; i < 3; i += 1) addProp('longtable', fx[3] + 1 + i * 4, FACILITY_2_Y + 2, 3, 1);
  for (let i = 0; i < 4; i += 1) addProp('plant', fx[3] + 1 + i * 3, FACILITY_2_Y + 1, 1, 1, { block: false });
  addProp('bench', fx[3] + 2, FACILITY_2_Y + 4, 4, 1);
  addProp('arc_floorlight', fx[3] + 13, FACILITY_2_Y + 4, 1, 1);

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
      cellRooms: cells.length,
      forums: 4,
      cores: 2,
      facilities: 8,
      corridors: corridors.length + 1,
      desks: deskCount,
      bays: bayCount,
      assigned,
      desksPerCell: 1,
      agentsPerCell: 1,
      sampled: false,
      compact: true,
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
  };
}

function validate(result) {
  const { station, meta } = result;
  const errors = [];
  const roomIds = Object.keys(station.rooms);
  if (roomIds.length > 256) errors.push(`${roomIds.length} salles > 256`);
  if (roomIds.length < 240) errors.push(`seulement ${roomIds.length} salles`);
  if (meta.cells !== 224) errors.push(`${meta.cells} cellules au lieu de 224`);
  if (meta.assigned !== 224) errors.push(`${meta.assigned} agents installés au lieu de 224`);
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
      errors.push(`prop ${prop.id} hors salle à ${x},${y}`);
      continue;
    }
    const rect = station.rooms[roomId].rects[0];
    if (x + w - 1 > rect.x2 || y + h - 1 > rect.y2)
      errors.push(`prop ${prop.id} (${prop.t}) dépasse ${roomId} (${station.rooms[roomId].name})`);
    if (!byRoom.has(roomId)) byRoom.set(roomId, []);
    byRoom.get(roomId).push({ prop, rect: { x1: x, y1: y, x2: x + w - 1, y2: y + h - 1 } });
  }
  for (const [roomId, rows] of byRoom) {
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        if (overlap(rows[i].rect, rows[j].rect)) {
          errors.push(`props superposés ${roomId}: ${rows[i].prop.id}/${rows[j].prop.id}`);
          i = rows.length;
          j = rows.length;
        }
      }
    }
  }
  const agents = new Map();
  for (const prop of station.props) {
    if (prop.t !== 'desk' || !prop.agentId) continue;
    if (agents.has(prop.agentId)) errors.push(`agent ${prop.agentId} a deux bureaux`);
    agents.set(prop.agentId, prop.id);
  }
  if (agents.size < 224) errors.push(`${agents.size} agents avec bureau au lieu de 224`);
  const bays = station.props.filter((prop) => prop.t === 'bay' && prop.agentId).length;
  if (bays < 224) errors.push(`${bays} bays de routage au lieu de 224`);
  return errors;
}

async function main() {
  if (!existsSync(SAVE) || !existsSync(ROSTER)) {
    console.error('agent.save.json ou agent.roster.json est absent.');
    process.exit(1);
  }
  if (apply && (await harnessAlive())) {
    console.error('Le harness écoute encore sur 8787. Arrête-le avant --apply.');
    process.exit(1);
  }
  const save = readJson(SAVE);
  const roster = readJson(ROSTER);
  const result = buildStation(save, roster);
  if (result.skipped) {
    console.log(result.reason);
    return;
  }
  const errors = validate(result);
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
    console.log('DRY — rien écrit.');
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
      'Station compacte écrite serveur arrêté. 224 cellules réelles, 4 forums, 2 cœurs, 8 facilités, 9 couloirs. HOME conservé.',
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
