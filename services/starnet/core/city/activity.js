/**
 * Les etages d'activite : ce que la cite propose de faire.
 *
 * Une proposition d'activite lue dans le coffre devient un etage, avec son
 * resume et sa note.
 *
 * Decoupe de `services/starnet/core/city.js` ; les exports gardent leur nom.
 */

import { join } from 'node:path';

import { iso, readJson } from './base.js';

import { statusLabel } from './cells.js';

import { ROOM_H, ROOM_W, layoutRooms, zeroProduction } from './layout.js';

const ACTIVITY_RULE =
  'Aucun étage n’est créé d’avance. Un agent propose quoi inventer, où et comment à partir d’un livrable de Pays & recherche ; le propriétaire approuve ; l’étage et ses salles sont alors construits.';

export function readActivityProposals(root, building) {
  const source = '.gev/starnet/activities.json';
  const payload = readJson(join(root, '.gev', 'starnet', 'activities.json'));
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.proposals)
      ? payload.proposals
      : [];
  const mine = rows.filter(
    (row) => row && typeof row === 'object' && String(row.building || '') === building,
  );
  return {
    source,
    fileFound: Boolean(payload),
    total: mine.length,
    approved: mine.filter((row) => row.approvedByOwner === true),
    pending: mine.filter((row) => row.approvedByOwner !== true),
  };
}

export function proposalSummary(proposals) {
  return {
    source: proposals.source,
    fileFound: proposals.fileFound,
    total: proposals.total,
    approved: proposals.approved.length,
    pending: proposals.pending.length,
  };
}

export function activityNote(proposals) {
  if (!proposals.fileFound)
    return `Aucune proposition déposée : ${proposals.source} est absent. ${ACTIVITY_RULE}`;
  if (proposals.total === 0)
    return `Aucune proposition d’activité déposée. ${ACTIVITY_RULE}`;
  return `${proposals.total} proposition(s) · ${proposals.approved.length} approuvée(s) · ${proposals.pending.length} en attente d’approbation. ${ACTIVITY_RULE}`;
}

function proposalText(value, max = 240) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

export function buildActivityFloors(proposals, building) {
  return proposals.approved.map((proposal, index) => {
    const floorNumber = index + 1;
    const floorId = `${building}-${String(proposal.id || floorNumber).replace(/[^a-zA-Z0-9_-]+/g, '-')}`;
    const name = proposalText(proposal.label) || proposalText(proposal.what) || 'activité sans nom';
    const rooms = [
      {
        kind: 'activity',
        label: 'Quoi inventer',
        value: proposalText(proposal.what) || proposalText(proposal.label),
      },
      { kind: 'place', label: 'Où', value: proposalText(proposal.where) },
      { kind: 'method', label: 'Comment', value: proposalText(proposal.how) },
    ]
      .filter((room) => room.value)
      .map((room, roomIndex) => ({
        id: `${floorId}-${room.kind}-${roomIndex + 1}`,
        kind: room.kind,
        label: room.label,
        short: room.label,
        status: 'approved',
        statusLabel: 'approuvé par le propriétaire',
        agentId: proposal.agentId ? String(proposal.agentId) : null,
        agentName: proposalText(proposal.agentName, 80),
        note: room.value,
        sourceRunId: proposalText(proposal.sourceRunId, 120),
        building,
        floorId,
        floor: floorNumber,
        floorName: name,
        metrics: [],
      }));
    const layout = layoutRooms(rooms, 3);
    const missing = [
      !proposalText(proposal.what) && !proposalText(proposal.label) ? 'quoi' : null,
      !proposalText(proposal.where) ? 'où' : null,
      !proposalText(proposal.how) ? 'comment' : null,
    ].filter(Boolean);
    return {
      id: floorId,
      building,
      index: floorNumber,
      code: String(proposal.id || floorNumber).slice(0, 12).toUpperCase(),
      label: `ÉTAGE ${String(floorNumber).padStart(2, '0')}`,
      name,
      theme:
        [proposalText(proposal.where, 80), proposalText(proposal.how, 120)]
          .filter(Boolean)
          .join(' · ') || 'proposition approuvée',
      status: 'approved',
      statusLabel: 'approuvé par le propriétaire',
      kind: building,
      agents: 0,
      agentList: [],
      rolesOk: 0,
      rolesTotal: 0,
      progress: null,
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
      proposal: {
        id: proposalText(proposal.id, 80),
        sourceRunId: proposalText(proposal.sourceRunId, 120),
        approvedAt: iso(proposal.approvedAt),
      },
      missing,
      rooms,
      world: { w: layout.w, h: layout.h },
      layout: { cols: layout.cols, rows: layout.rows, roomW: ROOM_W, roomH: ROOM_H },
      metrics: [
        { label: 'proposition', value: proposalText(proposal.id, 40) || 'sans id' },
        { label: 'run source', value: proposalText(proposal.sourceRunId, 40) },
        { label: 'champs manquants', value: missing.length ? missing.join(', ') : null },
      ],
    };
  });
}
