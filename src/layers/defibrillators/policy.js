/**
 * Lecture cartographique des défibrillateurs consolidés.
 *
 * Chaque point garde sa source, sa commune, son adresse et l'accès réellement
 * publié. Une disponibilité absente reste `unknown` : elle n'est jamais
 * dessinée comme un accès public.
 */

export const DEFIBRILLATORS_LAYER_ID = 'defibrillators';

export const DEFIBRILLATOR_ACCESS_COLORS = Object.freeze({
  public: '#4ade80',
  restricted: '#fbbf24',
  unknown: '#94a3b8',
});

export const DEFIBRILLATOR_ACCESS_LABELS = Object.freeze({
  public: 'Accès public',
  restricted: 'Accès restreint',
  unknown: 'Accès non publié',
});

export function defibrillatorAccess(point) {
  const access = point?.access;
  return access === 'public' || access === 'restricted' ? access : 'unknown';
}

export function defibrillatorColor(point) {
  return DEFIBRILLATOR_ACCESS_COLORS[defibrillatorAccess(point)];
}

export function defibrillatorSize(point) {
  const access = defibrillatorAccess(point);
  if (access === 'public') return 8;
  if (access === 'restricted') return 7;
  return 6;
}

export function defibrillatorAccessLabel(point) {
  return DEFIBRILLATOR_ACCESS_LABELS[defibrillatorAccess(point)];
}

/** L'étiquette nomme le site, sa commune et l'accès publié. */
export function defibrillatorLabel(point) {
  const name = point?.name || point?.label || 'Défibrillateur';
  const place = point?.locality || point?.postcode || point?.area || null;
  const access = defibrillatorAccessLabel(point);
  return place ? `${name} · ${place} · ${access}` : `${name} · ${access}`;
}

export function defibrillatorAccessCounts(points = []) {
  const counts = { public: 0, restricted: 0, unknown: 0 };
  for (const point of points)
    counts[defibrillatorAccess(point)] += 1;
  return counts;
}

export function defibrillatorSources(points = []) {
  const sources = {};
  for (const point of points) {
    const source = point?.source || 'inconnue';
    sources[source] = (sources[source] || 0) + 1;
  }
  return sources;
}
