/* ATLAS — catalogue des jeux de données (recensement CKAN).
 *
 * Le recensement mesure chaque jeu lisible d'un portail. Ce module lit le
 * manifeste `/data/catalogue/ckan.json`, puis les morceaux publiés en Release,
 * à travers le relais `/api/catalogue/asset` (GitHub ne donne pas d'en-tête
 * CORS à ses assets de Release).
 *
 * Aucune entrée n'est écartée : le manifeste donne le compte réel, les
 * morceaux se chargent par couche ou tous à la fois, et la recherche porte sur
 * tout ce qui est chargé. Un jeu qui a un point le pose sur le globe par
 * `ATLAS_LIVE.setExternal`, comme une source live.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR');
  const RELAY = '/api/catalogue/asset?url=';
  // Le manifeste est publié en Release sous un tag fixe : l'URL ne change pas
  // quand le recensement avance. Le fichier local sert de secours.
  const RELEASE_MANIFEST =
    'https://github.com/Jazzyrux/sextant/releases/download/ckan-catalogue/ckan.json';
  const MANIFEST_URL = RELAY + encodeURIComponent(RELEASE_MANIFEST);
  const LOCAL_MANIFEST = '/data/catalogue/ckan.json';
  const PAGE = 200;
  const COLOR = '#7ed6ff';

  const state = {
    manifest: null,
    layers: new Map(), // layer -> { info, parts: [{url, loaded}], entries: [] }
    entries: [],
    byId: new Map(),
    partsRead: 0,
    partsTotal: 0,
    error: null,
    query: '',
    layer: '',
    shown: PAGE,
    placed: new Map(),
    loadingAll: null
  };

  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  async function readJson(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
    return res.json();
  }

  function partUrl(part) {
    const url = String(part?.url || '');
    if (!url) return null;
    if (/^https:\/\//.test(url)) return RELAY + encodeURIComponent(url);
    return url.startsWith('/') ? url : '/' + url;
  }

  function coordinatesOf(entry) {
    const point = entry?.geography?.point;
    const lat = Number(point?.lat), lon = Number(point?.lon);
    if (String(point?.lat??"").trim() && String(point?.lon??"").trim() && Math.abs(lat)<=90 && Math.abs(lon)<=180) return [{ lat, lon }];
    return [];
  }

  let manifestJob;
  function loadManifest(){
    return manifestJob ||= readManifest().catch(error=>{manifestJob=null;state.error=error.message;throw error});
  }
  async function readManifest() {
    if (state.manifest) return state.manifest;
    // Deux manifestes possibles : celui de la Release et celui du site. On
    // garde celui qui recense le plus de jeux, jamais un manifeste vide.
    const [published, local] = await Promise.all([
      readJson(MANIFEST_URL).catch(() => null),
      readJson(LOCAL_MANIFEST).catch(() => null)
    ]);
    const best = [published, local].filter(Boolean).sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0))[0];
    if (!best) throw new Error('aucun manifeste lisible');
    state.manifest = best;
    state.partsTotal = Number(state.manifest.parts) || 0;
    for (const info of state.manifest.layers || []) {
      state.layers.set(info.layer, {
        info,
        entries: [],
        parts: (info.parts || []).map((part) => ({ ...part, loaded: false }))
      });
    }
    refreshCounter();
    return state.manifest;
  }

  const inflight = new WeakMap();
  function loadPart(layerKey, part) {
    if (!inflight.has(part)) inflight.set(part, readPart(layerKey, part).finally(()=>inflight.delete(part)));
    return inflight.get(part);
  }
  async function readPart(layerKey, part) {
    const group = state.layers.get(layerKey);
    if (!group || part.loaded) return 0;
    const url = partUrl(part);
    if (!url) return 0;
    const payload = await readJson(url);
    if (!Array.isArray(payload.entries)) throw Error('Paquet CKAN invalide');
    part.loaded = true;
    state.partsRead += 1;
    let added = 0;
    for (const entry of payload.entries || []) {
      if (state.byId.has(entry.id)) continue;
      entry.layerKey = layerKey;
      state.byId.set(entry.id, entry);
      state.entries.push(entry);
      group.entries.push(entry);
      added += 1;
    }
    refreshCounter();
    return added;
  }

  async function loadLayer(layerKey, workers = 4) {
    const group = state.layers.get(layerKey);
    if (!group) return;
    const queue = group.parts.filter((part) => !part.loaded);
    await Promise.all(
      Array.from({ length: Math.min(workers, Math.max(1, queue.length)) }, async () => {
        for (;;) {
          const part = queue.shift();
          if (!part) return;
          await loadPart(layerKey, part).catch((error) => { state.error = String(error.message || error); });
        }
      })
    );
    refreshCounter();
    renderRows();
  }

  function loadAll() {
    if (state.loadingAll) return state.loadingAll;
    state.error = null;
    state.loadingAll = (async () => {
      await loadManifest();
      const queue = [];
      for (const [key, group] of state.layers) for (const part of group.parts) if (!part.loaded) queue.push([key, part]);
      const workers = Array.from({ length: 6 }, async () => {
        for (;;) {
          const next = queue.shift();
          if (!next) return;
          await loadPart(next[0], next[1]).catch((error) => { state.error = String(error.message || error); });
        }
      });
      await Promise.all(workers);
      refreshCounter();
      renderRows();
      if(state.partsRead < state.partsTotal) state.loadingAll=null;
      return state.entries;
    })().catch((error) => {
      state.loadingAll=null;
      state.error = String(error.message || error);
      refreshCounter();
      throw error;
    });
    return state.loadingAll;
  }

  function stats() {
    let withPoint = 0;
    for (const entry of state.entries) if (coordinatesOf(entry).length) withPoint += 1;
    return {
      total: state.entries.length,
      withPoint,
      without: state.entries.length - withPoint,
      declared: Number(state.manifest?.total) || 0,
      portals: Number(state.manifest?.portals) || 0,
      objects: Number(state.manifest?.objects) || 0
    };
  }

  function filtered() {
    const q = norm(state.query);
    let list = state.entries;
    if (state.layer) list = list.filter((entry) => entry.layerKey === state.layer);
    if (!q) return list;
    return list.filter((entry) =>
      norm(`${entry.id} ${entry.title} ${entry.publisher} ${entry.portal} ${entry.format} ${entry.licence} ${entry.url}`).includes(q)
    );
  }

  function row(entry) {
    const coords = coordinatesOf(entry);
    const placed = state.placed.has(entry.id);
    const action = coords.length
      ? `<button data-dst="${esc(entry.id)}">${placed ? 'Retirer' : 'Poser'}</button>`
      : '<span class="muted" style="font-size:11px">aucun point lu : ' + esc(entry.geography?.basis || 'aucune géographie') + '</span>';
    const objects = Number(entry.objects) || 0;
    return `<div class="item"><div class="t"><span>${esc(entry.title || entry.id)}</span>${action}</div>
      <small>${esc(entry.publisher || '')}${entry.portal ? ' · ' + esc(entry.portal) : ''} · ${esc(entry.format || '')}${objects ? ' · ' + nf.format(objects) + ' objets' : ''} · ${esc(entry.licence || '')}</small></div>`;
  }

  function renderRows() {
    const rows = $('liveDstRows');
    if (!rows) return;
    const list = filtered();
    rows.innerHTML = list.slice(0, state.shown).map(row).join('') || '<p class="muted">Aucun jeu ne correspond.</p>';
    rows.querySelectorAll('[data-dst]').forEach((button) => {
      button.onclick = () => toggleDataset(button.dataset.dst, button);
    });
    const more = $('liveDstMore');
    if (more) {
      more.hidden = list.length <= state.shown;
      more.textContent = `Afficher ${nf.format(Math.min(PAGE, Math.max(0, list.length - state.shown)))} de plus · ${nf.format(list.length - state.shown)} restants`;
    }
    const count = $('liveDstCount');
    if (count) {
      count.textContent = `${nf.format(list.length)} jeux affichables` +
        (state.query ? ` pour « ${state.query} »` : '') +
        (state.layer ? ` · couche ${state.layer}` : '');
    }
    const layersBox = $('liveDstLayers');
    if (layersBox && !layersBox.dataset.done) {
      layersBox.dataset.done = '1';
      layersBox.innerHTML = [...state.layers.values()]
        .map((group) => `<button data-dst-layer="${esc(group.info.layer)}" style="margin:2px 4px 2px 0">${esc(group.info.layer)} · ${nf.format(group.info.count)}</button>`)
        .join('');
      layersBox.querySelectorAll('[data-dst-layer]').forEach((button) => {
        button.onclick = () => {
          state.layer = state.layer === button.dataset.dstLayer ? '' : button.dataset.dstLayer;
          state.shown = PAGE;
          if (state.layer) loadLayer(state.layer).catch(() => {});
          renderRows();
        };
      });
    }
  }

  function toggleDataset(id, button) {
    const entry = state.byId.get(id);
    if (!entry) return;
    if (state.placed.has(id)) {
      state.placed.delete(id);
      window.ATLAS_LIVE?.setExternal('ckan:'+id, []);
      if (button) button.textContent = 'Poser';
      refreshCounter();
      return;
    }
    const coords = coordinatesOf(entry);
    if (!coords.length) {
      if (typeof window.toast === 'function') window.toast(`${entry.title || id} : aucun point lu dans ce jeu`);
      return;
    }
    window.ATLAS_LIVE?.setExternal('ckan:'+id, coords, { color: COLOR, label: entry.title || id });
    state.placed.set(id, coords.length);
    if (button) button.textContent = 'Retirer';
    if (typeof window.toast === 'function') window.toast(`${entry.title || id} · 1 point posé`);
    refreshCounter();
  }

  function refreshCounter() {
    const line = $('liveDstStats');
    if (line) {
      const s = stats();
      const census = state.manifest?.census || null;
      line.textContent = state.error
        ? `Échec de lecture : ${state.error}`
        : `${nf.format(s.declared)} jeux recensés · ${s.portals} portails · ${nf.format(s.objects)} objets mesurés · ` +
          `${nf.format(s.total)} entrées lues (${nf.format(s.withPoint)} avec un point) · ` +
          `${state.partsRead} / ${state.partsTotal} morceaux · ${nf.format(window.ATLAS_LIVE?.externalCount?.() || 0)} points posés` +
          (census
            ? ` · examen ${nf.format(census.examined)} / ${nf.format(census.datasets)} jeux, ${nf.format(census.pending)} en attente, ${nf.format(census.points)} points`
            : '');
    }
    const button = $('liveDstOpen');
    if (button) button.textContent = `${state.manifest ? nf.format(Number(state.manifest.total) || 0) : '…'} jeux de données`;
  }

  function panelHost() {
    const make = window.panel;
    const html = `<h2>Jeux de données</h2>
      <p class="muted" id="liveDstStats">Lecture du manifeste…</p>
      <div id="liveDstLayers" style="margin:4px 0"></div>
      <input id="liveDstSearch" placeholder="Filtrer par titre, éditeur, portail, format, licence">
      <p class="muted" id="liveDstCount" style="margin:6px 0"></p>
      <div id="liveDstRows" class="scroll"></div>
      <button id="liveDstMore" hidden>Afficher plus</button>
      <button id="liveDstAll" style="margin-top:6px">Charger tous les morceaux</button>`;
    const el = typeof make === 'function' ? make('live-datasets-catalog', 'Jeux de données', html) : null;
    if (!el) return null;
    const search = $('liveDstSearch');
    if (search) {
      search.oninput = () => {
        state.query = search.value;
        state.shown = PAGE;
        renderRows();
      };
    }
    const more = $('liveDstMore');
    if (more) more.onclick = () => { state.shown += PAGE; renderRows(); };
    const all = $('liveDstAll');
    if (all) all.onclick = () => { all.textContent = 'Chargement…'; loadAll().then(() => { all.textContent = state.partsRead===state.partsTotal?'Tous les morceaux sont chargés':'Reprendre les morceaux manquants'; }).catch(() => { all.textContent = 'Charger tous les morceaux'; }); };
    state.shown = PAGE;
    refreshCounter();
    renderRows();
    return el;
  }

  function open() {
    panelHost();
    // Tout charger à l'ouverture fige l'onglet quand il y a beaucoup de
    // morceaux : le panneau ouvre sur la couche la plus fournie, et le bouton
    // « Charger tous les morceaux » lit le reste en tâche de fond.
    loadManifest()
      .then(() => {
        refreshCounter();
        renderRows();
        const biggest = [...state.layers.values()].sort((a, b) => (b.info.count || 0) - (a.info.count || 0))[0];
        // Les deux premiers morceaux suffisent pour afficher une liste tout de
        // suite ; la couche entière et le reste se chargent à la demande.
        if (biggest)
          for (const part of biggest.parts.slice(0, 2))
            loadPart(biggest.info.layer, part).then(renderRows).catch(() => {});
        // Le reste arrive en tâche de fond, un morceau à la fois, pour que la
        // recherche couvre tout le catalogue sans bloquer la page.
        const rest = [];
        for (const [key, group] of state.layers)
          for (const part of group.parts) if (!part.loaded) rest.push([key, part]);
        const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
        const pump = () => {
          const next = rest.shift();
          if (!next) return;
          loadPart(next[0], next[1]).then(() => { renderRows(); idle(pump); }).catch(() => idle(pump));
        };
        idle(pump);
      })
      .catch(() => {
        const line = $('liveDstStats');
        if (line) line.textContent = 'Catalogue non publié pour le moment : les morceaux sont en cours de recensement.';
      });
  }

  function mountLauncher() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || $('liveDstOpen')) return;
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Catalogue de données</h3><button id="liveDstOpen" style="width:100%">… jeux de données</button>';
    tray.append(block);
    $('liveDstOpen').onclick = open;
    refreshCounter();
  }

  window.ATLAS_LIVE_DATASETS = {
    open,
    load: loadAll,
    manifest: () => state.manifest,
    count: () => state.entries.length,
    entries: () => state.entries.slice(),
    placedIds: ()=>[...state.placed.keys()],
    isOn: id=>state.placed.has(id),
    located: entry=>coordinatesOf(entry).length>0,
    health: ()=>({read:state.partsRead,total:state.partsTotal,error:state.error}),
    stats,
    toggle: (id) => toggleDataset(id)
  };

  const boot = () => {
    mountLauncher();
    loadManifest().then(refreshCounter).catch(refreshCounter);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
