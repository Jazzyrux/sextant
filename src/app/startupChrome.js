import {
  initFirstRunExperience,
  resetFirstRunView,
} from '../firstRunExperience.js';
import { installFirstRunOpener } from '../ui/firstRunTrigger.js';
import { t } from '../i18n/index.js';
import { armStartupWatchdog } from './startupWatchdog.js';

/** Reveal welcome controls only after restoration and the loading transition. */
export function startApplicationChrome({
  loadingScreen,
  styleManager,
  dataManager,
  signal,
  initializeWelcome = initFirstRunExperience,
  initializeSettings,
}) {
  let disposed = false;
  let firstRun;
  let revealTimer;
  let resolveDelay;
  const minimumDelay = new Promise((resolve) => {
    resolveDelay = resolve;
  });
  const delayTimer = setTimeout(resolveDelay, 1000);
  // Un démarrage qui n'aboutit pas ne laisse pas l'écran de chargement figé :
  // le garde-fou pose un délai maximum, un message et un bouton de reprise.
  const stopStartupWatchdog = armStartupWatchdog({
    loadingScreen,
    status: loadingScreen.querySelector?.('.loader-status') || null,
    translate: t,
  });
  const revealFirstRun = () => {
    if (disposed || signal.aborted || firstRun) return;
    firstRun = initializeWelcome?.({ styleManager, dataManager });
    clearTimeout(revealTimer);
    loadingScreen.removeEventListener('transitionend', revealFirstRun);
  };
  // La carte ne s'ouvre plus au démarrage : la barre d'actions la demande.
  // Chaque ouverture repart d'un launcher neuf, celui d'avant démonté.
  const openFirstRun = () => {
    if (disposed || signal.aborted) return false;
    firstRun?.destroy?.();
    firstRun = initializeWelcome?.({ styleManager, dataManager, force: true });
    if (firstRun) return true;
    // La carte a été retirée du document (dismiss précédent) : on la remet,
    // puis on l'initialise dès que Vue l'a rendue.
    resetFirstRunView();
    requestAnimationFrame(() => {
      if (disposed || signal.aborted || firstRun) return;
      firstRun = initializeWelcome?.({ styleManager, dataManager, force: true });
    });
    return true;
  };
  const detachOpener = installFirstRunOpener(openFirstRun);
  void Promise.all([styleManager.initialRestorePromise, minimumDelay])
    .catch(() => {
      /* Restoration reports its own outcome through the controls. */
    })
    .then(() => {
      if (disposed || signal.aborted) return;
      stopStartupWatchdog();
      loadingScreen.classList.add('hidden');
      loadingScreen.addEventListener('transitionend', revealFirstRun, {
        once: true,
      });
      revealTimer = setTimeout(revealFirstRun, 900);
    });
  const keySetup = Promise.resolve(
    signal.aborted ? null : initializeSettings?.({ signal }),
  );
  // Own the pending initializer too; it must not reveal a dialog after abort.
  void keySetup.catch(() =>
    console.error('Provider settings initialization failed'),
  );
  return async () => {
    disposed = true;
    detachOpener();
    stopStartupWatchdog();
    clearTimeout(delayTimer);
    clearTimeout(revealTimer);
    resolveDelay();
    loadingScreen.removeEventListener('transitionend', revealFirstRun);
    firstRun?.destroy();
    (await keySetup.catch(() => null))?.destroy();
  };
}
