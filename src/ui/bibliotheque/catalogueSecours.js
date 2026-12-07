/**
 * Le catalogue de secours du registre, pour les environnements sans Vite.
 *
 * En dev comme en production, `registre.js` remplit son catalogue avec
 * `import.meta.glob`, que Vite substitue à la compilation. Sous `node --test`,
 * cet identifiant n'existe pas : l'appel lève, le `catch` du registre laisse le
 * catalogue vide, et le premier panneau qui résout un nom par `resoudreComposant`
 * échoue au montage. Les tests montent les vrais panneaux ; il leur faut donc
 * les mêmes noms, avec le même chargement à la demande.
 *
 * Chaque entrée est un chargeur, jamais un import : rien n'est téléchargé tant
 * qu'un composant n'est pas rendu, exactement comme sous Vite. Ce fichier ne
 * sert que si le catalogue disque est vide ; `registre.test.mjs` le compare aux
 * fichiers réellement présents dans `composants/`, pour qu'une entrée oubliée
 * ou un fichier renommé casse un test au lieu de casser un panneau.
 */
export const CATALOGUE_SECOURS = Object.freeze({
  CarteBibliotheque: () => import('./composants/CarteBibliotheque.vue'),
  CarteCoucheLive: () => import('./composants/CarteCoucheLive.vue'),
  CarteGlobeLive: () => import('./composants/CarteGlobeLive.vue'),
  ChampFiltre: () => import('./composants/ChampFiltre.vue'),
  ComposantEtatVide: () => import('./composants/ComposantEtatVide.vue'),
  ComposantFicheLive: () => import('./composants/ComposantFicheLive.vue'),
  FicheSourceLive: () => import('./composants/FicheSourceLive.vue'),
  LegendeChaleur: () => import('./composants/LegendeChaleur.vue'),
  ListeSourcesLive: () => import('./composants/ListeSourcesLive.vue'),
  PanneauBibliotheque: () => import('./composants/PanneauBibliotheque.vue'),
  PanneauCouchesLive: () => import('./composants/PanneauCouchesLive.vue'),
  PanneauPlurivarie: () => import('./composants/PanneauPlurivarie.vue'),
  PanneauSourcesEnTete: () => import('./composants/PanneauSourcesEnTete.vue'),
  RangeeCoucheLive: () => import('./composants/RangeeCoucheLive.vue'),
  RangeeOnglets: () => import('./composants/RangeeOnglets.vue'),
  RevitLevelStrip: () => import('./composants/RevitLevelStrip.vue'),
  RevitScene: () => import('./composants/RevitScene.vue'),
});
