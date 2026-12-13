/**
 * Le choix de vue, rouvert depuis la barre d'actions.
 *
 * La carte ne s'ouvre plus sur une modale : `shouldShowFirstRun` répond non au
 * démarrage. Le même launcher reste à portée, et la barre d'actions appelle ce
 * module pour le faire apparaître — un seul point d'entrée, pour que le bouton
 * et un éventuel raccourci n'ouvrent pas deux cartes.
 *
 * Le module ne connait ni Vue ni Cesium : `startupChrome` y pose la fonction
 * qui sait construire le launcher avec ses dépendances réelles. Il pose aussi
 * le bouton lui-même dans `#top-center-actions` : cette barre est dessinée par
 * l'île React de la coquille, qui n'a pas à être touchée pour un bouton ; le
 * bouton est donc posé en DOM pur, et retiré avec le reste au démontage.
 */

/** @type {null|(() => boolean)} */
let opener = null;
/** @type {null|{button: HTMLButtonElement, observer: MutationObserver}} */
let mounted = null;

const BUTTON_ID = 'choose-first-view';
const ACTIONS_ID = 'top-center-actions';

function openFromButton() {
  openFirstRun();
}

function mountButton(doc) {
  if (mounted || !doc?.body) return;
  const place = () => {
    const bar = doc.getElementById(ACTIONS_ID);
    // La coquille Vue pose déjà ce bouton quand c'est elle qui tient la barre.
    if (!bar || mounted || bar.querySelector(`#${BUTTON_ID}`)) return false;
    const button = doc.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.className = 'ui-button ui-focus ui-button--ghost ui-button--accent';
    const label = 'Choose a first view';
    button.setAttribute('aria-label', label);
    button.title = label;
    const icon = doc.createElement('span');
    icon.className = 'material-symbols-outlined';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = 'explore';
    button.appendChild(icon);
    button.addEventListener('click', openFromButton);
    bar.appendChild(button);
    observer.disconnect();
    mounted = { button, observer };
    return true;
  };
  const Observer = doc.defaultView?.MutationObserver;
  const observer = Observer ? new Observer(() => place()) : null;
  if (!place() && observer) observer.observe(doc.body, { childList: true, subtree: true });
  if (!observer) mounted = { button: null, observer: null };
}

function unmountButton() {
  if (!mounted) return;
  mounted.observer?.disconnect();
  mounted.button?.removeEventListener('click', openFromButton);
  mounted.button?.remove();
  mounted = null;
}

/**
 * Poser (ou retirer) la fonction qui ouvre le choix de vue.
 * @param {null|(() => boolean)} fn
 * @param {{documentRef?: Document|null}} [options] le document d'essai
 * @returns {() => void} retire cette fonction si elle est encore posée
 */
export function installFirstRunOpener(fn, { documentRef } = {}) {
  const doc = documentRef ?? (typeof document === 'undefined' ? null : document);
  opener = typeof fn === 'function' ? fn : null;
  if (opener) mountButton(doc);
  else unmountButton();
  return () => {
    if (opener !== fn) return;
    opener = null;
    unmountButton();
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
