/* Les rendus qu'une fiche autorise, traduits en modes que la couche sait dessiner.
 *
 * La fiche dit, en clair, ce que chaque rendu ajoute et trahit. La couche de
 * points sait faire quatre choses : des points, des points de taille variable,
 * une maille et une chaleur de densité. La couche de vent en sait deux : des
 * flèches et des particules. Ce module fait le pont, sans rien inventer : un
 * rendu de la fiche qui ne correspond à aucun de ces modes est laissé de côté,
 * et la surface n'affiche que ce qui est réellement dessinable.
 */

/** Les modes que les couches savent dessiner. */
export const RENDER_KINDS = Object.freeze([
  'points',
  'taille',
  'maille',
  'chaleur',
  'fleches',
  'particules',
  'isolignes',
  'aires',
]);

const LABELS = Object.freeze({
  points: 'Points',
  taille: 'Taille selon une valeur',
  maille: 'Maille',
  chaleur: 'Chaleur de densité',
  fleches: 'Flèches',
  particules: 'Particules',
  isolignes: 'Isolignes',
  aires: 'Aires pleines',
});

/** La taille de maille annoncée par la fiche, en kilomètres. */
export function cellKmFromMode(mode) {
  const text = String(mode || '');
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*(km|m)\b/i);
  if (!match) return 1;
  const value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return 1;
  return match[2].toLowerCase() === 'm' ? value / 1000 : value;
}

/** Le mode de dessin qu'un rendu de la fiche demande, ou `null`. */
export function kindOfMode(mode) {
  const text = String(mode || '').toLowerCase();
  if (!text) return null;
  if (text.includes('flèche') || text.includes('fleche') || text.includes('arrow'))
    return 'fleches';
  if (text.includes('particule') || text.includes('particle'))
    return 'particules';
  if (text.includes('isoligne') || text.includes('contour')) return 'isolignes';
  if (text.includes('aire') || text.includes('bande')) return 'aires';
  if (text.includes('chaleur')) return 'chaleur';
  if (text.startsWith('maille') || text.includes('maille ')) return 'maille';
  if (text.includes('taille')) return 'taille';
  if (text.startsWith('points') || text.includes('point')) return 'points';
  return null;
}

/**
 * Les rendus dessinables d'une fiche, dans l'ordre de la fiche (du plus fidèle
 * au plus approximatif).
 *
 * @param {{mode: string, ajoute: string, trahit: string}[]} rendus
 */
export function renderChoices(rendus = []) {
  const choices = [];
  const seen = new Set();
  for (const rendu of rendus) {
    const kind = kindOfMode(rendu?.mode);
    if (!kind || seen.has(kind)) continue;
    seen.add(kind);
    choices.push({
      kind,
      mode: String(rendu.mode),
      label:
        kind === 'maille'
          ? `${LABELS.maille} ${cellKmFromMode(rendu.mode)} km`
          : LABELS[kind],
      cellKm: kind === 'maille' ? cellKmFromMode(rendu.mode) : null,
      ajoute: String(rendu.ajoute || ''),
      trahit: String(rendu.trahit || ''),
    });
  }
  return choices;
}

/** Le choix par défaut : le premier de la fiche, le plus fidèle. */
export function defaultChoice(choices = []) {
  return choices[0] || null;
}
