/**
 * Les rendus d'une même donnée : points, densité, vecteurs, isolignes, aires,
 * nuages. Le rendu ne change pas la donnée ; il change la façon de la lire.
 *
 * Ces fonctions sont pures : elles rendent des primitives (points, cellules,
 * segments) en degrés. Le composant les projette et les peint. Un rendu qui
 * n'a pas de sens pour la donnée est absent de `rendusDisponibles`.
 */
import { msg } from '../../../i18n/marker.js';
import { valeurEn, vitesse } from './grille.mjs';

/** Les deux données de la surface, servies par la même réponse. */
export const DONNEES = Object.freeze([
  Object.freeze({ id: 'vent', label: msg('Vent'), unite: 'm/s', min: 0, max: 30 }),
  Object.freeze({ id: 'nuages', label: msg('Nuages'), unite: '%', min: 0, max: 100 }),
]);

const RENDUS = Object.freeze([
  Object.freeze({ id: 'points', label: msg('Points') }),
  Object.freeze({ id: 'densite', label: msg('Densité') }),
  Object.freeze({ id: 'vecteurs', label: msg('Vecteurs') }),
  Object.freeze({ id: 'isolignes', label: msg('Isolignes') }),
  Object.freeze({ id: 'aires', label: msg('Aires') }),
  Object.freeze({ id: 'nuages', label: msg('Nuages') }),
]);

/** Le vent a une direction, les nuages n'en ont pas : pas de vecteurs. */
const SANS = Object.freeze({
  vent: Object.freeze(['nuages']),
  nuages: Object.freeze(['vecteurs']),
});

/** Nommés, dans l'ordre : un rendu absent n'est pas proposé, jamais inerte. */
export function rendusDisponibles(donnee) {
  const exclus = SANS[donnee] || [];
  return RENDUS.filter((r) => !exclus.includes(r.id));
}

/** La fiche d'une donnée, ou null. */
export function donneeDe(id) {
  return DONNEES.find((d) => d.id === id) || null;
}

const pasDe = (pas) => Math.max(1, Math.round(pas));

/** Un point par nœud, à `pas` degrés : sa valeur et son cap. */
export function points(grille, donnee, { pas = 3 } = {}) {
  const step = pasDe(pas);
  const out = [];
  for (let y = 0; y < grille.ny; y += step) {
    for (let x = 0; x < grille.nx; x += step) {
      const index = y * grille.nx + x;
      const v = valeurEn(grille, donnee, index);
      if (!Number.isFinite(v)) continue;
      out.push({
        lon: x,
        lat: 90 - y,
        v,
        u: grille.u[index],
        w: grille.v[index],
      });
    }
  }
  return out;
}

/** Une cellule par nœud, pour une tache de densité ou un ciel. */
export function cellules(grille, donnee, { pas = 2 } = {}) {
  const step = pasDe(pas);
  const out = [];
  for (let y = 0; y < grille.ny; y += step) {
    for (let x = 0; x < grille.nx; x += step) {
      const v = valeurEn(grille, donnee, y * grille.nx + x);
      if (!Number.isFinite(v)) continue;
      out.push({ lon: x, lat: 90 - y, v });
    }
  }
  return out;
}

/** Les flèches du vent : position et composantes, sans normalisation. */
export function vecteurs(grille, { pas = 4 } = {}) {
  const step = pasDe(pas);
  const out = [];
  for (let y = 0; y < grille.ny; y += step) {
    for (let x = 0; x < grille.nx; x += step) {
      const index = y * grille.nx + x;
      const u = grille.u[index];
      const v = grille.v[index];
      if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
      out.push({ lon: x, lat: 90 - y, u, v, force: vitesse(u, v) });
    }
  }
  return out;
}

/** La valeur à un nœud, bornée dans [0, nx-1] × [0, ny-1]. */
const noeud = (grille, donnee, x, y) => {
  const cx = Math.min(grille.nx - 1, Math.max(0, x));
  const cy = Math.min(grille.ny - 1, Math.max(0, y));
  return valeurEn(grille, donnee, cy * grille.nx + cx);
};

/**
 * Des bandes de valeur (`aires`) ou des lignes de niveau (`isolignes`).
 * Les deux se calculent sur les mêmes niveaux : la donnée ne change pas.
 */
export function bandes(grille, donnee, { niveaux = 6, pas = 2 } = {}) {
  const spec = donneeDe(donnee);
  if (!spec) return { niveaux: [], cellules: [] };
  const step = pasDe(pas);
  const cuts = Array.from(
    { length: niveaux },
    (_, i) => spec.min + ((spec.max - spec.min) * (i + 1)) / (niveaux + 1),
  );
  const out = [];
  for (let y = 0; y < grille.ny; y += step) {
    for (let x = 0; x < grille.nx; x += step) {
      const v = noeud(grille, donnee, x, y);
      if (!Number.isFinite(v)) continue;
      const bande = cuts.findIndex((cut) => v < cut);
      out.push({ lon: x, lat: 90 - y, v, bande: bande === -1 ? niveaux : bande });
    }
  }
  return { niveaux: cuts, cellules: out };
}

/**
 * Les segments d'isoligne, par marches carrées sur la maille `pas`.
 * Entre deux nœuds voisins, la ligne coupe là où la valeur passe le niveau.
 */
export function isolignes(grille, donnee, { niveaux = 6, pas = 4 } = {}) {
  const spec = donneeDe(donnee);
  if (!spec) return { niveaux: [], segments: [] };
  const step = pasDe(pas);
  const cuts = Array.from(
    { length: niveaux },
    (_, i) => spec.min + ((spec.max - spec.min) * (i + 1)) / (niveaux + 1),
  );
  const segments = [];
  // Marches carrées : chaque maille rend un petit segment par niveau franchi.
  for (let y = 0; y + step < grille.ny; y += step) {
    for (let x = 0; x + step < grille.nx; x += step) {
      const a = noeud(grille, donnee, x, y);
      const b = noeud(grille, donnee, x + step, y);
      const c = noeud(grille, donnee, x + step, y + step);
      const d = noeud(grille, donnee, x, y + step);
      if (![a, b, c, d].every(Number.isFinite)) continue;
      cuts.forEach((niveau, bande) => {
        const croise = [
          (a - niveau) * (b - niveau) < 0,
          (b - niveau) * (c - niveau) < 0,
          (c - niveau) * (d - niveau) < 0,
          (d - niveau) * (a - niveau) < 0,
        ];
        const points = [
          croise[0] && {
            lon: x + ((niveau - a) / (b - a)) * step,
            lat: 90 - y,
          },
          croise[1] && {
            lon: x + step,
            lat: 90 - (y + ((niveau - b) / (c - b)) * step),
          },
          croise[2] && {
            lon: x + ((niveau - d) / (c - d)) * step,
            lat: 90 - (y + step),
          },
          croise[3] && {
            lon: x,
            lat: 90 - (y + ((niveau - a) / (d - a)) * step),
          },
        ].filter(Boolean);
        if (points.length === 2)
          segments.push({ ...points[0], lon2: points[1].lon, lat2: points[1].lat, bande });
        else if (points.length === 4)
          for (let i = 0; i < 4; i += 2)
            segments.push({
              ...points[i],
              lon2: points[i + 1].lon,
              lat2: points[i + 1].lat,
              bande,
            });
      });
    }
  }
  return { niveaux: cuts, segments };
}

/** Les primitives d'un rendu, prêtes à peindre. */
export function primitives(grille, donnee, rendu) {
  if (donnee === 'vent' && rendu === 'vecteurs')
    return { type: 'vecteurs', donnee, rendu, items: vecteurs(grille) };
  if (rendu === 'points')
    return { type: 'points', donnee, rendu, items: points(grille, donnee) };
  if (rendu === 'densite' || rendu === 'nuages')
    return {
      type: 'cellules',
      donnee,
      rendu,
      items: cellules(grille, donnee, { pas: rendu === 'nuages' ? 2 : 3 }),
    };
  if (rendu === 'aires') {
    const { niveaux, cellules: items } = bandes(grille, donnee);
    return { type: 'aires', donnee, rendu, niveaux, items };
  }
  if (rendu === 'isolignes') {
    const { niveaux, segments } = isolignes(grille, donnee);
    return { type: 'isolignes', donnee, rendu, niveaux, items: segments };
  }
  return null;
}
