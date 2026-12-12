/**
 * Décoder la réponse du proxy météo : une grille de vent, et son champ
 * optionnel (nuages, température, pression) sur la même géométrie.
 *
 * Le binaire est `u`, puis `v`, puis le champ s'il est annoncé — trois
 * `Float32Array` de `nx × ny`, dans cet ordre. Aucune valeur n'est inventée :
 * une taille qui ne colle pas est refusée, pas complétée.
 */

/** @param {{grid: {nx:number, ny:number}, scalar?: object}} manifest */
export function tailleGrille(manifest) {
  const nx = Number(manifest?.grid?.nx);
  const ny = Number(manifest?.grid?.ny);
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || ny < 1)
    throw new Error('grille : dimensions absentes');
  return { nx, ny, points: nx * ny };
}

/**
 * @param {ArrayBuffer} buffer
 * @param {{grid: {nx:number, ny:number}, scalar?: object}} manifest
 * @returns {{nx:number, ny:number, u:Float32Array, v:Float32Array, champ:Float32Array|null}}
 */
export function lireGrille(buffer, manifest) {
  const { nx, ny, points } = tailleGrille(manifest);
  const avecChamp = Boolean(manifest?.scalar);
  const attendu = points * (avecChamp ? 12 : 8);
  if (buffer.byteLength !== attendu)
    throw new Error(`grille : ${buffer.byteLength} octets au lieu de ${attendu}`);
  const tout = new Float32Array(buffer);
  const u = tout.subarray(0, points);
  const v = tout.subarray(points, points * 2);
  const champ = avecChamp ? tout.subarray(points * 2, points * 3) : null;
  for (const values of [u, v, ...(champ ? [champ] : [])])
    if (!values.every(Number.isFinite))
      throw new Error('grille : valeur non finie');
  return { nx, ny, u, v, champ };
}

/** La vitesse du vent en un point, en m/s. */
export function vitesse(u, v) {
  return Math.hypot(u, v);
}

/** La valeur d'une donnée en un point de la grille. */
export function valeurEn(grille, donnee, index) {
  if (donnee === 'vent') return vitesse(grille.u[index], grille.v[index]);
  const champ = grille.champ;
  return champ ? champ[index] : NaN;
}
