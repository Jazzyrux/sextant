/* ATLAS — un seul registre pour tout ce qui se pose sur la carte.
 *
 * Pour l'utilisateur, une famille de couches, un relevé réel, un direct et une
 * source sont la même chose : un objet affichable. Ce module les réunit sous un
 * schéma unique — identifiant, nom, type, géométrie, fraîcheur, source, état
 * sur la carte — dérivé des données déjà chargées (ATLAS_DATA, index des
 * relevés, directs, catalogue des sources). Il ne dessine rien lui-même : il
 * appelle les contrôleurs existants (case à cocher, ATLAS_LIVE, ATLAS_LIVE_WORLD,
 * ATLAS_LIVE_SOURCES), ce qui garde un seul chemin d'affichage et de requête.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  const state = {
    entries: new Map(),
    listeners: new Set(),
    catalogLoaded: false,
    loading: null,
  };

  const TYPE_LABELS = { layer: 'Couche', direct: 'Direct', source: 'Source' };
  const nf = new Intl.NumberFormat('fr-FR');

  const norm = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function stamp(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number') {
      const date = new Date(value < 1e12 ? value * 1000 : value);
      return Number.isFinite(date.getTime()) ? date : null;
    }
    const date = new Date(String(value));
    return Number.isFinite(date.getTime()) ? date : null;
  }

  function freshnessLabel(value, fallback = 'non datée') {
    const date = stamp(value);
    if (!date) return typeof value === 'string' && value.trim() ? value.trim() : fallback;
    return date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  }

  function register(entry) {
    if (!entry || !entry.id) return;
    state.entries.set(entry.id, entry);
  }

  function readDemo() {
    const data = window.ATLAS_DATA;
    if (!data || !Array.isArray(data.categories)) return;
    const counts = new Map();
    for (const point of data.points || []) counts.set(point.kind, (counts.get(point.kind) || 0) + 1);
    for (const category of data.categories) {
      const [key, label, color] = category;
      const count = counts.get(key) || 0;
      register({
        id: 'demo:' + key,
        kind: 'demo',
        layerKey: key,
        name: label || key,
        type: 'layer',
        geometry: count ? 'points' : 'aucune',
        freshness: 'illustratif · 2026',
        source: 'ATLAS_DATA — démonstrateur',
        description: `${label || key} · ${nf.format(count)} points de démonstration`,
        count,
        searchable: `${key} ${label || ''} ${color || ''}`,
        isOn: () => Boolean(document.querySelector(`#layers input[data-kind="${key}"]`)?.checked),
        toggle: () => {
          const input = document.querySelector(`#layers input[data-kind="${key}"]`);
          if (!input) return false;
          input.checked = !input.checked;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return input.checked;
        },
      });
    }
  }

  function readCatalog(data) {
    for (const layer of data?.layers || []) {
      if (!layer?.id) continue;
      const count = Number(layer.count) || 0;
      const points = Number(layer.points) || 0;
      const records = Number(layer.records) || 0;
      const geometry = points > 0 ? 'points' : records > 0 ? 'lignes' : 'aucune';
      const remote = Boolean(layer.url);
      register({
        id: 'layer:' + layer.id,
        kind: 'layer',
        layerId: layer.id,
        name: layer.label || layer.id,
        type: 'layer',
        geometry,
        freshness: freshnessLabel(layer.measuredAt || layer.readAt),
        source: layer.source || 'Relevé Sextant — public/data/layers',
        description: layer.description || `${layer.label || layer.id} · ${nf.format(count)} ${layer.unit || 'objets'}`,
        producer: layer.producer || '',
        position: layer.position || '',
        contour: layer.contour || '',
        loadState: () => window.ATLAS_PROGRESSIVE_GEOMETRY?.status?.(layer.id) || '',
        count,
        searchable: `${layer.id} ${layer.label || ''} ${layer.unit || ''} ${layer.producer || ''} ${layer.source || ''}`,
        isOn: remote
          ? () => Boolean(window.__atlasRemoteLayers?.has(layer.id))
          : () => Boolean(window.ATLAS_LIVE?.enabledIds?.().includes(layer.id)),
        toggle: remote
          ? async () => {
              window.__atlasRemoteLayers ||= new Set();
              const shown = window.__atlasRemoteLayers;
              if (shown.has(layer.id)) {
                shown.delete(layer.id);
                window.ATLAS_PROGRESSIVE_GEOMETRY?.hide?.(layer.id);
                window.ATLAS_LIVE?.setExternal?.(layer.id, [], {});
                window.render?.();
                return false;
              }
              const response = await fetch(layer.url, { cache: 'no-cache' });
              if (!response.ok) throw new Error('HTTP ' + response.status);
              const payload = await response.json();
              const points = Array.isArray(payload.points) ? payload.points : [];
              const features = Array.isArray(payload.features) ? payload.features : [];
              // Features légères avec lien de géométrie : chargement progressif à la demande.
              if (window.ATLAS_PROGRESSIVE_GEOMETRY?.open && features.some((feature) => feature?.geometryUrl && !feature.geometry)) {
                if (!window.ATLAS_PROGRESSIVE_GEOMETRY.open(layer, payload)) return false;
                shown.add(layer.id);
                window.render?.();
                return true;
              }
              const lines = [];
              for (const feature of features) {
                const geometry = feature?.geometry || feature;
                const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
                for (const rings of polygons) for (const ring of Array.isArray(rings) ? rings : []) {
                  if (Array.isArray(ring) && ring.length >= 3) lines.push(ring.map(([lon, lat]) => ({ lon, lat })));
                }
              }
              if (!points.length && !lines.length) return false;
              const count = window.ATLAS_LIVE?.setExternal?.(layer.id, points, {
                label: layer.label || layer.id,
                color: '#7ee0c8',
                source: layer.source,
                attribution: layer.source,
                licence: payload.license,
                lines,
                closed: lines.length > 0,
              });
              if (!count) return false;
              shown.add(layer.id);
              window.render?.();
              return true;
            }
          : () => window.ATLAS_LIVE?.toggle?.(layer.id, true),
      });
    }
  }

  function readDirects() {
    const layers = window.ATLAS_LIVE_WORLD?.layers || [];
    for (const layer of layers) {
      if (!layer?.id) continue;
      const id = layer.id;
      register({
        id: 'direct:' + id,
        kind: 'direct',
        layerId: id,
        name: layer.label || id,
        type: 'direct',
        geometry: 'points',
        freshness: () => {
          const entry = window.ATLAS_LIVE_WORLD?.getState?.().layers?.[id];
          if (!entry || entry.status === 'idle') return 'inactif';
          if (entry.status === 'loading') return 'chargement…';
          if (entry.status === 'error') return `échec · ${entry.error || 'source'}`;
          return freshnessLabel(entry.time || entry.readAt, 'lue');
        },
        source: layer.source || 'source ouverte',
        description: `${layer.label || id} · ${layer.coverage || ''} · ${layer.license || ''}`,
        count: () => Number(window.ATLAS_LIVE_WORLD?.getState?.().layers?.[id]?.count) || 0,
        searchable: `${id} ${layer.label || ''} ${layer.source || ''} ${layer.coverage || ''} ${layer.license || ''}`,
        isOn: () => Boolean(window.ATLAS_LIVE_WORLD?.getState?.().enabled?.includes(id)),
        toggle: () => window.ATLAS_LIVE_WORLD?.toggle?.(id),
      });
    }
  }

  function coordsOf(entry) {
    let count = 0;
    if (String(entry?.lat ?? '').trim() && String(entry?.lon ?? '').trim()) count += 1;
    if (Array.isArray(entry?.points)) count += entry.points.length;
    return count;
  }

  function readSources() {
    const api = window.ATLAS_LIVE_SOURCES;
    if (!api || typeof api.entries !== 'function') return;
    for (const entry of api.entries()) {
      if (!entry?.id) continue;
      const count = coordsOf(entry);
      const id = entry.id;
      register({
        id: 'source:' + id,
        kind: 'source',
        sourceId: id,
        name: entry.name || id,
        type: 'source',
        geometry: count ? 'points' : 'aucune',
        freshness: freshnessLabel(entry.probe?.checked_at, 'sonde non datée'),
        source: `${entry.family || 'Source'}${entry.protocol ? ' · ' + entry.protocol : ''}`,
        description: `${entry.name || id} · ${entry.family || ''} ${entry.region || ''} ${entry.tracks || ''} ${entry.url || ''}`,
        count,
        url: entry.url || '',
        searchable: `${id} ${entry.name || ''} ${entry.family || ''} ${entry.region || ''} ${entry.protocol || ''} ${entry.url || ''} ${entry.tracks || ''} ${entry.license || ''}`,
        isOn: () => Boolean(api.isOn?.(id)),
        toggle: () => api.toggle?.(id),
      });
    }
  }

  function refresh() {
    readDemo();
    readDirects();
    readSources();
    return [...state.entries.values()].length;
  }

  async function loadCatalog() {
    if (state.catalogLoaded) return;
    if (state.loading) return state.loading;
    state.loading = (async () => {
      try {
        const [response, deliveries] = await Promise.all([
          fetch('/data/layers/index.json', { cache: 'no-cache' }),
          fetch('/api/pipeline/deliveries/catalog', { cache: 'no-cache' }).catch(() => null),
        ]);
        let loaded = false;
        if (response.ok) {
          readCatalog(await response.json());
          loaded = true;
        }
        if (deliveries?.ok) {
          const data = await deliveries.json().catch(() => null);
          if (data?.layers?.length) {
            readCatalog(data);
            loaded = true;
          }
        }
        if (loaded) state.catalogLoaded = true;
      } catch (error) {
        console.warn('ATLAS registre — catalogue des relevés', error);
      }
    })();
    try {
      await state.loading;
    } finally {
      state.loading = null;
    }
  }

  function geometryLabel(geometry) {
    return ({ points: 'Points', lignes: 'Lignes', zones: 'Zones', lignes_ou_zones: 'Lignes', aucune: 'Sans coordonnée' })[geometry] || 'Sans coordonnée';
  }

  function snapshot(entry) {
    if (!entry) return null;
    const value = typeof entry.freshness === 'function' ? entry.freshness() : entry.freshness;
    const count = typeof entry.count === 'function' ? entry.count() : entry.count;
    return {
      id: entry.id,
      name: entry.name,
      type: entry.type,
      typeLabel: TYPE_LABELS[entry.type] || 'Entrée',
      geometry: entry.geometry,
      geometryLabel: geometryLabel(entry.geometry),
      freshness: value,
      source: entry.source,
      onMap: Boolean(entry.isOn?.()),
      description: entry.description,
      producer: entry.producer || '',
      position: entry.position || '',
      contour: entry.contour || '',
      loadState: typeof entry.loadState === 'function' ? entry.loadState() : entry.loadState || '',
      count,
      layerId: entry.layerId || null,
      layerKey: entry.layerKey || null,
      url: entry.url || '',
    };
  }

  function all() {
    refresh();
    return [...state.entries.values()].map(snapshot);
  }

  function onMap() {
    refresh();
    return [...state.entries.values()].map(snapshot).filter((entry) => entry.onMap);
  }

  function get(id) {
    refresh();
    return snapshot(state.entries.get(id));
  }

  function search(query) {
    refresh();
    const needle = norm(query).trim();
    const entries = [...state.entries.values()].map((entry) => ({ entry, view: snapshot(entry) }));
    if (!needle) return entries.map(({ view }) => view);
    const tokens = needle.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const { entry, view } of entries) {
      const name = norm(view.name);
      const haystack = norm(`${view.name} ${view.typeLabel} ${view.geometryLabel} ${view.freshness} ${view.source} ${view.description} ${entry.searchable || ''}`);
      if (!tokens.every((token) => haystack.includes(token))) continue;
      const score = name === needle ? 0 : name.startsWith(needle) ? 1 : name.includes(needle) ? 2 : 3;
      scored.push({ score, view });
    }
    scored.sort((a, b) => a.score - b.score || a.view.name.localeCompare(b.view.name, 'fr'));
    return scored.map(({ view }) => view);
  }

  function notify() {
    for (const listener of state.listeners) {
      try {
        listener();
      } catch (error) {
        console.warn('ATLAS registre', error);
      }
    }
  }

  async function toggle(id) {
    refresh();
    const entry = state.entries.get(id);
    if (!entry) return null;
    await entry.toggle?.();
    refresh();
    notify();
    window.ATLAS_REDRAW?.();
    return snapshot(entry);
  }

  function row(label, value) {
    return `<div class="kv"><span>${label}</span><b>${String(value ?? '—').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</b></div>`;
  }

  /** Une seule fiche : les mêmes champs pour une couche, un direct ou une source. */
  function card(id) {
    const entry = get(id);
    if (!entry || typeof window.panel !== 'function') return null;
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const el = window.panel('map-entry-' + entry.id, entry.name, `
      <span class="chip demo">${esc(entry.typeLabel)}</span>
      <h2>${esc(entry.name)}</h2>
      <p class="muted">${esc(entry.description || '')}</p>
      ${row('Type', entry.typeLabel)}
      ${row('Géométrie', entry.geometryLabel)}
      ${row('Fraîcheur', entry.freshness)}
      ${row('Source', entry.source)}
      ${entry.position ? row('Position', entry.position) : ''}
      ${entry.contour ? row('Contour', entry.contour) : ''}
      ${entry.loadState ? row('Chargement', entry.loadState) : ''}
      ${entry.producer ? row('Agent producteur', entry.producer) : ''}
      ${row('État sur la carte', entry.onMap ? 'Affichée' : 'Masquée')}
      ${row('Identifiant', entry.id)}
      ${entry.url ? `<p class="muted" style="word-break:break-all">${esc(entry.url)}</p>` : ''}
      <div class="row"><button type="button" data-map-entry-toggle>${entry.onMap ? 'Masquer de la carte' : 'Afficher sur la carte'}</button></div>`);
    const body = el?.querySelector?.('.body') || el;
    const button = body?.querySelector?.('[data-map-entry-toggle]');
    if (button) {
      button.onclick = async () => {
        await toggle(entry.id);
        card(entry.id);
      };
    }
    return el;
  }

  window.ATLAS_MAP_REGISTRY = {
    all,
    onMap,
    get,
    search,
    toggle,
    card,
    refresh,
    load: loadCatalog,
    types: TYPE_LABELS,
    subscribe(listener) {
      if (typeof listener === 'function') state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    schema: ['id', 'name', 'type', 'geometry', 'freshness', 'source', 'onMap'],
  };

  const boot = () => {
    refresh();
    loadCatalog().then(notify).catch(() => {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
