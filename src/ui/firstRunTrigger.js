/**
 * Le choix de vue, rouvert depuis la barre d'actions.
 *
 * La carte ne s'ouvre plus sur une modale : `shouldShowFirstRun` répond non au
 * démarrage. Le même launcher reste à portée, et la barre d'actions appelle ce
 * module pour le faire apparaître — un seul point d'entrée, pour que le bouton
 * et un éventuel raccourci n'ouvrent pas deux cartes.
 *
 * Le module ne connait ni Vue ni Cesium : `startupChrome` y pose la fonction
 * qui sait construire le launcher avec ses dépendances réelles.
 */

/** @type {null|(() => boolean)} */
let opener = null;

/**
 * Poser (ou retirer) la fonction qui ouvre le choix de vue.
 * @param {null|(() => boolean)} fn
 * @returns {() => void} retire cette fonction si elle est encore posée
 */
export function installFirstRunOpener(fn) {
  opener = typeof fn === 'function' ? fn : null;
  return () => {
    if (opener === fn) opener = null;
  };
}

/**
 * Ouvrir le choix de vue, si la page sait le construire.
 * @returns {boolean} vrai quand une carte a été demandée
 */
export function openFirstRun() {
  return opener ? opener() === true : false;
}

/** La barre d'actions n'affiche le bouton que si l'ouverture est branchée. */
export function firstRunCanOpen() {
  return typeof opener === 'function';
}
