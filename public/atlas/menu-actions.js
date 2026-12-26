/* ATLAS — actions des menus, sans gestionnaire inline (CSP du build).
 *
 * Le HTML porte `data-atlas-action="nom"` ; ce module appelle la fonction
 * existante du même nom. Aucun onclick inline : la politique de sécurité du
 * site (`script-src 'self'`) bloque les attributs d'événement inline, ce qui
 * rendait l'assistant contextuel et les autres entrées muettes en ligne.
 */
(function () {
  'use strict';
  const ACTIONS = {
    ai: 'aiPanel',
    opportunities: 'opportunityPanel',
    nearby: 'nearbyPanel',
    compare: 'comparePanel',
    exportView: 'exportView',
    help: 'helpPanel',
    openCatalog: 'openCatalog',
    private: 'privatePanel',
    import: 'openImport',
    togglePrivate: 'togglePrivate',
    saveScene: 'saveScene',
    viewCatalog: 'viewCatalog',
  };

  function run(name, button) {
    if (name === 'help') {
      const help = document.getElementById('help');
      if (help) help.hidden = false;
      return;
    }
    const fn = window[ACTIONS[name] || name];
    if (typeof fn === 'function') fn();
    else if (typeof window.toast === 'function') window.toast('Action indisponible : ' + name);
  }

  function bind(root = document) {
    root.querySelectorAll('[data-atlas-action]').forEach((button) => {
      if (button.__atlasAction) return;
      button.__atlasAction = true;
      button.addEventListener('click', (event) => {
        event.preventDefault();
        const edge = button.closest('.edge');
        if (edge) {
          edge.classList.remove('open');
          edge.querySelector('.trigger')?.setAttribute('aria-expanded', 'false');
        }
        run(button.dataset.atlasAction, button);
      });
    });
  }

  window.ATLAS_MENU_ACTIONS = { bind, run };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => bind(), { once: true });
  else bind();
  // Les blocs de menu ajoutés plus tard (coque d'expérience) restent couverts.
  new MutationObserver(() => bind()).observe(document.body, { childList: true, subtree: true });
})();
