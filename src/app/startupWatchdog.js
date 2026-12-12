/* Le démarrage ne reste jamais devant un écran qui ne bouge plus.
 *
 * L'écran de chargement se retire quand la scène est prête. Si Cesium ne
 * s'initialise pas — pas de WebGL, tuiles injoignables, promesse qui ne se
 * règle jamais — l'écran restait affiché indéfiniment. Ce garde-fou pose un
 * délai maximum, remplace le statut par une phrase claire et offre un bouton
 * qui recharge la page. Il ne se déclenche jamais si l'écran s'est retiré.
 */

/** Le message affiché quand le délai est dépassé. */
export const STARTUP_STUCK_MESSAGE =
  'The globe could not start. Check your connection, then try again.';

/** Le libellé du bouton de reprise. */
export const STARTUP_RETRY_LABEL = 'Try again';

/**
 * @param {{loadingScreen: HTMLElement, status?: HTMLElement|null,
 *   timeoutMs?: number, reload?: () => void, setTimer?: Function, clearTimer?: Function,
 *   translate?: (text: string) => string}} options
 * @returns {() => void} annule le garde-fou
 */
export function armStartupWatchdog({
  loadingScreen,
  status = null,
  timeoutMs = 20000,
  reload = () => globalThis.location?.reload?.(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  translate = (text) => text,
}) {
  let fired = false;
  const timer = setTimer(() => {
    if (!loadingScreen || loadingScreen.classList?.contains('hidden')) return;
    fired = true;
    loadingScreen.classList?.add('startup-stuck');
    loadingScreen.dataset.startupStuck = 'true';
    const line = status || loadingScreen.querySelector?.('.loader-status');
    if (line) line.textContent = translate(STARTUP_STUCK_MESSAGE);
    const doc = loadingScreen.ownerDocument || globalThis.document;
    if (!doc || typeof doc.createElement !== 'function') return;
    if (loadingScreen.querySelector?.('.loader-retry')) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'loader-retry';
    button.textContent = translate(STARTUP_RETRY_LABEL);
    button.addEventListener('click', () => reload());
    loadingScreen.appendChild(button);
  }, timeoutMs);

  return () => {
    if (!fired) clearTimer(timer);
  };
}
