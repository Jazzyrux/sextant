/**
 * The ladder a fiche is filled by, on the roles the factions actually run.
 *
 * A company row answers "who is this business" at three depths, and each depth
 * is produced by a role that exists in `FACTION_ROLES` — not by an agent named
 * here for decoration. This module used to declare `page-reader`,
 * `notice-parser`, `web-search` and friends: nothing executed them, so the
 * ladder described a machine that did not exist. Every rung now points at a
 * real role, and the module refuses to load if one disappears.
 *
 *   level 0  legal identity   `connecteurs` learns the register, `recensement`
 *                             imports the national file that fills the book
 *   level 1  activity         `enrichissement` reads the company's own pages
 *                             and its legal notice
 *   level 2  public footprint `enrichissement` runs the two web searches that
 *                             find the published profiles
 *
 * `power` is derived from the role's own `kind`, so it moves when the role
 * moves: a network role reaches the outside world (3), a supervision role reads
 * another team's state (2), a local role reads what is already on disk (1).
 */

import { FACTION_ROLES } from './factions.js';

const POWER_BY_KIND = Object.freeze({
  network: 3,
  supervision: 2,
  local: 1,
});

/** One real role, with what it contributes to this rung. */
function roleRef(id, produces) {
  const role = FACTION_ROLES.find((entry) => entry.id === id);
  if (!role)
    throw new Error(
      `Le niveau déclare le rôle « ${id} », absent de FACTION_ROLES : un niveau ne peut pas promettre un agent qui n’existe pas.`,
    );
  return Object.freeze({
    id: role.id,
    label: role.label,
    mission: role.mission,
    kind: role.kind,
    power: POWER_BY_KIND[role.kind] || 1,
    produces,
  });
}

export const DOSSIER_LEVELS = Object.freeze([
  Object.freeze({
    level: 0,
    id: 'identity',
    label: 'Identité légale',
    question:
      'Quel est le nom légal, le numéro d’enregistrement et l’adresse officielle ?',
    roles: Object.freeze([
      roleRef('connecteurs', 'la recette du registre et le numéro national'),
      roleRef('recensement', 'l’import du registre national dans le carnet'),
    ]),
  }),
  Object.freeze({
    level: 1,
    id: 'activity',
    label: 'Activité et mentions légales',
    question:
      'Que fait l’entreprise, sous quelle forme juridique, avec quel capital et quels dirigeants ?',
    roles: Object.freeze([
      roleRef('enrichissement', 'les pages du site et les mentions légales'),
    ]),
  }),
  Object.freeze({
    level: 2,
    id: 'footprint',
    label: 'Empreinte publique',
    question:
      'Où parle-t-on de cette entreprise : profils, avis, carte, réseaux ?',
    roles: Object.freeze([
      roleRef('enrichissement', 'deux requêtes de recherche et les profils publiés'),
    ]),
  }),
]);

/** Agents of the ladder — real roles, counted once each. */
export function ladderAgents() {
  const seen = new Map();
  for (const level of DOSSIER_LEVELS)
    for (const agent of level.roles)
      if (!seen.has(agent.id))
        seen.set(agent.id, { ...agent, levels: [level.level] });
      else seen.get(agent.id).levels.push(level.level);
  return [...seen.values()].sort(
    (left, right) => right.power - left.power || left.id.localeCompare(right.id),
  );
}

const filled = (value) =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0);

/**
 * What each rung established for one dossier, and what it could not.
 * `missing` is the answer to "why is this fiche not deep yet", not a score.
 */
export function dossierLevelReport({
  dossier = null,
  connector = null,
  pages = [],
  searchResults = [],
} = {}) {
  const identity = dossier?.identity || {};
  // A recipe read on one company proves one read. Level 0 is a legal identity
  // a reader can trust, so it needs the cross-check: without it the rung is
  // partial and says so, even when the fields look complete.
  const crossChecked = connector ? connector.crossChecked !== false : true;
  const crossCheckNote = crossChecked
    ? null
    : connector?.error ||
      'recette non recoupée sur une autre entreprise du pays';
  const activity = dossier?.activity || {};
  const contact = dossier?.contact || {};
  const people = Array.isArray(dossier?.people) ? dossier.people : [];

  const levels = [];
  const identityFields = {
    legalName: identity.legalName,
    registration: identity.registration,
    address: identity.address,
    city: identity.city,
    legalForm: identity.legalForm?.label,
    status: identity.status,
    officers: people,
  };
  const identityFound = Object.entries(identityFields)
    .filter(([, value]) => filled(value))
    .map(([key]) => key);
  levels.push({
    level: 0,
    id: 'identity',
    label: 'Identité légale',
    roles: DOSSIER_LEVELS[0].roles.map((role) => ({
      id: role.id,
      label: role.label,
    })),
    status: !crossChecked
      ? 'partial'
      : filled(identity.legalName) && filled(identity.registration)
        ? 'ok'
        : filled(identity.legalName)
          ? 'partial'
          : 'missing',
    crossChecked,
    note: crossCheckNote,
    found: identityFound,
    missing: Object.keys(identityFields).filter(
      (key) => !identityFound.includes(key),
    ),
    // Which learned register answered: evidence a reader can re-open.
    connector:
      connector?.steps?.some((step) => step.matched) || identity.connector
        ? {
            source:
              connector?.steps?.find((step) => step.matched)?.source ||
              identity.connector ||
              null,
            url: connector?.sources?.[0]?.url || identity.registryUrl || null,
            score: connector?.steps?.[0]?.score ?? null,
          }
        : null,
  });

  const activityFields = {
    summary: activity.summary,
    legalForm: identity.legalForm?.label,
    activityCode: activity.nafCode,
    capital: identity.capitalAmount?.value ?? identity.capitalAmount,
    officers: people,
    vat: identity.vat,
  };
  const activityFound = Object.entries(activityFields)
    .filter(([, value]) => filled(value))
    .map(([key]) => key);
  levels.push({
    level: 1,
    id: 'activity',
    label: 'Activité et mentions légales',
    roles: DOSSIER_LEVELS[1].roles.map((role) => ({
      id: role.id,
      label: role.label,
    })),
    status:
      activityFound.length >= 3
        ? 'ok'
        : activityFound.length
          ? 'partial'
          : 'missing',
    found: activityFound,
    missing: Object.keys(activityFields).filter(
      (key) => !activityFound.includes(key),
    ),
    pages: pages.map((page) => page.url).slice(0, 4),
  });

  const footprintFields = {
    website: contact.website,
    phone: contact.phone,
    email: contact.email,
    linkedin: contact.socials?.linkedin,
    facebook: contact.socials?.facebook,
    instagram: contact.socials?.instagram,
    maps: dossier?.links?.googleMaps?.url,
    tripadvisor: dossier?.links?.tripadvisor?.url,
  };
  const footprintFound = Object.entries(footprintFields)
    .filter(([, value]) => filled(value))
    .map(([key]) => key);
  levels.push({
    level: 2,
    id: 'footprint',
    label: 'Empreinte publique',
    roles: DOSSIER_LEVELS[2].roles.map((role) => ({
      id: role.id,
      label: role.label,
    })),
    status:
      footprintFound.length >= 2
        ? 'ok'
        : footprintFound.length
          ? 'partial'
          : 'missing',
    found: footprintFound,
    missing: Object.keys(footprintFields).filter(
      (key) => !footprintFound.includes(key),
    ),
    searchResults: searchResults.length,
  });

  return {
    levels,
    agents: ladderAgents().length,
    power: ladderAgents().reduce((total, agent) => total + agent.power, 0),
    depth: levels.filter((level) => level.status !== 'missing').length,
  };
}

/**
 * The ladder as the platform panel describes it: one row per rung, with the
 * roles and their reach, so "how deep can this go" is answerable without
 * reading the code.
 */
export function ladderStatus() {
  return {
    levels: DOSSIER_LEVELS.map((level) => ({
      level: level.level,
      id: level.id,
      label: level.label,
      question: level.question,
      roles: level.roles.map((role) => ({ ...role })),
      power: level.roles.reduce((total, role) => total + role.power, 0),
      // Level 0 is only answered by a recipe that another company of the same
      // country has confirmed; the panel states the rule instead of implying
      // that one good read is an identity.
      requiresCrossCheck: level.level === 0,
    })),
    agents: ladderAgents(),
    depth: DOSSIER_LEVELS.length,
  };
}
