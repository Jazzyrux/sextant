/* ATLAS — une seule recherche pour tout ce qui se pose sur la carte.
 *
 * La barre du tiroir `Couches` interroge le registre unique
 * (`ATLAS_MAP_REGISTRY`) : familles de couches, relevés réels, directs et
 * sources. Le résultat est une liste de boutons cliquables qui affichent ou
 * masquent l'entrée sur la carte, avec son type et son état. Le contenu
 * affiché de chaque entrée (source, thème, description) participe à la
 * recherche.
 */
(function () {
  'use strict';

  const tray = document.querySelector('#edgeLayers .tray');
  if (!tray || document.getElementById('layersSearch')) return;

  const style = document.createElement('style');
  style.textContent = '.map-search-results{display:flex;flex-direction:column;gap:6px;margin:8px 0}.map-search-results[hidden]{display:none}.map-entry-result{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:44px;text-align:left;padding:10px 12px;border-radius:12px}.map-entry-result span{min-width:0;overflow-wrap:anywhere}.map-entry-result small{flex:none;color:#a8c2c4}.map-entry-result[aria-pressed="true"]{border-color:#759957;color:#ddff93}.map-search-empty{margin:8px 0;color:#a8c2c4;font-size:13px}';
  document.head.append(style);

  const box = document.createElement('input');
  box.id = 'layersSearch';
  box.type = 'search';
  box.placeholder = 'Rechercher une couche, un direct, une source';
  box.setAttribute('aria-label', 'Rechercher dans les couches');
  box.autocomplete = 'off';
  tray.prepend(box);

  const results = document.createElement('div');
  results.id = 'layersSearchResults';
  results.className = 'map-search-results';
  results.setAttribute('role', 'group');
  results.setAttribute('aria-label', 'Résultats de recherche des couches');
  results.hidden = true;
  box.after(results);

  let query = '';
  const listeners = [];
  let pendingResults = null;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function renderResults() {
    const registry = window.ATLAS_MAP_REGISTRY;
    if (!registry) return;
    if (!query) {
      results.hidden = true;
      results.innerHTML = '';
      return;
    }
    const found = registry.search(query).slice(0, 12);
    results.hidden = false;
    results.innerHTML = found.length
      ? found.map((entry) => `<button type="button" class="map-entry-result" data-map-entry="${esc(entry.id)}" aria-pressed="${entry.onMap ? 'true' : 'false'}"><span><strong>${esc(entry.name)}</strong><br><small>${esc(entry.typeLabel)} · ${esc(entry.geometryLabel)} · ${esc(entry.freshness)}</small></span><small>${entry.onMap ? 'Affichée' : 'Masquée'}</small></button>`).join('')
      : '<p class="map-search-empty">Aucune entrée ne correspond. Essayez un thème, une source ou un mot de sa description.</p>';
    results.querySelectorAll('[data-map-entry]').forEach((button) => {
      button.onclick = async (event) => {
        // Le tiroir reste ouvert : on peut afficher ou masquer plusieurs entrées.
        event.stopPropagation();
        await registry.toggle(button.dataset.mapEntry);
        renderResults();
        // Les listes sous-jacentes se redessinent avec la recherche active.
        apply();
        box.focus({ preventScroll: true });
      };
    });
  }

  /** Avec une recherche, seuls les résultats cliquables sont visibles. */
  function apply() {
    const active = Boolean(query);
    results.hidden = !active;
    for (const row of tray.querySelectorAll('.layer')) row.style.display = active ? 'none' : '';
    for (const heading of tray.querySelectorAll('#layers, #liveTray, #liveSrcList, #liveSrcStats, #liveSrcCount, #liveSrcMore, .live-src-group, #layerHeadings')) {
      if (heading && heading !== results) heading.style.display = active ? 'none' : '';
    }
  }

  function setQuery(next) {
    query = String(next || '').trim().toLowerCase();
    renderResults();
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
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const first = results.querySelector('[data-map-entry]');
    if (first && !results.hidden) {
      event.preventDefault();
      first.click();
    }
  });

  // Un bloc qui se redessine pendant la recherche garde les résultats visibles.
  let scheduled = 0;
  const observer = new MutationObserver(() => {
    if (!query || scheduled) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = 0;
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
    results: () => (pendingResults = window.ATLAS_MAP_REGISTRY?.search(query) || []),
  };
})();
