/* ATLAS — panneau « Catalogue des cas B2B » (pièce 1).
 *
 * Lit la route /api/atlas/catalogue-cas (recherche, filtres famille / secteur /
 * type de simulation / source, pagination, export CSV). Aucune logique de
 * filtre dupliquée : le serveur applique les règles partagées de
 * src/layers/atlas/caseCatalogue.js. Le panneau réutilise window.panel.
 */
(function () {
  'use strict';

  const PANEL_KEY = 'catalogue-cas';
  const ROUTE = '/api/atlas/catalogue-cas';
  const PAGE_SIZE = 20;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR');

  const state = {
    open: false,
    loading: false,
    error: null,
    data: null,
    filters: { q: '', famille: '', secteur: '', type: '', source: '' },
    page: 1,
    limit: PAGE_SIZE,
    focusSearch: false,
    requestId: 0,
    timer: null,
  };

  function queryParams({ csv = false } = {}) {
    const params = new URLSearchParams();
    for (const key of ['q', 'famille', 'secteur', 'type', 'source']) {
      const value = String(state.filters[key] || '').trim();
      if (value) params.set(key, value);
    }
    if (csv) {
      params.set('format', 'csv');
    } else {
      params.set('page', String(state.page));
      params.set('limit', String(state.limit));
    }
    return params.toString();
  }

  function exportUrl() {
    return ROUTE + '?' + queryParams({ csv: true });
  }

  function apiUrl() {
    return ROUTE + '?' + queryParams();
  }

  function panelHost() {
    const make = typeof window.panel === 'function' ? window.panel : (typeof panel === 'function' ? panel : null);
    if (typeof make !== 'function') return null;
    return make(PANEL_KEY, 'Catalogue des cas B2B', panelHtml());
  }

  function optionsFor(rows, selected, labelOf, valueOf) {
    return (rows || []).map((row) => {
      const value = valueOf(row);
      return `<option value="${esc(value)}"${String(selected) === String(value) ? ' selected' : ''}>${esc(labelOf(row))}</option>`;
    }).join('');
  }

  function familyOptions(facets) {
    const families = facets?.families || [];
    const head = `<option value="">Toutes les familles (${nf.format(families.length)})</option>`;
    return head + optionsFor(families, state.filters.famille, (row) => `${row.label} (${nf.format(row.count || 0)})`, (row) => row.label);
  }

  function sectorOptions(facets) {
    const sectors = facets?.sectors || [];
    const selectedFamily = state.filters.famille;
    const visible = selectedFamily ? sectors.filter((row) => row.famille === selectedFamily) : sectors;
    const head = `<option value="">Tous les secteurs (${nf.format(visible.length)})</option>`;
    if (!selectedFamily) {
      const groups = [];
      const byFamily = new Map();
      for (const row of visible) {
        if (!byFamily.has(row.famille)) { byFamily.set(row.famille, []); groups.push(row.famille); }
        byFamily.get(row.famille).push(row);
      }
      return head + groups.map((family) => `<optgroup label="${esc(family)}">${optionsFor(byFamily.get(family), state.filters.secteur, (row) => `${row.label} (${nf.format(row.count || 0)})`, (row) => row.label)}</optgroup>`).join('');
    }
    return head + optionsFor(visible, state.filters.secteur, (row) => `${row.label} (${nf.format(row.count || 0)})`, (row) => row.label);
  }

  function typeOptions(facets) {
    const types = facets?.simulationTypes || [];
    const head = `<option value="">Tous les types (${nf.format(types.length)})</option>`;
    return head + optionsFor(types, state.filters.type, (row) => `${row.label} (${nf.format(row.count || 0)})`, (row) => row.id);
  }

  function sourceOptions(facets) {
    const sources = facets?.sources || [];
    const head = `<option value="">Toutes les sources (${nf.format(sources.length)})</option>`;
    return head + optionsFor(sources, state.filters.source, (row) => `${row.nom} — ${row.libelle || row.statut || ''} (${nf.format(row.count || 0)})`, (row) => row.nom);
  }

  function seuilsText(seuils) {
    if (!seuils || typeof seuils !== 'object') return '—';
    return Object.entries(seuils).map(([key, value]) => `${key} = ${value}`).join(' · ');
  }

  function caseCard(item) {
    const params = item?.simulation?.parametres || {};
    const sources = (Array.isArray(item?.sources) ? item.sources : [])
      .map((name) => `<span class="cc-chip">${esc(name)}</span>`).join('');
    return `<article class="cc-case" data-case-id="${esc(item.id)}">
      <header class="cc-case-head">
        <strong class="cc-id">${esc(item.id)}</strong>
        <span class="cc-price">${esc(item.prix_indicatif || '—')}</span>
      </header>
      <p class="cc-decision">${esc(item.decision)}</p>
      <div class="cc-meta">
        <span><b>Famille</b> ${esc(item.famille)}</span>
        <span><b>Secteur</b> ${esc(item.secteur)}</span>
        <span><b>Territoire</b> ${esc(item.territoire)}</span>
        <span><b>Client</b> ${esc(item.client)}</span>
        <span><b>Méthode</b> ${esc(item.methode)}</span>
        <span><b>Type</b> ${esc(item.simulation?.type || '—')}</span>
      </div>
      <div class="cc-sources">${sources}</div>
      <div class="cc-case-actions"><button type="button" class="cc-run" data-cc-run="${esc(item.id)}">Lancer la simulation</button></div>
      <details class="cc-more">
        <summary>Sortie, sources croisées, livrable et paramètres</summary>
        <p><b>Sortie ATLAS :</b> ${esc(item.sortie)}</p>
        <p><b>Pourquoi pas Google Maps :</b> ${esc(item.pourquoi_pas_maps)}</p>
        <p><b>Livrable :</b> ${esc(item.livrable)}</p>
        <dl class="cc-params">
          <dt>Critère de score</dt><dd>${esc(params.critere_score || '—')}</dd>
          <dt>Seuils</dt><dd>${esc(seuilsText(params.seuils))}</dd>
          <dt>Filtres</dt><dd>${esc(params.filtres ? Object.entries(params.filtres).map(([k, v]) => `${k} = ${v}`).join(' · ') : '—')}</dd>
          <dt>Rendu</dt><dd>${esc(params.rendu || '—')} · niveau ${esc(params.niveau || '—')}</dd>
        </dl>
      </details>
    </article>`;
  }

  function pagerHtml(data) {
    if (!data || data.pages <= 1) return '';
    return `<nav class="cc-pager" aria-label="Pagination du catalogue">
      <button type="button" data-cc-page="prev"${data.page <= 1 ? ' disabled' : ''}>← Précédent</button>
      <span role="status">Page ${nf.format(data.page)} / ${nf.format(data.pages)}</span>
      <button type="button" data-cc-page="next"${data.page >= data.pages ? ' disabled' : ''}>Suivant →</button>
    </nav>`;
  }

  function panelHtml() {
    const data = state.data;
    const facets = data?.facets || null;
    const active = Object.entries(state.filters).filter(([, value]) => String(value || '').trim());
    const total = data?.total ?? 10000;
    const filtered = data?.filtered ?? null;
    const status = state.loading
      ? 'Lecture du catalogue…'
      : state.error
        ? `Erreur : ${state.error}`
        : data
          ? `${nf.format(filtered)} cas affichés sur ${nf.format(total)} · page ${nf.format(data.page)} / ${nf.format(data.pages)}`
          : 'Prêt à lire le catalogue';
    const csvHref = exportUrl();
    const errorHtml = state.error
      ? `<div class="cc-error" role="alert"><strong>Catalogue indisponible</strong><p>${esc(state.error)}</p><button type="button" data-cc-action="retry">Réessayer</button></div>`
      : '';
    const dataHtml = data
      ? `<div class="cc-list" id="ccList">${data.cases.length
          ? data.cases.map(caseCard).join('')
          : `<p class="cc-empty">Aucun cas ne correspond à ces filtres. <button type="button" data-cc-action="reset">Réinitialiser</button></p>`}</div>${pagerHtml(data)}`
      : state.loading
        ? '<div class="cc-loading" role="status">Chargement des 10 000 cas…</div>'
        : '';
    const body = errorHtml + dataHtml;

    return `<div class="cc-root" data-state="${state.loading ? 'loading' : state.error ? 'error' : 'ready'}">
      <div class="cc-proof">
        <div class="cc-proof-head">
          <strong>10 000 cas d’usage B2B ATLAS</strong>
          <span class="cc-chip cc-chip-strong" id="ccStatus" role="status" aria-live="polite">${esc(status)}</span>
        </div>
        <p class="cc-hint">Recherche texte, filtres famille / secteur / type de simulation / source, export CSV filtré. Chaque cas croise au moins 3 référentiels ATLAS sur un territoire.</p>
      </div>
      <form class="cc-filters" id="ccFilters" role="search" aria-label="Filtres du catalogue">
        <label class="cc-search"><span>Recherche texte</span>
          <input id="ccSearch" type="search" autocomplete="off" placeholder="Ex. boulangerie, isochrones, Guadeloupe, DVF…" value="${esc(state.filters.q)}">
        </label>
        <div class="cc-grid">
          <label><span>Famille</span><select id="ccFamille" name="famille">${familyOptions(facets)}</select></label>
          <label><span>Secteur</span><select id="ccSecteur" name="secteur">${sectorOptions(facets)}</select></label>
          <label><span>Type de simulation</span><select id="ccType" name="type">${typeOptions(facets)}</select></label>
          <label><span>Source</span><select id="ccSource" name="source">${sourceOptions(facets)}</select></label>
        </div>
        <div class="cc-actions">
          <button type="button" data-cc-action="reset">Réinitialiser</button>
          <a class="cc-export" id="ccCsv" href="${esc(csvHref)}" download>Exporter CSV (${nf.format(filtered ?? total)} cas)</a>
        </div>
        <p class="cc-active" aria-live="polite">${active.length
          ? 'Filtres actifs : ' + active.map(([key, value]) => `${esc(key)} = ${esc(value)}`).join(' · ')
          : 'Aucun filtre actif : les 10 000 cas sont parcourus par pages de ' + PAGE_SIZE + '.'}</p>
      </form>
      ${body}
    </div>`;
  }

  function bind() {
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    const panelEl = doc?.getElementById?.(`panel-${PANEL_KEY}`);
    const root = panelEl?.querySelector?.('.cc-root') || panelEl;
    if (!root) return;
    const search = root.querySelector?.('#ccSearch');
    if (search) {
      search.addEventListener('input', () => {
        state.filters.q = search.value || '';
        state.page = 1;
        state.focusSearch = true;
        clearTimeout(state.timer);
        state.timer = setTimeout(() => { load(); }, 260);
      });
    }
    const selectBindings = [['#ccFamille', 'famille'], ['#ccSecteur', 'secteur'], ['#ccType', 'type'], ['#ccSource', 'source']];
    for (const [selector, key] of selectBindings) {
      const select = root.querySelector?.(selector);
      if (!select) continue;
      select.addEventListener('change', () => {
        state.filters[key] = select.value || '';
        if (key === 'famille') state.filters.secteur = '';
        state.page = 1;
        state.focusSearch = false;
        load();
      });
    }
    root.querySelectorAll?.('[data-cc-action]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.ccAction;
        if (action === 'reset') {
          state.filters = { q: '', famille: '', secteur: '', type: '', source: '' };
          state.page = 1;
          state.focusSearch = false;
          load();
        } else if (action === 'retry') {
          load();
        }
      });
    });
    root.querySelectorAll?.('[data-cc-run]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.ccRun;
        const item = (state.data?.cases || []).find((row) => row.id === id) || null;
        if (window.ATLAS_SIMULATION?.runCase) window.ATLAS_SIMULATION.runCase(id, item);
      });
    });
    root.querySelectorAll?.('[data-cc-page]').forEach((button) => {
      button.addEventListener('click', () => {
        const direction = button.dataset.ccPage;
        if (direction === 'prev') state.page = Math.max(1, state.page - 1);
        else if (direction === 'next') state.page = Math.min(state.data?.pages || 1, state.page + 1);
        state.focusSearch = false;
        load();
      });
    });
    if (state.focusSearch && search) {
      search.focus();
      try { search.setSelectionRange(search.value.length, search.value.length); } catch { /* champ non texte */ }
    }
    state.focusSearch = false;
  }

  function render() {
    if (!state.open) return null;
    const el = panelHost();
    bind();
    return el;
  }

  async function load() {
    const requestId = ++state.requestId;
    state.loading = true;
    state.error = null;
    render();
    try {
      const response = await fetch(apiUrl(), { headers: { Accept: 'application/json' }, cache: 'no-store' });
      let body = null;
      try { body = await response.json(); } catch { body = null; }
      if (requestId !== state.requestId) return;
      if (!response.ok || !body?.ok) {
        const blocked = body?.blocked ? ` (${body.blocked.reason || 'blocage'} : ${body.blocked.shardsRead ?? 0}/${body.blocked.shardsTotal ?? 0} shards, ${body.blocked.bytes ?? 0} octets)` : '';
        throw new Error((body?.error || `HTTP ${response.status}`) + blocked);
      }
      state.data = body;
      state.page = body.page;
      state.limit = body.limit;
      state.loading = false;
      render();
    } catch (error) {
      if (requestId !== state.requestId) return;
      state.loading = false;
      state.error = String(error?.message || error || 'Erreur inconnue');
      render();
    }
  }

  function open() {
    state.open = true;
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    const existing = doc?.getElementById?.(`panel-${PANEL_KEY}`);
    if (existing && state.data) {
      render();
      return existing;
    }
    state.loading = true;
    state.error = null;
    render();
    load();
    return doc?.getElementById?.(`panel-${PANEL_KEY}`) || null;
  }

  function close() {
    state.open = false;
    clearTimeout(state.timer);
  }

  function setFilters(next = {}) {
    state.filters = { ...state.filters, ...next };
    if (next.famille !== undefined && next.secteur === undefined) state.filters.secteur = '';
    state.page = 1;
    return state.open ? load() : Promise.resolve(null);
  }

  window.ATLAS_CASE_CATALOGUE = {
    open,
    close,
    load,
    refresh: () => (state.open ? load() : Promise.resolve(null)),
    setFilters,
    exportUrl,
    apiUrl,
    render,
    state,
    PAGE_SIZE,
    ROUTE,
  };
  window.atlasCatalogueCas = open;
})();
