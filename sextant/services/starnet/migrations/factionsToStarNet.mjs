#!/usr/bin/env node
/**
 * Migre l'organisation réelle de Sextant dans la crew StarNet.
 *
 * Une faction n'est pas UN agent : c'est une cellule composée
 *   - d'un chef de cellule,
 *   - d'un agent par rôle métier persisté (9 rôles),
 *   - de l'unité pays quand elle existe,
 *   - du chef d'équipe d'intégration et d'un agent par rôle de cette équipe,
 *   - plus les équipes internationales et les dix rôles du quart de nuit.
 *
 * Chaque ligne créée est un vrai agent `doc.agents` + une ligne
 * `agent.roster.json`. Le script est idempotent : un agent déjà présent est
 * mis à jour, jamais dupliqué ; un agent inconnu (NOVA, agent utilisateur) est
 * conservé.
 *
 * Ollama est retiré : par défaut aucun provider n'est configuré, et aucun run
 * n'est simulé. Un provider explicite peut être passé plus tard :
 *   node ... --provider openrouter --model <modèle-vivant>
 *
 * Sources :
 *   .gev/agents/factions.json
 *   .gev/agents/country-army.json
 *   .gev/agents/integration-army.json
 *   services/starnet/agents/steward.js (STEWARD_ROLES)
 *
 * Usage :
 *   node services/starnet/migrations/factionsToStarNet.mjs --dry-run
 *   node services/starnet/migrations/factionsToStarNet.mjs
 *   node services/starnet/migrations/factionsToStarNet.mjs --workspace .starnet-workspace
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { STEWARD_ROLES } from '../agents/steward.js';

const ROOT = resolve(process.cwd());
const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
};
const dryRun = argv.includes('--dry-run');
const WORKSPACE = resolve(arg('--workspace') || process.env.STARNET_WORKSPACE || join(ROOT, '.starnet-workspace'));

const providerArg = String(arg('--provider') || '').trim();
const modelArg = String(arg('--model') || '').trim();
if (providerArg.toLowerCase() === 'ollama') {
  throw new Error('Ollama est retiré : choisis un provider cloud ou laisse provider vide');
}
if (providerArg && !modelArg) throw new Error('--provider exige --model');
if (!providerArg && modelArg) throw new Error('--model exige --provider');
const PROVIDER = providerArg;
const MODEL = modelArg;

const FACTION_STATE = join(ROOT, '.gev', 'agents', 'factions.json');
const COUNTRY_STATE = join(ROOT, '.gev', 'agents', 'country-army.json');
const TEAM_STATE = join(ROOT, '.gev', 'agents', 'integration-army.json');
const NIGHT_STATE = join(ROOT, '.gev', 'steward', 'state.json');
const SAVE_PATH = join(WORKSPACE, 'agent.save.json');
const ROSTER_PATH = join(WORKSPACE, 'agent.roster.json');
const EVIDENCE_PATH = join(ROOT, '.gev', 'starnet', 'migration-factions.json');

const COLORS = ['#5ad0ff', '#ffb454', '#7fd39b', '#c792ea', '#e07a72', '#8fa0b0'];
const NAME_MAX = 18;

const ROLE_META = Object.freeze({
  veille: {
    label: 'Veille',
    short: 'VEILLE',
    mission: 'surveiller les registres et les sources publiques du pays, et nommer ce qui manque',
  },
  recensement: {
    label: 'Recensement',
    short: 'RECENS',
    mission: 'recenser les entités du pays et tenir le décompte des fiches réellement lues',
  },
  collecte: {
    label: 'Collecte',
    short: 'COLLECTE',
    mission: 'récolter les fiches dues, sans inventer une fiche absente',
  },
  enrichissement: {
    label: 'Enrichissement',
    short: 'ENRICH',
    mission: 'enrichir les fiches à partir d’une source vérifiable',
  },
  juridictions: {
    label: 'Juridictions',
    short: 'JURID',
    mission: 'lire les juridictions du pays et distinguer ce qui est couvert de ce qui reste à explorer',
  },
  sources: {
    label: 'Sources',
    short: 'SOURCES',
    mission: 'trouver et qualifier les sources publiques, avec leur licence et leur provenance',
  },
  macro: {
    label: 'Macro',
    short: 'MACRO',
    mission: 'tenir la lecture macro du pays et dater chaque mesure',
  },
  controle: {
    label: 'Contrôle',
    short: 'CONTROLE',
    mission: 'contrôler la qualité des fiches et refuser une donnée sans preuve',
  },
  connecteurs: {
    label: 'Connecteurs',
    short: 'CONNECT',
    mission: 'construire et éprouver les connecteurs qui font entrer les données du pays',
  },
});

const TEAM_ROLE_META = Object.freeze({
  'veille-sources': {
    label: 'Veille des sources',
    short: 'VEILLE',
    mission: 'repérer les sources publiques et les candidats d’intégration du pays',
  },
  'revue-licence': {
    label: 'Revue de licence',
    short: 'LICENCE',
    mission: 'vérifier la licence, l’accès et la provenance avant toute intégration',
  },
  'constructeur-connecteur': {
    label: 'Constructeur de connecteur',
    short: 'CONNECT',
    mission: 'écrire et charger le connecteur qui rend la source réellement lisible',
  },
  'controle-qualite': {
    label: 'Contrôle qualité',
    short: 'QC',
    mission: 'recouper le résultat du connecteur et refuser une lecture non prouvée',
  },
  'agent-smith': {
    label: 'Forgeron d’agents',
    short: 'AGENT',
    mission: 'concevoir et créer des agents avec une identité, un mandat et des accès bornés',
  },
  'skill-smith': {
    label: 'Forgeron de skills',
    short: 'SKILL',
    mission: 'écrire et éprouver les compétences qui rendent un agent réellement capable',
  },
  'soul-smith': {
    label: 'Forgeron d’âmes',
    short: 'SOUL',
    mission: 'écrire l’identité durable, la voix, les valeurs et la mémoire d’un agent',
  },
  'revue-creation': {
    label: 'Revue des créations',
    short: 'REVUE',
    mission: 'relire un agent, un skill ou une âme avant de le déclarer utilisable',
  },
});

const readJson = (path) => {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${path} illisible : ${error.message}`);
  }
};

const text = (value, max = 220) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : null);

const iso = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Date.parse(String(value));
  if (!Number.isFinite(n)) return null;
  const date = new Date(n < 1e12 ? n * 1000 : n);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const normalize = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toUpperCase();

const slug = (value, max = 40) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max) || 'agent';

const nameFor = (base, taken) => {
  const clean = (normalize(base) || 'AGENT').slice(0, NAME_MAX).trimEnd();
  if (!taken.has(clean)) return clean;
  for (let n = 2; n < 10000; n += 1) {
    const suffix = ` ${n}`;
    const candidate = clean.slice(0, NAME_MAX - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate)) return candidate;
  }
  return ('AGENT ' + Date.now()).slice(0, NAME_MAX);
};

const roleLabel = (id) => ROLE_META[id]?.label || id;
const roleShort = (id) => ROLE_META[id]?.short || normalize(id).slice(0, 7) || 'ROLE';
const teamRoleLabel = (id) => TEAM_ROLE_META[id]?.label || id;
const teamRoleShort = (id) =>
  TEAM_ROLE_META[id]?.short || normalize(id).replace(/\s+/g, '').slice(0, 7) || 'ROLE';

const providerLine = () =>
  PROVIDER
    ? `Provider : ${PROVIDER} · modèle : ${MODEL}.`
    : 'Provider : aucun ; aucun run ne doit être simulé tant qu’un provider cloud n’est pas configuré.';

function docs({ identity, purpose, manual, context, lines = [] }) {
  const system = [
    identity,
    '',
    ...lines,
    '',
    ROADMAP_CLAUSE,
    '',
    'RÈGLE DE VÉRITÉ : ne présente jamais un rôle « open » ou un état vide comme un travail accompli. Ne complète jamais une donnée absente. Si une information n’est pas dans ton briefing, dis qu’elle n’est pas mesurée.',
  ].join('\n');
  return { identity, purpose, manual, context, system };
}

const LEGACY_ROADMAP_CLAUSE = [
  'FEUILLE DE ROUTE DU PROJET : lis-la avec l’outil `sextant_roadmap` (ou GET /api/starnet/roadmap) avant de proposer une action.',
  'Elle contient les phases P0 à P4 du dossier ATLAS / StarNet, la première mission pilote et les prochaines actions.',
  'Une phase n’est pas livrée parce qu’elle est écrite : P0 inventaire est live ; les autres actions restent ready ou planned tant qu’une preuve ne les a pas mesurées.',
  'Chaque passage produit soit une preuve mesurée, soit une absence nommée. Un plan sans livrable n’est pas un résultat.',
].join('\n');

const ROADMAP_CLAUSE = [
  'FEUILLE DE ROUTE ATLAS / STARNET (source : dossier du 25/11/2026, proposition de conception) :',
  '- P0 0–30 j : inventaire LIVE (GET /api/starnet/chantier, 14/14) ; mission pilote READY ; identités/politiques READY ; candidats de données READY.',
  '- P1 31–90 j : première chaîne dans un pays, avec données dégradées, annulation et erreur fournisseur.',
  '- P2 3–6 mois : pilote payant, trois à cinq pays si les conditions sont remplies.',
  '- P3 6–18 mois : vingt pays par cohortes, support et indépendance des régions.',
  '- P4 18–36 mois et au-delà : réseau international, niveaux de service et partenaires qualifiés.',
  'Premier livrable : fiche de la mission pilote (demande, couche, sources, critère d’acceptation, budget, arrêt). Responsables : NOVA + cellule pays ; FORGE crée l’agent, le skill et la soul.',
  'La fiche complète est lisible avec l’outil `sextant_roadmap` si ta salle le permet, sinon GET /api/starnet/roadmap. Ne déclare jamais une phase livrée sans preuve mesurée ; chaque passage produit une preuve ou une absence nommée.',
].join('\n');

const commonManual = [
  'Tu ne inventes ni chiffre, ni source, ni résultat.',
  'Quand une donnée manque, tu dis qu’elle est absente.',
  'Tu ne parles que pour ton rôle et tu ne présentes pas le travail d’un autre agent comme le tien.',
].join(' ');

function factionLeadDocs(faction, members, unit, team, teamRoles, sourceAsOf) {
  const country = faction.name || faction.country;
  const cc = String(faction.country || '').toUpperCase();
  const roles = Object.keys(faction.roles || {}).sort((a, b) => a.localeCompare(b, 'fr'));
  const mission = faction.mission
    ? `${faction.mission.label || faction.mission.role || 'mission'} : ${faction.mission.text || 'sans texte'}`
    : 'aucune mission enregistrée';
  const unitLine = unit
    ? `Unité pays : secteur ${unit.sector || 'non renseigné'}, ${unit.censusRuns ?? 0} recensements, ${unit.quantitativeRuns ?? 0} passes quantitatives, ${unit.qualitativeRuns ?? 0} passes qualitatives.`
    : 'Unité pays : absente de country-army.json.';
  const teamLine = team
    ? `Équipe d’intégration : ${team.name || country}, statut ${team.status || 'inconnu'}, ${team.runs ?? 0} passages, ${team.assigned ?? 0} candidats assignés, ${team.reviewed ?? 0} revus.`
    : 'Équipe d’intégration : absente de integration-army.json.';
  const identity = `Tu es le chef de la cellule StarNet ${country} (${cc}). Tu coordonnes ${members.length} agents réels : ${roles.length} rôles métier, ${unit ? 'une unité pays' : 'aucune unité pays'}, ${team ? 'une équipe d’intégration' : 'aucune équipe d’intégration'}. Tu n’es pas la faction à toi seul.`;
  const purpose = `Piloter la cellule ${country} (${cc}) : ${members.length} agents rattachés, cycle ${faction.cycle ?? '—'}. ${mission}.`;
  const context = [
    `Cellule : faction-${slug(cc)}.`,
    `Source : .gev/agents/factions.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
    `Rôles métier : ${roles.length ? roles.join(', ') : 'aucun'}.`,
    unitLine,
    teamLine,
    `Équipe d’intégration : ${teamRoles.length} agent(s) de rôle${teamRoles.length ? ` (${teamRoles.join(', ')})` : ''}.`,
    providerLine(),
  ].join(' ');
  const lines = [
    'MEMBRES RATTACHÉS :',
    ...members.map((member) => `- ${member.name} (${member.id}) : ${member.purpose}`),
    '',
    `MISSION : ${mission}.`,
    `SOURCE : .gev/agents/factions.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
  ];
  return docs({ identity, purpose, manual: commonManual, context, lines });
}

function factionRoleDocs(faction, roleId, role, sourceAsOf) {
  const country = faction.name || faction.country;
  const cc = String(faction.country || '').toUpperCase();
  const label = roleLabel(roleId);
  const meta = ROLE_META[roleId] || { mission: 'tenir le rôle mesuré de la faction' };
  const status = text(role?.status, 24) || 'unknown';
  const attempts = number(role?.attempts);
  const result = text(role?.lastResult, 180);
  const error = text(role?.lastError, 180);
  const identity = `Tu es l’agent ${label} de la cellule ${country} (${cc}), rattaché au chef faction-${slug(cc)}. Tu produis pour ce rôle uniquement.`;
  const purpose = `${meta.mission} pour ${country}. État mesuré : ${status}${attempts != null ? `, ${attempts} tentative(s)` : ''}${result ? `, dernier résultat : ${result}` : ', aucun résultat enregistré'}.`;
  const context = [
    `Cellule : faction-${slug(cc)}.`,
    `Chef : faction-${slug(cc)}.`,
    `Rôle : ${roleId}.`,
    `Source : .gev/agents/factions.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
    providerLine(),
  ].join(' ');
  const lines = [
    `ÉTAT DU RÔLE : ${status}${attempts != null ? ` · ${attempts} tentative(s)` : ''}.`,
    result ? `DERNIER RÉSULTAT : ${result}.` : 'DERNIER RÉSULTAT : aucun, ce n’est pas un succès.',
    error ? `ERREUR : ${error}.` : 'ERREUR : aucune erreur enregistrée.',
    `MISSION : ${meta.mission}.`,
  ];
  return docs({ identity, purpose, manual: commonManual, context, lines });
}

function unitDocs(faction, unit, sourceAsOf) {
  const country = faction.name || faction.country;
  const cc = String(faction.country || '').toUpperCase();
  const sector = text(unit?.sector, 40) || 'non renseigné';
  const identity = `Tu es l’unité pays de la cellule ${country} (${cc}). Tu prends le terrain pour cette faction ; tu n’es pas une faction séparée.`;
  const purpose = `Prendre le terrain ${country} : secteur ${sector}, ${unit?.censusRuns ?? 0} recensements, ${unit?.quantitativeRuns ?? 0} passes quantitatives, ${unit?.qualitativeRuns ?? 0} passes qualitatives, ${unit?.tasksSeeded ?? 0} tâches amorcées.`;
  const context = [
    `Cellule : faction-${slug(cc)}.`,
    `Chef : faction-${slug(cc)}.`,
    `Source : .gev/agents/country-army.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
    providerLine(),
  ].join(' ');
  const lines = [
    `SECTEUR : ${sector}.`,
    `DERNIER PASSAGE : ${iso(unit?.lastRunAt) || 'non daté'}.`,
    `SOURCE : .gev/agents/country-army.json.`,
  ];
  return docs({ identity, purpose, manual: commonManual, context, lines });
}

function teamLeadDocs(team, parentId, cellId, teamRoles, sourceAsOf) {
  const code = String(team?.country || 'GLOBAL').toUpperCase();
  const name = team?.name || code;
  const identity = `Tu es le chef de l’équipe d’intégration ${name} (${code}), rattachée à ${parentId}. Tu coordonnes les ${teamRoles.length} rôles de cette équipe, pas leurs travaux à leur place.`;
  const purpose = `Piloter l’intégration de ${name} : ${teamRoles.length} agents de rôle, ${team?.assigned ?? 0} candidats assignés, ${team?.reviewed ?? 0} revus, ${team?.runs ?? 0} passages.`;
  const context = [
    `Cellule : ${cellId}.`,
    `Parent : ${parentId}.`,
    `Source : .gev/agents/integration-army.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
    providerLine(),
  ].join(' ');
  const lines = [
    `STATUT : ${team?.status || 'inconnu'}.`,
    `RÔLES : ${teamRoles.length ? teamRoles.map((id) => `${id} (${teamRoleLabel(id)})`).join(', ') : 'aucun'}.`,
    `ASSIGNÉS : ${team?.assigned ?? 0} · REVUS : ${team?.reviewed ?? 0} · PASSAGES : ${team?.runs ?? 0}.`,
  ];
  return docs({ identity, purpose, manual: commonManual, context, lines });
}

function teamRoleDocs(team, roleId, parentId, cellId, sourceAsOf) {
  const code = String(team?.country || 'GLOBAL').toUpperCase();
  const name = team?.name || code;
  const label = teamRoleLabel(roleId);
  const meta = TEAM_ROLE_META[roleId] || { mission: 'tenir le rôle de l’équipe d’intégration' };
  const identity = `Tu es l’agent ${label} de l’équipe d’intégration ${name} (${code}), rattaché à ${parentId}. Tu produis pour ce rôle uniquement.`;
  const purpose = `${meta.mission} pour ${name}. Statut de l’équipe : ${team?.status || 'inconnu'}, ${team?.assigned ?? 0} candidats assignés, ${team?.reviewed ?? 0} revus.`;
  const context = [
    `Cellule : ${cellId}.`,
    `Parent : ${parentId}.`,
    `Rôle d’équipe : ${roleId}.`,
    `Source : .gev/agents/integration-army.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
    providerLine(),
  ].join(' ');
  const lines = [
    `RÔLE : ${roleId} (${label}).`,
    `STATUT DE L’ÉQUIPE : ${team?.status || 'inconnu'}.`,
    `MISSION : ${meta.mission}.`,
    `SOURCE : .gev/agents/integration-army.json.`,
  ];
  return docs({ identity, purpose, manual: commonManual, context, lines });
}

function nightDocs(role, passes, sourceAsOf) {
  const identity = `Tu es ${role.label}, un des dix agents du quart de nuit de Sextant. Tu n’es pas toute l’équipe.`;
  const purpose = `${role.mission}. Le quart a ${passes ?? 0} passage(s) enregistré(s).`;
  const context = [
    'Cellule : nuit.',
    `Parent : agent (NOVA).`,
    `Source : services/starnet/agents/steward.js (STEWARD_ROLES) et .gev/steward/state.json, arrêté au ${sourceAsOf || 'date inconnue'}.`,
    providerLine(),
  ].join(' ');
  const lines = [
    `RÔLE : ${role.id}.`,
    `MISSION : ${role.mission}.`,
    `PASSAGES DU QUART : ${passes ?? 0}.`,
  ];
  return docs({ identity, purpose, manual: commonManual, context, lines });
}

function makeAgent(descriptor, existing, now) {
  const d = descriptor.docs;
  return {
    ...(existing || {}),
    id: descriptor.id,
    name: descriptor.name,
    color: existing?.color || COLORS[descriptor.colorIndex % COLORS.length],
    skin: existing?.skin || 'blank',
    model: MODEL,
    provider: PROVIDER,
    reasoningEffort: null,
    personaId: existing?.personaId || 'worker-homie',
    role: 'specialist',
    voiceTraits: existing?.voiceTraits ?? null,
    customVoice: existing?.customVoice || '',
    approvalMode: existing?.approvalMode || 'ask',
    executionProfile: existing?.executionProfile || 'station-gear',
    workshop: false,
    purpose: d.purpose,
    specialtyId: existing?.specialtyId ?? null,
    skills: existing?.skills || [],
    docs: {
      identity: d.identity,
      purpose: d.purpose,
      manual: d.manual,
      context: d.context,
    },
    stats: existing?.stats || {
      xp: 0,
      level: 1,
      lifetimeXp: 0,
      confidence: 50,
      samples: 0,
      counters: {},
      milestones: [],
    },
    createdAt: existing?.createdAt || now,
  };
}

function makeRosterRow(descriptor, existing, docs, now) {
  return {
    ...(existing || {}),
    agentId: descriptor.id,
    name: descriptor.name,
    system: docs.system,
    model: MODEL,
    provider: PROVIDER,
    role: 'specialist',
    approvalMode: existing?.approvalMode || 'ask',
    executionProfile: existing?.executionProfile || 'station-gear',
    workshop: false,
    skills: existing?.skills || [],
    reasoningEffort: null,
  };
}

function migrate() {
  const state = readJson(FACTION_STATE);
  const factions = Object.values(state?.factions || {}).sort((a, b) =>
    String(a.name || '').localeCompare(String(b.name || ''), 'fr'),
  );
  if (!factions.length) throw new Error('aucune faction persistée dans .gev/agents/factions.json — migration refusée');
  if (!existsSync(SAVE_PATH)) throw new Error(`save StarNet introuvable : ${SAVE_PATH}`);
  if (!existsSync(ROSTER_PATH)) throw new Error(`roster StarNet introuvable : ${ROSTER_PATH}`);

  const saveEnvelope = readJson(SAVE_PATH);
  const doc = saveEnvelope?.doc;
  if (!doc || typeof doc !== 'object') throw new Error('agent.save.json ne contient pas de document StarNet');
  const roster = readJson(ROSTER_PATH);
  if (!roster || !Array.isArray(roster.agents)) throw new Error('agent.roster.json ne contient pas agents[]');

  const units = readJson(COUNTRY_STATE)?.units || {};
  const teams = readJson(TEAM_STATE)?.teams || {};
  const factionCodes = new Set(factions.map((faction) => String(faction.country || '').toUpperCase()));
  const nightState = readJson(NIGHT_STATE) || {};
  const sourceAsOf = iso(state.lastRunAt);
  const sourceDay = sourceAsOf ? sourceAsOf.slice(0, 10) : null;
  const nightAsOf = iso(nightState.lastPassAt);
  const nightDay = (nightAsOf || sourceAsOf) ? (nightAsOf || sourceAsOf).slice(0, 10) : null;
  const existingAgents = Array.isArray(doc.agents) ? doc.agents : [];
  const existingById = new Map(existingAgents.map((agent) => [agent?.id, agent]).filter(([id]) => id));
  const existingRoster = new Map(roster.agents.map((row) => [row?.agentId, row]).filter(([id]) => id));
  const takenNames = new Set(existingAgents.map((agent) => normalize(agent?.name)).filter(Boolean));
  const now = Date.now();

  const descriptors = [];
  const push = (descriptor) => descriptors.push(descriptor);

  for (const faction of factions) {
    const cc = String(faction.country || '').trim().toUpperCase();
    if (!cc) continue;
    const country = faction.name || cc;
    const id = `faction-${slug(cc)}`;
    const unit = units[cc] || null;
    const team = teams[cc] || null;
    const teamRoleIds = Array.isArray(team?.roles) ? team.roles.filter(Boolean) : [];
    const roleIds = Object.keys(faction.roles || {}).sort((a, b) => a.localeCompare(b, 'fr'));

    const memberDescriptors = [];
    for (const roleId of roleIds) {
      memberDescriptors.push({
        id: `${id}-role-${slug(roleId)}`,
        baseName: `${cc} ${roleShort(roleId)}`,
        parentId: id,
        cellId: id,
        kind: 'role',
        docs: factionRoleDocs(faction, roleId, faction.roles?.[roleId], sourceDay),
        colorIndex: descriptors.length,
      });
    }
    if (unit) {
      memberDescriptors.push({
        id: `${id}-unit`,
        baseName: `${cc} UNITE`,
        parentId: id,
        cellId: id,
        kind: 'unit',
        docs: unitDocs(faction, unit, sourceDay),
        colorIndex: descriptors.length,
      });
    }
    if (team) {
      const teamId = `${id}-team`;
      const teamMemberIds = [];
      for (const roleId of teamRoleIds) {
        teamMemberIds.push(`${teamId}-${slug(roleId)}`);
        memberDescriptors.push({
          id: `${teamId}-${slug(roleId)}`,
          baseName: `${cc} EQ ${teamRoleShort(roleId)}`,
          parentId: teamId,
          cellId: id,
          kind: 'teamRole',
          docs: teamRoleDocs(team, roleId, teamId, id, sourceDay),
          colorIndex: descriptors.length,
        });
      }
      memberDescriptors.push({
        id: teamId,
        baseName: `${cc} EQUIPE`,
        parentId: id,
        cellId: id,
        kind: 'team',
        docs: teamLeadDocs(team, id, id, teamRoleIds, sourceDay),
        colorIndex: descriptors.length,
      });
    }

    const members = memberDescriptors.map((descriptor) => ({
      id: descriptor.id,
      name: existingById.get(descriptor.id)?.name || descriptor.baseName,
      purpose: descriptor.docs.purpose,
    }));
    const leadDescriptor = {
      id,
      baseName: country,
      parentId: null,
      cellId: id,
      kind: 'lead',
      docs: factionLeadDocs(faction, members, unit, team, teamRoleIds, sourceDay),
      colorIndex: descriptors.length,
    };
    push(leadDescriptor);
    for (const descriptor of memberDescriptors) push(descriptor);
  }

  for (const [key, team] of Object.entries(teams).sort(([a], [b]) => a.localeCompare(b, 'fr'))) {
    const code = String(team?.country || key || '').trim().toUpperCase();
    if (!code || factionCodes.has(code)) continue; // déjà traité avec sa faction
    const parentId = 'agent';
    const cellId = `integration-${slug(code)}`;
    const teamId = `${cellId}-team`;
    const teamRoleIds = Array.isArray(team?.roles) ? team.roles.filter(Boolean) : [];
    for (const roleId of teamRoleIds) {
      push({
        id: `${teamId}-${slug(roleId)}`,
        baseName: `${code} EQ ${teamRoleShort(roleId)}`,
        parentId: teamId,
        cellId,
        kind: 'teamRole',
        docs: teamRoleDocs(team, roleId, teamId, cellId, sourceDay),
        colorIndex: descriptors.length,
      });
    }
    push({
      id: teamId,
      baseName: `${code} EQUIPE`,
      parentId,
      cellId,
      kind: 'team',
      docs: teamLeadDocs(team, parentId, cellId, teamRoleIds, sourceDay),
      colorIndex: descriptors.length,
    });
  }

  for (const role of STEWARD_ROLES) {
    push({
      id: `night-${slug(role.id)}`,
      baseName: `NUIT ${role.label}`,
      parentId: 'agent',
      cellId: 'nuit',
      kind: 'night',
      docs: nightDocs(role, nightState.passes, nightDay),
      colorIndex: descriptors.length,
    });
  }

  const expectedIds = new Set(descriptors.map((descriptor) => descriptor.id));
  const nextAgents = existingAgents.filter((agent) => !expectedIds.has(agent?.id));
  const nextRoster = roster.agents.filter((row) => !expectedIds.has(row?.agentId));
  const createdAgents = [];
  const updatedAgents = [];
  const createdRoster = [];
  const updatedRoster = [];

  for (const descriptor of descriptors) {
    const existing = existingById.get(descriptor.id);
    descriptor.name = existing?.name || nameFor(descriptor.baseName, takenNames);
    takenNames.add(descriptor.name);
    const agent = makeAgent(descriptor, existing, now);
    const rosterRow = makeRosterRow(descriptor, existingRoster.get(descriptor.id), descriptor.docs, now);
    nextAgents.push(agent);
    nextRoster.push(rosterRow);
    if (!existing) createdAgents.push({ id: descriptor.id, name: descriptor.name, kind: descriptor.kind });
    else if (JSON.stringify(agent) !== JSON.stringify(existing)) updatedAgents.push(descriptor.id);
    if (!existingRoster.has(descriptor.id)) createdRoster.push(descriptor.id);
    else if (JSON.stringify(rosterRow) !== JSON.stringify(existingRoster.get(descriptor.id))) updatedRoster.push(descriptor.id);
  }

  // NOVA reste le seul orchestrateur ; Ollama disparaît aussi de son profil.
  for (const agent of nextAgents) {
    if (agent?.id !== 'agent') continue;
    agent.model = MODEL;
    agent.provider = PROVIDER;
    agent.reasoningEffort = null;
  }
  const withRoadmap = (value) => {
    const text = String(value || '').split(LEGACY_ROADMAP_CLAUSE).join('').trim();
    if (text.includes('FEUILLE DE ROUTE ATLAS / STARNET')) return text;
    return `${text}\n\n${ROADMAP_CLAUSE}`.trim();
  };
  const novaRoster = nextRoster.find((row) => row?.agentId === 'agent');
  if (novaRoster) {
    novaRoster.model = MODEL;
    novaRoster.provider = PROVIDER;
    novaRoster.reasoningEffort = null;
    novaRoster.system = withRoadmap(novaRoster.system);
  }
  if (doc.agent && typeof doc.agent === 'object') {
    doc.agent.model = MODEL;
    doc.agent.provider = PROVIDER;
    doc.agent.reasoningEffort = null;
    if (doc.agent.docs && typeof doc.agent.docs === 'object')
      doc.agent.docs.context = withRoadmap(doc.agent.docs.context);
  }
  doc.prov = PROVIDER;

  const byKind = (kind) => descriptors.filter((descriptor) => descriptor.kind === kind).length;
  const counts = {
    leads: byKind('lead'),
    roles: byKind('role'),
    units: byKind('unit'),
    teams: byKind('team'),
    teamRoles: byKind('teamRole'),
    night: byKind('night'),
    expectedAgents: descriptors.length,
    crewAgents: nextAgents.length,
    rosterAgents: nextRoster.length,
    // Les cellules ne sont pas toutes des pays : GLOBAL, EU, la nuit et
    // désormais FORGE sont des cellules sans chef de faction pays.
    cells: new Set(descriptors.map((descriptor) => descriptor.cellId).filter(Boolean)).size,
  };
  const previousEvidence = readJson(EVIDENCE_PATH);
  const evidence = {
    version: 2,
    createdAt: previousEvidence?.createdAt || new Date(now).toISOString(),
    checkedAt: new Date(now).toISOString(),
    source: '.gev/agents/factions.json',
    sourceAsOf,
    sourceTotal: factions.length,
    counts,
    createdThisRun: createdAgents.length,
    presentExpected: dryRun ? descriptors.length - createdAgents.length : descriptors.length,
    updatedThisRun: [...new Set([...updatedAgents, ...updatedRoster])].length,
    leftAlone: nextAgents.length - descriptors.length,
    provider: {
      id: PROVIDER || null,
      model: MODEL || null,
      ollamaRemoved: true,
      runnable: PROVIDER && MODEL ? descriptors.length : 0,
    },
    workspace: WORKSPACE,
    note:
      'Chaque faction est une cellule : chef + un agent par rôle + unité pays + équipe d’intégration et ses rôles. Chaque ligne est un agent StarNet réel et idempotent. Ollama a été retiré du roster.',
    sample: createdAgents.slice(0, 8),
  };

  const changed = createdAgents.length || updatedAgents.length || createdRoster.length || updatedRoster.length || doc.prov !== (previousEvidence?.provider?.id || '');
  if (dryRun) {
    return { ...evidence, dryRun: true, changed, ids: createdAgents.map((agent) => agent.id) };
  }

  if (changed) {
    const backupDir = join(WORKSPACE, 'migration-backups');
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    copyFileSync(SAVE_PATH, join(backupDir, `agent.save.${stamp}.json`));
    copyFileSync(ROSTER_PATH, join(backupDir, `agent.roster.${stamp}.json`));

    doc.agents = nextAgents;
    doc.updatedAt = now;
    doc._saveRevision = (Number(doc._saveRevision) || 0) + 1;
    doc._saveClient = 'sextant-hierarchy-migration';
    saveEnvelope.updatedAt = now;
    saveEnvelope.savedAt = now;
    saveEnvelope.revision = (Number(saveEnvelope.revision) || 0) + 1;
    saveEnvelope.client = 'sextant-hierarchy-migration';
    saveEnvelope.doc = doc;
    writeFileSync(SAVE_PATH, JSON.stringify(saveEnvelope, null, 2) + '\n');

    roster.agents = nextRoster;
    roster.updatedAt = now;
    roster.saveRevision = Number(saveEnvelope.revision) || roster.saveRevision || 0;
    writeFileSync(ROSTER_PATH, JSON.stringify(roster, null, 2) + '\n');
  }

  mkdirSync(join(ROOT, '.gev', 'starnet'), { recursive: true });
  writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2) + '\n');
  return { ...evidence, dryRun: false, changed, ids: createdAgents.map((agent) => agent.id) };
}

try {
  const result = migrate();
  console.log(JSON.stringify({
    dryRun: result.dryRun,
    changed: result.changed,
    source: result.source,
    sourceAsOf: result.sourceAsOf,
    sourceTotal: result.sourceTotal,
    counts: result.counts,
    createdThisRun: result.createdThisRun,
    presentExpected: result.presentExpected,
    updatedThisRun: result.updatedThisRun,
    leftAlone: result.leftAlone,
    provider: result.provider,
    sample: result.sample,
    evidence: result.dryRun ? null : EVIDENCE_PATH,
  }, null, 2));
} catch (error) {
  console.error(`[factions→StarNet] ${error.message}`);
  process.exit(1);
}
