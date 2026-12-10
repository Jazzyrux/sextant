/**
 * Le plan d'un etage : salles, decors et meta des batiments.
 *
 * Les dimensions de salle, les libelles de role, la description des batiments
 * et le placement en grille.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { readdirSync } from 'node:fs';

import { join } from 'node:path';

import { count, iso, readJson } from './base.js';

export function countDirs(path) {
  try {
    return readdirSync(path, { withFileTypes: true }).length;
  } catch {
    return null;
  }
}

export function readMcpMetrics(root) {
  const discovery = readJson(join(root, '.gev', 'discovery', 'mcp-state.json'), {});
  const clients = readJson(join(root, '.gev', 'credentials', 'mcp-clients.json'), {});
  const recipes = countDirs(join(root, '.gev', 'mcp', 'recipes'));
  const serverCount = Array.isArray(discovery?.servers)
    ? discovery.servers.length
    : discovery?.servers && typeof discovery.servers === 'object'
      ? Object.keys(discovery.servers).length
      : null;
  const clientCount = Array.isArray(clients?.clients)
    ? clients.clients.length
    : clients?.clients && typeof clients.clients === 'object'
      ? Object.keys(clients.clients).length
      : null;
  const pendingCount = Array.isArray(clients?.pending)
    ? clients.pending.length
    : clients?.pending && typeof clients.pending === 'object'
      ? Object.keys(clients.pending).length
      : null;
  return {
    servers: serverCount,
    clients: clientCount,
    pending: pendingCount,
    recipes,
    lastRunAt: iso(discovery?.lastRunAt),
  };
}

export const AUTO_COUNTRY_BATCH = 10;

export const ROOM_W = 24;
export const ROOM_H = 19;
export const ROOM_GAP = 2;
export const ROOM_PAD = 3;

export const BUILDING_META = [
  {
    id: 'pays',
    label: 'Pays & recherche',
    short: 'PAYS',
    glyph: '⌖',
    description:
      'Un étage par pays. Chaque étage est un bataillon : son poste de commandement, ses neuf équipes et son unité d’acquisition. Les étages de support (nuit, forge, intégration) sont marqués comme tels.',
  },
  {
    id: 'document',
    label: 'Document mère',
    short: 'DOCUMENT',
    glyph: '▤',
    description:
      'Les six volumes du dossier ATLAS / StarNet, page par page : 114 pages réelles, ni résumé ni page inventée.',
  },
  {
    id: 'commerce',
    label: 'Exploitation commerciale',
    short: 'COMMERCE',
    glyph: '◇',
    description:
      'Aucun catalogue pré-rempli. Chaque étage vient d’une proposition d’agent tirée d’un livrable de Pays & recherche — quoi inventer, où et comment. Le propriétaire approuve avant construction ; sans proposition approuvée, le bâtiment reste vide.'
  },
  {
    id: 'services',
    label: 'Services & boutiques',
    short: 'SERVICES',
    glyph: '◫',
    description:
      'Les activités où l’outil sert de prescripteur ne sont pas pré-listées. Un agent propose quoi inventer, où et comment à partir d’un livrable de Pays & recherche ; le propriétaire approuve ; chaque étage construit est alors tracé par son run source.'
  },
];

const BUILDING_BY_ID = new Map(BUILDING_META.map((building) => [building.id, building]));

export function zeroProduction() {
  return {
    runs: 0,
    runsDone: 0,
    runsFailed: 0,
    tasksDone: 0,
    deliverables: 0,
    fiches: null,
    enriched: null,
    pending: null,
    measured: 0,
    workLevel: 1,
    workLevelLabel: 'niveau 1 · 0 livrable',
    ratings: 0,
    xpApproved: 0,
    maxAgentLevel: null,
    averageAgentLevel: null,
    levelsKnown: 0,
  };
}

export function layoutRooms(rooms, requestedCols = 4) {
  const count = Array.isArray(rooms) ? rooms.length : 0;
  const cols = Math.max(1, Math.min(Number(requestedCols) || 4, Math.max(1, count), 6));
  const rows = Math.max(1, Math.ceil(count / cols));
  const width = ROOM_PAD * 2 + cols * ROOM_W + Math.max(0, cols - 1) * ROOM_GAP;
  const height = ROOM_PAD * 2 + rows * ROOM_H + Math.max(0, rows - 1) * ROOM_GAP;
  rooms.forEach((room, index) => {
    room.x = ROOM_PAD + (index % cols) * (ROOM_W + ROOM_GAP);
    room.y = ROOM_PAD + Math.floor(index / cols) * (ROOM_H + ROOM_GAP);
    room.w = ROOM_W;
    room.h = ROOM_H;
  });
  return { w: width, h: height, cols, rows };
}

export function decorateRoom(room, cell) {
  const agent = room.agentId
    ? (cell.agents || []).find((row) => row.id === room.agentId)
    : null;
  return {
    ...room,
    agentName: agent?.name || null,
    agentRole: agent?.role || null,
    agentStatus: agent?.status || room.status || null,
    agentLevel: agent?.level ?? null,
    agentXp: agent?.xp ?? null,
    agentDeliverables: agent?.deliverables ?? null,
  };
}
