/**
 * The faction's space dungeon, drawn for real.
 *
 * Same house engine as `factionStation.js` — a perspective camera on a 2D
 * canvas, painter-sorted quads, projected sprites, no library — but the layout
 * is a dungeon instead of a bridge: a spinal corridor, eight role chambers
 * sealed behind blast doors, a central hall where Ultron stands, and the JARVIS
 * annex at the far end where the hands are built.
 *
 * Every door, light and tooltip is a staging of the faction's own state: a
 * chamber whose role answered is open and lit, a role in situation is sealed
 * behind a red door with sparks on the frame, a busy role pulses, and a JARVIS
 * hand walks the corridor as a drone from the annex to the room it was sent to.
 * The only invented thing is the walking and the layout.
 *
 * Public API:
 *   const dungeon = createDungeonScene(canvas, { onHover, onSelect });
 *   dungeon.setFaction(faction);
 *   dungeon.update(faction);
 *   dungeon.focusRole('collecte');
 *   dungeon.destroy();
 */

import { msg } from '../i18n/index.js';

const TAU = Math.PI * 2;

const WALL_H = 3.1;
const WALL_T = 0.7;
const ROOM = { w: 9.6, d: 8.4 };
const HALL = { w: 21, d: 16 };
const ANNEX = { x: -34, w: 10, d: 10 };
const SPINE = { halfD: 2.9, from: -29, to: 29 };
const BRANCH_HALF = 1.9;

// Eight role chambers, four on each side of the spine, in the order the API
// answers them. The country's own roles fill them; an empty slot is drawn dark.
const SLOTS = [
  { x: -24, z: -15.2, side: 'north' },
  { x: -13, z: -15.2, side: 'north' },
  { x: 13, z: -15.2, side: 'north' },
  { x: 24, z: -15.2, side: 'north' },
  { x: -24, z: 15.2, side: 'south' },
  { x: -13, z: 15.2, side: 'south' },
  { x: 13, z: 15.2, side: 'south' },
  { x: 24, z: 15.2, side: 'south' },
];

const STATUS = {
  ok: {
    label: msg('a répondu'),
    door: 1,
    light: '#4dffa8',
    text: '#8dffc8',
  },
  open: {
    label: msg('en attente'),
    door: 0.42,
    light: '#f5cb5c',
    text: '#f7d987',
  },
  retrying: {
    label: msg('en relance'),
    door: 0.12,
    light: '#ffb347',
    text: '#ffc27a',
  },
  blocked: {
    label: 'situation',
    door: 0.06,
    light: '#ff5a6a',
    text: '#ff8b96',
  },
  idle: { label: 'inactif', door: 0, light: '#48596b', text: '#8fa4b8' },
};

function hash(text) {
  let value = 2166136261;
  for (const letter of String(text || '')) {
    value ^= letter.charCodeAt(0);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;

function rgba(hex, alpha) {
  const value = String(hex || '#38fedc').replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((letter) => letter + letter)
          .join('')
      : value;
  const number = Number.parseInt(full, 16);
  if (!Number.isFinite(number)) return `rgba(56, 254, 220, ${alpha})`;
  return `rgba(${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255}, ${alpha})`;
}

function formatNumber(value) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(
    Number(value) || 0,
  );
}

function formatSoon(value) {
  if (!value) return null;
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return null;
  const seconds = Math.round((stamp - Date.now()) / 1000);
  if (seconds <= 0) return 'maintenant';
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

/** Cuts a wall line into the segments left between its openings. */
function segments(from, to, gaps) {
  const sorted = [...gaps]
    .map(([start, end]) => [Math.min(start, end), Math.max(start, end)])
    .sort((left, right) => left[0] - right[0]);
  const out = [];
  let cursor = from;
  for (const [start, end] of sorted) {
    if (end <= from || start >= to) continue;
    const left = clamp(start, from, to);
    const right = clamp(end, from, to);
    if (left > cursor + 0.05) out.push([cursor, left]);
    cursor = Math.max(cursor, right);
  }
  if (cursor < to - 0.05) out.push([cursor, to]);
  return out;
}

export function createDungeonScene(
  canvas,
  { onHover = null, onSelect = null } = {},
) {
  if (!canvas || !canvas.getContext) return null;
  const ctx = canvas.getContext('2d');

  const scene = {
    faction: null,
    roles: [],
    rooms: [],
    drones: [],
    quads: [],
    width: 1,
    height: 1,
    dpr: 1,
    time: 0,
    last: 0,
    raf: 0,
    hovered: null,
    pointer: { x: -1, y: -1, inside: false },
    stars: [],
    view: null,
    focusId: null,
    cam: { yaw: 0.1, pitch: 1.02, distance: 58, tx: 0, tz: 0, ty: -0.2 },
    goal: { yaw: 0.1, pitch: 1.02, distance: 58, tx: 0, tz: 0, ty: -0.2 },
  };

  const accent = () => scene.faction?.color || '#38fedc';

  // ── Camera ────────────────────────────────────────────────────────────────
  // The station's camera is fixed; a dungeon is visited, so the camera flies
  // from the overview to a chamber and back, easing every parameter.

  function makeView() {
    const { yaw, pitch, distance } = scene.cam;
    const focal = Math.min(scene.width * 1.02, scene.height * 1.7);
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const cx = scene.width * 0.5;
    const cy = scene.height * 0.44;
    return {
      focal,
      distance,
      project(x, y, z) {
        const wx = x - scene.cam.tx;
        const wy = y - scene.cam.ty;
        const wz = z - scene.cam.tz;
        const rx = wx * cosYaw - wz * sinYaw;
        const rz = wx * sinYaw + wz * cosYaw;
        const ry = wy * cosPitch - rz * sinPitch;
        const depth = distance - (wy * sinPitch + rz * cosPitch);
        const safe = Math.max(0.8, depth);
        const s = focal / safe;
        return { x: cx + rx * s, y: cy - ry * s, depth, s };
      },
    };
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    scene.dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    scene.width = Math.max(320, Math.round(rect.width || 320));
    scene.height = Math.max(220, Math.round(rect.height || 220));
    canvas.width = Math.round(scene.width * scene.dpr);
    canvas.height = Math.round(scene.height * scene.dpr);
    ctx.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0);
    const seed = hash(scene.faction?.country || 'DUNGEON');
    scene.stars = Array.from({ length: 170 }, (_, index) => ({
      x: ((seed * (index + 5) * 9301 + 49297) % 233280) / 233280,
      y: ((seed * (index + 11) * 4177 + 12345) % 233280) / 233280,
      r: 0.4 + (((seed >> (index % 12)) & 7) / 7) * 1.4,
      a: 0.18 + (((seed >> (index % 7)) & 15) / 15) * 0.7,
    }));
  }

  // ── Geometry ──────────────────────────────────────────────────────────────

  function pushQuad(
    points,
    fill,
    stroke = null,
    width = 1,
    glow = null,
    bias = 0,
  ) {
    if (!scene.view) return;
    const projected = points.map(([x, y, z]) => scene.view.project(x, y, z));
    if (projected.some((point) => point.depth <= 0.2)) return;
    const depth =
      projected.reduce((total, point) => total + point.depth, 0) /
        projected.length +
      bias;
    scene.quads.push({
      depth,
      draw() {
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        for (let index = 1; index < projected.length; index += 1)
          ctx.lineTo(projected[index].x, projected[index].y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = width;
          ctx.stroke();
        }
        if (glow) {
          ctx.save();
          ctx.shadowColor = glow;
          ctx.shadowBlur = 14;
          ctx.stroke();
          ctx.restore();
        }
      },
    });
  }

  function pushLine(x0, z0, x1, z1, y, color, width = 1.5, bias = 0) {
    if (!scene.view) return;
    const a = scene.view.project(x0, y, z0);
    const b = scene.view.project(x1, y, z1);
    if (a.depth <= 0.2 || b.depth <= 0.2) return;
    scene.quads.push({
      depth: (a.depth + b.depth) / 2 + bias,
      draw() {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      },
    });
  }

  function pushBox(x, y, z, w, h, d, top, side, front = null) {
    const x0 = x - w / 2;
    const x1 = x + w / 2;
    const z0 = z - d / 2;
    const z1 = z + d / 2;
    pushQuad(
      [
        [x0, y + h, z0],
        [x1, y + h, z0],
        [x1, y + h, z1],
        [x0, y + h, z1],
      ],
      top,
    );
    pushQuad(
      [
        [x0, y, z1],
        [x1, y, z1],
        [x1, y + h, z1],
        [x0, y + h, z1],
      ],
      front || side,
    );
    pushQuad(
      [
        [x0, y, z0],
        [x1, y, z0],
        [x1, y + h, z0],
        [x0, y + h, z0],
      ],
      side,
    );
    pushQuad(
      [
        [x0, y, z0],
        [x0, y + h, z0],
        [x0, y + h, z1],
        [x0, y, z1],
      ],
      side,
    );
    pushQuad(
      [
        [x1, y, z0],
        [x1, y + h, z0],
        [x1, y + h, z1],
        [x1, y, z1],
      ],
      side,
    );
  }

  /**
   * A wall run along x (constant z) or z (constant x), with thickness, a lit
   * top rail and a base plate: opaque steel, so the chambers read as rooms and
   * not as glass panes.
   */
  function wall(x0, z0, x1, z1, color, height = WALL_H) {
    const steel = '#0d1a25';
    const face = color;
    if (Math.abs(x1 - x0) > Math.abs(z1 - z0)) {
      const z = (z0 + z1) / 2;
      pushBox(
        (x0 + x1) / 2,
        0,
        z,
        Math.abs(x1 - x0),
        height,
        WALL_T,
        '#0a151f',
        steel,
        face,
      );
      pushLine(x0, z, x1, z, height + 0.02, rgba(accent(), 0.5), 1.6, -0.2);
    } else {
      const x = (x0 + x1) / 2;
      pushBox(
        x,
        0,
        (z0 + z1) / 2,
        WALL_T,
        height,
        Math.abs(z1 - z0),
        '#0a151f',
        steel,
        face,
      );
      pushLine(x, z0, x, z1, height + 0.02, rgba(accent(), 0.5), 1.6, -0.2);
    }
  }

  function floorRect(x, z, w, d, fill, border = null, bias = 0) {
    pushQuad(
      [
        [x - w / 2, 0.02, z - d / 2],
        [x + w / 2, 0.02, z - d / 2],
        [x + w / 2, 0.02, z + d / 2],
        [x - w / 2, 0.02, z + d / 2],
      ],
      fill,
      border,
      1,
      null,
      bias,
    );
  }

  function gridLines(x, z, w, d, step, color, width = 1) {
    for (let gx = x - w / 2 + step; gx < x + w / 2 - 0.1; gx += step)
      pushLine(
        gx,
        z - d / 2 + 0.2,
        gx,
        z + d / 2 - 0.2,
        0.04,
        color,
        width,
        0.4,
      );
    for (let gz = z - d / 2 + step; gz < z + d / 2 - 0.1; gz += step)
      pushLine(
        x - w / 2 + 0.2,
        gz,
        x + w / 2 - 0.2,
        gz,
        0.04,
        color,
        width,
        0.4,
      );
  }

  // ── The layout ────────────────────────────────────────────────────────────

  /**
   * How much a chamber has grown.
   *
   * Two real inputs, no invented progress bar: the country's own fiche count
   * (what the world put in) and the role's completed passes (what this room did
   * with it). A country of 72 000 rows starts near full width; an untouched
   * country keeps a small room until its crew works.
   */
  function growthOf(role) {
    const fiches = Number(scene.faction?.fiches) || 0;
    const world = Math.log10(1 + fiches) / 5;
    const work = Math.min(1, (Number(role?.attempts) || 0) / 20);
    return Math.min(1, Math.max(0, 0.6 * world + 0.4 * work));
  }

  /** The hands JARVIS sent to this room live in it as crew. */
  function handsIn(role) {
    if (!role) return 0;
    return Math.min(
      3,
      (scene.faction?.jarvis?.helpers || []).filter(
        (helper) => helper.role === role.id && helper.status !== 'noop',
      ).length,
    );
  }

  /** What the chamber sizes are computed from: fiches and passes per role. */
  function growthKeyOf(faction) {
    return `${Number(faction?.fiches) || 0}|${(faction?.roles || [])
      .map((role) => Number(role?.attempts) || 0)
      .join(',')}`;
  }

  function rebuild() {
    const roles = scene.faction?.roles || [];
    scene.roles = roles;
    scene.growthKey = growthKeyOf(scene.faction);
    scene.rooms = SLOTS.map((slot, index) => {
      const role = roles[index] || null;
      const side = slot.z < 0 ? -1 : 1;
      const growth = growthOf(role);
      // Width grows little (neighbour chambers are 11 units apart), depth and
      // crew grow a lot: a busy room becomes a hall, a new one stays a cell.
      const w = ROOM.w * (1 + 0.07 * growth);
      const d = ROOM.d * (1 + 0.3 * growth);
      return {
        ...slot,
        index,
        role,
        growth,
        crew: handsIn(role),
        w,
        d,
        innerZ: slot.z - side * (d / 2),
        doorWidth: 3.4,
        door: 0,
        accent: role
          ? STATUS[role.status]?.light || STATUS.idle.light
          : '#2b3a49',
      };
    });
    scene.drones = [];
    buildDrones();
    resize();
  }

  function buildDrones() {
    const helpers = (scene.faction?.jarvis?.helpers || [])
      .filter((helper) => helper.status !== 'noop')
      .slice(-3);
    scene.drones = helpers.map((helper, index) => {
      const room =
        scene.rooms.find((entry) => entry.role?.id === helper.role) || null;
      const target = room
        ? { x: room.x, z: room.innerZ + (room.side === 'north' ? 2.4 : -2.4) }
        : { x: 0, z: 4 };
      const path = [
        { x: ANNEX.x + ANNEX.w / 2 - 1.2, z: 0 },
        { x: -11.2, z: 0 },
        { x: target.x, z: 0 },
        { x: target.x, z: target.z },
      ];
      return {
        ...helper,
        roomId: room?.role?.id || null,
        path,
        t: clamp(0.25 + index * 0.18, 0, 1),
        color:
          helper.status === 'failed'
            ? '#ff5a6a'
            : helper.status === 'done'
              ? '#4dffa8'
              : '#ffd75e',
        hovered: false,
      };
    });
  }

  function setFaction(faction) {
    scene.faction = faction || null;
    scene.focusId = null;
    scene.goal = {
      yaw: 0.1,
      pitch: 1.05,
      distance: 78,
      tx: 0,
      tz: 0,
      ty: -0.5,
    };
    rebuild();
  }

  function update(faction) {
    if (!faction) return;
    const previousCountry = scene.faction?.country;
    scene.faction = faction;
    if (previousCountry !== faction.country) {
      setFaction(faction);
      return;
    }
    const roles = faction.roles || [];
    scene.roles = roles;
    if (
      roles.length !== scene.rooms.length ||
      growthKeyOf(faction) !== scene.growthKey
    ) {
      rebuild();
      return;
    }
    scene.rooms.forEach((room, index) => {
      const role = roles[index] || null;
      room.role = role;
      room.crew = handsIn(role);
      room.accent = role
        ? STATUS[role.status]?.light || STATUS.idle.light
        : '#2b3a49';
    });
    // Keep the drone that is flying to its room, refresh its status.
    const helpers = (faction.jarvis?.helpers || []).filter(
      (helper) => helper.status !== 'noop',
    );
    const live = new Set(helpers.map((helper) => helper.id));
    scene.drones = scene.drones.filter((drone) => live.has(drone.id));
    for (const helper of helpers) {
      const known = scene.drones.find((drone) => drone.id === helper.id);
      if (!known) continue;
      known.status = helper.status;
      known.result = helper.result;
      known.error = helper.error;
      known.color =
        helper.status === 'failed'
          ? '#ff5a6a'
          : helper.status === 'done'
            ? '#4dffa8'
            : '#ffd75e';
    }
    buildDrones();
  }

  function focusRole(roleId) {
    const room = scene.rooms.find((entry) => entry.role?.id === roleId);
    if (!room) {
      scene.focusId = null;
      scene.goal = {
        yaw: 0.1,
        pitch: 1.02,
        distance: 58,
        tx: 0,
        tz: 0,
        ty: -0.2,
      };
      return;
    }
    scene.focusId = roleId;
    // Down into the chamber from above the corridor: near enough that the room
    // fills the frame, far enough that its walls and its neighbours still read.
    scene.goal = {
      yaw: 0.1,
      pitch: 1.34,
      distance: 40,
      tx: room.x,
      tz: room.z,
      ty: 0.2,
    };
  }

  // ── Background ────────────────────────────────────────────────────────────

  function drawBackground() {
    const { width: w, height: h } = scene;
    const color = accent();
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#01040a');
    sky.addColorStop(0.5, '#040c16');
    sky.addColorStop(1, '#010409');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    for (const star of scene.stars) {
      ctx.globalAlpha =
        star.a * (0.65 + 0.35 * Math.sin(scene.time * 0.7 + star.x * 40));
      ctx.fillStyle = '#dcf4ff';
      ctx.beginPath();
      ctx.arc(star.x * w, star.y * h * 0.8, star.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // A nebula behind the dungeon, and the country as a far planet.
    const veil = ctx.createRadialGradient(
      w * 0.72,
      h * 0.22,
      20,
      w * 0.72,
      h * 0.22,
      w * 0.55,
    );
    veil.addColorStop(0, rgba(color, 0.16));
    veil.addColorStop(0.45, rgba('#1b2f6b', 0.1));
    veil.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);

    const planet = scene.view.project(58, 20, 92);
    const radius = clamp(planet.s * 9, 18, 130);
    if (planet.depth > 1) {
      const halo = ctx.createRadialGradient(
        planet.x,
        planet.y,
        radius * 0.7,
        planet.x,
        planet.y,
        radius * 2.1,
      );
      halo.addColorStop(0, rgba(color, 0.26));
      halo.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);
      const body = ctx.createRadialGradient(
        planet.x - radius * 0.35,
        planet.y - radius * 0.4,
        radius * 0.15,
        planet.x,
        planet.y,
        radius,
      );
      body.addColorStop(0, rgba(color, 0.95));
      body.addColorStop(0.55, rgba(color, 0.42));
      body.addColorStop(1, 'rgba(2, 6, 12, 0.95)');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(planet.x, planet.y, radius, 0, TAU);
      ctx.fill();
    }
  }

  // ── Floors, corridors, hull ───────────────────────────────────────────────

  function drawFloors() {
    const color = accent();
    // Outer hull plate.
    // The base plates carry a depth bias so they are always painted first: at
    // close range their quads share the projected depth of the floors above
    // them, and an unbiased sort would let the deck swallow a chamber.
    floorRect(0, 0, 84, 48, '#060d14', rgba('#1b3140', 1), 4);
    gridLines(0, 0, 84, 48, 6, rgba('#1b3140', 0.7), 1);
    // Hull edge lights.
    for (const edge of [-42, 42])
      pushLine(edge, -24, edge, 24, 0.06, rgba(color, 0.35), 2, 0.6);
    for (const edge of [-24, 24])
      pushLine(-42, edge, 42, edge, 0.06, rgba(color, 0.3), 2, 0.6);

    // The spinal corridor.
    floorRect(
      0,
      0,
      SPINE.to - SPINE.from,
      SPINE.halfD * 2,
      '#0a1622',
      rgba('#1d3a4c', 1),
    );
    gridLines(
      0,
      0,
      SPINE.to - SPINE.from,
      SPINE.halfD * 2,
      3,
      rgba('#21445a', 0.55),
    );
    for (const side of [-1, 1])
      pushLine(
        SPINE.from,
        side * (SPINE.halfD - 0.35),
        SPINE.to,
        side * (SPINE.halfD - 0.35),
        0.06,
        rgba(color, 0.5),
        1.6,
        0.5,
      );
    // Centre guide lights, one dash every four units.
    for (let x = SPINE.from + 2; x < SPINE.to - 1; x += 4)
      pushLine(x, 0, x + 1.6, 0, 0.06, rgba('#9be8ff', 0.5), 2, 0.5);

    // Branch corridors and chambers.
    for (const room of scene.rooms) {
      const side = room.side === 'north' ? -1 : 1;
      const branchFrom = side * SPINE.halfD;
      const branchTo = room.innerZ;
      pushQuad(
        [
          [room.x - BRANCH_HALF, 0.03, branchFrom],
          [room.x + BRANCH_HALF, 0.03, branchFrom],
          [room.x + BRANCH_HALF, 0.03, branchTo],
          [room.x - BRANCH_HALF, 0.03, branchTo],
        ],
        '#0a1521',
        rgba('#1d3a4c', 1),
      );
      // (branch floor keeps the default bias: it sits on the deck)
      const door = STATUS[room.role?.status] || STATUS.idle;
      floorRect(
        room.x,
        room.z,
        room.w,
        room.d,
        rgba(door.light, room.role ? 0.36 : 0.08),
        rgba(door.light, room.role ? 0.9 : 0.35),
        1.2,
      );
      gridLines(room.x, room.z, room.w, room.d, 2.4, rgba(door.light, 0.22));
      // Pool of light under the chamber's rig.
      if (room.role)
        pushQuad(
          [
            [room.x - 3.2, 0.05, room.z - 2.8],
            [room.x + 3.2, 0.05, room.z - 2.8],
            [room.x + 3.2, 0.05, room.z + 2.8],
            [room.x - 3.2, 0.05, room.z + 2.8],
          ],
          rgba(door.light, 0.1),
          null,
          1,
          null,
          -0.5,
        );
      // Light strip along the branch, the chamber's own threshold.
      pushLine(
        room.x,
        branchFrom,
        room.x,
        branchTo,
        0.07,
        rgba(room.role ? door.light : '#2b3a49', 0.45),
        2,
        0.5,
      );
    }

    // The hall.
    floorRect(
      0,
      0,
      HALL.w,
      HALL.d,
      'rgba(10, 24, 36, 0.95)',
      rgba('#254a60', 1),
    );
    gridLines(0, 0, HALL.w, HALL.d, 2.6, rgba('#2a5b74', 0.5));
    // Annex.
    floorRect(
      ANNEX.x,
      0,
      ANNEX.w,
      ANNEX.d,
      'rgba(9, 20, 30, 0.95)',
      rgba('#254a60', 1),
    );
    gridLines(ANNEX.x, 0, ANNEX.w, ANNEX.d, 2.4, rgba('#2a5b74', 0.45));
  }

  function drawWalls() {
    const wallColor = '#2b4c67';
    const trim = rgba(accent(), 0.5);

    // Spine walls, cut where a branch, the hall or the annex opens.
    const northGaps = [[-HALL.w / 2, HALL.w / 2]];
    const southGaps = [[-HALL.w / 2, HALL.w / 2]];
    for (const room of scene.rooms) {
      const gap = [room.x - BRANCH_HALF, room.x + BRANCH_HALF];
      if (room.side === 'north') northGaps.push(gap);
      else southGaps.push(gap);
    }
    southGaps.push([ANNEX.x + ANNEX.w / 2 - 2.2, ANNEX.x + ANNEX.w / 2 + 2.2]);
    northGaps.push([ANNEX.x + ANNEX.w / 2 - 2.2, ANNEX.x + ANNEX.w / 2 + 2.2]);

    for (const [from, to] of segments(SPINE.from, SPINE.to, northGaps))
      wall(from, -SPINE.halfD, to, -SPINE.halfD, wallColor);
    for (const [from, to] of segments(SPINE.from, SPINE.to, southGaps))
      wall(from, SPINE.halfD, to, SPINE.halfD, wallColor);

    // Branch corridor walls.
    for (const room of scene.rooms) {
      const side = room.side === 'north' ? -1 : 1;
      const from = side * SPINE.halfD;
      const to = room.innerZ;
      wall(room.x - BRANCH_HALF, from, room.x - BRANCH_HALF, to, wallColor);
      wall(room.x + BRANCH_HALF, from, room.x + BRANCH_HALF, to, wallColor);
    }

    // Chambers: three solid walls, the fourth split around the blast door.
    for (const room of scene.rooms) {
      const halfW = room.w / 2;
      const halfD = room.d / 2;
      const backZ = room.side === 'north' ? room.z - halfD : room.z + halfD;
      wall(room.x - halfW, backZ, room.x + halfW, backZ, wallColor);
      wall(
        room.x - halfW,
        room.z - halfD,
        room.x - halfW,
        room.z + halfD,
        wallColor,
      );
      wall(
        room.x + halfW,
        room.z - halfD,
        room.x + halfW,
        room.z + halfD,
        wallColor,
      );
      const doorLeft = room.x - room.doorWidth / 2;
      const doorRight = room.x + room.doorWidth / 2;
      wall(room.x - halfW, room.innerZ, doorLeft, room.innerZ, wallColor);
      wall(doorRight, room.innerZ, room.x + halfW, room.innerZ, wallColor);
      // Hazard paint on both jambs.
      const jamb = room.side === 'north' ? 0.12 : -0.12;
      pushLine(
        doorLeft,
        room.innerZ + jamb,
        doorRight,
        room.innerZ + jamb,
        0.08,
        rgba('#f5cb5c', 0.32),
        3,
        0.6,
      );
    }

    // Hall: east and west walls with the spine opening, north and south solid.
    for (const side of [-1, 1]) {
      const x = (side * HALL.w) / 2;
      const zHalf = HALL.d / 2;
      for (const [from, to] of segments(-zHalf, zHalf, [
        [-SPINE.halfD, SPINE.halfD],
      ]))
        wall(x, from, x, to, wallColor);
    }
    wall(-HALL.w / 2, -HALL.d / 2, HALL.w / 2, -HALL.d / 2, wallColor);
    wall(-HALL.w / 2, HALL.d / 2, HALL.w / 2, HALL.d / 2, wallColor);

    // Annex: four walls, the east one split around its door.
    const ax0 = ANNEX.x - ANNEX.w / 2;
    const ax1 = ANNEX.x + ANNEX.w / 2;
    wall(ax0, -ANNEX.d / 2, ax1, -ANNEX.d / 2, wallColor);
    wall(ax0, ANNEX.d / 2, ax1, ANNEX.d / 2, wallColor);
    wall(ax0, -ANNEX.d / 2, ax0, ANNEX.d / 2, wallColor);
    for (const [from, to] of segments(-ANNEX.d / 2, ANNEX.d / 2, [[-2.2, 2.2]]))
      wall(ax1, from, ax1, to, wallColor);
  }

  /** Slide-open blast doors; a role's status is what opens or seals them. */
  function drawDoors() {
    for (const room of scene.rooms) {
      const state = STATUS[room.role?.status] || STATUS.idle;
      const open = room.door;
      const half = room.doorWidth / 2;
      const outward = room.side === 'north' ? 0.16 : -0.16;
      const panelW = half * (1 - open * 0.92);
      const color = room.role ? state.light : '#2f4254';
      const metal = '#12222f';
      // Two panels retract into their jambs.
      pushBox(
        room.x - half + (half - panelW) / 2,
        0,
        room.innerZ + outward,
        panelW,
        2.35,
        0.34,
        metal,
        metal,
        rgba(color, 0.3),
      );
      pushBox(
        room.x + half - (half - panelW) / 2,
        0,
        room.innerZ + outward,
        panelW,
        2.35,
        0.34,
        rgba(color, 0.32),
        metal,
        rgba(color, 0.28),
      );
      // Frame and the lamp over it.
      pushBox(
        room.x,
        2.4,
        room.innerZ + outward,
        room.doorWidth + 0.9,
        0.26,
        0.5,
        '#0d1a24',
        '#0d1a24',
        rgba(color, 0.35),
      );
      const blink =
        room.role?.status === 'retrying' || room.role?.status === 'blocked'
          ? 0.45 + 0.55 * Math.abs(Math.sin(scene.time * 3.4 + room.index))
          : 0.7;
      pushQuad(
        [
          [room.x - 0.55, 2.72, room.innerZ + outward],
          [room.x + 0.55, 2.72, room.innerZ + outward],
          [room.x + 0.55, 2.72, room.innerZ + outward + 0.16],
          [room.x - 0.55, 2.72, room.innerZ + outward + 0.16],
        ],
        rgba(color, blink),
        null,
        1,
        rgba(color, blink),
      );
      // Sparks on the jambs when the chamber is sealed.
      if (room.role?.status === 'retrying' || room.role?.status === 'blocked') {
        for (let spark = 0; spark < 3; spark += 1) {
          const phase = scene.time * 6 + spark * 2.1 + room.index;
          const flick = Math.max(0, Math.sin(phase));
          if (flick < 0.55) continue;
          const sx =
            room.x + (spark % 2 === 0 ? -half : half) + (spark - 1) * 0.2;
          const sy = 0.5 + ((phase * 0.4) % 2.4);
          pushQuad(
            [
              [sx - 0.07, sy, room.innerZ + outward],
              [sx + 0.07, sy, room.innerZ + outward],
              [sx + 0.07, sy + 0.2, room.innerZ + outward],
              [sx - 0.07, sy + 0.2, room.innerZ + outward],
            ],
            rgba('#ffd08a', flick),
            null,
            1,
            '#ffb347',
          );
        }
      }
    }

    // Hall and annex doors stay open: the dungeon breathes.
    pushBox(
      0,
      2.55,
      -SPINE.halfD,
      HALL.w * 0.6,
      0.28,
      0.6,
      '#0d1a24',
      '#0d1a24',
    );
    pushLine(
      -HALL.w * 0.3,
      -SPINE.halfD + 0.2,
      HALL.w * 0.3,
      -SPINE.halfD + 0.2,
      3.12,
      rgba(accent(), 0.4),
      2,
      0.2,
    );
  }

  function drawCeilings() {
    const beam = '#0e1d29';
    const trim = rgba(accent(), 0.4);
    for (let x = SPINE.from + 2; x <= SPINE.to - 2; x += 5.5) {
      pushBox(x, WALL_H - 0.35, 0, 0.45, 0.35, SPINE.halfD * 2, beam, beam);
      pushQuad(
        [
          [x - 0.2, WALL_H - 0.36, -1.1],
          [x + 0.2, WALL_H - 0.36, -1.1],
          [x + 0.2, WALL_H - 0.36, 1.1],
          [x - 0.2, WALL_H - 0.36, 1.1],
        ],
        rgba('#bfefff', 0.55),
        null,
        1,
        '#9be8ff',
      );
    }
    for (const room of scene.rooms) {
      const state = STATUS[room.role?.status] || STATUS.idle;
      for (const offset of [-2.2, 2.2]) {
        pushBox(
          room.x,
          WALL_H - 0.3,
          room.z + offset,
          room.w - 1,
          0.3,
          0.4,
          beam,
          beam,
        );
      }
      // The chamber's own light rig.
      pushBox(
        room.x,
        WALL_H - 0.85,
        room.z,
        1.4,
        0.22,
        1.4,
        '#16303f',
        '#16303f',
      );
      if (room.role)
        pushQuad(
          [
            [room.x - 0.5, WALL_H - 1.02, room.z - 0.5],
            [room.x + 0.5, WALL_H - 1.02, room.z - 0.5],
            [room.x + 0.5, WALL_H - 1.02, room.z + 0.5],
            [room.x - 0.5, WALL_H - 1.02, room.z + 0.5],
          ],
          rgba(state.light, 0.8),
          null,
          1,
          state.light,
        );
    }
    // Hall trusses.
    for (const side of [-1, 1])
      pushLine(
        -HALL.w / 2 + 1,
        side * 6,
        HALL.w / 2 - 1,
        side * 6,
        WALL_H - 0.4,
        trim,
        2,
        0.2,
      );
  }

  function drawProps() {
    for (const room of scene.rooms) {
      const state = STATUS[room.role?.status] || STATUS.idle;
      const side = room.side === 'north' ? -1 : 1;
      const deskZ = room.z + side * 2.6;
      // Console, screen and chair.
      pushBox(
        room.x,
        0,
        deskZ,
        3.6,
        0.95,
        1.2,
        '#183244',
        '#0f2230',
        '#16303f',
      );
      pushQuad(
        [
          [room.x - 1.5, 1.0, deskZ - side * 0.55],
          [room.x + 1.5, 1.0, deskZ - side * 0.55],
          [room.x + 1.5, 2.0, deskZ - side * 0.62],
          [room.x - 1.5, 2.0, deskZ - side * 0.62],
        ],
        rgba(room.role ? state.light : '#22323f', room.role ? 0.5 : 0.2),
        rgba(state.light, 0.6),
        1,
        room.role && room.role.status === 'ok' ? state.light : null,
      );
      pushBox(
        room.x,
        0,
        deskZ + side * 1.5,
        0.9,
        0.55,
        0.9,
        '#122433',
        '#0d1c27',
      );
      // Crates and a pipe run: the room is lived in.
      pushBox(
        room.x + 3.2,
        0,
        room.z - side * 2.6,
        1.2,
        1.1,
        1.2,
        '#3a2c1c',
        '#241a11',
      );
      pushBox(
        room.x + 3.2,
        1.1,
        room.z - side * 2.6,
        0.9,
        0.7,
        0.9,
        '#4a3823',
        '#2b1f14',
      );
      pushLine(
        room.x - 4.4,
        room.z - side * 3.4,
        room.x + 4.4,
        room.z - side * 3.4,
        3.4,
        rgba('#3d5666', 0.9),
        4,
        0.2,
      );
      // A situation is written on the chamber's back wall.
      if (
        room.role &&
        (room.role.status === 'retrying' || room.role.status === 'blocked')
      ) {
        const backZ = room.z - side * (ROOM.d / 2 - 0.2);
        const flick =
          0.35 + 0.4 * Math.abs(Math.sin(scene.time * 2.6 + room.index));
        pushQuad(
          [
            [room.x - 1.6, 1.5, backZ],
            [room.x + 1.6, 1.5, backZ],
            [room.x + 1.6, 2.5, backZ],
            [room.x - 1.6, 2.5, backZ],
          ],
          rgba(state.light, flick * 0.5),
          rgba(state.light, 0.9),
          1.5,
          state.light,
        );
      }
    }

    // Hall: the dais and its ring.
    pushBox(0, 0, 0, 8.4, 0.5, 8.4, '#101d28', '#0c1822', '#132433');
    pushBox(0, 0.5, 0, 6.2, 0.35, 6.2, '#152736', '#10202c', '#183042');
    for (let ring = 0; ring < 26; ring += 1) {
      const angle = (ring / 26) * TAU + scene.time * 0.25;
      const radius = 4.3;
      pushLine(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
        Math.cos(angle + 0.16) * radius,
        Math.sin(angle + 0.16) * radius,
        0.55,
        rgba('#ff5a6a', 0.5),
        2,
        0.1,
      );
    }

    // Annex: the machines that build the hands.
    pushBox(ANNEX.x, 0, -2.6, 4.6, 2.2, 3.2, '#152736', '#0f2029', '#17303f');
    pushQuad(
      [
        [ANNEX.x - 2.1, 2.35, -4.1],
        [ANNEX.x + 2.1, 2.35, -4.1],
        [ANNEX.x + 2.1, 2.95, -4.1],
        [ANNEX.x - 2.1, 2.95, -4.1],
      ],
      rgba('#9be8ff', 0.55),
      '#9be8ff',
      1.5,
      '#9be8ff',
    );
    pushBox(ANNEX.x + 1.2, 0, 2.8, 2.4, 1.4, 2.4, '#3a2c1c', '#241a11');
  }

  // ── Sprites ───────────────────────────────────────────────────────────────

  function drawCrewSprite(role, x, z, options = {}) {
    if (!scene.view) return;
    const point = scene.view.project(x, 0.1, z);
    if (point.depth <= 0.4) return;
    const s = point.s;
    const color = options.color || accent();
    const height = clamp(1.9 * s, 7, 120);
    const bob = Math.sin(scene.time * 2 + (options.phase || 0)) * height * 0.03;
    const baseY = point.y - height + bob;
    const headR = height * 0.16;
    const width = height * 0.26;
    scene.quads.push({
      depth: point.depth - 0.4,
      draw() {
        ctx.save();
        ctx.shadowColor = rgba(color, 0.55);
        ctx.shadowBlur = 12;
        // Suit.
        const body = ctx.createLinearGradient(
          point.x,
          baseY + headR * 2,
          point.x,
          point.y,
        );
        body.addColorStop(0, rgba(color, 0.95));
        body.addColorStop(1, 'rgba(8, 16, 24, 0.95)');
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.moveTo(point.x - width * 0.5, point.y);
        ctx.lineTo(point.x - width * 0.64, baseY + headR * 2.6);
        ctx.quadraticCurveTo(
          point.x,
          baseY + headR * 1.7,
          point.x + width * 0.64,
          baseY + headR * 2.6,
        );
        ctx.lineTo(point.x + width * 0.5, point.y);
        ctx.closePath();
        ctx.fill();
        // Helmet and visor.
        ctx.fillStyle = '#c9d8e4';
        ctx.beginPath();
        ctx.arc(point.x, baseY + headR, headR, 0, TAU);
        ctx.fill();
        ctx.fillStyle = options.visor || rgba(color, 0.9);
        ctx.beginPath();
        ctx.arc(point.x, baseY + headR, headR * 0.62, 0, TAU);
        ctx.fill();
        // Shoulder lamp.
        ctx.fillStyle = rgba(options.lamp || color, 0.9);
        ctx.beginPath();
        ctx.arc(
          point.x + width * 0.42,
          baseY + headR * 2.5,
          headR * 0.3,
          0,
          TAU,
        );
        ctx.fill();
        ctx.restore();
      },
    });
  }

  function drawUltron() {
    const center = scene.view?.project(0, 0.85, 0);
    if (!center || center.depth <= 1) return;
    const s = center.s;
    const unit = clamp(s * 1.0, 8, 90);
    const baseY = center.y;
    const bodyColor = '#3a4753';
    const darkColor = '#1b242c';
    const glow = '#ff3b4e';
    const pulse = 0.55 + 0.45 * Math.sin(scene.time * 2.2);
    scene.quads.push({
      depth: center.depth - 0.6,
      draw() {
        ctx.save();
        // Legs.
        for (const side of [-1, 1]) {
          const legX = center.x + side * unit * 0.22;
          ctx.fillStyle = darkColor;
          ctx.beginPath();
          ctx.moveTo(legX - unit * 0.12, baseY);
          ctx.lineTo(legX - unit * 0.16, baseY - unit * 1.25);
          ctx.lineTo(legX + unit * 0.16, baseY - unit * 1.25);
          ctx.lineTo(legX + unit * 0.12, baseY);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(150, 180, 200, 0.35)';
          ctx.lineWidth = Math.max(1, unit * 0.02);
          ctx.stroke();
        }
        // Torso: broad shoulders, narrow waist.
        const torso = ctx.createLinearGradient(
          center.x,
          baseY - unit * 2.6,
          center.x,
          baseY - unit * 1.2,
        );
        torso.addColorStop(0, '#55646f');
        torso.addColorStop(0.5, bodyColor);
        torso.addColorStop(1, '#232d36');
        ctx.fillStyle = torso;
        ctx.beginPath();
        ctx.moveTo(center.x - unit * 0.5, baseY - unit * 2.35);
        ctx.lineTo(center.x - unit * 0.3, baseY - unit * 1.15);
        ctx.lineTo(center.x + unit * 0.3, baseY - unit * 1.15);
        ctx.lineTo(center.x + unit * 0.5, baseY - unit * 2.35);
        ctx.closePath();
        ctx.fill();
        // Chest core.
        ctx.fillStyle = rgba(glow, 0.35 + pulse * 0.4);
        ctx.shadowColor = glow;
        ctx.shadowBlur = unit * 0.5;
        ctx.beginPath();
        ctx.arc(center.x, baseY - unit * 1.85, unit * 0.12, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        // Shoulders and arms.
        for (const side of [-1, 1]) {
          ctx.fillStyle = bodyColor;
          ctx.beginPath();
          ctx.arc(
            center.x + side * unit * 0.52,
            baseY - unit * 2.3,
            unit * 0.17,
            0,
            TAU,
          );
          ctx.fill();
          ctx.strokeStyle = darkColor;
          ctx.lineWidth = unit * 0.11;
          ctx.beginPath();
          ctx.moveTo(center.x + side * unit * 0.55, baseY - unit * 2.2);
          ctx.lineTo(center.x + side * unit * 0.72, baseY - unit * 1.35);
          ctx.stroke();
          // Claw.
          ctx.strokeStyle = '#95a7b4';
          ctx.lineWidth = Math.max(1, unit * 0.03);
          for (const finger of [-1, 0, 1]) {
            ctx.beginPath();
            ctx.moveTo(center.x + side * unit * 0.72, baseY - unit * 1.32);
            ctx.lineTo(
              center.x + side * unit * (0.72 + finger * 0.07),
              baseY - unit * (1.1 + Math.abs(finger) * 0.05),
            );
            ctx.stroke();
          }
        }
        // Neck, head, crown.
        ctx.fillStyle = darkColor;
        ctx.fillRect(
          center.x - unit * 0.12,
          baseY - unit * 2.5,
          unit * 0.24,
          unit * 0.18,
        );
        const head = ctx.createLinearGradient(
          center.x,
          baseY - unit * 3.15,
          center.x,
          baseY - unit * 2.45,
        );
        head.addColorStop(0, '#6b7b86');
        head.addColorStop(1, '#2b353d');
        ctx.fillStyle = head;
        ctx.beginPath();
        ctx.moveTo(center.x - unit * 0.26, baseY - unit * 2.5);
        ctx.lineTo(center.x - unit * 0.3, baseY - unit * 2.95);
        ctx.lineTo(center.x, baseY - unit * 3.18);
        ctx.lineTo(center.x + unit * 0.3, baseY - unit * 2.95);
        ctx.lineTo(center.x + unit * 0.26, baseY - unit * 2.5);
        ctx.closePath();
        ctx.fill();
        // Two red optics and the mouth grille.
        ctx.fillStyle = rgba(glow, 0.55 + pulse * 0.45);
        ctx.shadowColor = glow;
        ctx.shadowBlur = unit * 0.6;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(
            center.x + side * unit * 0.11,
            baseY - unit * 2.82,
            unit * 0.07,
            unit * 0.045,
            0,
            0,
            TAU,
          );
          ctx.fill();
        }
        ctx.shadowBlur = 0;
        // Antennae.
        ctx.strokeStyle = '#8ea1ad';
        ctx.lineWidth = Math.max(1, unit * 0.025);
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(center.x + side * unit * 0.18, baseY - unit * 3.1);
          ctx.lineTo(center.x + side * unit * 0.33, baseY - unit * 3.42);
          ctx.stroke();
        }
        ctx.restore();
      },
    });
  }

  function dronePosition(drone) {
    const path = drone.path;
    const total = path.length - 1;
    const travelled = drone.t * total;
    const index = Math.min(total - 1, Math.floor(travelled));
    const t = travelled - index;
    const from = path[index];
    const to = path[index + 1] || from;
    return {
      x: lerp(from.x, to.x, t),
      z: lerp(from.z, to.z, t),
      y: 1.6 + Math.sin(scene.time * 2.4 + drone.t * 8) * 0.12,
    };
  }

  function drawDrone(drone) {
    const position = dronePosition(drone);
    const point = scene.view?.project(position.x, position.y, position.z);
    if (!point || point.depth <= 0.4) return;
    const s = clamp(point.s * 0.45, 5, 40);
    scene.quads.push({
      depth: point.depth - 0.7,
      draw() {
        ctx.save();
        // Beam down.
        const beam = ctx.createLinearGradient(
          point.x,
          point.y,
          point.x,
          point.y + s * 1.6,
        );
        beam.addColorStop(0, rgba(drone.color, 0.35));
        beam.addColorStop(1, rgba(drone.color, 0));
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(point.x - s * 0.28, point.y + s * 0.2);
        ctx.lineTo(point.x + s * 0.28, point.y + s * 0.2);
        ctx.lineTo(point.x + s * 0.6, point.y + s * 1.7);
        ctx.lineTo(point.x - s * 0.6, point.y + s * 1.7);
        ctx.closePath();
        ctx.fill();
        // Rotor ring.
        ctx.strokeStyle = rgba(drone.color, 0.75);
        ctx.lineWidth = Math.max(1, s * 0.09);
        ctx.beginPath();
        ctx.ellipse(point.x, point.y, s * 0.62, s * 0.22, 0, 0, TAU);
        ctx.stroke();
        // Core.
        ctx.shadowColor = drone.color;
        ctx.shadowBlur = s * 1.2;
        ctx.fillStyle = drone.color;
        ctx.beginPath();
        ctx.arc(point.x, point.y, s * 0.24, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.restore();
      },
    });
  }

  function drawWorldLabel(x, z, y, text, color, scale = 1) {
    const point = scene.view?.project(x, y, z);
    if (!point || point.depth <= 0.5) return;
    const size = clamp(point.s * 0.3 * scale, 7, 15);
    scene.quads.push({
      depth: point.depth - 0.9,
      draw() {
        ctx.save();
        ctx.font = `600 ${size}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(2, 8, 14, 0.6)';
        const width = ctx.measureText(text).width;
        ctx.fillRect(
          point.x - width / 2 - 4,
          point.y - size,
          width + 8,
          size * 1.35,
        );
        ctx.fillStyle = color;
        ctx.shadowColor = rgba(color, 0.5);
        ctx.shadowBlur = 6;
        ctx.fillText(text, point.x, point.y + size * 0.1);
        ctx.restore();
      },
    });
  }

  function drawActors() {
    for (const room of scene.rooms) {
      const role = room.role;
      const side = room.side === 'north' ? -1 : 1;
      if (!role) continue;
      const state = STATUS[role.status] || STATUS.idle;
      const phase = room.index * 1.7;
      // A sealed chamber has its crewmate standing at the door, waiting.
      const pacing =
        role.status === 'retrying' || role.status === 'blocked'
          ? Math.sin(scene.time * 1.4 + phase) * 1.1
          : 0;
      drawCrewSprite(role, room.x + pacing, room.z + side * 1.1, {
        color: scene.faction?.color || '#38fedc',
        lamp: state.light,
        phase,
        visor: rgba(state.light, 0.9),
      });
      // The hands JARVIS put on this role stand in its room, on the far row:
      // the chamber visibly holds more crew as the faction sends more.
      for (let hand = 0; hand < (room.crew || 0); hand += 1)
        drawCrewSprite(role, room.x - 1.7 + hand * 1.7, room.z - side * 1.45, {
          color: '#ffd75e',
          lamp: '#ffe9a8',
          phase: phase + hand * 1.3,
          visor: 'rgba(255, 215, 94, 0.9)',
        });
      drawWorldLabel(
        room.x,
        room.z,
        WALL_H + 0.9,
        `${role.label.toUpperCase()} · ${state.label}`,
        state.text,
      );
    }
    drawUltron();
    drawWorldLabel(0, 0, 3.55, 'ULTRON', '#ff8b96', 1.1);
    drawWorldLabel(ANNEX.x, 0, 3.6, 'JARVIS · MAINS', '#9be8ff', 0.95);
    for (const drone of scene.drones) drawDrone(drone);
  }

  // ── Overlays ──────────────────────────────────────────────────────────────

  function drawMinimap() {
    const width = Math.min(200, scene.width * 0.22);
    const height = width * 0.56;
    const x = scene.width - width - 18;
    const y = 16;
    const mapX = (worldX) => x + ((worldX + 42) / 84) * width;
    const mapY = (worldZ) => y + ((worldZ + 24) / 48) * height;
    ctx.save();
    ctx.fillStyle = 'rgba(3, 9, 15, 0.82)';
    ctx.strokeStyle = 'rgba(80, 150, 180, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect?.(x, y, width, height, 6);
    if (!ctx.roundRect) ctx.rect(x, y, width, height);
    ctx.fill();
    ctx.stroke();
    // Spine and hall.
    ctx.fillStyle = 'rgba(60, 120, 150, 0.35)';
    ctx.fillRect(
      mapX(SPINE.from),
      mapY(-SPINE.halfD),
      mapX(SPINE.to) - mapX(SPINE.from),
      mapY(SPINE.halfD) - mapY(-SPINE.halfD),
    );
    for (const room of scene.rooms) {
      const state = STATUS[room.role?.status] || STATUS.idle;
      const w = mapX(room.x + ROOM.w / 2) - mapX(room.x - ROOM.w / 2);
      const h = mapY(room.z + ROOM.d / 2) - mapY(room.z - ROOM.d / 2);
      ctx.fillStyle = room.role
        ? rgba(state.light, 0.42)
        : 'rgba(60, 80, 96, 0.3)';
      ctx.fillRect(mapX(room.x) - w / 2, mapY(room.z) - h / 2, w, h);
      ctx.strokeStyle = room.role
        ? rgba(state.light, 0.8)
        : 'rgba(90, 110, 126, 0.4)';
      ctx.strokeRect(mapX(room.x) - w / 2, mapY(room.z) - h / 2, w, h);
      if (scene.focusId && room.role?.id === scene.focusId) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(
          mapX(room.x) - w / 2 - 2,
          mapY(room.z) - h / 2 - 2,
          w + 4,
          h + 4,
        );
        ctx.lineWidth = 1;
      }
      // Branch corridor.
      ctx.strokeStyle = 'rgba(60, 120, 150, 0.35)';
      ctx.beginPath();
      ctx.moveTo(
        mapX(room.x),
        mapY(room.side === 'north' ? -SPINE.halfD : SPINE.halfD),
      );
      ctx.lineTo(mapX(room.x), mapY(room.innerZ));
      ctx.stroke();
    }
    // Hall, annex, Ultron.
    ctx.fillStyle = 'rgba(120, 40, 50, 0.4)';
    ctx.fillRect(
      mapX(-HALL.w / 2),
      mapY(-HALL.d / 2),
      mapX(HALL.w / 2) - mapX(-HALL.w / 2),
      mapY(HALL.d / 2) - mapY(-HALL.d / 2),
    );
    ctx.fillStyle = 'rgba(60, 140, 180, 0.4)';
    ctx.fillRect(
      mapX(ANNEX.x - ANNEX.w / 2),
      mapY(-ANNEX.d / 2),
      mapX(ANNEX.x + ANNEX.w / 2) - mapX(ANNEX.x - ANNEX.w / 2),
      mapY(ANNEX.d / 2) - mapY(-ANNEX.d / 2),
    );
    ctx.fillStyle = '#ff5a6a';
    ctx.beginPath();
    ctx.arc(mapX(0), mapY(0), 2.6, 0, TAU);
    ctx.fill();
    for (const drone of scene.drones) {
      const position = dronePosition(drone);
      ctx.fillStyle = drone.color;
      ctx.beginPath();
      ctx.arc(mapX(position.x), mapY(position.z), 2.4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function tooltipLines(room) {
    const role = room.role;
    if (!role) return ['Salle vide', 'Aucun rôle dans le dossier de ce pays.'];
    const state = STATUS[role.status] || STATUS.idle;
    const lines = [
      `${role.label} — ${state.label}`,
      `Mission : ${role.mission || 'non écrite'}`,
      `Dernier : ${role.lastError || role.lastResult || 'rien d’écrit'}`,
    ];
    if (room.growth != null)
      lines.push(
        `Salle à ${Math.round(room.growth * 100)} % · ${formatNumber(scene.faction?.fiches)} fiche(s) du pays · ${formatNumber(role.attempts)} passage(s) de ce rôle`,
      );
    if (room.crew)
      lines.push(
        `Équipe dans la salle : 1 poste + ${room.crew} main(s) JARVIS`,
      );
    if (role.busy)
      lines.push('Tâche en cours : elle finit avant toute relance.');
    const next = formatSoon(role.nextAttemptAt);
    if (next) lines.push(`Prochaine tentative : ${next}`);
    lines.push(
      `${formatNumber(role.attempts)} essai(s) · ${formatNumber(role.failures)} échec(s)`,
    );
    if (role.dependsOn?.length)
      lines.push(`Dépend de : ${role.dependsOn.join(', ')}`);
    const hands = (scene.faction?.jarvis?.helpers || []).filter(
      (helper) => helper.role === role.id,
    );
    if (hands.length)
      lines.push(
        `Mains JARVIS : ${hands
          .map(
            (helper) =>
              `${helper.label} (${helper.status})${helper.result ? ` — ${helper.result}` : helper.error ? ` — ${helper.error}` : ''}`,
          )
          .join(' · ')}`,
      );
    return lines;
  }

  function drawTooltip() {
    if (!scene.hovered || !scene.pointer.inside) return;
    const lines = scene.hovered.lines || [];
    if (!lines.length) return;
    const size = 12;
    ctx.save();
    ctx.font = `500 ${size}px "JetBrains Mono", ui-monospace, monospace`;
    let width = 0;
    for (const line of lines)
      width = Math.max(width, ctx.measureText(line).width);
    width = Math.min(
      Math.max(220, width + 22),
      Math.min(420, scene.width - 40),
    );
    const lineHeight = size * 1.5;
    const height = lines.length * lineHeight + 16;
    let x = scene.pointer.x + 16;
    let y = scene.pointer.y + 16;
    if (x + width > scene.width - 12) x = scene.pointer.x - width - 16;
    if (y + height > scene.height - 12) y = scene.pointer.y - height - 16;
    ctx.fillStyle = 'rgba(3, 10, 16, 0.94)';
    ctx.strokeStyle = rgba(scene.hovered.color || accent(), 0.7);
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, width, height, 6);
    else ctx.rect(x, y, width, height);
    ctx.fill();
    ctx.stroke();
    let cursor = y + 10 + size;
    for (let index = 0; index < lines.length; index += 1) {
      ctx.fillStyle =
        index === 0
          ? scene.hovered.color || '#dff6ff'
          : index === 1
            ? '#9fd6e8'
            : '#b9c9d6';
      const text = lines[index];
      ctx.fillText(
        text.length > 92 ? `${text.slice(0, 91)}…` : text,
        x + 11,
        cursor,
        width - 22,
      );
      cursor += lineHeight;
    }
    ctx.restore();
  }

  // ── Simulation ────────────────────────────────────────────────────────────

  function step(dt) {
    scene.time += dt;
    // Camera easing.
    const ease = 1 - Math.pow(0.0025, dt);
    scene.cam.yaw += (scene.goal.yaw - scene.cam.yaw) * ease;
    scene.cam.pitch += (scene.goal.pitch - scene.cam.pitch) * ease;
    scene.cam.distance += (scene.goal.distance - scene.cam.distance) * ease;
    scene.cam.tx += (scene.goal.tx - scene.cam.tx) * ease;
    scene.cam.tz += (scene.goal.tz - scene.cam.tz) * ease;
    scene.cam.ty += (scene.goal.ty - scene.cam.ty) * ease;
    if (!scene.focusId) {
      // A slow drift around the dungeon while it is the whole board.
      scene.cam.yaw += Math.sin(scene.time * 0.12) * dt * 0.02;
      scene.goal.yaw = scene.cam.yaw - Math.sin(scene.time * 0.12) * dt * 0.02;
    }
    // Doors open or seal towards their role's state.
    for (const room of scene.rooms) {
      const state = STATUS[room.role?.status] || STATUS.idle;
      const target = room.role ? state.door : 0;
      room.door += (target - room.door) * (1 - Math.pow(0.02, dt));
    }
    // Drones fly their route.
    for (const drone of scene.drones) {
      if (drone.status === 'queued' || drone.status === 'running')
        drone.t = Math.min(1, drone.t + dt * 0.14);
    }
  }

  function render() {
    scene.view = makeView();
    scene.quads = [];
    drawBackground();
    drawFloors();
    drawWalls();
    drawDoors();
    drawCeilings();
    drawProps();
    drawActors();
    scene.quads.sort((left, right) => right.depth - left.depth);
    for (const quad of scene.quads) quad.draw();
    // Ambient light over the hall, so the dungeon does not read as a black hole.
    const hall = scene.view.project(0, 1.5, 0);
    if (hall.depth > 1) {
      const glow = ctx.createRadialGradient(
        hall.x,
        hall.y,
        10,
        hall.x,
        hall.y,
        Math.max(scene.width, scene.height) * 0.55,
      );
      glow.addColorStop(0, rgba(accent(), 0.17));
      glow.addColorStop(0.5, rgba('#4a86b8', 0.06));
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, scene.width, scene.height);
    }
    const vignette = ctx.createRadialGradient(
      scene.width / 2,
      scene.height * 0.47,
      Math.min(scene.width, scene.height) * 0.36,
      scene.width / 2,
      scene.height * 0.47,
      Math.max(scene.width, scene.height) * 0.82,
    );
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, scene.width, scene.height);
    hitTest();
    drawMinimap();
    drawTooltip();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - (scene.last || now)) / 1000);
    scene.last = now;
    step(dt);
    render();
    scene.raf = requestAnimationFrame(frame);
  }

  // ── Pointer ───────────────────────────────────────────────────────────────

  function roomBounds(room) {
    if (!scene.view) return null;
    const corners = [
      [room.x - ROOM.w / 2, room.z - ROOM.d / 2],
      [room.x + ROOM.w / 2, room.z - ROOM.d / 2],
      [room.x + ROOM.w / 2, room.z + ROOM.d / 2],
      [room.x - ROOM.w / 2, room.z + ROOM.d / 2],
    ].map(([x, z]) => scene.view.project(x, WALL_H * 0.5, z));
    const xs = corners.map((point) => point.x);
    const ys = corners.map((point) => point.y);
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
      depth: corners.reduce((total, point) => total + point.depth, 0) / 4,
    };
  }

  function hitTest() {
    if (!scene.pointer.inside) {
      scene.hovered = null;
      return;
    }
    const { x, y } = scene.pointer;
    let best = null;
    for (const room of scene.rooms) {
      const bounds = roomBounds(room);
      if (!bounds) continue;
      if (
        x < bounds.left ||
        x > bounds.right ||
        y < bounds.top ||
        y > bounds.bottom
      )
        continue;
      if (!best || bounds.depth < best.depth)
        best = {
          depth: bounds.depth,
          kind: 'room',
          roleId: room.role?.id || null,
          color: room.accent,
          lines: tooltipLines(room),
        };
    }
    // Ultron's dais.
    const dais = scene.view?.project(0, 1.2, 0);
    if (dais && dais.depth > 0.5) {
      const size = clamp(dais.s * 1.6, 24, 150);
      if (
        Math.abs(x - dais.x) < size * 0.6 &&
        Math.abs(y - dais.y) < size * 1.1 &&
        (!best || dais.depth < best.depth)
      ) {
        const lines = [
          'ULTRON — orchestrateur de la faction',
          scene.faction
            ? `${scene.faction.name} · cycle ${formatNumber(scene.faction.cycle)} · ${formatNumber(scene.faction.rolesDone)}/${formatNumber(scene.faction.rolesTotal)} rôles répondus`
            : 'aucune faction chargée',
        ];
        if (scene.faction?.mission)
          lines.push(
            `Dernière mission : ${scene.faction.mission.label} — ${scene.faction.mission.text}`,
          );
        // "At work" counts the hands still queued or running, not the ones
        // already finished: the header prints the same number.
        const hands = (scene.faction?.jarvis?.helpers || []).filter(
          (helper) => helper.status === 'queued' || helper.status === 'running',
        ).length;
        lines.push(
          hands
            ? `${hands} main(s) JARVIS au travail dans le donjon`
            : 'aucune main JARVIS au travail',
        );
        best = {
          depth: dais.depth,
          kind: 'ultron',
          roleId: null,
          color: '#ff8b96',
          lines,
        };
      }
    }
    // A drone crossing the corridor.
    for (const drone of scene.drones) {
      const position = dronePosition(drone);
      const point = scene.view?.project(position.x, position.y, position.z);
      if (!point || point.depth <= 0.5) continue;
      const size = clamp(point.s * 0.6, 10, 60);
      if (Math.abs(x - point.x) > size || Math.abs(y - point.y) > size)
        continue;
      if (best && best.depth <= point.depth) continue;
      best = {
        depth: point.depth,
        kind: 'drone',
        roleId: drone.roomId,
        color: drone.color,
        lines: [
          `JARVIS · ${drone.label || 'main'} (${drone.status})`,
          `${drone.mission || 'main en renfort'}`,
          drone.result
            ? `Résultat : ${drone.result}`
            : drone.error
              ? `Échec : ${drone.error}`
              : 'en cours — elle finit avant de rendre sa copie',
        ],
      };
    }
    const changed =
      (best?.roleId || best?.kind || null) !==
      (scene.hovered?.roleId || scene.hovered?.kind || null);
    scene.hovered = best;
    if (changed && onHover) onHover(best);
  }

  function onPointerMove(event) {
    const rect = canvas.getBoundingClientRect();
    scene.pointer.x = event.clientX - rect.left;
    scene.pointer.y = event.clientY - rect.top;
    scene.pointer.inside = true;
  }

  function onPointerLeave() {
    scene.pointer.inside = false;
    scene.hovered = null;
    if (onHover) onHover(null);
  }

  function onPointerDown(event) {
    const rect = canvas.getBoundingClientRect();
    scene.pointer.x = event.clientX - rect.left;
    scene.pointer.y = event.clientY - rect.top;
    scene.pointer.inside = true;
    hitTest();
    if (scene.hovered?.kind === 'room' && scene.hovered.roleId) {
      focusRole(scene.hovered.roleId);
      if (onSelect) onSelect(scene.hovered.roleId);
      return;
    }
    scene.focusId = null;
    scene.goal = {
      yaw: 0.1,
      pitch: 1.05,
      distance: 78,
      tx: 0,
      tz: 0,
      ty: -0.5,
    };
    if (onSelect) onSelect(null);
  }

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);
  const observer =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => resize())
      : null;
  observer?.observe(canvas);
  resize();
  render();
  scene.raf = requestAnimationFrame(frame);

  return {
    setFaction,
    update,
    focusRole,
    resize,
    destroy() {
      cancelAnimationFrame(scene.raf);
      observer?.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerdown', onPointerDown);
      scene.rooms = [];
      scene.drones = [];
      scene.quads = [];
    },
    get hovered() {
      return scene.hovered;
    },
    get focus() {
      return scene.focusId;
    },
  };
}
