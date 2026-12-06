/**
 * Primitives: one axis-aligned box, in metres, and nothing else.
 *
 * A primitive is what a bridge published, translated without interpretation:
 *
 *   { id, categorie, niveau, min: [x, y, z], max: [x, y, z] }
 *
 * There is no default coordinate anywhere in this file. A row without a
 * published position is *not* a primitive, and it never becomes one: the
 * normaliser below returns what it could read and counts what it could not.
 *
 * The test set is synthetic and says so: `sources: ['fixture']`.
 */

/** Clearly-labelled test massing: two levels, walls, slabs, a door and a window. */
export const PRIMITIVES_TEST = Object.freeze([
  { id: 'test-sol-0', categorie: 'Sol', niveau: 'Niveau 0', min: [0, 0, 0], max: [12, 8, 0.3] },
  { id: 'test-mur-n', categorie: 'Murs', niveau: 'Niveau 0', min: [0, 0, 0.3], max: [12, 0.25, 3.2] },
  { id: 'test-mur-s', categorie: 'Murs', niveau: 'Niveau 0', min: [0, 7.75, 0.3], max: [12, 8, 3.2] },
  { id: 'test-mur-w', categorie: 'Murs', niveau: 'Niveau 0', min: [0, 0.25, 0.3], max: [0.25, 7.75, 3.2] },
  { id: 'test-mur-e', categorie: 'Murs', niveau: 'Niveau 0', min: [11.75, 0.25, 0.3], max: [12, 7.75, 3.2] },
  { id: 'test-porte', categorie: 'Portes', niveau: 'Niveau 0', min: [5.4, 0, 0.3], max: [6.3, 0.25, 2.4] },
  { id: 'test-plancher-1', categorie: 'Sol', niveau: 'Niveau 1', min: [0, 0, 3.5], max: [12, 8, 3.8] },
  { id: 'test-mur-1', categorie: 'Murs', niveau: 'Niveau 1', min: [0, 0, 3.8], max: [12, 0.25, 6.6] },
  { id: 'test-fenetre', categorie: 'Fenetres', niveau: 'Niveau 1', min: [3.2, 3.4, 4.4], max: [5.6, 3.65, 6] },
  { id: 'test-toiture', categorie: 'Toiture', niveau: 'Niveau 1', min: [-0.4, -0.4, 6.8], max: [12.4, 8.4, 7.1] },
]);

const NOMBRE = (valeur) => typeof valeur === 'number' && Number.isFinite(valeur);

function triplet(valeur) {
  if (Array.isArray(valeur) && valeur.length === 3 && valeur.every(NOMBRE)) return valeur.slice();
  if (valeur && typeof valeur === 'object') {
    const { x, y, z } = valeur;
    if (NOMBRE(x) && NOMBRE(y) && NOMBRE(z)) return [x, y, z];
  }
  return null;
}

function boiteDe(ligne) {
  const min = triplet(ligne.min ?? ligne.minimum ?? ligne.boite?.min ?? ligne.boundingBox?.min ?? ligne.bbox?.min);
  const max = triplet(ligne.max ?? ligne.maximum ?? ligne.boite?.max ?? ligne.boundingBox?.max ?? ligne.bbox?.max);
  if (min && max) return { min, max };
  const origine = triplet(ligne.position ?? ligne.origin ?? ligne.min ?? ligne.start ?? ligne.point);
  const taille = triplet(ligne.dimensions ?? ligne.taille ?? ligne.size ?? ligne.delta);
  if (origine && taille) {
    return { min: origine, max: [origine[0] + taille[0], origine[1] + taille[1], origine[2] + taille[2]] };
  }
  return null;
}

function tableauDeLignes(resultat) {
  if (!resultat || typeof resultat !== 'object') return [];
  const direct = ['primitives', 'elements', 'rows', 'results', 'records', 'items'];
  for (const cle of direct) {
    if (Array.isArray(resultat[cle])) return resultat[cle];
    if (Array.isArray(resultat?.structuredContent?.[cle])) return resultat.structuredContent[cle];
  }
  if (Array.isArray(resultat?.structuredContent)) return resultat.structuredContent;
  const textes = Array.isArray(resultat?.content)
    ? resultat.content.filter((part) => part?.type === 'text' && typeof part.text === 'string')
    : [];
  for (const part of textes) {
    try {
      const parsed = JSON.parse(part.text);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object') {
        for (const cle of direct) if (Array.isArray(parsed[cle])) return parsed[cle];
      }
    } catch {
      /* a non-JSON text part is not geometry */
    }
  }
  return [];
}

/**
 * Rows in, primitives out — plus the count of rows that carried no position.
 * `lignes: 0` means the bridge answered nothing; `sansPosition > 0` with
 * `primitives: []` means it answered with elements but published no geometry.
 */
export function normaliserPrimitives(resultat) {
  const lignes = tableauDeLignes(resultat);
  const primitives = [];
  let sansPosition = 0;
  for (const [index, ligne] of lignes.entries()) {
    const boite = boiteDe(ligne ?? {});
    if (!boite) {
      sansPosition += 1;
      continue;
    }
    const min = boite.min.map((valeur, axe) => Math.min(valeur, boite.max[axe]));
    const max = boite.max.map((valeur, axe) => Math.max(valeur, boite.min[axe]));
    primitives.push({
      id: ligne?.elementId ?? ligne?.id ?? ligne?.uniqueId ?? `primitive-${index + 1}`,
      categorie: ligne?.category ?? ligne?.categorie ?? 'Sans catégorie',
      niveau: ligne?.level ?? ligne?.niveau ?? null,
      min,
      max,
    });
  }
  return { primitives, lignes: lignes.length, sansPosition };
}
