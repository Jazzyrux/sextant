/* ATLAS — une seule recherche pour la liste des couches.
 *
 * Le tiroir `Couches` porte trois blocs : les familles de démonstration, les
 * relevés réels et les sources live. Une seule barre les filtre tous, pour
 * qu'une couche se cherche au même endroit quelle que soit son origine.
 *
 * Les blocs se redessinent quand leur état change : un observateur du tiroir
 * réapplique le filtre après chaque rendu, sans que chaque module ait à le
 * connaître.
 */
(function () {
  'use strict';

  const tray = document.querySelector('#edgeLayers .tray');
  if (!tray || document.getElementById('layersSearch')) return;

  const box = document.createElement('input');
  box.id = 'layersSearch';
  box.type = 'search';
  box.placeholder = 'Rechercher une couche ou une source';
  box.setAttribute('aria-label', 'Rechercher dans les couches');
  box.autocomplete = 'off';
  tray.prepend(box);

  let query = '';
  const listeners = [];

  /** Masque les lignes qui ne correspondent pas, et les titres vides. */
  function apply() {
    const q = query;
    for (const row of tray.querySelectorAll('.layer')) {
      const text = (row.textContent || '').toLowerCase();
      row.style.display = !q || text.includes(q) ? '' : 'none';
    }
    for (const group of tray.querySelectorAll('.live-src-group')) {
      let any = false;
      for (let node = group.nextElementSibling; node; node = node.nextElementSibling) {
        if (node.classList.contains('live-src-group')) break;
        if (node.classList.contains('layer') && node.style.display !== 'none') {
          any = true;
          break;
        }
      }
      group.style.display = any ? '' : 'none';
    }
  }

  function setQuery(next) {
    query = String(next || '').trim().toLowerCase();
    for (const listener of listeners) {
      try {
        listener(query);
      } catch (error) {
        console.warn('ATLAS couches recherche', error);
      }
    }
    apply();
  }

  box.addEventListener('input', () => setQuery(box.value));

  // Un bloc qui se redessine perd le filtre : on le réapplique.
  let pending = 0;
  const observer = new MutationObserver(() => {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      apply();
    });
  });
  observer.observe(tray, { childList: true, subtree: true });

  window.ATLAS_LAYERS_SEARCH = {
    query: () => query,
    apply,
    onChange(listener) {
      if (typeof listener === 'function') listeners.push(listener);
    },
    focus() {
      box.focus();
      box.scrollIntoView({ block: 'nearest' });
    },
  };
})();

/* ATLAS — couches des serveurs MCP publics : chargées ici, pendant l'analyse
de la page et avant DOMContentLoaded, pour que live-layers.js les voie dans
la liste unique Couches sans modifier index.html à chaque serveur. */
(function () {
  if (window.ATLAS_MCP_BASES) return;
  const files = [
    'mcp-bases.js',
    'mcp-data-gouv.js',
    'mcp-open-meteo.js',
    'mcp-eurostat.js',
    'mcp-worldbank.js',
    'mcp-openstreetmap.js',
    'mcp-nws.js',
    'open-bases-v2.js',
    'open-bases-v2-irve.js',
    'open-bases-v2-covoiturage.js',
    'open-bases-v2-icpe.js',
    'open-bases-v2-bruit-tri.js',
    'open-bases-v2-res.js',
    'open-bases-v3.js',
    'open-bases-v3-bal-data-01.js',
    'open-bases-v3-bal-data-02.js',
    'open-bases-v3-bal-data-03.js',
    'open-bases-v3-bal.js',
    'open-bases-v3-rep-data-01.js',
    'open-bases-v3-rep-data-02.js',
    'open-bases-v3-rep-data-03.js',
    'open-bases-v3-reparabilite.js',
    'open-bases-v3-dur-data-01.js',
    'open-bases-v3-dur-data-01-fix.js',
    'open-bases-v3-dur-data-02.js',
    'open-bases-v3-dur-data-03.js',
    'open-bases-v3-durabilite.js',
    'open-bases-v3-ree-data-01.js',
    'open-bases-v3-ree-data-02.js',
    'open-bases-v3-ree-data-03.js',
    'open-bases-v3-ree-data-04.js',
    'open-bases-v3-ree-data-05.js',
    'open-bases-v3-ree-data-06.js',
    'open-bases-v3-ree-data-07.js',
    'open-bases-v3-ree-data-08.js',
    'open-bases-v3-reemploi-helpers.js',
    'open-bases-v3-reemploi.js',
    'open-bases-v4.js',
    'open-bases-v4-pprn-data-01.js',
    'open-bases-v4-pprn-data-02.js',
    'open-bases-v4-pprn-data-03.js',
    'open-bases-v4-pprn-data-04.js',
    'open-bases-v4-pprn-data-05.js',
    'open-bases-v4-pprn-data-06.js',
    'open-bases-v4-pprn-data-07.js',
    'open-bases-v4-pprn-data-08.js',
    'open-bases-v4-pprn-data-09.js',
    'open-bases-v4-pprn-data-10.js',
    'open-bases-v4-pprn-data-11.js',
    'open-bases-v4-pprn.js',
    'open-bases-v4-plu.js',
    'open-bases-v5.js',
    'open-bases-v5-gares.js',
    'open-bases-v5-forets.js',
    'open-bases-v5-parcs.js',
    'open-bases-v5-cartes-communales.js',
    'open-bases-v5-servitudes.js',
    'open-bases-v6.js',
    'open-bases-v6-sup-surfaces.js',
    'open-bases-v6-sup-surfaces-reperes.js',
    'open-bases-v6-zaer.js',
    'open-bases-v6-zaer-reperes.js',
    'open-bases-v7.js',
    'open-bases-v8-stream.js',
    'open-bases-v8.js',
  ];
  for (const file of files) {
    document.write('<script src="/atlas/' + file + '?v=20261216b"><\/script>');
  }
})();
