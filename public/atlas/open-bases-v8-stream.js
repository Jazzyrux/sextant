/* ATLAS — rendu progressif des couches WFS géantes.
 *
 * Les couches PLU (zonage, prescriptions), ZAER et servitudes surfaciques
 * portent de 65 000 à 4,2 millions d'entités : les charger en mémoire avant
 * de dessiner fait tomber l'onglet. Ce module laisse `live-layers.js` gérer
 * la case, le catalogue et l'état de la couche, mais remplace sa lecture et
 * son dessin pour ces cinq identifiants : chaque page WFS est dessinée puis
 * oubliée, avec contre-pression pour que le lecteur attende le canevas. La
 * lecture va jusqu'au total annoncé, sans plafond ni troncature.
 */
(function () {
  'use strict';

  const api = window.ATLAS_LIVE;
  const openBases = window.ATLAS_OPEN_BASES;
  if (!api || !openBases) return;

  const STREAM_IDS = new Set([
    'ouv-fr-plu-zonage',
    'ouv-fr-plu-prescriptions-surfaciques',
    'ouv-fr-plu-prescriptions-lineaires',
    'ouv-fr-plu-prescriptions-ponctuelles',
    'ouv-fr-zaer',
    'ouv-fr-sup-assiettes-surfaciques',
    'ouv-fr-sup-generateurs-surfaciques',
  ]);
  const SOURCE_URLS = {
    'ouv-fr-plu-zonage': 'https://www.geoportail-urbanisme.gouv.fr/',
    'ouv-fr-plu-prescriptions-surfaciques': 'https://www.geoportail-urbanisme.gouv.fr/',
    'ouv-fr-plu-prescriptions-lineaires': 'https://www.geoportail-urbanisme.gouv.fr/',
    'ouv-fr-plu-prescriptions-ponctuelles': 'https://www.geoportail-urbanisme.gouv.fr/',
    'ouv-fr-zaer': 'https://www.data.gouv.fr/fr/datasets/?q=zones%20d%27acc%C3%A9l%C3%A9ration%20des%20%C3%A9nergies%20renouvelables',
    'ouv-fr-sup-assiettes-surfaciques': 'https://www.geoportail-urbanisme.gouv.fr/',
    'ouv-fr-sup-generateurs-surfaciques': 'https://www.geoportail-urbanisme.gouv.fr/',
  };
  const sessions = new Map();
  const previousRead = openBases.read.bind(openBases);
  const previousDraw = api.draw.bind(api);
  const previousProgress = api.progress.bind(api);
  const previousInspect = api.inspect.bind(api);
  const previousLabel = api.label.bind(api);
  const previousWantsFrame = api.wantsFrame.bind(api);
  const previousEntry = api.entry.bind(api);
  const previousCatalog = api.catalog.bind(api);

  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RAD = Math.PI / 180;

  function camera() {
    if (typeof window.ATLAS_LIVE_CAMERA === 'function') return window.ATLAS_LIVE_CAMERA();
    return { lat: 28, lon: 7, zoom: 1, lens: 'Globe', CX: innerWidth / 2, CY: innerHeight * 0.49, W: innerWidth, H: innerHeight };
  }
  const radius = (cam) => Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
  function projection(cam) {
    const R = radius(cam);
    const lat = cam.lat, lon = cam.lon, CX = cam.CX, CY = cam.CY, flat = cam.lens === 'Carte';
    return function project(la, lo) {
      if (flat) {
        const d = ((lo - lon) * RAD + Math.PI * 3) % (2 * Math.PI) - Math.PI;
        return [CX + (d / Math.PI) * R * 1.85, CY - ((la - lat) * RAD / Math.PI) * R * 1.92, 1];
      }
      const LA = la * RAD, LO = (lo - lon) * RAD, L = lat * RAD;
      const z = Math.sin(LA) * Math.sin(L) + Math.cos(LA) * Math.cos(LO) * Math.cos(L);
      return [
        CX + R * Math.cos(LA) * Math.sin(LO),
        CY - R * (Math.sin(LA) * Math.cos(L) - Math.cos(LA) * Math.cos(LO) * Math.sin(L)),
        z,
      ];
    };
  }
  function cacheKey(cam) {
    return [cam.lat, cam.lon, cam.zoom, cam.lens, cam.W, cam.H, cam.CX, cam.CY].join('|');
  }
  function paths(record) {
    const coords = record?.parts || record?.coordinates || record?.geometry?.coordinates || [];
    if (record?.geometry?.type === 'MultiPolygon') return coords.flat();
    if (typeof coords[0]?.[0] === 'number' || coords[0]?.lat != null) return [coords];
    return coords;
  }
  function vertex(q, project) {
    const lat = q?.[1] ?? q?.lat, lon = q?.[0] ?? q?.lon;
    if (lat == null || lon == null || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
    const v = project(+lat, +lon);
    return v[2] > 0.02 ? v : null;
  }
  function crossesSeam(cam, a, b) {
    return cam.lens === 'Carte' && Math.abs(a[0] - b[0]) > 1.85 * radius(cam);
  }

  function describe(id) {
    const desc = previousCatalog().find((d) => d.id === id) || { id, label: id, unit: 'objets' };
    return {
      ...desc,
      sourceUrl: desc.sourceUrl || SOURCE_URLS[id] || null,
    };
  }

  function makeSession(id, info) {
    const desc = describe(id);
    const session = {
      id,
      kind: info.kind || 'polygons',
      total: info.total || desc.count || 0,
      color: openBases.color?.(id) || null,
      desc,
      queue: [],
      head: 0,
      waiters: [],
      drawn: 0,
      streamDone: false,
      queuedDone: false,
      error: null,
      abort: null,
      end: null,
      key: null,
      canvas: null,
      ctx: null,
      cam: null,
      project: null,
      timer: null,
      restart: null,
      frameTimer: null,
      derived: null,
    };
    return session;
  }

  function resolveWaiters(session) {
    if (session.waiters.length) session.waiters.splice(0).forEach((resolve) => resolve());
  }

  function compact(session) {
    if (session.head > 512) {
      session.queue.splice(0, session.head);
      session.head = 0;
    }
  }

  function scheduleFrame(session) {
    if (session.frameTimer) return;
    session.frameTimer = setTimeout(() => {
      session.frameTimer = null;
      window.render?.();
    }, 16);
  }

  function abortSession(session) {
    if (session.abort) {
      session.abort.abort();
      session.abort = null;
    }
    if (session.restart) {
      clearTimeout(session.restart);
      session.restart = null;
    }
    if (session.frameTimer) {
      clearTimeout(session.frameTimer);
      session.frameTimer = null;
    }
    resolveWaiters(session);
  }

  function stopSession(session) {
    abortSession(session);
    if (session.canvas) {
      session.canvas.width = session.canvas.height = 0;
      session.canvas = null;
      session.ctx = null;
    }
    sessions.delete(session.id);
  }

  function startReader(session) {
    const abort = new AbortController();
    session.abort = abort;
    session.streamDone = false;
    session.queuedDone = false;
    session.error = null;
    session.derived = null;
    Promise.resolve(
      openBases.stream(session.id, {
        signal: abort.signal,
        onBatch(records) {
          if (abort.signal.aborted || !records?.length) return Promise.resolve();
          for (const record of records) session.queue.push(record);
          window.render?.();
          scheduleFrame(session);
          return new Promise((resolve) => {
            session.waiters.push(resolve);
            window.render?.();
          });
        },
      })
    )
      .then((result) => {
        if (abort.signal.aborted) return;
        session.streamDone = true;
        session.derived = result?.derived || null;
        if (Number.isFinite(result?.derived?.total)) session.placed = result.derived.placed;
        if (result?.derived?.blocked) {
          window.toast?.(`${session.desc.label || session.id} : ${result.derived.blocked.entitesNonLues ?? '?'} entité(s) non lue(s) — ${result.derived.blocked.raison}`);
        }
        window.render?.();
        scheduleFrame(session);
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        session.streamDone = true;
        session.error = String(error?.message || error);
        resolveWaiters(session);
        window.toast?.(`Échec ${session.id} : ${session.error}`);
        window.render?.();
      })
      .finally(() => {
        if (session.abort === abort) session.abort = null;
      });
  }

  function startSession(id, info) {
    const old = sessions.get(id);
    if (old) stopSession(old);
    const session = makeSession(id, info);
    sessions.set(id, session);
    startReader(session);
    return session;
  }

  function resetCanvas(session, cam) {
    if (!session.canvas) {
      session.canvas = document.createElement('canvas');
      session.ctx = session.canvas.getContext('2d');
    }
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    session.canvas.width = Math.ceil(cam.W * dpr);
    session.canvas.height = Math.ceil(cam.H * dpr);
    session.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    session.ctx.lineWidth = session.id === 'ouv-fr-plu-prescriptions-lineaires' ? 1.05 : 0.9;
    session.ctx.lineJoin = 'round';
    session.ctx.strokeStyle = session.color || (session.kind === 'polygons' ? 'rgba(240,160,140,.35)' : 'rgba(126,224,200,.68)');
  }

  function restartForCamera(session, cam, project, key) {
    abortSession(session);
    session.key = null;
    session.cam = cam;
    session.project = project;
    session.queue = [];
    session.head = 0;
    session.drawn = 0;
    session.streamDone = false;
    session.queuedDone = false;
    session.restart = setTimeout(() => {
      session.restart = null;
      if (!api.isOn(session.id)) return;
      session.key = key;
      session.cam = cam;
      session.project = project;
      resetCanvas(session, cam);
      session.ctx.clearRect(0, 0, cam.W, cam.H);
      startReader(session);
    }, 280);
  }

  function drawSession(session, ctx, cam, key, project) {
    if (!session.canvas) {
      session.key = key;
      session.cam = cam;
      session.project = project;
      resetCanvas(session, cam);
    }
    const start = performance.now();
    const target = session.ctx;
    let drew = 0;
    target.beginPath();
    while (session.head < session.queue.length) {
      const record = session.queue[session.head];
      session.queue[session.head] = null;
      session.head += 1;
      if (record && Number.isFinite(Number(record.lat)) && Number.isFinite(Number(record.lon))) {
        const v = vertex([record.lon, record.lat], project);
        if (v) {
          target.moveTo(v[0] + 1.3, v[1]);
          target.arc(v[0], v[1], 1.3, 0, Math.PI * 2);
        }
      } else {
        let last = null;
        for (const part of paths(record)) {
          if (!Array.isArray(part)) continue;
          last = null;
          for (const point of part) {
            const v = vertex(point, project);
            if (!v) {
              last = null;
              continue;
            }
            const [x, y] = v;
            if (!last || crossesSeam(cam, last, v)) target.moveTo(x, y);
            else target.lineTo(x, y);
            last = v;
          }
        }
      }
      session.drawn += 1;
      drew += 1;
      if (performance.now() - start > 8) break;
    }
    if (drew) {
      if (session.kind === 'points') {
        target.fillStyle = session.color || 'rgba(255,220,100,.95)';
        target.fill();
      } else {
        target.stroke();
        if (session.kind === 'polygons') {
          target.fillStyle = session.color || 'rgba(240,160,140,.35)';
          target.globalAlpha = 0.55;
          target.fill();
          target.globalAlpha = 1;
        }
      }
    }
    compact(session);
    const drained = session.head >= session.queue.length;
    if (drained) {
      resolveWaiters(session);
      session.queuedDone = true;
    } else {
      session.queuedDone = false;
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(session.canvas, 0, 0, session.canvas.width, session.canvas.height, 0, 0, cam.W, cam.H);
    if (!drained || !session.streamDone) scheduleFrame(session);
  }

  function updateMetrics() {
    const metrics = document.getElementById('metrics');
    if (!metrics) return;
    const ids = [...api.enabledIds()].filter((id) => sessions.has(id) && api.isOn(id));
    if (!ids.length) return;
    const session = sessions.get(ids[0]);
    const first = session.desc;
    const loaded = [...api.enabledIds()].reduce((sum, id) => {
      if (sessions.has(id)) return sum + sessions.get(id).drawn;
      return sum + (previousEntry(id)?.records?.length || 0);
    }, 0);
    const total = [...api.enabledIds()].length;
    const blocked = session.derived?.blocked;
    const blocage = blocked
      ? `<div class="metric"><small>Blocage chiffré</small><div class="n">${nf.format(blocked.entitesNonLues ?? 0)} entité(s) non lue(s)${blocked.communesNonLues != null ? ` · ${nf.format(blocked.communesNonLues)} commune(s)` : ''}</div></div>`
      : '';
    const html = `<div class="metric carto-value-metric"><small>Échelle · ${esc(first.label || session.id)} ${esc(first.unit || '')}</small><div class="n">${nf.format(session.drawn)} / ${nf.format(session.total)}</div></div>` +
      `<div class="metric"><small>Éléments réels dessinés</small><div class="n">${nf.format(loaded)}</div></div>` +
      `<div class="metric"><small>Couches réelles</small><div class="n lime">${total} <span class="carto-metric-unit">/ ${previousCatalog().length}</span></div></div>` + blocage;
    if (metrics.innerHTML !== html) metrics.innerHTML = html;
  }

  openBases.read = async (id) => {
    if (!STREAM_IDS.has(id)) return previousRead(id);
    const info = openBases.streamInfo?.(id);
    if (!info) return previousRead(id);
    let session = sessions.get(id);
    if (!session || session.abort?.signal?.aborted || session.streamDone) session = startSession(id, info);
    else if (!session.abort && !session.restart) startReader(session);
    const desc = describe(id);
    return {
      kind: session.kind,
      records: [],
      count: session.total,
      derived: {
        method: desc.method || 'lecture WFS intégrale par pages, rendu progressif sans plafond ; tous les anneaux et sommets conservés',
        placed: 0,
        total: session.total,
        note: `${nf.format(session.total)} entité(s) annoncée(s) · lecture par pages à l’activation`,
      },
      provider: desc.source || desc.provider || null,
      license: desc.license || null,
      sourceUrl: desc.sourceUrl || null,
      desc,
    };
  };

  api.draw = (ctx) => {
    try {
      previousDraw(ctx);
    } catch (error) {
      console.warn('ATLAS_LIVE', error);
    }
    const cam = camera();
    const key = cacheKey(cam);
    const project = projection(cam);
    for (const session of [...sessions.values()]) {
      if (!api.isOn(session.id)) {
        stopSession(session);
        continue;
      }
      if (session.restart) continue;
      if (!session.key) {
        session.key = key;
        session.cam = cam;
        session.project = project;
        resetCanvas(session, cam);
      } else if (session.key !== key) {
        restartForCamera(session, cam, project, key);
        continue;
      }
      drawSession(session, ctx, cam, key, project);
    }
    updateMetrics();
  };

  api.progress = (id) => {
    const session = sessions.get(id);
    if (!session) return previousProgress(id);
    const done = session.streamDone && session.head >= session.queue.length;
    return { drawn: session.drawn, total: session.total, done };
  };

  api.inspect = (id) => {
    const base = previousInspect(id);
    if (!STREAM_IDS.has(id)) return base;
    const session = sessions.get(id);
    if (!session) return { ...base, streaming: false, streamDone: true };
    return {
      ...base,
      status: session.error ? 'échec' : 'chargée',
      error: session.error,
      size: session.drawn,
      type: session.kind,
      derived: true,
      streaming: true,
      streamDone: session.streamDone && session.head >= session.queue.length,
      note: session.derived?.note || null,
      blocked: session.derived?.blocked || null,
    };
  };

  api.entry = (id) => {
    const entry = previousEntry(id);
    const session = sessions.get(id);
    if (!entry || !session) return entry;
    return {
      ...entry,
      kind: session.kind,
      streaming: true,
      streamDone: session.streamDone && session.head >= session.queue.length,
      drawn: session.drawn,
    };
  };

  api.label = () => {
    const ids = api.enabledIds();
    if (!ids.some((id) => sessions.has(id))) return previousLabel();
    let loaded = 0;
    let layers = 0;
    for (const id of ids) {
      const session = sessions.get(id);
      if (session) {
        layers += 1;
        loaded += session.drawn;
        continue;
      }
      const entry = previousEntry(id);
      if (!entry || entry.status !== 'chargée') continue;
      layers += 1;
      loaded += Array.isArray(entry.records) ? entry.records.length : 0;
    }
    return `${nf.format(layers)} couche${layers > 1 ? 's' : ''} réelle${layers > 1 ? 's' : ''} · ${nf.format(loaded)} objets chargés`;
  };

  api.wantsFrame = () => {
    if (previousWantsFrame()) return true;
    for (const session of sessions.values()) {
      if (api.isOn(session.id) && (!session.streamDone || !session.queuedDone || session.head < session.queue.length)) return true;
    }
    return false;
  };
})();
