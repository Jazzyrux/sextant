/**
 * Calcul pur de l'écran de contrôle : de l'état publié au modèle de vue.
 *
 * Ce fichier ne lit aucun fichier et ne rend aucun composant. Il ne retient
 * que ce qui se déduit de l'état : les pays servis, avec leur état atteint et
 * leur plafond. Une valeur absente reste « inconnu » ou « non tranché ».
 */

/**
 * Les pays servis par les chaînes, avec leur état atteint et le plafond déclaré
 * par `data/sources/layers.json`. Une chaîne sans plafond déclaré garde
 * « non tranché ».
 * @param {any} etat l'état publié, ou null pendant le chargement
 * @returns {{iso2: string, nom: string, atteint: string|null, plafond: string}[]}
 */
export function paysServis(etat) {
  const pays = ((etat?.sources?.pays) || [])
    .map((p) => ({
      iso2: p.iso2 || 'inconnu',
      nom: p.nom || 'inconnu',
      atteint: null,
      autorite: p.autorite || null,
      plafond: p.plafond || 'non tranché',
    }))
    .map((p) => {
      const chaine = (etat?.chaines || []).find((c) => c && c.iso === p.iso2);
      return { ...p, atteint: chaine?.atteint ?? null, nom: chaine?.nom || p.nom };
    });
  return ((etat?.chaines || []).filter(Boolean)).map((c) => {
    const declaration = pays.find((p) => p.iso2 === c.iso);
    return {
      iso2: c.iso || 'inconnu',
      nom: c.nom || 'inconnu',
      atteint: c.atteint ?? null,
      autorite: declaration?.autorite ?? null,
      plafond: declaration?.plafond || 'non tranché',
    };
  });
}
