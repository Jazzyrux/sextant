/* ATLAS — catalogue des sources live.
 *
 * Lit /data/live-sources/index.json puis ses 70 morceaux : 13 848 sources
 * (1 136 flux sans coordonnée, 12 712 capteurs citoyens avec position).
 * Aucun plafond de lecture : tous les morceaux sont lus, toutes les entrées
 * restent en mémoire. Seul l'affichage est paginé (200 lignes par page) pour
 * garder une page légère.
 *
 * Poser une source appelle window.ATLAS_LIVE.setExternal(id, points, options) :
 * le point est dessiné sur le globe, à côté des 126 relevés.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR');
  const INDEX_URL = '/data/live-sources/index.json';
  const SHARD_DIR = '/data/live-sources/';
  const PAGE = 200;
  const COLOR = '#ffd166';

  const state = {
    index: null,
    entries: [],
    byId: new Map(),
    shardsRead: 0,
    shardsTotal: 0,
    error: null,
    query: '',
    shown: PAGE,
    placed: new Map(),
    loading: null
  };

  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  async function readJson(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  }

  function coordinatesOf(entry) {
    const out = [];
    if (Number.isFinite(Number(entry.lat)) && Number.isFinite(Number(entry.lon))) {
      out.push({ lat: Number(entry.lat), lon: Number(entry.lon) });
    }
    if (Array.isArray(entry.points)) {
      for (const p of entry.points) {
        const lat = Number(p?.lat ?? p?.[0]);
        const lon = Number(p?.lon ?? p?.lng ?? p?.[1]);
        if (Number.isFinite(lat) && Number.isFinite(lon)) out.push({ lat, lon });
      }
    }
    return out;
  }

  async function loadAll() {
    if (state.loading) return state.loading;
    state.loading = (async () => {
      state.index = await readJson(INDEX_URL);
      const shards = Array.isArray(state.index.shards) ? state.index.shards : [];
      state.shardsTotal = shards.length;
      const queue = shards.slice();
      const workers = Array.from({ length: 6 }, async () => {
        for (;;) {
          const shard = queue.shift();
          if (!shard) return;
          const name = String(shard.nom || '').split('/').pop();
          if (!name) continue;
          const payload = await readJson(`${SHARD_DIR}${name}.json`);
          for (const entry of payload.sources || []) {
            if (state.byId.has(entry.id)) continue;
            state.byId.set(entry.id, entry);
            state.entries.push(entry);
          }
          state.shardsRead += 1;
          if (state.shardsRead % 10 === 0) refreshCounter();
        }
      });
      await Promise.all(workers);
      state.shardsRead = state.shardsTotal;
      refreshCounter();
      return state.entries;
    })().catch((error) => {
      state.error = String(error.message || error);
      refreshCounter();
      throw error;
    });
    return state.loading;
  }

  function stats() {
    let withCoords = 0;
    for (const entry of state.entries) if (coordinatesOf(entry).length) withCoords += 1;
    return { total: state.entries.length, withCoords, without: state.entries.length - withCoords };
  }

  function filtered() {
    const q = norm(state.query);
    if (!q) return state.entries;
    return state.entries.filter((entry) => norm(`${entry.id} ${entry.name} ${entry.family} ${entry.region} ${entry.protocol} ${entry.url}`).includes(q));
  }

  function row(entry) {
    const coords = coordinatesOf(entry);
    const placed = state.placed.get(entry.id);
    const action = coords.length
      ? `<button data-src="${esc(entry.id)}">${placed ? 'Retirer' : 'Poser'}</button>`
      : '<span class="muted" style="font-size:11px">aucune coordonnée dans la source</span>';
    return `<div class="item"><div class="t"><span>${esc(entry.name || entry.id)}</span>${action}</div>
      <small>${esc(entry.family || '')}${entry.region ? ' · ' + esc(entry.region) : ''}${entry.protocol ? ' · ' + esc(entry.protocol) : ''} · ${esc(entry.id)}</small></div>`;
  }

  function renderRows() {
    const rows = $('liveSrcRows');
    if (!rows) return;
    const list = filtered();
    const slice = list.slice(0, state.shown);
    rows.innerHTML = slice.map(row).join('') || '<p class="muted">Aucune source ne correspond.</p>';
    rows.querySelectorAll('[data-src]').forEach((button) => {
      button.onclick = () => toggleSource(button.dataset.src, button);
    });
    const more = $('liveSrcMore');
    if (more) {
      more.hidden = list.length <= state.shown;
      more.textContent = `Afficher ${nf.format(Math.min(PAGE, Math.max(0, list.length - state.shown)))} de plus · ${nf.format(list.length - state.shown)} restantes`;
    }
    const count = $('liveSrcCount');
    if (count) count.textContent = `${nf.format(list.length)} sources affichables${state.query ? ' pour « ' + state.query + ' »' : ''}`;
  }

  function toggleSource(id, button) {
    const entry = state.byId.get(id);
    if (!entry) return;
    if (state.placed.has(id)) {
      state.placed.delete(id);
      window.ATLAS_LIVE?.setExternal(id, []);
      if (button) button.textContent = 'Poser';
      refreshCounter();
      return;
    }
    const coords = coordinatesOf(entry);
    if (!coords.length) {
      if (typeof window.toast === 'function') window.toast(`${entry.name || id} : aucune coordonnée dans la source`);
      return;
    }
    window.ATLAS_LIVE?.setExternal(id, coords, { color: COLOR, label: entry.name || id });
    state.placed.set(id, coords.length);
    if (button) button.textContent = 'Retirer';
    if (typeof window.toast === 'function') window.toast(`${entry.name || id} · ${nf.format(coords.length)} point(s) posé(s)`);
    refreshCounter();
  }

  function refreshCounter() {
    const stats_ = stats();
    const line = $('liveSrcStats');
    if (line) {
      line.textContent = state.error
        ? `Échec de lecture : ${state.error}`
        : `${nf.format(stats_.total)} sources lues · ${nf.format(stats_.withCoords)} avec position · ${nf.format(stats_.without)} sans coordonnée · ${state.shardsRead} / ${state.shardsTotal} morceaux · ${nf.format(window.ATLAS_LIVE?.externalCount?.() || 0)} points posés`;
    }
    const button = $('liveSrcOpen');
    if (button) button.textContent = `${state.entries.length ? nf.format(stats_.total) : '…'} sources live`;
    const count = $('liveSrcCount');
    if (count && !state.query) count.textContent = `${nf.format(stats_.total)} sources`;
  }

  function panelHost() {
    const make = window.panel;
    const html = `<h2 id="liveSrcTotal">Sources live</h2>
      <p class="muted" id="liveSrcStats">Chargement des morceaux…</p>
      <input id="liveSrcSearch" placeholder="Filtrer par nom, famille, région, protocole">
      <p class="muted" id="liveSrcCount" style="margin:6px 0"></p>
      <div id="liveSrcRows" class="scroll"></div>
      <button id="liveSrcMore" hidden>Afficher plus</button>`;
    const el = typeof make === 'function' ? make('live-sources-catalog', 'Sources live', html) : null;
    if (!el) return null;
    const search = $('liveSrcSearch');
    if (search) {
      search.oninput = () => {
        state.query = search.value;
        state.shown = PAGE;
        renderRows();
      };
    }
    const more = $('liveSrcMore');
    if (more) more.onclick = () => { state.shown += PAGE; renderRows(); };
    state.shown = PAGE;
    refreshCounter();
    renderRows();
    return el;
  }

  function open() {
    panelHost();
    loadAll().then(() => {
      refreshCounter();
      renderRows();
    }).catch(() => {});
  }

  function mountLauncher() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || $('liveSrcOpen')) return;
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Catalogue de sources</h3><button id="liveSrcOpen" style="width:100%">… sources live</button>';
    tray.append(block);
    $('liveSrcOpen').onclick = open;
    refreshCounter();
  }

  window.ATLAS_LIVE_SOURCES = {
    open,
    load: loadAll,
    count: () => state.entries.length,
    entries: () => state.entries.slice(),
    stats,
    toggle: (id) => toggleSource(id)
  };

  const boot = () => {
    mountLauncher();
    // Les morceaux sont lus une fois au démarrage : le compteur est réel avant
    // même d'ouvrir le panneau.
    loadAll().then(refreshCounter).catch(refreshCounter);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
