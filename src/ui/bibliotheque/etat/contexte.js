/**
 * Ce que chaque tranche d'état lit du monde extérieur : le gestionnaire de
 * couches et la caméra du globe, que le shell publie sur `window`.
 *
 * Deux fonctions, rien d'autre : un module d'état qui garderait une copie du
 * gestionnaire se périmerait au premier rechargement de scène.
 */
export const gestionnaire = () =>
  globalThis.window?.__godsEyeView?.dataManager ?? null;

export const camera = () => globalThis.window?.__godsEyeView?.viewer ?? null;
