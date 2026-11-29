/**
 * The faction station, drawn for real.
 *
 * A small 3D engine on a 2D canvas: a perspective camera, world points,
 * painter-sorted quads, projected sprites and a crew simulation. No library,
 * no WebGL context to lose, no image assets: the hull, the workstations, the
 * screens, the planet outside and the crew are geometry and gradients.
 *
 * The scene is a staging of the faction's own state. A crewmate's colour is the
 * faction's, its posture is its role's status, its tooltip is its role's last
 * result and next attempt. The only invented thing is the walking: agents get
 * up, walk to the boss to complain, and Ultron — who never leaves the dais —
 * kicks them back to their console.
 *
 * Public API:
 *   const scene = createStationScene(canvas, { onHover });
 *   scene.setFaction(faction);
 *   scene.update(faction);
 *   scene.destroy();
 */

const TAU = Math.PI * 2;
const STATIONS = [
  { x: -12.6, z: -7.2 },
  { x: -4.2, z: -7.2 },
  { x: 4.2, z: -7.2 },
  { x: 12.6, z: -7.2 },
  { x: -12.6, z: 7.2 },
  { x: -4.2, z: 7.2 },
  { x: 4.2, z: 7.2 },
  { x: 12.6, z: 7.2 },
];
const DAIS = { x: 0, z: 0 };
const COMPLAINT = { x: 0, z: 5.4 };
const DECK = { halfW: 17.4, halfD: 10.6 };

const STATUS_TEXT = {
  ok: 'a répondu',
  open: 'en attente',
  retrying: 'relance programmée',
  blocked: 'situation à débloquer',
  idle: 'inactif',
};

function hash(text) {
  let value = 2166136261;
  for (const letter of String(text || '')) {
    value ^= letter.charCodeAt(0);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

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
  const r = (number >> 16) & 255;
  const g = (number >> 8) & 255;
  const b = number & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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

export function createStationScene(canvas, { onHover = null } = {}) {
  if (!canvas || !canvas.getContext) return null;
  const ctx = canvas.getContext('2d');
  const scene = {
    faction: null,
    roles: [],
    helpers: [],
    agents: [],
    orbits: [],
    quadItems: [],
    actors: [],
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
    kick: 0,
    kicks: 0,
    kickTarget: null,
    orbiters: [
      { angle: 0.4, speed: 0.16, roleId: null, x: 0, z: 0 },
      { angle: 2.5, speed: -0.11, roleId: null, x: 0, z: 0 },
    ],
  };

  const camera = (width, height) => {
    const yaw = 0.26;
    const pitch = 0.92;
    const distance = 50;
    const focal = Math.min(width * 0.9, height * 1.45);
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const cx = width * 0.5;
    const cy = height * 0.55;
    return {
      focal,
      distance,
      project(x, y, z) {
        const rx = x * cosYaw - z * sinYaw;
        const rz = x * sinYaw + z * cosYaw;
        const ry = y * cosPitch - rz * sinPitch;
        const depth = distance - (y * sinPitch + rz * cosPitch);
        const safe = Math.max(0.6, depth);
        const scale = focal / safe;
        return {
          x: cx + rx * scale,
          y: cy - ry * scale,
          depth,
          s: scale,
        };
      },
    };
  };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    scene.dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    scene.width = Math.max(320, Math.round(rect.width));
    scene.height = Math.max(220, Math.round(rect.height));
    canvas.width = Math.round(scene.width * scene.dpr);
    canvas.height = Math.round(scene.height * scene.dpr);
    ctx.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0);
    scene.view = camera(scene.width, scene.height);
    const seed = hash(scene.faction?.country || 'SEXTANT');
    scene.stars = Array.from({ length: 140 }, (_, index) => ({
      x: ((seed * (index + 7) * 9301 + 49297) % 233280) / 233280,
      y: ((seed * (index + 13) * 4177 + 12345) % 233280) / 233280,
      r: 0.4 + (((seed >> (index % 12)) & 7) / 7) * 1.5,
      a: 0.2 + (((seed >> (index % 7)) & 15) / 15) * 0.7,
    }));
  }

  function makeAgent(role, index) {
    const station = STATIONS[index % STATIONS.length];
    const inward = station.z < 0 ? 1 : -1;
    return {
      id: role.id,
      roleId: role.id,
      index,
      color: scene.faction?.color || '#38fedc',
      x: station.x,
      z: station.z + inward * 1.9,
      homeX: station.x,
      homeZ: station.z + inward * 1.9,
      deskX: station.x,
      deskZ: station.z + inward * 0.55,
      face: inward > 0 ? 0 : Math.PI,
      mode: 'work',
      modeStarted: scene.time,
      nextDrift: 5 + Math.random() * 9,
      walkFrom: { x: 0, z: 0 },
      walkTo: { x: 0, z: 0 },
      walkT: 1,
      walkDuration: 1,
      status: role.status,
      accent: role.status === 'retrying' ? '#f5cb5c' : '#38fedc',
      bob: Math.random() * TAU,
      down: false,
    };
  }

  function rebuild() {
    const roles = scene.faction?.roles || [];
    scene.roles = roles;
    scene.agents = roles.map(makeAgent);
    scene.helpers = (scene.faction?.jarvis?.helpers || []).map(
      (helper, index) => {
        const roleIndex = roles.findIndex((role) => role.id === helper.role);
        const station = STATIONS[(roleIndex < 0 ? index : roleIndex) % 8];
        const inward = station.z < 0 ? 1 : -1;
        const side = index % 2 === 0 ? -1.7 : 1.7;
        return {
          ...helper,
          x: station.x + side,
          z: station.z + inward * 3.1,
          color:
            helper.status === 'failed'
              ? '#ff5a6a'
              : helper.status === 'done'
                ? '#50ef39'
                : '#ffd75e',
        };
      },
    );
    scene.stars = scene.stars.length ? scene.stars : [];
    resize();
  }

  function setFaction(faction) {
    scene.faction = faction || null;
    scene.time = 0;
    scene.kick = 0;
    scene.kicks = 0;
    scene.kickTarget = null;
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
    if (roles.length !== scene.agents.length) {
      rebuild();
      return;
    }
    scene.roles = roles;
    const byId = new Map(roles.map((role) => [role.id, role]));
    for (const agent of scene.agents) {
      const role = byId.get(agent.roleId);
      if (!role) continue;
      agent.status = role.status;
      agent.accent =
        role.status === 'retrying'
          ? '#f5cb5c'
          : role.status === 'blocked'
            ? '#ff5a6a'
            : '#38fedc';
      agent.role = role;
    }
    const helpers = faction.jarvis?.helpers || [];
    const liveIds = new Set(helpers.map((helper) => helper.id));
    scene.helpers = scene.helpers.filter((helper) => liveIds.has(helper.id));
    for (const helper of helpers) {
      const known = scene.helpers.find((entry) => entry.id === helper.id);
      if (!known) continue;
      Object.assign(known, helper);
      known.color =
        helper.status === 'failed'
          ? '#ff5a6a'
          : helper.status === 'done'
            ? '#50ef39'
            : '#ffd75e';
    }
    const unknown = helpers.filter(
      (helper) => !scene.helpers.some((entry) => entry.id === helper.id),
    );
    for (const helper of unknown) {
      const roleIndex = scene.roles.findIndex(
        (role) => role.id === helper.role,
      );
      const station = STATIONS[(roleIndex < 0 ? 0 : roleIndex) % 8];
      const inward = station.z < 0 ? 1 : -1;
      scene.helpers.push({
        ...helper,
        x: station.x + (scene.helpers.length % 2 ? 1.7 : -1.7),
        z: station.z + inward * 3.1,
        color:
          helper.status === 'failed'
            ? '#ff5a6a'
            : helper.status === 'done'
              ? '#50ef39'
              : '#ffd75e',
      });
    }
  }

  function pushQuad(
    points,
    fill,
    stroke = null,
    width = 1,
    glow = null,
    bias = 0,
  ) {
    const projected = points.map(([x, y, z]) => scene.view.project(x, y, z));
    const depth =
      projected.reduce((total, point) => total + point.depth, 0) /
        projected.length +
      bias;
    scene.quadItems.push({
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
          ctx.shadowColor = glow;
          ctx.shadowBlur = 12;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }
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

  function drawBackground() {
    const { width: w, height: h } = scene;
    const accent = scene.faction?.color || '#38fedc';
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#03070c');
    sky.addColorStop(0.55, '#061019');
    sky.addColorStop(1, '#02060a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (const star of scene.stars) {
      ctx.globalAlpha =
        star.a * (0.7 + 0.3 * Math.sin(scene.time * 0.6 + star.x * 40));
      ctx.fillStyle = '#dff6ff';
      ctx.beginPath();
      ctx.arc(star.x * w, star.y * h * 0.75, star.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // The country hangs in the window: the planet is pinned to the window's
    // projected centre, so the hull really frames it from every camera move.
    const anchor = scene.view.project(0, 2.7, -DECK.halfD);
    const radius = clamp(anchor.s * 2.15, 34, 160);
    const planetX = anchor.x;
    const planetY = anchor.y;
    const halo = ctx.createRadialGradient(
      planetX,
      planetY,
      radius * 0.6,
      planetX,
      planetY,
      radius * 2.3,
    );
    halo.addColorStop(0, rgba(accent, 0.22));
    halo.addColorStop(1, rgba(accent, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(planetX, planetY, radius * 2.3, 0, TAU);
    ctx.fill();
    const planet = ctx.createRadialGradient(
      planetX - radius * 0.4,
      planetY - radius * 0.45,
      radius * 0.15,
      planetX,
      planetY,
      radius,
    );
    planet.addColorStop(0, rgba(accent, 0.95));
    planet.addColorStop(0.55, rgba(accent, 0.45));
    planet.addColorStop(0.86, rgba(accent, 0.12));
    planet.addColorStop(1, 'rgba(3, 9, 14, 0.98)');
    ctx.fillStyle = planet;
    ctx.beginPath();
    ctx.arc(planetX, planetY, radius, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(planetX, planetY, radius * 1.55, radius * 0.3, -0.32, 0, TAU);
    ctx.stroke();
  }

  function drawFloor() {
    const { view } = scene;
    const accent = scene.faction?.color || '#38fedc';
    const floor = [
      [-DECK.halfW, 0, -DECK.halfD],
      [DECK.halfW, 0, -DECK.halfD],
      [DECK.halfW, 0, DECK.halfD],
      [-DECK.halfW, 0, DECK.halfD],
    ].map(([x, y, z]) => view.project(x, y, z));
    const gradient = ctx.createLinearGradient(0, floor[0].y, 0, floor[2].y);
    gradient.addColorStop(0, '#0e2029');
    gradient.addColorStop(1, '#132630');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(floor[0].x, floor[0].y);
    for (let index = 1; index < floor.length; index += 1)
      ctx.lineTo(floor[index].x, floor[index].y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.25);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Deck plating.
    ctx.strokeStyle = 'rgba(120, 200, 230, 0.13)';
    ctx.lineWidth = 1;
    for (let x = -16; x <= 16; x += 4) {
      const a = view.project(x, 0.01, -DECK.halfD);
      const b = view.project(x, 0.01, DECK.halfD);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (let z = -10; z <= 10; z += 2.5) {
      const a = view.project(-DECK.halfW, 0.01, z);
      const b = view.project(DECK.halfW, 0.01, z);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // The aisle Ultron's dais opens onto.
    pushQuad(
      [
        [-3.4, 0.02, 2],
        [3.4, 0.02, 2],
        [3.4, 0.02, 9.6],
        [-3.4, 0.02, 9.6],
      ],
      'rgba(56, 254, 220, 0.05)',
      null,
      1,
      null,
      50,
    );
    scene.stack.push({
      depth: scene.view.project(0, 0.03, 7.6).depth + 0.1,
      draw: () =>
        drawWorldLabel(
          0,
          0.03,
          7.6,
          `${scene.faction?.country || ''} · SALLE DES POSTES`,
          rgba(accent, 0.16),
          0.9,
        ),
    });
    for (const x of [-17.4, 17.4]) {
      pushQuad(
        [
          [x - 0.25, 0.05, -10.6],
          [x + 0.25, 0.05, -10.6],
          [x + 0.25, 0.05, 10.6],
          [x - 0.25, 0.05, 10.6],
        ],
        rgba(accent, 0.22),
        null,
        1,
        null,
        50,
      );
    }
  }

  function drawHull() {
    const accent = scene.faction?.color || '#38fedc';
    const backZ = -DECK.halfD;
    const wallH = 4.2;
    for (const [from, to] of [
      [-DECK.halfW, -6],
      [6, DECK.halfW],
    ]) {
      pushQuad(
        [
          [from, 0, backZ],
          [to, 0, backZ],
          [to, wallH, backZ],
          [from, wallH, backZ],
        ],
        '#0b1922',
        rgba(accent, 0.18),
      );
      for (let x = from + 0.35; x < to - 2.9; x += 3.2) {
        for (const [bottom, top] of [
          [0.25, 1.8],
          [1.92, 3.05],
          [3.17, 4.02],
        ]) {
          pushQuad(
            [
              [x, bottom, backZ + 0.02],
              [x + 2.9, bottom, backZ + 0.02],
              [x + 2.9, top, backZ + 0.02],
              [x, top, backZ + 0.02],
            ],
            'rgba(19, 38, 50, 0.9)',
            'rgba(120, 200, 230, 0.07)',
          );
        }
        // Wall console between the panels: a lit slab facing the deck.
        pushBox(
          x + 1.45,
          1.05,
          backZ + 0.22,
          1.5,
          0.08,
          0.34,
          '#24505f',
          '#173543',
        );
        pushQuad(
          [
            [x + 0.8, 1.14, backZ + 0.4],
            [x + 2.1, 1.14, backZ + 0.4],
            [x + 2.1, 1.5, backZ + 0.4],
            [x + 0.8, 1.5, backZ + 0.4],
          ],
          rgba(accent, 0.3),
          rgba(accent, 0.55),
        );
      }
      pushQuad(
        [
          [from + 0.4, 4.04, backZ + 0.05],
          [to - 0.4, 4.04, backZ + 0.05],
          [to - 0.4, 4.14, backZ + 0.05],
          [from + 0.4, 4.14, backZ + 0.05],
        ],
        rgba(accent, 0.65),
        null,
        1,
        rgba(accent, 0.9),
      );
    }
    // The window: a sill, a lintel, two struts and a breath of glass.
    pushBox(0, 0, backZ + 0.18, 12.4, 1.0, 0.5, '#224453', '#132c37');
    pushBox(0, 3.55, backZ + 0.18, 12.6, 0.65, 0.5, '#224453', '#132c37');
    for (const x of [-6, 6]) {
      pushBox(x, 0, backZ + 0.12, 0.3, 4.2, 0.55, '#2a5262', '#173440');
      pushQuad(
        [
          [x - 0.1, 1.0, backZ + 0.42],
          [x + 0.1, 1.0, backZ + 0.42],
          [x + 0.1, 3.55, backZ + 0.42],
          [x - 0.1, 3.55, backZ + 0.42],
        ],
        rgba(accent, 0.55),
        null,
        1,
        rgba(accent, 0.9),
      );
    }
    pushQuad(
      [
        [-5.9, 1.0, backZ + 0.3],
        [5.9, 1.0, backZ + 0.3],
        [5.9, 3.55, backZ + 0.3],
        [-5.9, 3.55, backZ + 0.3],
      ],
      'rgba(90, 180, 210, 0.04)',
    );
    // Side walls, with ribs and a light rail.
    for (const side of [-1, 1]) {
      pushQuad(
        [
          [side * DECK.halfW, 0, -DECK.halfD],
          [side * DECK.halfW, 0, DECK.halfD],
          [side * DECK.halfW, 3.4, DECK.halfD],
          [side * DECK.halfW, 3.4, -DECK.halfD],
        ],
        '#0a1720',
        rgba(accent, 0.16),
      );
      for (let z = -9.6; z <= 9.6; z += 2.4) {
        pushBox(side * DECK.halfW, 0, z, 0.28, 3.4, 0.22, '#1c3a47', '#102530');
      }
      pushQuad(
        [
          [side * DECK.halfW, 3.32, -9.8],
          [side * DECK.halfW, 3.32, 9.8],
          [side * DECK.halfW, 3.4, 9.8],
          [side * DECK.halfW, 3.4, -9.8],
        ],
        rgba(accent, 0.4),
        null,
        1,
        rgba(accent, 0.7),
      );
    }
    // Front parapet: the cutaway edge of the deck.
    pushQuad(
      [
        [-DECK.halfW, 0, DECK.halfD],
        [DECK.halfW, 0, DECK.halfD],
        [DECK.halfW, 0.62, DECK.halfD],
        [-DECK.halfW, 0.62, DECK.halfD],
      ],
      '#122a36',
      rgba(accent, 0.3),
    );
    for (let x = -16.8; x < 16.8; x += 2.2) {
      pushQuad(
        [
          [x, 0.45, DECK.halfD - 0.01],
          [x + 1.1, 0.45, DECK.halfD - 0.01],
          [x + 1.1, 0.58, DECK.halfD - 0.01],
          [x, 0.58, DECK.halfD - 0.01],
        ],
        rgba(accent, 0.22),
      );
    }
    // Perimeter beams only: the deck itself stays open to the camera.
    pushBox(
      0,
      4.18,
      DECK.halfD - 0.3,
      DECK.halfW * 2,
      0.22,
      0.3,
      '#1d3c4a',
      '#122934',
    );
    pushBox(
      0,
      4.18,
      -DECK.halfD + 0.3,
      DECK.halfW * 2,
      0.22,
      0.3,
      '#1d3c4a',
      '#122934',
    );
    for (const x of [-DECK.halfW + 0.5, DECK.halfW - 0.5]) {
      pushBox(x, 4.18, 0, 0.3, 0.22, DECK.halfD * 2, '#1d3c4a', '#122934');
    }
    // Corner posts, taller than the walls: the room's frame.
    for (const x of [-DECK.halfW + 0.35, DECK.halfW - 0.35]) {
      for (const z of [-DECK.halfD + 0.35, DECK.halfD - 0.35]) {
        pushBox(x, 0, z, 0.7, 4.5, 0.7, '#285062', '#142e3a');
        pushBox(x, 2.1, z, 0.85, 0.16, 0.85, rgba(accent, 0.5), '#1b3a48');
        pushBox(x, 4.25, z, 0.55, 0.18, 0.55, rgba(accent, 0.8), '#1b3a48');
      }
    }
  }

  function drawDais() {
    const accent = scene.faction?.color || '#38fedc';
    const segments = 44;
    const step = (radius, y, top, edge, glow) => {
      const ring = [];
      for (let index = 0; index < segments; index += 1) {
        const angle = (index / segments) * TAU;
        ring.push([Math.cos(angle) * radius, y, Math.sin(angle) * radius]);
      }
      pushQuad(ring, top, edge, 1.2, glow);
    };
    step(4.0, 0.04, '#17323f', rgba(accent, 0.22));
    step(3.4, 0.16, '#1d3d4a', rgba(accent, 0.38));
    step(2.8, 0.28, '#254b5a', rgba(accent, 0.55), rgba(accent, 0.5));
    step(
      2.2,
      0.4,
      '#3a2a2e',
      'rgba(255, 59, 77, 0.6)',
      'rgba(255, 59, 77, 0.5)',
    );
    // Holo rings on the floor, slowly turning with the clock.
    for (const [radius, speed, alpha] of [
      [2.65, 0.22, 0.4],
      [3.05, -0.14, 0.22],
    ]) {
      const points = [];
      for (let index = 0; index <= 48; index += 1) {
        const angle = scene.time * speed + (index / 48) * TAU + Math.PI / 2;
        points.push([Math.cos(angle) * radius, 0.42, Math.sin(angle) * radius]);
      }
      for (let index = 0; index < points.length - 1; index += 1) {
        const [x1, y1, z1] = points[index];
        const [x2, y2, z2] = points[index + 1];
        const width = 0.06;
        pushQuad(
          [
            [x1 - width, y1, z1 - width],
            [x2 - width, y2, z2 - width],
            [x2 + width, y2, z2 + width],
            [x1 + width, y1, z1 + width],
          ],
          radius > 3.2
            ? rgba(accent, 0.18 * alpha * 3)
            : 'rgba(255, 59, 77, 0.25)',
        );
      }
    }
    // Six pylons, Ultron's guard.
    for (let index = 0; index < 6; index += 1) {
      const angle = (index / 6) * TAU + Math.PI / 6;
      const x = Math.cos(angle) * 3.7;
      const z = Math.sin(angle) * 3.7;
      pushBox(x, 0, z, 0.32, 1.5, 0.32, '#2a3a44', '#141d23');
      pushBox(
        x,
        1.42,
        z,
        0.42,
        0.16,
        0.42,
        'rgba(255, 59, 77, 0.85)',
        '#33141a',
        '#3a1218',
      );
      pushBox(x, 1.58, z, 0.16, 0.14, 0.16, '#ff5a6a', '#33141a');
    }
    // The boss mark on the deck.
    pushQuad(
      [
        [-0.9, 0.44, -1.8],
        [0.9, 0.44, -1.8],
        [0.9, 0.44, -1.2],
        [-0.9, 0.44, -1.2],
      ],
      'rgba(255, 59, 77, 0.35)',
    );
  }

  function drawStations() {
    const accent = scene.faction?.color || '#38fedc';
    for (const [index, station] of STATIONS.entries()) {
      const inward = station.z < 0 ? 1 : -1;
      const role = scene.roles[index] || null;
      const status = role?.status || 'idle';
      const stateColor =
        status === 'blocked'
          ? '#ff5a6a'
          : status === 'retrying'
            ? '#f5cb5c'
            : status === 'ok'
              ? '#50ef39'
              : accent;
      const glow =
        status === 'blocked'
          ? 'rgba(255, 90, 106, 0.42)'
          : status === 'retrying'
            ? 'rgba(245, 203, 92, 0.38)'
            : rgba(stateColor, 0.3);
      const deskZ = station.z + inward * 0.9;
      // A pool of light marks whose console is answering.
      const halo = [];
      for (let step = 0; step < 28; step += 1) {
        const angle = (step / 28) * TAU;
        halo.push([
          station.x + Math.cos(angle) * 3.1,
          0.035,
          station.z + Math.sin(angle) * 2.4,
        ]);
      }
      pushQuad(halo, rgba(stateColor, status === 'ok' ? 0.09 : 0.05));
      // Platform and its status rail.
      pushBox(
        station.x,
        0,
        station.z,
        6.6,
        0.2,
        4.0,
        'rgba(22, 44, 56, 0.96)',
        'rgba(10, 22, 30, 0.96)',
      );
      pushQuad(
        [
          [station.x - 3.2, 0.21, station.z + inward * 2.02],
          [station.x + 3.2, 0.21, station.z + inward * 2.02],
          [station.x + 3.2, 0.21, station.z + inward * 1.82],
          [station.x - 3.2, 0.21, station.z + inward * 1.82],
        ],
        glow,
        null,
        1,
        glow,
      );
      // Desk, top plate and a lit edge.
      pushBox(station.x, 0.2, deskZ, 3.6, 0.62, 1.0, '#2a4d5d', '#162d38');
      pushBox(station.x, 0.82, deskZ, 3.7, 0.07, 1.1, '#3d6678', '#244757');
      pushQuad(
        [
          [station.x - 1.7, 0.9, deskZ + inward * 0.5],
          [station.x + 1.7, 0.9, deskZ + inward * 0.5],
          [station.x + 1.7, 0.94, deskZ + inward * 0.5],
          [station.x - 1.7, 0.94, deskZ + inward * 0.5],
        ],
        rgba(stateColor, 0.6),
        null,
        1,
        rgba(stateColor, 0.8),
      );
      // Keyboard.
      pushQuad(
        [
          [station.x - 0.85, 0.9, deskZ + inward * 0.18],
          [station.x + 0.85, 0.9, deskZ + inward * 0.18],
          [station.x + 0.85, 0.9, deskZ - inward * 0.16],
          [station.x - 0.85, 0.9, deskZ - inward * 0.16],
        ],
        'rgba(190, 226, 240, 0.18)',
      );
      // Monitor: stand, frame, glowing screen.
      const screenZ = deskZ - inward * 0.22;
      pushBox(station.x, 0.88, screenZ, 0.5, 0.38, 0.22, '#26414e', '#152832');
      pushQuad(
        [
          [station.x - 1.25, 1.15, screenZ],
          [station.x + 1.25, 1.15, screenZ],
          [station.x + 1.25, 1.95, screenZ],
          [station.x - 1.25, 1.95, screenZ],
        ],
        'rgba(12, 34, 44, 0.98)',
        rgba(stateColor, 0.65),
      );
      pushQuad(
        [
          [station.x - 1.14, 1.23, screenZ - inward * 0.01],
          [station.x + 1.14, 1.23, screenZ - inward * 0.01],
          [station.x + 1.14, 1.87, screenZ - inward * 0.01],
          [station.x - 1.14, 1.87, screenZ - inward * 0.01],
        ],
        rgba(stateColor, 0.28),
        null,
        1,
        rgba(stateColor, 0.4),
      );
      for (let line = 0; line < 3; line += 1) {
        pushQuad(
          [
            [station.x - 1.0, 1.32 + line * 0.16, screenZ - inward * 0.02],
            [
              station.x + (line === 2 ? 0.2 : 0.85),
              1.32 + line * 0.16,
              screenZ - inward * 0.02,
            ],
            [
              station.x + (line === 2 ? 0.2 : 0.85),
              1.37 + line * 0.16,
              screenZ - inward * 0.02,
            ],
            [station.x - 1.0, 1.37 + line * 0.16, screenZ - inward * 0.02],
          ],
          rgba(stateColor, 0.7),
        );
      }
      // Side tower with its LED column.
      pushBox(
        station.x + 2.25,
        0.2,
        deskZ,
        0.5,
        1.25,
        0.5,
        '#2b4a58',
        '#172c36',
      );
      for (let led = 0; led < 3; led += 1) {
        pushBox(
          station.x + 2.25,
          0.5 + led * 0.28,
          deskZ + inward * 0.26,
          0.12,
          0.12,
          0.06,
          rgba(stateColor, 0.9),
          rgba(stateColor, 0.6),
        );
      }
      // Overhead work lamp: a pole, an arm, a bar of light.
      const poleX = station.x - 2.65;
      pushBox(poleX, 0.2, deskZ, 0.12, 2.55, 0.12, '#345764', '#1a313c');
      pushBox(poleX + 0.55, 2.58, deskZ, 1.2, 0.1, 0.12, '#345764', '#1a313c');
      pushBox(
        station.x - 1.35,
        2.5,
        deskZ,
        1.7,
        0.1,
        0.2,
        rgba(stateColor, 0.8),
        '#223c48',
      );
      pushQuad(
        [
          [station.x - 2.1, 2.47, deskZ + 0.12],
          [station.x - 0.6, 2.47, deskZ + 0.12],
          [station.x - 0.6, 2.47, deskZ - 0.12],
          [station.x - 2.1, 2.47, deskZ - 0.12],
        ],
        rgba(stateColor, 0.22),
      );
      // The role's name, painted on the deck behind its console.
      scene.stack.push({
        depth: scene.view.project(station.x, 0.05, station.z - inward * 1.6)
          .depth,
        draw: () =>
          drawWorldLabel(
            station.x,
            0.05,
            station.z - inward * 1.6,
            role?.label || '',
            rgba(
              status === 'blocked'
                ? '#ff9aa5'
                : status === 'retrying'
                  ? '#ffe6a3'
                  : '#cfeeff',
              0.9,
            ),
            0.46,
          ),
      });
    }
  }

  function drawWorldLabel(x, y, z, text, color, size = 0.3) {
    const point = scene.view.project(x, y, z);
    const font = clamp(point.s * size, 7, 20);
    ctx.font = `600 ${font}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = 4;
    ctx.fillText(text, point.x, point.y);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
  }

  function drawScreens() {
    const faction = scene.faction;
    if (!faction) return;
    const accent = faction.color || '#38fedc';
    const columns = [
      {
        x: -11.6,
        lines: [
          `${faction.name || faction.country} · ${faction.country}`,
          `${faction.progress || 0} % des rôles ont répondu`,
        ],
      },
      {
        x: 11.6,
        lines: [
          `${formatNumber(faction.fiches)} fiches · ${formatNumber(faction.located)} localisées`,
          `JARVIS · ${faction.jarvis?.active || 0} main(s) en plus`,
        ],
      },
    ];
    for (const column of columns) {
      for (const [index, line] of column.lines.entries()) {
        const y = 3.35 - index * 0.42;
        const z = -DECK.halfD + 0.35;
        scene.stack.push({
          depth: scene.view.project(column.x, y, z).depth - 0.02,
          draw: () =>
            drawWorldLabel(column.x, y, z, line, rgba(accent, 0.8), 0.24),
        });
      }
    }
  }

  function drawCrewSprite(agent, position) {
    const scale = position.s;
    const height = clamp(1.5 * scale, 12, 130);
    const width = height * 0.6;
    const x = position.x;
    const y = position.y;
    const body = agent.color;
    const walk =
      agent.mode === 'walkToBoss' ||
      agent.mode === 'walkHome' ||
      agent.mode === 'knocked';
    const bob =
      agent.mode === 'work'
        ? Math.sin(scene.time * 3 + agent.bob) * height * 0.015
        : walk
          ? Math.abs(Math.sin(scene.time * 9 + agent.bob)) * height * 0.05
          : 0;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, width * 0.52, width * 0.18, 0, 0, TAU);
    ctx.fill();
    // Status ring on the deck.
    ctx.strokeStyle = agent.accent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(x, y + 1, width * 0.7, width * 0.26, 0, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(x, y - bob);
    if (agent.down) ctx.rotate(1.4);
    // Legs.
    ctx.fillStyle = 'rgba(8, 14, 18, 0.72)';
    const step = walk
      ? Math.sin(scene.time * 11 + agent.bob) * width * 0.14
      : 0;
    ctx.fillRect(
      -width * 0.34 + step,
      -height * 0.14,
      width * 0.26,
      height * 0.16,
    );
    ctx.fillRect(
      width * 0.08 - step,
      -height * 0.14,
      width * 0.26,
      height * 0.16,
    );
    // Suit.
    const gradient = ctx.createLinearGradient(0, -height, 0, 0);
    gradient.addColorStop(0, rgba(body, 1));
    gradient.addColorStop(1, rgba(body, 0.55));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.roundRect(
      -width / 2,
      -height * 0.94,
      width,
      height * 0.84,
      width * 0.44,
    );
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = Math.max(1, width * 0.04);
    ctx.stroke();
    // Chest panel.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.roundRect(
      -width * 0.18,
      -height * 0.62,
      width * 0.36,
      height * 0.22,
      width * 0.12,
    );
    ctx.fill();
    // Arms.
    ctx.strokeStyle = rgba(body, 0.85);
    ctx.lineWidth = width * 0.16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-width * 0.46, -height * 0.7);
    ctx.lineTo(-width * 0.62, -height * 0.46);
    ctx.moveTo(width * 0.46, -height * 0.7);
    ctx.lineTo(width * 0.62, -height * 0.46);
    ctx.stroke();
    // Backpack.
    ctx.fillStyle = 'rgba(4, 10, 14, 0.4)';
    ctx.beginPath();
    ctx.roundRect(
      -width * 0.68,
      -height * 0.78,
      width * 0.22,
      height * 0.46,
      width * 0.1,
    );
    ctx.fill();
    // Helmet visor.
    ctx.fillStyle = 'rgba(228, 250, 255, 0.95)';
    ctx.beginPath();
    ctx.ellipse(
      width * 0.14,
      -height * 0.74,
      width * 0.27,
      height * 0.11,
      -0.08,
      0,
      TAU,
    );
    ctx.fill();
    ctx.fillStyle = 'rgba(80, 170, 200, 0.4)';
    ctx.beginPath();
    ctx.ellipse(
      width * 0.2,
      -height * 0.76,
      width * 0.1,
      height * 0.04,
      -0.08,
      0,
      TAU,
    );
    ctx.fill();
    ctx.restore();
    if (agent.mode === 'complain') {
      ctx.font = `700 ${clamp(scale * 0.24, 8, 16)}px "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe27a';
      ctx.fillText('!', x, y - height * 1.2);
      ctx.textAlign = 'left';
    }
  }

  function drawUltron() {
    const point = scene.view.project(DAIS.x, 0.44, DAIS.z);
    const scale = point.s;
    const height = clamp(4.1 * scale, 80, 380);
    const unit = height / 100;
    const kick = scene.kick > 0 ? Math.sin(scene.kick * Math.PI) : 0;
    const bob = Math.sin(scene.time * 1.4) * 1.1;
    const red = '#ff3b4d';
    ctx.save();
    ctx.translate(point.x, point.y);
    // Shadow and the red pool he stands in.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 0, height * 0.28, height * 0.08, 0, 0, TAU);
    ctx.fill();
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, height * 0.4);
    pool.addColorStop(0, 'rgba(255, 59, 77, 0.28)');
    pool.addColorStop(1, 'rgba(255, 59, 77, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(0, 0, height * 0.4, height * 0.13, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.scale(unit * 1.18, unit);
    ctx.translate(0, bob);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const metal = ctx.createLinearGradient(-28, -100, 30, -40);
    metal.addColorStop(0, '#9aa7b3');
    metal.addColorStop(0.35, '#59646e');
    metal.addColorStop(1, '#141a20');
    const darkMetal = '#1a2128';

    // Left leg.
    const leg = (x, swing) => {
      ctx.save();
      ctx.translate(x, -48);
      ctx.rotate(swing);
      ctx.fillStyle = metal;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.lineTo(6, 0);
      ctx.lineTo(8, 24);
      ctx.lineTo(4, 40);
      ctx.lineTo(-5, 40);
      ctx.lineTo(-7, 24);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Shin joint.
      ctx.fillStyle = '#2b3540';
      ctx.beginPath();
      ctx.arc(0, 24, 5.5, 0, TAU);
      ctx.fill();
      // Foot.
      ctx.fillStyle = '#232c35';
      ctx.beginPath();
      ctx.roundRect(-8, 38, 15, 10, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 59, 77, 0.55)';
      ctx.fillRect(-7, 45, 13, 1.6);
      ctx.restore();
    };
    leg(-12, 0.06);
    leg(13, -kick * 0.9);

    // Pelvis and abdomen.
    ctx.fillStyle = darkMetal;
    ctx.beginPath();
    ctx.roundRect(-16, -54, 32, 10, 3);
    ctx.fill();
    for (let plate = 0; plate < 3; plate += 1) {
      ctx.fillStyle = plate % 2 ? '#3a444f' : '#2b343d';
      ctx.beginPath();
      ctx.roundRect(-12, -64 + plate * 4.2, 24, 3.6, 1.4);
      ctx.fill();
    }

    // Torso.
    const torso = () => {
      ctx.beginPath();
      ctx.moveTo(-25, -86);
      ctx.lineTo(25, -86);
      ctx.lineTo(19, -58);
      ctx.lineTo(12, -52);
      ctx.lineTo(-12, -52);
      ctx.lineTo(-19, -58);
      ctx.closePath();
    };
    ctx.fillStyle = metal;
    torso();
    ctx.fill();
    ctx.strokeStyle = 'rgba(210, 230, 245, 0.22)';
    ctx.lineWidth = 1.2;
    torso();
    ctx.stroke();
    // Chest plates.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-19, -74);
    ctx.lineTo(-6, -78);
    ctx.moveTo(19, -74);
    ctx.lineTo(6, -78);
    ctx.stroke();
    // Arc core.
    ctx.shadowColor = red;
    ctx.shadowBlur = 18;
    ctx.fillStyle = red;
    ctx.beginPath();
    ctx.arc(0, -72, 4.6, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(0, -72, 1.6, 0, TAU);
    ctx.fill();
    // Chest vents.
    ctx.fillStyle = 'rgba(10, 14, 18, 0.8)';
    for (const side of [-1, 1]) {
      for (let slit = 0; slit < 3; slit += 1) {
        ctx.fillRect(side * 12 - 3, -66 + slit * 3, 6, 1.4);
      }
    }

    // Shoulders.
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 27, -84);
      ctx.rotate(side * 0.32);
      ctx.fillStyle = '#3b4652';
      ctx.beginPath();
      ctx.ellipse(0, 0, 13, 9.5, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 240, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#121820';
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 4, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Arms and claw hands.
    for (const side of [-1, 1]) {
      const elbowX = side * 37;
      ctx.strokeStyle = '#2f3a45';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(side * 29, -80);
      ctx.lineTo(elbowX, -64);
      ctx.lineTo(elbowX + side * 1.5, -45);
      ctx.stroke();
      ctx.strokeStyle = '#5d6a76';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(side * 29, -80);
      ctx.lineTo(elbowX, -64);
      ctx.stroke();
      // Hand.
      ctx.fillStyle = '#232c35';
      ctx.beginPath();
      ctx.arc(elbowX + side * 1.5, -42, 5, 0, TAU);
      ctx.fill();
      for (let finger = -1; finger <= 1; finger += 1) {
        ctx.strokeStyle = '#39434e';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(elbowX + side * 1.5, -40);
        ctx.lineTo(elbowX + side * 1.5 + finger * 3, -34);
        ctx.stroke();
      }
    }

    // Neck and head.
    ctx.fillStyle = '#20272f';
    ctx.fillRect(-7, -90, 14, 6);
    const head = () => {
      ctx.beginPath();
      ctx.moveTo(-16, -92);
      ctx.lineTo(-11, -101);
      ctx.lineTo(0, -104);
      ctx.lineTo(11, -101);
      ctx.lineTo(16, -92);
      ctx.lineTo(13, -86);
      ctx.lineTo(0, -83);
      ctx.lineTo(-13, -86);
      ctx.closePath();
    };
    ctx.fillStyle = '#232b33';
    head();
    ctx.fill();
    ctx.strokeStyle = 'rgba(200, 225, 240, 0.3)';
    ctx.lineWidth = 1;
    head();
    ctx.stroke();
    // Crest.
    ctx.fillStyle = '#39434e';
    ctx.beginPath();
    ctx.moveTo(-3, -104);
    ctx.lineTo(3, -104);
    ctx.lineTo(5, -96);
    ctx.lineTo(-5, -96);
    ctx.closePath();
    ctx.fill();
    // Cheek guards.
    ctx.fillStyle = '#161c23';
    ctx.beginPath();
    ctx.moveTo(-16, -92);
    ctx.lineTo(-9, -90);
    ctx.lineTo(-10, -84);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(16, -92);
    ctx.lineTo(9, -90);
    ctx.lineTo(10, -84);
    ctx.closePath();
    ctx.fill();
    // Twin optics, cut as slits under a hard brow: the face is a machine's.
    ctx.shadowColor = red;
    ctx.shadowBlur = 22;
    ctx.fillStyle = red;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 3, -96.4);
      ctx.lineTo(side * 11.6, -94.2);
      ctx.lineTo(side * 11, -91.4);
      ctx.lineTo(side * 3.4, -93.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    // Brow ridge and jaw.
    ctx.strokeStyle = 'rgba(180, 200, 215, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-12, -97.4);
    ctx.lineTo(-3, -98.4);
    ctx.moveTo(12, -97.4);
    ctx.lineTo(3, -98.4);
    ctx.moveTo(-11, -88.4);
    ctx.lineTo(11, -88.4);
    ctx.stroke();
    // Mouth grill: a row of teeth-like vents.
    ctx.fillStyle = 'rgba(6, 10, 14, 0.85)';
    ctx.beginPath();
    ctx.roundRect(-8, -88, 16, 3.2, 1);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150, 170, 185, 0.55)';
    ctx.lineWidth = 0.7;
    for (let vent = -3; vent <= 3; vent += 1) {
      ctx.beginPath();
      ctx.moveTo(vent * 2.2, -87.9);
      ctx.lineTo(vent * 2.2, -84.9);
      ctx.stroke();
    }
    // Antennae.
    ctx.strokeStyle = '#4a5662';
    ctx.lineWidth = 1.4;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 13, -99);
      ctx.lineTo(side * 19, -106);
      ctx.stroke();
      ctx.fillStyle = red;
      ctx.beginPath();
      ctx.arc(side * 19.4, -106.4, 1.2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // Name, above the head.
    ctx.font = `700 ${clamp(scale * 0.24, 9, 18)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 170, 180, 0.92)';
    ctx.shadowColor = 'rgba(255, 59, 77, 0.6)';
    ctx.shadowBlur = 10;
    ctx.fillText('ULTRON', 0, -height * 1.14);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
    ctx.restore();
  }

  function drawOrchestrator() {
    const orbit = scene.orbiters[0];
    const point = scene.view.project(orbit.x, 0, orbit.z);
    const height = clamp(1.4 * point.s, 14, 110);
    const width = height * 0.6;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 0, width * 0.55, width * 0.18, 0, 0, TAU);
    ctx.fill();
    const gold = ctx.createLinearGradient(0, -height, 0, 0);
    gold.addColorStop(0, '#ffe9a8');
    gold.addColorStop(1, '#b98a1e');
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.roundRect(-width / 2, -height * 0.9, width, height * 0.8, width * 0.4);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.ellipse(
      width * 0.12,
      -height * 0.7,
      width * 0.24,
      height * 0.09,
      0,
      0,
      TAU,
    );
    ctx.fill();
    ctx.font = `600 ${clamp(point.s * 0.16, 7, 13)}px "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 224, 140, 0.85)';
    ctx.fillText('ORCHESTRATEUR', 0, -height * 1.02);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  function drawHelpers() {
    for (const helper of scene.helpers) {
      const point = scene.view.project(helper.x, 0.05, helper.z);
      const height = clamp(1.15 * point.s, 12, 90);
      const width = height * 0.6;
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.ellipse(0, 0, width * 0.5, width * 0.16, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = rgba(helper.color, 0.9);
      ctx.beginPath();
      ctx.roundRect(-width / 2, -height, width, height * 0.9, width * 0.45);
      ctx.fill();
      ctx.fillStyle = rgba('#dff6ff', 0.9);
      ctx.beginPath();
      ctx.ellipse(
        width * 0.1,
        -height * 0.78,
        width * 0.24,
        height * 0.09,
        0,
        0,
        TAU,
      );
      ctx.fill();
      // A hand tool: wrench or badge.
      ctx.strokeStyle = helper.color;
      ctx.lineWidth = Math.max(1, width * 0.1);
      ctx.beginPath();
      ctx.moveTo(-width * 0.8, -height * 0.8);
      ctx.lineTo(-width * 0.35, -height * 0.55);
      ctx.stroke();
      ctx.font = `600 ${clamp(point.s * 0.14, 7, 12)}px "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = rgba(helper.color, 0.85);
      ctx.fillText(helper.label || 'main', 0, -height * 1.15);
      ctx.textAlign = 'left';
      ctx.restore();
    }
  }

  function drawTooltip() {
    if (!scene.hovered) return;
    const target = scene.hovered;
    const lines = target.lines;
    ctx.font = '11px "Inter", system-ui, sans-serif';
    let width = 0;
    for (const line of lines)
      width = Math.max(width, ctx.measureText(line).width);
    width = clamp(width + 22, 160, 300);
    const lineHeight = 15;
    const height = lines.length * lineHeight + 18;
    let x = scene.pointer.x + 16;
    let y = scene.pointer.y + 14;
    if (x + width > scene.width - 8) x = scene.pointer.x - width - 16;
    if (y + height > scene.height - 8) y = scene.pointer.y - height - 10;
    x = clamp(x, 8, scene.width - width - 8);
    y = clamp(y, 8, scene.height - height - 8);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(7, 18, 26, 0.97)';
    ctx.strokeStyle = rgba(target.accent || '#38fedc', 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 8);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
    lines.forEach((line, index) => {
      ctx.font =
        index === 0
          ? '700 11px "Inter", system-ui, sans-serif'
          : '11px "Inter", system-ui, sans-serif';
      ctx.fillStyle =
        index === 0
          ? rgba(target.accent || '#38fedc', 0.95)
          : index === lines.length - 1
            ? 'rgba(186, 214, 232, 0.55)'
            : 'rgba(214, 234, 245, 0.85)';
      ctx.fillText(line, x + 11, y + 20 + index * lineHeight);
    });
    ctx.restore();
  }

  function roleTooltip(agent, role) {
    const lines = [
      `${role?.label || agent.roleId} · ${STATUS_TEXT[role?.status] || role?.status || '—'}`,
      `Mission : ${role?.mission || '—'}`,
      `Dernier : ${role?.lastError || role?.lastResult || 'rien d’écrit'}`,
    ];
    if (role?.busy) lines.push('En cours : tâche non terminée, aucune relance');
    if (role?.nextAttemptAt)
      lines.push(`Prochaine : ${formatSoon(role.nextAttemptAt) || '—'}`);
    lines.push(
      `${formatNumber(role?.attempts)} essai(s) · ${formatNumber(role?.failures)} échec(s)`,
    );
    if (role?.dependsOn?.length)
      lines.push(
        `Dépend de : ${role.dependsOn
          .map(
            (id) => scene.roles.find((entry) => entry.id === id)?.label || id,
          )
          .join(', ')}`,
      );
    const helpers = scene.helpers.filter((helper) => helper.role === role?.id);
    if (helpers.length)
      lines.push(
        `Mains JARVIS : ${helpers
          .map((helper) => `${helper.label} ${helper.status}`)
          .join(' · ')}`,
      );
    return lines;
  }

  function ultronTooltip() {
    const faction = scene.faction;
    if (!faction) return ['ULTRON'];
    return [
      `ULTRON · ${faction.flag || ''} ${faction.name || faction.country}`,
      `Rôles répondus : ${faction.rolesDone || 0}/${faction.rolesTotal || 0} · ${faction.progress || 0} %`,
      `Tâche en cours : ${
        scene.roles.find((role) => role.busy)?.label || 'aucune'
      }`,
      `JARVIS : ${faction.jarvis?.active || 0} main(s) active(s), ${faction.jarvis?.done || 0} mission(s) faite(s)`,
      `Dernière décision : ${
        faction.jarvis?.decisions?.slice(-1)[0]?.reason || 'aucune'
      }`,
      `${formatNumber(faction.revivals)} relance(s) programmée(s)`,
    ];
  }

  function drawActors() {
    for (const agent of scene.agents) {
      const point = scene.view.project(agent.x, 0, agent.z);
      scene.stack.push({
        depth: point.depth - 0.05,
        actor: 'agent',
        agent,
        sx: point.x,
        sy: point.y,
        draw: () => drawCrewSprite(agent, point),
      });
    }
    for (const helper of scene.helpers) {
      const point = scene.view.project(helper.x, 0, helper.z);
      scene.stack.push({
        depth: point.depth - 0.04,
        actor: 'helper',
        helper,
        sx: point.x,
        sy: point.y,
        draw: () => {},
      });
    }
    scene.stack.push({
      depth: scene.view.project(DAIS.x, 0.44, DAIS.z).depth - 0.6,
      actor: 'ultron',
      sx: scene.view.project(DAIS.x, 0, DAIS.z).x,
      sy: scene.view.project(DAIS.x, 0, DAIS.z).y,
      draw: () => drawUltron(),
    });
    const orch = scene.orbiters[0];
    const orchPoint = scene.view.project(orch.x, 0, orch.z);
    scene.stack.push({
      depth: orchPoint.depth,
      actor: 'orch',
      sx: orchPoint.x,
      sy: orchPoint.y,
      draw: () => drawOrchestrator(),
    });
  }

  function hitTest() {
    if (!scene.pointer.inside) {
      scene.hovered = null;
      return;
    }
    let best = null;
    let bestDistance = 34;
    for (const agent of scene.agents) {
      const point = scene.view.project(agent.x, 0, agent.z);
      const height = clamp(1.5 * point.s, 12, 130);
      const dx = scene.pointer.x - point.x;
      const dy = scene.pointer.y - (point.y - height * 0.5);
      const distance = Math.hypot(dx, dy * 0.8);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {
          kind: 'agent',
          accent: agent.accent,
          lines: roleTooltip(
            agent,
            scene.roles.find((role) => role.id === agent.roleId),
          ),
        };
      }
    }
    const ultronPoint = scene.view.project(DAIS.x, 0.44, DAIS.z);
    const ultronHeight = clamp(4.1 * ultronPoint.s, 80, 380);
    if (
      Math.hypot(
        scene.pointer.x - ultronPoint.x,
        (scene.pointer.y - (ultronPoint.y - ultronHeight * 0.6)) * 0.8,
      ) <
      ultronHeight * 0.55
    ) {
      best = {
        kind: 'ultron',
        accent: '#ff5a6a',
        lines: ultronTooltip(),
      };
    }
    for (const helper of scene.helpers) {
      const point = scene.view.project(helper.x, 0, helper.z);
      const height = clamp(1.15 * point.s, 12, 90);
      if (
        Math.hypot(
          scene.pointer.x - point.x,
          scene.pointer.y - (point.y - height * 0.5),
        ) < 20
      ) {
        best = {
          kind: 'helper',
          accent: helper.color,
          lines: [
            `${helper.label} · ${helper.status}`,
            `Role : ${
              scene.roles.find((role) => role.id === helper.role)?.label ||
              helper.role
            }`,
            `Mission : ${helper.mission}`,
            `Raison : ${helper.reason || '—'}`,
            `Résultat : ${helper.result || helper.error || 'en cours'}`,
          ],
        };
      }
    }
    scene.hovered = best;
    if (onHover)
      onHover(
        best
          ? { kind: best.kind, lines: best.lines, agent: best.agent || null }
          : null,
      );
  }

  function step(dt) {
    scene.time += dt;
    // The orchestrator walks the ring, pausing at each console.
    const orbit = scene.orbiters[0];
    orbit.angle += dt * orbit.speed;
    orbit.x = Math.cos(orbit.angle) * 7.4;
    orbit.z = Math.sin(orbit.angle) * 6.2;
    const second = scene.orbiters[1];
    second.angle += dt * second.speed;
    second.x = Math.cos(second.angle) * 9.4;
    second.z = Math.sin(second.angle) * 7.8;

    if (scene.kick > 0) scene.kick = Math.max(0, scene.kick - dt * 2.2);

    for (const agent of scene.agents) {
      if (agent.mode === 'work') {
        agent.nextDrift -= dt;
        if (agent.nextDrift <= 0) {
          const role = scene.roles.find((entry) => entry.id === agent.roleId);
          const chance =
            role?.status === 'retrying' || role?.status === 'blocked'
              ? 0.85
              : 0.35;
          // Two at the boss at most: a queue, not a stampede.
          const waiting = scene.agents.filter(
            (entry) =>
              entry.mode === 'walkToBoss' ||
              entry.mode === 'complain' ||
              entry.mode === 'knocked',
          ).length;
          if (Math.random() < chance && waiting < 2) {
            agent.mode = 'walkToBoss';
            agent.walkFrom = { x: agent.x, z: agent.z };
            agent.walkTo = {
              x: COMPLAINT.x + (agent.index - 3.5) * 0.62,
              z: COMPLAINT.z - Math.abs(agent.index - 3.5) * 0.14,
            };
            agent.walkT = 0;
            agent.walkDuration = 1.6 + Math.random() * 0.8;
          } else {
            agent.nextDrift = 6 + Math.random() * 10;
          }
        }
      } else if (agent.mode === 'walkToBoss') {
        agent.walkT = Math.min(1, agent.walkT + dt / agent.walkDuration);
        const t = agent.walkT;
        agent.x = lerp(agent.walkFrom.x, agent.walkTo.x, t);
        agent.z = lerp(agent.walkFrom.z, agent.walkTo.z, t);
        agent.face = Math.atan2(
          agent.walkTo.x - agent.walkFrom.x,
          agent.walkTo.z - agent.walkFrom.z,
        );
        if (t >= 1) {
          agent.mode = 'complain';
          agent.modeStarted = scene.time;
          scene.kick = 1;
          scene.kicks += 1;
          scene.kickTarget = agent;
        }
      } else if (agent.mode === 'complain') {
        if (scene.time - agent.modeStarted > 1.1) {
          agent.mode = 'knocked';
          agent.modeStarted = scene.time;
          const dx = agent.x - COMPLAINT.x;
          const dz = agent.z - COMPLAINT.z;
          const length = Math.hypot(dx, dz) || 1;
          agent.knock = { x: dx / length, z: dz / length };
        }
      } else if (agent.mode === 'knocked') {
        const t = (scene.time - agent.modeStarted) / 0.6;
        agent.x += (agent.knock?.x || 0) * dt * 2.2;
        agent.z += (agent.knock?.z || 0) * dt * 2.2;
        agent.down = t < 0.55;
        if (t >= 1) {
          agent.mode = 'walkHome';
          agent.down = false;
          agent.walkFrom = { x: agent.x, z: agent.z };
          agent.walkTo = { x: agent.homeX, z: agent.homeZ };
          agent.walkT = 0;
          agent.walkDuration = 1.8;
        }
      } else if (agent.mode === 'walkHome') {
        agent.walkT = Math.min(1, agent.walkT + dt / agent.walkDuration);
        agent.x = lerp(agent.walkFrom.x, agent.walkTo.x, agent.walkT);
        agent.z = lerp(agent.walkFrom.z, agent.walkTo.z, agent.walkT);
        if (agent.walkT >= 1) {
          agent.mode = 'work';
          agent.nextDrift = 7 + Math.random() * 12;
        }
      }
    }
  }

  function render() {
    if (!scene.view) return;
    scene.stack = [];
    scene.quadItems = [];
    drawBackground();
    drawFloor();
    drawHull();
    drawDais();
    drawScreens();
    drawStations();
    drawActors();
    drawHelpers();
    const items = [...scene.quadItems, ...scene.stack];
    items.sort((left, right) => right.depth - left.depth);
    for (const item of items) item.draw();
    const vignette = ctx.createRadialGradient(
      scene.width / 2,
      scene.height * 0.5,
      Math.min(scene.width, scene.height) * 0.32,
      scene.width / 2,
      scene.height * 0.5,
      Math.max(scene.width, scene.height) * 0.78,
    );
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, scene.width, scene.height);
    hitTest();
    drawTooltip();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - (scene.last || now)) / 1000);
    scene.last = now;
    step(dt);
    render();
    scene.raf = requestAnimationFrame(frame);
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

  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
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
    resize,
    destroy() {
      cancelAnimationFrame(scene.raf);
      observer?.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      scene.agents = [];
      scene.helpers = [];
      scene.stack = [];
      scene.quadItems = [];
    },
    get hovered() {
      return scene.hovered;
    },
    get kicks() {
      return scene.kicks;
    },
  };
}
