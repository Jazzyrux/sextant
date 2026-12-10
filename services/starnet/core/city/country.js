/**
 * Les etages pays et le batiment des documents.
 *
 * Un etage par pays, une salle par dossier lu, et le batiment qui rassemble les
 * pages de dossier.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { existsSync, readFileSync } from 'node:fs';

import { join } from 'node:path';

import { ROLE_LABELS, readJson, text } from './base.js';

import { statusLabel } from './cells.js';

import { ROOM_H, ROOM_W, decorateRoom, layoutRooms, zeroProduction } from './layout.js';

export function buildCountryFloor({ cell, index, batch, now }) {
  const state = batch?.states?.[cell.code] || { state: 'queued', rank: null };
  const floorId = `pays-${cell.code}`;
  // Une seule identité par salle : `placementOf` et la carte doivent pointer
  // exactement le même endroit. Les salles de rôle gardent l'id du modèle
  // (`<agent>-room`), les salles communes prennent l'id de l'étage.
  const commonRoomId = (room) => {
    if (room.kind === 'office') return `${floorId}-office`;
    if (room.kind === 'team') return `${floorId}-team`;
    if (room.kind === 'night') return `${floorId}-night`;
    if (room.kind === 'unit') return `${floorId}-unit`;
    if (room.kind === 'meeting') return `${floorId}-meeting`;
    if (room.kind === 'jarvis') return `${floorId}-jarvis`;
    if (room.kind === 'rest') return `${floorId}-rest`;
    if (room.kind === 'training') return `${floorId}-training`;
    return room.id;
  };
  const rooms = (cell.rooms || []).map((room) => {
    const decorated = decorateRoom(room, cell);
    if (decorated.kind === 'role') {
      decorated.label = ROLE_LABELS[decorated.agentRole] || decorated.label;
    } else if (decorated.kind === 'office') {
      decorated.label = 'Poste de commandement · orchestrateur';
    }
    return {
      ...decorated,
      id: commonRoomId(room),
      building: 'pays',
      floorId,
      floor: index,
      floorCode: cell.code,
      floorName: cell.name,
    };
  });
  const unitAgent = (cell.agents || []).find((agent) => agent.kind === 'unit') || null;
  let unitRoom = rooms.find((room) => room.kind === 'unit') || null;
  if (!unitRoom) {
    const production = cell.production || {};
    unitRoom = {
      id: `${floorId}-unit`,
      kind: 'unit',
      label: 'Unité d’acquisition',
      status: cell.status,
      statusLabel: cell.statusLabel,
      busy: false,
      agentId: unitAgent?.id || null,
      agentName: unitAgent?.name || null,
      lastResult:
        production.fiches === null || production.fiches === undefined
          ? 'unité non mesurée dans country-army.json'
          : `${production.fiches} fiche(s) · ${production.enriched ?? '—'} enrichie(s) · ${production.pending ?? '—'} en attente`,
      lastError: null,
      lastRunAt: cell.lastRunAt,
      metrics: [
        { label: 'fiches', value: production.fiches ?? null },
        { label: 'enrichies', value: production.enriched ?? null },
        { label: 'attente', value: production.pending ?? null },
      ],
      building: 'pays',
      floorId,
      floor: index,
      floorCode: cell.code,
      floorName: cell.name,
    };
    rooms.push(unitRoom);
  }
  // Une seule identité de salle pour que `placementOf` et la carte parlent du
  // même endroit, que l'unité vienne de buildCell ou soit ajoutée ici.
  if (unitRoom) {
    unitRoom.id = `${floorId}-unit`;
    unitRoom.agentId = unitRoom.agentId || unitAgent?.id || null;
    unitRoom.agentName = unitRoom.agentName || unitAgent?.name || null;
  }
  // Fifteen rooms read better in three columns: on the narrow preview panel a
  // fourth column shrinks every label below nine pixels.
  const layout = layoutRooms(rooms, rooms.length > 16 ? 4 : 3);
  return {
    id: `pays-${cell.code}`,
    building: 'pays',
    index,
    code: cell.code,
    flag: cell.flag || '',
    label: `ÉTAGE ${String(index).padStart(2, '0')}`,
    name: cell.name,
    theme: `${cell.agents.length} agent${cell.agents.length > 1 ? 's' : ''} · ${rooms.length} salles`,
    status: cell.status,
    statusLabel: cell.statusLabel,
    kind: cell.kind,
    agents: cell.agents.length,
    agentList: cell.agents,
    rolesOk: cell.rolesOk,
    rolesTotal: cell.rolesTotal,
    progress: cell.progress,
    production: cell.production,
    deliverables: cell.deliverables,
    lastRunAt: cell.lastRunAt,
    mission: cell.mission,
    cycle: cell.cycle,
    jarvis: cell.jarvis,
    orchestrator: cell.orchestrator || null,
    orchestratorPresent: Boolean(cell.orchestrator?.id),
    ultron: cell.ultron,
    batch: state,
    rooms,
    // Tous les agents de la cellule ont un poste (reçu de dotation), pas
    // seulement les salles qui portent un agentId : l'équipe et l'unité
    // comptent aussi leurs membres.
    agentsPlaced: cell.agents.length,
    agentsTotal: cell.agents.length,
    world: { w: layout.w, h: layout.h },
    layout: { cols: layout.cols, rows: layout.rows, roomW: ROOM_W, roomH: ROOM_H },
    metrics: [
      { label: 'agents', value: cell.agents.length },
      { label: 'rôles', value: `${cell.rolesOk}/${cell.rolesTotal}` },
      { label: 'livrables', value: cell.production.deliverables },
      { label: 'travail', value: cell.production.measured },
    ],
  };
}

/**
 * Read the master document without summarising it. The file is the concatenation
 * of six PDFs; each page carries its own footer marker. Volume 01 uses
 * “1 / 19”, volumes 02–06 use “Page 1 / 22”. A page that has no marker is not
 * invented: it is simply absent.
 */
function readDossierPages(root) {
  const file = join(root, 'docs', 'ATLAS-STARNET-DOSSIER.txt');
  if (!existsSync(file)) return null;
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  if (!text.trim()) return null;
  const covers = [];
  const coverPattern =
    /ATLAS\s*\/\s*STARNET\s*-\s*Volume\s*(\d{2})\s*-\s*Conception proposée\s*Page\s+1\s*\/\s*(\d+)/g;
  let cover;
  while ((cover = coverPattern.exec(text))) {
    covers.push({ id: String(cover[1]), index: cover.index, of: Number(cover[2]) || null });
  }
  const starts = covers.length ? covers.slice() : [];
  if (!starts.length || starts[0].id !== '01') {
    starts.unshift({ id: '01', index: 0, of: 19 });
  }
  const volumes = [];
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const end = index + 1 < starts.length ? starts[index + 1].index : text.length;
    const chunk = text.slice(start.index, end);
    const markers =
      start.id === '01'
        ? [...chunk.matchAll(/ATLAS\s*·\s*Proposition de conception\s*·\s*25 novembre 2026\s*(\d+)\s*\/\s*(\d+)/g)]
        : [...chunk.matchAll(/Page\s+(\d+)\s*\/\s*(\d+)/g)];
    const pages = [];
    let previousEnd = 0;
    for (const marker of markers) {
      const number = Number(marker[1]) || pages.length + 1;
      const of = Number(marker[2]) || null;
      let body = chunk.slice(previousEnd, marker.index).replace(/\s+/g, ' ').trim();
      // The running header repeats on every page; it is furniture, not content.
      body = body
        .replace(/^ATLAS\s*\/\s*STARNET\s*-\s*VOLUME\s*\d+\s*/i, '')
        .replace(/^ATLAS\s*·\s*Proposition de conception\s*·\s*25 novembre 2026\s*/i, '')
        .trim();
      pages.push({ n: number, of, text: body.slice(0, 460) });
      previousEnd = marker.index + marker[0].length;
    }
    if (pages.length) volumes.push({ id: start.id, pages });
  }
  const total = volumes.reduce((sum, volume) => sum + volume.pages.length, 0);
  return { file: 'docs/ATLAS-STARNET-DOSSIER.txt', volumes, pages: total };
}

export function buildDocumentBuilding(root) {
  const dossier = readDossierPages(root);
  const roadmap = readJson(join(root, 'data', 'starnet', 'roadmap.json'));
  const metaById = new Map(
    (Array.isArray(roadmap?.volumes) ? roadmap.volumes : []).map((volume) => [
      String(volume.id).padStart(2, '0'),
      volume,
    ]),
  );
  const floors = [];
  (dossier?.volumes || []).forEach((volume, volumeIndex) => {
    const index = volumeIndex + 1;
    const meta = metaById.get(volume.id) || null;
    const floorId = `document-${volume.id}`;
    const rooms = volume.pages.map((page) => ({
      id: `${floorId}-p${page.n}`,
      kind: 'page',
      label: `Page ${page.n}`,
      short: `P.${page.n}`,
      status: 'done',
      statusLabel: 'documentée',
      agentId: null,
      agentName: null,
      page: page.n,
      pageOf: page.of,
      excerpt: page.text,
      note: null,
      building: 'document',
      floorId,
      floor: index,
      floorCode: `V${volume.id}`,
      floorName: meta?.title || `Volume ${volume.id}`,
      metrics: [
        { label: 'page', value: `${page.n}/${page.of ?? '—'}` },
        { label: 'caractères', value: page.text.length },
      ],
    }));
    const layout = layoutRooms(rooms, 4);
    floors.push({
      id: floorId,
      building: 'document',
      index,
      code: `V${volume.id}`,
      label: `VOLUME ${volume.id}`,
      name: meta?.title || `Volume ${volume.id}`,
      theme: meta?.role || 'document de conception',
      status: 'done',
      statusLabel: 'documenté',
      kind: 'document',
      agents: 0,
      agentList: [],
      rolesOk: 0,
      rolesTotal: 0,
      progress: 100,
      production: zeroProduction(),
      deliverables: [],
      lastRunAt: null,
      mission: null,
      cycle: null,
      jarvis: null,
      orchestrator: null,
      orchestratorPresent: false,
      ultron: null,
      batch: null,
      pages: rooms.length,
      rooms,
      world: { w: layout.w, h: layout.h },
      layout: { cols: layout.cols, rows: layout.rows, roomW: ROOM_W, roomH: ROOM_H },
      metrics: [
        { label: 'pages', value: rooms.length },
        { label: 'volume', value: volume.id },
      ],
    });
  });
  return { dossier, floors };
}

/*
 * L'exploitation commerciale et les services ne sont pas des catalogues
 * pré-remplis. Un agent propose quoi inventer, où et comment à partir d'un
 * livrable réel de Pays & recherche ; le propriétaire approuve ; alors
 * seulement un étage et ses salles existent. Sans proposition approuvée, le
 * bâtiment a zéro étage — un vide mesuré, pas un scénario déguisé.
 */
