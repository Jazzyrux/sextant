/* ATLAS — stations de taxi et VTC dans la liste unique des couches.
 *
 * Lit /api/atlas/taxis (catalogue découvert par scripts/discover-taxis.mjs),
 * affiche le compteur réel de stations dans le tiroir `Couches` et pose les
 * stations de taxi en orange via window.ATLAS_LIVE.setExternal('taxis-live',
 * points, { color, label }). Les VTC restent à 0 source ouverte, 0 point,
 * 71 jeux examinés : aucun véhicule simulé n'est dessiné.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR');
  const ROUTE = '/api/atlas/taxis';
  const ID = 'taxis-live';
  const COLOR = '#ff9f1c';

  const state = {
    catalog: null,
    loading: null,
    placed: false,
    error: null
  };

  function taxiPoints() {
    const points = state.catalog?.taxis?.points;
    if (!Array.isArray(points)) return [];
    return points.filter((point) => Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lon)));
  }

  async function readJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data?.ok) throw new Error(data?.reason || 'réponse illisible');
    return data;
  }

  function load(force = false) {
    if (state.catalog && !force) return Promise.resolve(state.catalog);
    if (state.loading) return state.loading;
    state.loading = readJson(ROUTE)
      .then((data) => {
        state.catalog = data;
        state.error = null;
        renderRows();
        return data;
      })
      .catch((error) => {
        state.error = String(error?.message || error);
        renderRows();
        throw error;
      })
      .finally(() => {
        state.loading = null;
      });
    renderRows();
    return state.loading;
  }

  function stats() {
    const catalog = state.catalog;
    const points = taxiPoints();
    const total = catalog?.totals?.taxis?.catalogPoints ?? catalog?.taxis?.catalogPoints ?? points.length;
    const sources = catalog?.totals?.taxis?.catalogSources ?? catalog?.taxis?.sources?.length ?? (catalog?.sources || []).filter((source) => source.category !== 'vtc').length;
    const foreign = catalog?.totals?.foreign?.points ?? points.filter((point) => point.foreign).length;
    const foreignSources = catalog?.totals?.foreign?.sources ?? (catalog?.sources || []).filter((source) => source.foreign).length;
    const franceSources = catalog ? Math.max(0, sources - foreignSources) : 0;
    const vtcExamined = catalog?.totals?.vtc?.examinedDatasets ?? catalog?.vtc?.examinedDatasets ?? 71;
    const vtcPoints = catalog?.vtc?.total ?? catalog?.vtc?.points?.length ?? 0;
    return {
      points: points.length,
      total,
      sources,
      foreign,
      foreignSources,
      franceSources,
      france: catalog ? Math.max(0, (catalog.totals?.taxis?.catalogPoints ?? total) - foreign) : 0,
      vtcPoints,
      vtcSources: catalog?.totals?.vtc?.sources ?? 0,
      vtcExamined,
      vtcBlocker: catalog?.vtc?.blocker?.detail || `0 source ouverte, 0 point, ${vtcExamined} jeux examinés`,
      errors: catalog?.errors || []
    };
  }

  async function toggle(on) {
    const want = on === undefined ? !state.placed : Boolean(on);
    if (!want) {
      state.placed = false;
      window.ATLAS_LIVE?.setExternal?.(ID, []);
      renderRows();
      window.render?.();
      return null;
    }
    try {
      const catalog = await load();
      const points = taxiPoints().map((point) => ({
        lat: Number(point.lat),
        lon: Number(point.lon),
        ...(point.name ? { name: point.name } : {})
      }));
      const label = `Stations de taxi — ${nf.format(points.length)} points (${nf.format(stats().sources)} sources)`;
      const count = window.ATLAS_LIVE?.setExternal?.(ID, points, { color: COLOR, label, alpha: 0.95 }) ?? 0;
      state.placed = true;
      state.error = null;
      renderRows();
      if (typeof window.toast === 'function') {
        window.toast(`${label} · ${catalog.totals?.errors ? catalog.totals.errors + ' source(s) en erreur' : 'toutes sources lues'} · VTC 0 point`);
      }
      window.render?.();
      return { points: points.length, count, vtcPoints: stats().vtcPoints, errors: stats().errors.length };
    } catch (error) {
      state.placed = false;
      state.error = String(error?.message || error);
      renderRows();
      if (typeof window.toast === 'function') window.toast(`Échec taxis : ${state.error}`);
      window.render?.();
      return null;
    }
  }

  function renderRows() {
    const rows = $('taxiList');
    const statsHost = $('taxiStats');
    if (!rows && !statsHost) return;
    const info = stats();
    const loading = Boolean(state.loading);
    const detail = loading && !state.catalog
      ? 'lecture…'
      : state.error && !state.catalog
        ? 'indisponible'
        : `${nf.format(info.points || info.total)} pts`;
    if (rows) {
      rows.innerHTML =
        `<label class="layer" title="Stations de taxi publiées par les sources ouvertes (data.gouv.fr, CKAN, Opendatasoft) — ${esc(info.sources)} source(s), ${esc(info.errors.length)} en erreur"><input type="checkbox" id="taxisLiveToggle" ${state.placed ? 'checked' : ''} ${state.error && !state.catalog ? 'disabled' : ''} aria-label="Afficher les stations de taxi"><i class="swatch" style="background:${COLOR}"></i>Stations de taxi<small>${esc(detail)}</small></label>` +
        `<label class="layer" title="VTC : 0 source ouverte, 0 point, ${esc(info.vtcExamined)} jeux examinés — aucune position simulée"><input type="checkbox" disabled aria-label="VTC sans source ouverte"><i class="swatch" style="background:#6b7280"></i>VTC<small>0 pt · ${esc(info.vtcExamined)} jeux examinés</small></label>`;
      const toggleInput = $('taxisLiveToggle');
      if (toggleInput) toggleInput.onchange = () => toggle(toggleInput.checked);
    }
    if (statsHost) {
      if (state.error && !state.catalog) {
        statsHost.textContent = `Taxis indisponibles : ${state.error}`;
      } else if (loading && !state.catalog) {
        statsHost.textContent = 'Chargement des stations de taxi…';
      } else if (state.catalog) {
        statsHost.textContent = `${nf.format(info.total)} stations de taxi · ${nf.format(info.sources)} sources (${nf.format(info.franceSources)} France, ${nf.format(info.foreignSources)} étranger) · VTC : ${info.vtcBlocker}`;
      }
    }
    window.ATLAS_LAYERS_SEARCH?.apply?.();
  }

  function mountList() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || $('taxiList')) return;
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Taxis &amp; VTC</h3><p class="muted" id="taxiStats" style="margin:4px 0">Chargement des stations de taxi…</p><div id="taxiList"></div>';
    tray.append(block);
    renderRows();
  }

  function boot() {
    mountList();
    // Le catalogue taxis (~1,5 Mo décodé) n'est pas nécessaire au premier écran :
    // il part à l'ouverture du tiroir Couches ou au premier appel de load/toggle.
    const edge = document.querySelector('#edgeLayers');
    if (edge && typeof edge.addEventListener === 'function') {
      const warm = () => load().catch(() => {});
      edge.addEventListener('click', warm, { capture: true });
      edge.addEventListener('focusin', warm, { capture: true });
    }
  }

  window.ATLAS_TAXIS_LIVE = {
    load,
    toggle,
    isOn: () => state.placed,
    stats,
    catalog: () => state.catalog,
    sources: () => (state.catalog?.sources || []).slice(),
    health: () => ({ loaded: Boolean(state.catalog), error: state.error, active: state.placed })
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
