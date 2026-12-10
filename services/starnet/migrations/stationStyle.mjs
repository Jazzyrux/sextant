/**
 * Le style d'une station : le rang d'un agent et la palette d'une pièce.
 *
 * Deux migrations construisent la même station — la version compacte et la
 * version en cellules. Le rang décide de l'étage d'un agent, la palette décide
 * de la couleur d'une pièce ; deux copies, c'était deux stations possibles pour
 * les mêmes agents. La règle vit ici, une fois.
 */

/** Rang d'un agent : 0 pour une faction, 6 pour tout le reste. */
export function roleRank(agentId) {
  const id = String(agentId || '');
  if (/^faction-[a-z0-9]+$/.test(id)) return 0;
  if (id.endsWith('-team') && !id.includes('-team-')) return 1;
  if (id.includes('-role-')) return 2;
  if (id.includes('-team-')) return 3;
  if (id.endsWith('-unit')) return 4;
  if (id.startsWith('night-')) return 5;
  return 6;
}

const ROOM_STYLES = Object.freeze({
  hab: ['hull', 'cobalt', 'teal', 'ash', 'bone', 'walnut'],
  bridge: ['cobalt', 'onyx', 'royal'],
  lab: ['sterile', 'teal', 'cobalt', 'bone'],
  factory: ['rust', 'ash', 'onyx'],
  quarters: ['verdant', 'bone', 'ash'],
  storage: ['walnut', 'ash', 'rust'],
  corridor: ['corridor'],
});

/** La couleur d'une pièce, choisie par son type et une empreinte stable. */
export function roomStyle(kind, hash) {
  const list = ROOM_STYLES[kind] || ROOM_STYLES.hab;
  return list[hash % list.length];
}
