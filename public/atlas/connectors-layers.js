/* ATLAS — flux poussés branchés comme couches.
 *
 * Lit `/atlas/connectors/index.json` et un fichier par couche logique
 * (`/atlas/connectors/<id>.json`). Chaque couche a été mesurée en réalité par
 * l'équipe 2 (docs/sources/equipe-2-mcp-webhooks.md) : points, tracés complets,
 * licence, attribution, relevé.
 *
 * Les couches sont des lignes de la liste unique `Couches` (#edgeLayers .tray),
 * avec le même interrupteur, la même recherche et un compteur d'objets. Un
 * flux lisible directement par le navigateur (CORS *) est relu en direct à
 * l'activation puis à la cadence de sa source ; un refus réseau retombe sur
 * l'instantané mesuré du fichier. Un flux sans CORS ne lit que l'instantané.
 *
 * Le dessin passe par window.ATLAS_LIVE.setExternal(id, points, { lines,
 * closed, color, label }) : les points sont posés sur le globe, chaque ligne
 * ou anneau est tracé en entier. Aucune couche existante n'est modifiée.
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR');
  const INDEX_URL = '/atlas/connectors/index.json';
  const FILE_DIR = '/atlas/connectors/';
  const LIVE_TIMEOUT_MS = 15000;
  const LIVE_MAX_BYTES = 8 * 1024 * 1024;

  const state = {
    index: null,
    layers: new Map(), // id -> descripteur d'index
    placed: new Map(), // id -> { points, lines, source, at, timer }
    loading: new Map(),
    error: null
  };

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const iso = (v) => {
    if (v == null) return null;
    const d = new Date(typeof v === 'number' ? v : v);
    return Number.isFinite(d.getTime()) ? d.toISOString() : String(v);
  };
  const round4 = (v) => Math.round(v * 10000) / 10000;

  function cleanRing(points) {
    const out = [];
    for (const p of points || []) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const lon = round4(p[0]);
      const lat = round4(p[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const last = out[out.length - 1];
      if (last && last[0] === lon && last[1] === lat) continue;
      out.push([lon, lat]);
    }
    if (out.length > 1) {
      const a = out[0], b = out[out.length - 1];
      if (a[0] === b[0] && a[1] === b[1]) out.pop();
    }
    return out;
  }

  function ringArea(ring) {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[(i + 1) % ring.length];
      sum += x1 * y2 - x2 * y1;
    }
    return sum / 2;
  }

  function ringCentroid(ring) {
    if (!ring || ring.length < 3) return null;
    const area = ringArea(ring);
    if (Math.abs(area) > 1e-12) {
      let cx = 0, cy = 0;
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[(i + 1) % ring.length];
        const t = x1 * y2 - x2 * y1;
        cx += (x1 + x2) * t;
        cy += (y1 + y2) * t;
      }
      return { lon: round4(cx / (6 * area)), lat: round4(cy / (6 * area)) };
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of ring) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return { lon: round4((minX + maxX) / 2), lat: round4((minY + maxY) / 2) };
  }

  function polygonsOf(geometry) {
    const type = geometry?.type;
    const c = geometry?.coordinates;
    if (type === 'Polygon') return Array.isArray(c?.[0]) ? [c[0]] : [];
    if (type === 'MultiPolygon') return (c || []).map((poly) => poly?.[0]).filter(Array.isArray);
    return [];
  }

  /** Toutes les paires [lon,lat], même dans un anneau dégénéré. */
  function allCoords(geometry) {
    const out = [];
    const walk = (node) => {
      if (!Array.isArray(node)) return;
      if (node.length >= 2 && Number.isFinite(Number(node[0])) && Number.isFinite(Number(node[1])) && !Array.isArray(node[0])) {
        out.push([Number(node[0]), Number(node[1])]);
        return;
      }
      for (const child of node) walk(child);
    };
    walk(geometry?.coordinates);
    return out;
  }

  function bboxCenter(points) {
    if (!points.length) return null;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of points) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    return { lon: round4((minX + maxX) / 2), lat: round4((minY + maxY) / 2) };
  }

  /** Convertit un anneau [lon,lat] en liste de points projetables. */
  function ringToPoints(ring) {
    return ring.map(([lon, lat]) => ({ lon, lat }));
  }

  /* ---------- lecteurs en direct (mêmes règles que le générateur) ---------- */
  const parsers = {
    usgs(raw) {
      if (!Array.isArray(raw?.features)) throw new Error('GeoJSON inattendu');
      const points = [];
      for (const f of raw.features) {
        const c = f.geometry?.coordinates;
        if (!Array.isArray(c) || !Number.isFinite(Number(c[0])) || !Number.isFinite(Number(c[1]))) continue;
        const p = f.properties || {};
        points.push({
          lat: round4(Number(c[1])), lon: round4(Number(c[0])),
          name: p.place || `M ${p.mag}`, mag: num(p.mag), depthKm: num(c[2]),
          time: iso(p.time), alert: p.alert || null, tsunami: num(p.tsunami), url: p.url || null
        });
      }
      return { points, lines: [], total: points.length };
    },
    ais(raw) {
      if (!Array.isArray(raw?.features)) throw new Error('GeoJSON inattendu');
      const points = [];
      for (const f of raw.features) {
        const c = f.geometry?.coordinates;
        if (!Array.isArray(c) || !Number.isFinite(Number(c[0])) || !Number.isFinite(Number(c[1]))) continue;
        const p = f.properties || {};
        points.push({
          lat: round4(Number(c[1])), lon: round4(Number(c[0])),
          name: `Navire ${p.mmsi ?? f.mmsi ?? ''}`.trim(),
          mmsi: num(p.mmsi ?? f.mmsi), sogKnots: num(p.sog), cogDeg: num(p.cog),
          navStat: num(p.navStat), heading: num(p.heading), time: iso(p.timestampExternal)
        });
      }
      return { points, lines: [], total: points.length };
    },
    wfigs(raw) {
      if (!Array.isArray(raw?.features)) throw new Error('GeoJSON inattendu');
      const points = [], lines = [];
      for (const f of raw.features) {
        const p = f.properties || {};
        const rings = polygonsOf(f.geometry).map(cleanRing).filter((r) => r.length >= 3);
        const biggest = rings.slice().sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
        const centroid = (biggest ? ringCentroid(biggest) : null) || bboxCenter(allCoords(f.geometry));
        if (centroid && Number.isFinite(centroid.lat) && Number.isFinite(centroid.lon)) {
          points.push({
            lat: centroid.lat, lon: centroid.lon,
            name: p.poly_IncidentName || `Incendie ${p.OBJECTID ?? ''}`.trim(),
            acres: num(p.attr_IncidentSize ?? p.poly_GISAcres),
            status: p.poly_FeatureStatus || null, category: p.poly_FeatureCategory || null,
            updated: iso(p.poly_DateCurrent ?? p.poly_PolygonDateTime)
          });
        }
        for (const ring of rings) lines.push(ringToPoints(ring));
      }
      return { points, lines, total: (raw?.features || []).length };
    },
    nws(raw) {
      if (!Array.isArray(raw?.features)) throw new Error('GeoJSON inattendu');
      const points = [], lines = [];
      let withoutGeometry = 0;
      for (const f of raw.features) {
        const p = f.properties || {};
        const rings = polygonsOf(f.geometry).map(cleanRing).filter((r) => r.length >= 3);
        if (!rings.length) { withoutGeometry += 1; continue; }
        const biggest = rings.slice().sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
        const centroid = ringCentroid(biggest);
        if (centroid) {
          points.push({
            lat: centroid.lat, lon: centroid.lon,
            name: `${p.event || 'Alerte'} · ${p.areaDesc || ''}`.trim(),
            severity: p.severity || null, urgency: p.urgency || null, certainty: p.certainty || null,
            areaDesc: p.areaDesc || null, sent: iso(p.sent), expires: iso(p.expires),
            headline: p.headline || null, url: p['@id'] || p.id || null
          });
        }
        for (const ring of rings) lines.push(ringToPoints(ring));
      }
      return { points, lines, total: (raw?.features || []).length, withoutGeometry };
    }
  };

  async function readJson(url, timeoutMs = LIVE_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { cache: 'no-cache', signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
      const text = await res.text();
      if (text.length > LIVE_MAX_BYTES) throw new Error(`réponse trop grande (${text.length} o)`);
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Fichier de couche + relecture en direct si le flux est CORS-ouvert. */
  async function collect(id) {
    const layer = state.layers.get(id);
    if (!layer) throw new Error(`couche inconnue : ${id}`);
    const file = await readJson(`${FILE_DIR}${id}.json`);
    let points = file.points || [];
    let lines = file.lines || [];
    let source = 'instantané';
    let extra = {};
    let liveError = null;
    if (file.live && file.live.endpoint && window.fetch) {
      try {
        const raw = await readJson(file.live.endpoint);
        const parser = parsers[file.live.parser];
        if (!parser) throw new Error(`lecteur inconnu : ${file.live.parser}`);
        const parsed = parser(raw);
        // Une réponse valide et vide est un vrai zéro : elle remplace
        // l'instantané, qui sinon ferait croire à des événements périmés.
        points = parsed.points;
        lines = parsed.lines;
        source = 'direct';
        extra = { total: parsed.total, withoutGeometry: parsed.withoutGeometry };
      } catch (error) {
        liveError = String(error?.message || error);
      }
    }
    return {
      file, points, lines,
      closed: Boolean(file.closed),
      color: file.color,
      label: file.label || id,
      source,
      liveError,
      at: new Date().toISOString(),
      total: extra.total ?? file.snapshot?.total ?? points.length,
      withoutGeometry: extra.withoutGeometry ?? file.snapshot?.withoutGeometry ?? null
    };
  }

  function place(id, result) {
    const count = window.ATLAS_LIVE?.setExternal?.(id, result.points, {
      color: result.color,
      label: result.label,
      lines: result.lines,
      closed: result.closed,
      alpha: 0.95
    }) ?? 0;
    const previous = state.placed.get(id);
    if (previous?.timer) clearInterval(previous.timer);
    let timer = null;
    const refreshSec = Number(result.file?.refreshSec);
    if (result.file?.live && Number.isFinite(refreshSec) && refreshSec > 0) {
      timer = setInterval(() => {
        if (!state.placed.has(id)) return;
        if (document.visibilityState === 'hidden') return;
        refresh(id).catch(() => {});
      }, Math.max(30, refreshSec) * 1000);
    }
    if (timer?.unref) timer.unref();
    state.placed.set(id, {
      points: result.points.length,
      lines: result.lines.length,
      total: result.total,
      source: result.source,
      liveError: result.liveError,
      at: result.at,
      count,
      timer
    });
    renderRows();
    if (typeof window.toast === 'function') {
      const parts = [`${nf.format(result.points.length)} point${result.points.length > 1 ? 's' : ''}`];
      if (result.lines.length) parts.push(`${nf.format(result.lines.length)} tracé${result.lines.length > 1 ? 's' : ''}`);
      window.toast(`${result.label} · ${parts.join(' · ')} · ${result.source}`);
    }
    window.render?.();
    return state.placed.get(id);
  }

  async function refresh(id) {
    if (!state.placed.has(id)) return null;
    const result = await collect(id);
    return place(id, result);
  }

  async function toggle(id, on) {
    const want = on === undefined ? !state.placed.has(id) : Boolean(on);
    if (!want) {
      const previous = state.placed.get(id);
      if (previous?.timer) clearInterval(previous.timer);
      state.placed.delete(id);
      window.ATLAS_LIVE?.setExternal?.(id, []);
      renderRows();
      window.render?.();
      return null;
    }
    if (state.loading.has(id)) return state.loading.get(id);
    const job = (async () => {
      try {
        const result = await collect(id);
        return place(id, result);
      } catch (error) {
        state.error = String(error?.message || error);
        if (typeof window.toast === 'function') window.toast(`Échec ${id} : ${error.message}`);
        renderRows();
        return null;
      } finally {
        state.loading.delete(id);
      }
    })();
    state.loading.set(id, job);
    renderRows();
    return job;
  }

  /* ---------- liste unique des couches ---------- */
  function row(layer) {
    const placed = state.placed.get(layer.id);
    const loading = state.loading.has(layer.id);
    let detail;
    if (loading) detail = 'lecture…';
    else if (placed) {
      const parts = [`${nf.format(placed.points)} pts`];
      if (placed.lines) parts.push(`${nf.format(placed.lines)} tracés`);
      detail = parts.join(' · ');
    } else {
      const parts = [`${nf.format(layer.points || 0)} pts`];
      if (layer.lines) parts.push(`${nf.format(layer.lines)} tracés`);
      detail = parts.join(' · ');
    }
    const title = `${layer.label} · ${layer.source} · ${layer.license} · ${layer.live ? 'direct si CORS, sinon instantané' : 'instantané'} · relevé ${layer.measured?.testedAt || layer.snapshotAt || ''}`;
    return `<label class="layer" title="${esc(title)}"><input type="checkbox" data-connector="${esc(layer.id)}" ${placed ? 'checked' : ''} aria-label="Afficher ${esc(layer.label)}"><i class="swatch" style="background:${esc(layer.color || '#8ff0d0')}"></i>${esc(layer.label)}<small>${detail}</small></label>`;
  }

  function renderRows() {
    const rows = $('connectorList');
    if (!rows || !state.index) return;
    rows.innerHTML = (state.index.layers || []).map(row).join('');
    rows.querySelectorAll('[data-connector]').forEach((input) => {
      input.onchange = () => toggle(input.dataset.connector, input.checked);
    });
    const stats = $('connectorStats');
    if (stats) {
      const placed = state.placed.size;
      const total = (state.index.layers || []).length;
      const live = (state.index.layers || []).filter((l) => l.live).length;
      stats.textContent = `${nf.format(total)} flux poussés branchés · ${nf.format(live)} lisibles en direct (CORS) · ${nf.format(placed)} actif${placed > 1 ? 's' : ''}` +
        (state.error ? ` · erreur : ${state.error}` : '');
    }
  }

  function mountList() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || $('connectorList')) return;
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Flux poussés</h3><p class="muted" id="connectorStats" style="margin:4px 0">Chargement des flux…</p><div id="connectorList"></div>';
    tray.append(block);
    renderRows();
  }

  let indexJob = null;
  function loadIndex() {
    if (state.index) return Promise.resolve(state.index);
    indexJob ||= readJson(INDEX_URL).then((data) => {
      state.index = data;
      state.layers = new Map((data.layers || []).map((l) => [l.id, l]));
      renderRows();
      return data;
    }).catch((error) => {
      state.error = String(error?.message || error);
      indexJob = null;
      renderRows();
      throw error;
    });
    return indexJob;
  }

  function open() {
    mountList();
    loadIndex().then(() => {
      renderRows();
      window.ATLAS_LAYERS_SEARCH?.apply?.();
    }).catch(() => {});
    window.ATLAS_LAYERS_SEARCH?.focus?.();
  }

  window.ATLAS_CONNECTORS = {
    open,
    load: loadIndex,
    list: () => (state.index?.layers || []).slice(),
    count: () => state.index?.layers?.length || 0,
    toggle,
    refresh,
    isOn: (id) => state.placed.has(id),
    placed: () => [...state.placed.entries()].map(([id, p]) => ({ id, ...p, timer: undefined })),
    state: (id) => state.placed.get(id) || null,
    health: () => ({ loaded: Boolean(state.index), error: state.error, active: state.placed.size })
  };

  const boot = () => {
    mountList();
    loadIndex().then(() => {
      renderRows();
      window.ATLAS_LAYERS_SEARCH?.apply?.();
    }).catch(() => {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
