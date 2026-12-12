/**
 * Les actions « voler vers » et « basculer la couche » du panneau live,
 * ramenées à l'interface du globe : son lien de partage.
 *
 * Le globe restaure une vue depuis `#v=2&lat=…&lon=…&alt=…&l=<jeton>` : la
 * caméra vole vers le point, et `l=` porte les couches allumées. On n'appelle
 * donc rien dans le globe, on ne touche ni à son build ni à son style : on lui
 * donne le lien qu'il sait déjà lire.
 *
 * Une couche sans point publié ne peut pas dire où voler : le lien l'allume
 * sans déplacer la caméra, et la fiche le dit.
 */

/** L'altitude de vol, la même que l'ancien panneau : 90 km au-dessus du point. */
export const ALTITUDE_M = 90_000;

/**
 * @param {{token?: string|null, lat?: number|null, lon?: number|null}} cible
 * @param {{base?: string}} [options]
 * @returns {{href: string, effet: 'voler'|'allumer', token: string}|null}
 */
export function lienGlobe({ token, lat, lon } = {}, { base = '/' } = {}) {
  const jeton = String(token || '');
  if (!jeton) return null;
  const vole = Number.isFinite(lat) && Number.isFinite(lon);
  const parts = ['v=2'];
  if (vole) {
    parts.push(`lat=${Number(lat).toFixed(4)}`);
    parts.push(`lon=${Number(lon).toFixed(4)}`);
    parts.push(`alt=${ALTITUDE_M}`);
  }
  parts.push(`l=${encodeURIComponent(jeton)}`);
  return {
    href: `${base}#${parts.join('&')}`,
    effet: vole ? 'voler' : 'allumer',
    token: jeton,
  };
}
