/* ATLAS — catalogue des sources live, dans la liste unique des couches.
 *
 * Lit /data/live-sources/index.json puis ses 70 morceaux : 13 848 sources
 * (1 135 flux sans coordonnée, 12 713 capteurs citoyens avec position).
 * Aucun plafond de lecture : tous les morceaux sont lus, toutes les entrées
 * restent en mémoire. Seul l'affichage est paginé (200 lignes par page).
 *
 * Une source n'est pas un menu à part : elle apparaît dans le tiroir `Couches`,
 * au même niveau que les autres couches, avec le même interrupteur, la même
 * recherche et le même compteur d'objets. Elle se range par thème (`family`).
 * Poser une source appelle window.ATLAS_LIVE.setExternal('source:'+id, points, options) :
 * le point est dessiné sur le globe, à côté des relevés réels.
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
    if (String(entry.lat??"").trim() && String(entry.lon??"").trim() && Math.abs(entry.lat)<=90 && Math.abs(entry.lon)<=180) {
      out.push({ lat: Number(entry.lat), lon: Number(entry.lon) });
    }
    if (Array.isArray(entry.points)) {
      for (const p of entry.points) {
        const lat = Number(p?.lat ?? p?.[0]);
        const lon = Number(p?.lon ?? p?.lng ?? p?.[1]);
        if (String(p?.lat??p?.[0]??"").trim() && String(p?.lon??p?.lng??p?.[1]??"").trim() && Math.abs(lat)<=90 && Math.abs(lon)<=180) out.push({ lat, lon });
      }
    }
    return out;
  }

  const completed = new Set();
  async function loadAll() {
    if (state.loading) return state.loading;
    state.loading = (async () => {
      state.error = null;
      state.index ||= await readJson(INDEX_URL);
      const shards = Array.isArray(state.index.shards) ? state.index.shards : [];
      state.shardsTotal = shards.length;
      const queue = shards.slice();
      const workers = Array.from({ length: 6 }, async () => {
        for (;;) {
          const shard = queue.shift();
          if (!shard) return;
          const name = String(shard.nom || '').split('/').pop();
          if (!name || completed.has(name)) continue;
          try {
          const payload = await readJson(`${SHARD_DIR}${name}.json`);
          if(!Array.isArray(payload.sources)) throw Error('Paquet invalide');
          for (const entry of payload.sources) {
            if (state.byId.has(entry.id)) continue;
            state.byId.set(entry.id, entry);
            state.entries.push(entry);
          }
          completed.add(name);
          state.shardsRead += 1;
          } catch (err) { state.error = String(err.message); continue; }
          if (state.shardsRead % 10 === 0) refreshCounter();
        }
      });
      await Promise.all(workers);
      if (state.shardsRead !== state.shardsTotal) state.loading = null;
      state.sorted = null;
      refreshCounter();
      renderRows();
      return state.entries;
    })().catch((error) => {
      state.loading = null;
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

  /**
   * Ordre de la liste : les thèmes les plus fournis d'abord, puis les sources
   * qui portent une position, puis le nom. Une source posable se trouve donc
   * sans faire défiler des flux sans coordonnée.
   */
  function sortedEntries() {
    if (state.sorted) return state.sorted;
    const counts = new Map();
    for (const entry of state.entries) {
      const key = entry.family || 'Autres';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    state.sorted = state.entries.slice().sort((a, b) => {
      const fa = a.family || 'Autres', fb = b.family || 'Autres';
      const byFamily = (counts.get(fb) || 0) - (counts.get(fa) || 0) || fa.localeCompare(fb);
      if (byFamily) return byFamily;
      const pa = coordinatesOf(a).length ? 0 : 1, pb = coordinatesOf(b).length ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return String(a.name || a.id).localeCompare(String(b.name || b.id), 'fr');
    });
    return state.sorted;
  }

  function filtered() {
    const q = norm(state.query);
    if (!q) return sortedEntries();
    return state.entries.filter((entry) => norm(`${entry.id} ${entry.name} ${entry.family} ${entry.region} ${entry.protocol} ${entry.url}`).includes(q));
  }

  /** Une ligne de couche, identique aux autres : interrupteur, nom, compteur. */
  function row(entry) {
    const count = coordinatesOf(entry).length;
    const placed = state.placed.has(entry.id);
    const name = entry.name || entry.id;
    const detail = count ? `${nf.format(count)} obj` : 'sans coordonnée';
    return `<div class="layer live-src-row"><input type="checkbox" data-src="${esc(entry.id)}" ${placed ? 'checked' : ''} ${count ? '' : 'disabled'} aria-label="Afficher ${esc(name)}"><i class="swatch" style="background:${COLOR}"></i><button type="button" class="live-src-name" data-src-card="${esc(entry.id)}">${esc(name)}</button><small>${detail}</small></div>`;
  }

  function renderRows() {
    const rows = $('liveSrcList');
    if (!rows) return;
    const list = filtered();
    const slice = list.slice(0, state.shown);
    const totals = new Map();
    for (const entry of list) {
      const key = entry.family || 'Autres';
      totals.set(key, (totals.get(key) || 0) + 1);
    }
    const parts = [];
    let family = null;
    for (const entry of slice) {
      const key = entry.family || 'Autres';
      if (key !== family) {
        family = key;
        parts.push(`<div class="live-src-group">${esc(key)} · ${nf.format(totals.get(key) || 0)}</div>`);
      }
      parts.push(row(entry));
    }
    rows.innerHTML = parts.join('') || '<p class="muted">Aucune source ne correspond.</p>';
    rows.querySelectorAll('[data-src]').forEach((input) => {
      input.onchange = () => toggleSource(input.dataset.src, input.checked);
    });
    rows.querySelectorAll('[data-src-card]').forEach((button) => {
      button.onclick = () => openCard(button.dataset.srcCard);
    });
    const more = $('liveSrcMore');
    if (more) {
      more.hidden = list.length <= state.shown;
      more.textContent = `Afficher ${nf.format(Math.min(PAGE, Math.max(0, list.length - state.shown)))} de plus · ${nf.format(list.length - state.shown)} restantes`;
    }
    const count = $('liveSrcCount');
    if (count) count.textContent = `${nf.format(list.length)} sources affichables${state.query ? ' pour « ' + state.query + ' »' : ''}`;
    window.ATLAS_LAYERS_SEARCH?.apply?.();
  }

  function toggleSource(id, on) {
    const entry = state.byId.get(id);
    if (!entry) return;
    const coords = coordinatesOf(entry);
    if (!on || !coords.length) {
      state.placed.delete(id);
      window.ATLAS_LIVE?.setExternal('source:'+id, []);
      refreshCounter();
      renderRows();
      return;
    }
    window.ATLAS_LIVE?.setExternal('source:'+id, coords, { color: COLOR, label: entry.name || id });
    state.placed.set(id, { count: coords.length, alpha: 1 });
    if (typeof window.toast === 'function') window.toast(`${entry.name || id} · ${nf.format(coords.length)} point(s) posé(s)`);
    refreshCounter();
    renderRows();
  }

  /** La fiche d'une source : une seule fiche, celle du registre commun. */
  function openCard(id) {
    const entry = state.byId.get(id);
    if (!entry) return;
    if (window.ATLAS_MAP_REGISTRY?.card) {
      window.ATLAS_MAP_REGISTRY.card('source:' + id);
      return;
    }
    const coords = coordinatesOf(entry);
    const placed = state.placed.get(id);
    const make = window.panel;
    if (typeof make !== 'function') return;
    const el = make('live-source-' + id, entry.name || id, `
      <span class="chip demo">Source référencée</span>
      <h2>${esc(entry.name || id)}</h2>
      <p class="muted">${esc(entry.family || 'Thème non renseigné')}${entry.region ? ' · ' + esc(entry.region) : ''}${entry.protocol ? ' · ' + esc(entry.protocol) : ''}</p>
      <div class="tile"><small>Objets posables</small><div class="big">${nf.format(coords.length)}</div><small>${coords.length ? 'coordonnées lues dans la source' : 'aucune coordonnée dans la source'}</small></div>
      ${entry.url ? `<p class="muted" style="word-break:break-all">${esc(entry.url)}</p>` : ''}
      <label class="line"><span>Opacité</span><input type="range" id="srcAlpha" min="0.1" max="1" step="0.05" value="${placed ? placed.alpha : 1}" ${coords.length ? '' : 'disabled'}></label>
      <div class="row"><button id="srcToggle">${placed ? 'Retirer du globe' : 'Poser sur le globe'}</button></div>
      <p>Sonde ${entry.probe?.method==='group-sample'?'sur échantillon':entry.probe?.ok===false?'en échec':entry.probe?.ok?'réussie':'non documentée'} · ${esc(entry.probe?.checked_at||'date inconnue')}</p>
      <p>Licence · ${esc(entry.license||'non renseignée')}</p>
      <small>Identifiant : ${esc(entry.id)}</small>`);
    const body = el.querySelector('.body');
    const alpha = body.querySelector('#srcAlpha');
    if (alpha) {
      alpha.oninput = () => {
        const value = Number(alpha.value);
        const current = state.placed.get(id);
        if (!current) return;
        current.alpha = value;
        window.ATLAS_LIVE?.setExternal('source:'+id, coords, { color: COLOR, label: entry.name || id, alpha: value });
      };
    }
    const toggle = body.querySelector('#srcToggle');
    if (toggle) {
      toggle.onclick = () => {
        toggleSource(id, !state.placed.has(id));
        openCard(id);
      };
    }
  }

  function refreshCounter() {
    const stats_ = stats();
    const line = $('liveSrcStats');
    if (line) {
      line.textContent = state.error
        ? `Échec de lecture : ${state.error}`
        : `${nf.format(stats_.total)} sources · ${nf.format(stats_.withCoords)} avec position · ${nf.format(stats_.without)} sans coordonnée · ${state.shardsRead} / ${state.shardsTotal} morceaux · ${nf.format(window.ATLAS_LIVE?.externalCount?.() || 0)} points posés`;
    }
    const count = $('liveSrcCount');
    if (count && !state.query) count.textContent = `${nf.format(stats_.total)} sources`;
  }

  /** Le bloc de la liste unique : aucun panneau, aucun tiroir de plus. */
  function mountList() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || $('liveSrcList')) return;
    const style = document.createElement('style');
    style.textContent = '.live-src-group{margin:10px 0 2px;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:#8fb0b2}.live-src-row .live-src-name{flex:1;min-width:0;border:0;background:none;padding:0;text-align:left;color:inherit;font:inherit;white-space:normal;overflow-wrap:anywhere;line-height:1.4}.live-src-row .live-src-name:hover{color:#ddff93;background:none}.live-src-row small{white-space:nowrap}';
    document.head.append(style);
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Sources live</h3><p class="muted" id="liveSrcStats" style="margin:4px 0">Chargement des morceaux…</p><p class="muted" id="liveSrcCount" style="margin:4px 0"></p><div id="liveSrcList"></div><button id="liveSrcMore" hidden>Afficher plus</button>';
    tray.append(block);
    const more = $('liveSrcMore');
    if (more) more.onclick = () => { state.shown += PAGE; renderRows(); };
    window.ATLAS_LAYERS_SEARCH?.onChange?.((query) => {
      state.query = query;
      state.shown = PAGE;
      renderRows();
    });
    refreshCounter();
    renderRows();
  }

  function open() {
    mountList();
    window.ATLAS_LAYERS_SEARCH?.focus?.();
    loadAll().then(() => {
      refreshCounter();
      renderRows();
    }).catch(() => {});
  }

  window.ATLAS_LIVE_SOURCES = {
    open,
    load: loadAll,
    count: () => state.entries.length,
    entries: () => state.entries.slice(),
    opacity: id=>state.placed.get(id)?.alpha ?? 1,
    setOpacity(id, alpha) {
      const placed=state.placed.get(id), entry=state.byId.get(id);
      if (!placed || !entry || !Number.isFinite(alpha)) return false;
      placed.alpha=Math.min(1,Math.max(0.1,alpha));
      window.ATLAS_LIVE?.setExternal('source:'+id, coordinatesOf(entry), {color:COLOR,label:entry.name||id,alpha:placed.alpha});
      return true;
    },
    placedIds: ()=>[...state.placed.keys()],
    isOn: id=>state.placed.has(id),
    located: entry=>coordinatesOf(entry).length>0,
    health: ()=>({read:state.shardsRead,total:state.shardsTotal,error:state.error}),
    stats,
    toggle: (id) => toggleSource(id, !state.placed.has(id)),
    card: openCard,
  };

  const boot = () => {
    mountList();
    // Les 70 morceaux (12 Mo) ne partent plus au démarrage : ils se lisent à
    // la première ouverture du tiroir Couches ou via ATLAS_LIVE_SOURCES.open().
    refreshCounter();
    const edge = document.querySelector('#edgeLayers');
    if (edge) {
      let armed = false;
      const go = () => {
        if (armed) return;
        armed = true;
        loadAll().then(refreshCounter).catch(refreshCounter);
      };
      edge.addEventListener('pointerenter', go, {once: true});
      edge.addEventListener('focusin', go, {once: true});
      edge.addEventListener('click', go, {once: true});
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
