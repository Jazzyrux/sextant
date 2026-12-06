/**
 * La bibliothèque d'objets et de composants : sa surface publique.
 *
 * Un appelant ne connaît pas d'arborescence. Il demande un nom :
 * `resoudreComposant('FicheSourceLive')`, `await resoudreObjet('entreeInventaire')`.
 * Le registre traduit le nom en fichier, et le fichier n'est chargé qu'au
 * premier usage.
 *
 * Les objets (`objets/`) décrivent une donnée : champs typés, normalisation qui
 * n'invente rien, validation qui nomme le champ fautif. Les composants
 * (`composants/`) la rendent.
 */
export {
  NomInconnuError,
  categorieDe,
  decrireComposant,
  enregistrerComposant,
  enregistrerObjet,
  listerComposants,
  listerObjets,
  nomPublic,
  oublierComposants,
  registre,
  resoudreComposant,
  resoudreObjet,
  suggestions,
} from './registre.js';
export { defineObjet } from './objets/objet.js';
export { default as entreeInventaire } from './objets/entreeInventaire.js';
export {
  default as filtreSource,
  normaliserFiltre,
  resumeFiltre,
} from './objets/filtreSource.js';
export { default as metriqueSource } from './objets/metriqueSource.js';
export { default as niveauCouche } from './objets/niveauCouche.js';
export {
  default as statutSource,
  statutDeLigne,
} from './objets/statutSource.js';
