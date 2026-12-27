/* ATLAS — couches réelles. Lit public/data/layers/*.json et les dessine en entier.
 * Aucun plafond de lecture ni de dessin : chaque couche chargée est projetée
 * jusqu'au dernier objet. Les tracés sont des polylignes, jamais des points.
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
  const bytes = (n) => (n >= 1048576 ? nf.format(n / 1048576) + ' Mo' : n >= 1024 ? nf.format(n / 1024) + ' Ko' : (n || 0) + ' o');

  const CATALOG_URL = '/data/layers/index.json';
  const PLU_STATE_URL = '/atlas/plu-read-state.json';
  const FILES = '/data/layers/';

  const state = {
    catalog: [],
    repoCatalog: [],
    pluRead: null,
    ready: false,
    layers: new Map(), // id -> { id, desc, kind, records, count, loadedAt, status, error }
    inventory: null,
    weights: new Map(),
    zones: new Map(),
    fluxLoads: new Map(),
    // bbox exacte épinglée par couche (action IA) : la carte charge la même
    // zone que la tranche lue par le chat, donc le même total.
    fluxPins: new Map(),
    fluxRetries: new Map(),
    fluxAttempts: new Map(),
    zoneFilters: new Map(), // id -> { naf, effectif } pour les flux par zone
    enabled: new Set(),
    loading: new Map(),
    caches: new Map(), // id -> { key, canvas }
    legend: null,
    banIndex: null,
    external: new Map(), // id -> { points:[{lat,lon}], color, label } : points du catalogue de sources
    dvfAsked: false, // l'utilisateur a rallumé la chaleur à la main : on ne la retire plus
    retiredPoints: new Set(), // couches de points retirées au zoom
    askedPoints: new Set() // couches de points rallumées à la main
  };

  /* ---------- projection : même contrat que app.js ---------- */
  const RAD = Math.PI / 180;
  function camera() {
    if (typeof window.ATLAS_LIVE_CAMERA === 'function') return window.ATLAS_LIVE_CAMERA();
    return { lat: 28, lon: 7, zoom: 1, lens: 'Globe', CX: innerWidth / 2, CY: innerHeight * 0.49, W: innerWidth, H: innerHeight };
  }
  const radius = cam => Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
  function projection(cam) {
    const R = radius(cam);
    const lat = cam.lat, lon = cam.lon, CX = cam.CX, CY = cam.CY, flat = cam.lens === 'Carte';
    return function project(la, lo) {
      if (flat) {
        let d = ((lo - lon) * RAD + Math.PI * 3) % (2 * Math.PI) - Math.PI;
        return [CX + (d / Math.PI) * R * 1.85, CY - ((la - lat) * RAD / Math.PI) * R * 1.92, 1];
      }
      const LA = la * RAD, LO = (lo - lon) * RAD, L = lat * RAD;
      const z = Math.sin(LA) * Math.sin(L) + Math.cos(LA) * Math.cos(LO) * Math.cos(L);
      return [
        CX + R * Math.cos(LA) * Math.sin(LO),
        CY - R * (Math.sin(LA) * Math.cos(L) - Math.cos(LA) * Math.cos(LO) * Math.sin(L)),
        z
      ];
    };
  }

  /* ---------- palettes ---------- */
  const RAMP = ['#3f86a8', '#3fb0b8', '#5fd0ab', '#a8e39a', '#efe483', '#f2b268', '#e8665f'];
  function hex(h) { h = String(h).replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function ramp(t) {
    t = Math.max(0, Math.min(0.999999, t)) * (RAMP.length - 1);
    const i = Math.floor(t), a = hex(RAMP[i]), b = hex(RAMP[i + 1] || RAMP[i]), k = t - i;
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`;
  }

  /* ---------- lecture des fichiers ---------- */
  function fileList(desc) {
    if (desc._files) return desc._files;
    const id = desc.id;
    if (Array.isArray(desc.parts) && desc.parts.length && (desc.parts[0].file || typeof desc.parts[0] === 'string')) {
      return desc.parts.map((p) => (typeof p === 'string' ? p : p.file)).filter(Boolean);
    }
    if (desc.parts && desc.parts > 1) {
      const list = [];
      for (let i = 1; i <= desc.parts; i++) list.push(`${id}.part-${String(i).padStart(2, '0')}.json`);
      return list;
    }
    return [`${id}.json`];
  }

  async function readJson(file,signal) {
    signal?.throwIfAborted();
    const res = await fetch(FILES + file, { cache: 'no-cache', signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${file}`);
    return res.json();
  }

  function normalize(desc, payloads) {
    const records = [];
    let kind = 'points';
    for (const payload of payloads) {
      if (!payload) continue;
      if (Array.isArray(payload.features) && payload.features.length) {
        for (const f of payload.features) records.push(f);
        kind = payload.features.some((f) => f.geometry === 'polygon' ||
          ['Polygon','MultiPolygon'].includes(f.geometry?.type)) ? 'polygons' : 'lines';
      } else if (Array.isArray(payload.points) && payload.points.length) {
        for (const p of payload.points) records.push(p);
        kind = 'points';
      } else if (Array.isArray(payload.records) && payload.records.length) {
        for (const p of payload.records) records.push(p);
        kind = 'records';
      } else if (Array.isArray(payload.countries) && payload.countries.length) {
        for (const p of payload.countries) records.push(p);
        kind = 'records';
      } else if (Array.isArray(payload)) {
        for (const p of payload) records.push(p);
      }
    }
    if (desc.geometry === 'line') kind = 'lines';
    if (desc.geometry === 'polygon') kind = 'polygons';
    return { kind, records };
  }

  function publishFluxProgress(id, desc, p, key) {
    if (!state.enabled.has(id)) return;
    const prev = state.layers.get(id);
    const rawRecords = Array.isArray(p.records) ? p.records : [];
    // Les grands tracés (routes : 440 703 objets) ne sont pas redessinés à
    // chaque tranche : le compteur avance, le tracé complet arrive à la fin.
    const heavyLines = (p.kind === 'lines' || p.kind === 'polygons') && rawRecords.length > 20000;
    const records = heavyLines ? (prev?.streaming ? [] : rawRecords) : rawRecords;
    const expectedRaw = p.expected ?? p.matched;
    const expected = expectedRaw != null && Number.isFinite(Number(expectedRaw))
      ? Number(expectedRaw)
      : (prev?.expected ?? null);
    const count = Number(p.count ?? p.objectsRead ?? rawRecords.length ?? 0);
    const objectsRead = Number(p.objectsRead ?? count);
    const streaming = p.done !== true;
    const entry = {
      id,
      desc: desc || prev?.desc || state.catalog.find((d) => d.id === id) || { id, label: id },
      kind: p.kind || prev?.kind || 'points',
      readAt: p.readAt || p.meta?.fetchedAt || prev?.readAt || desc?.readAt || null,
      provider: p.provider || prev?.provider || desc?.provider || 'Flux par zone',
      sourceUrl: p.sourceUrl || prev?.sourceUrl || desc?.sourceUrl || '',
      license: p.license || prev?.license || desc?.license || 'Licence Ouverte 2.0',
      attribution: p.attribution || prev?.attribution || desc?.attribution || '',
      derived: prev?.derived || null,
      records,
      count,
      objectsRead,
      expected,
      loadedAt: Date.now(),
      status: 'chargée',
      streaming,
      saturated: p.saturated === true,
      transitoire: p.transitoire === true,
      retryAfterSeconds: p.retryAfterSeconds ?? prev?.retryAfterSeconds ?? null,
      message: p.message || null,
      error: (p.saturated || p.transitoire) ? (p.message || (p.saturated ? 'source saturée' : 'source temporairement indisponible')) : null,
      flux: true,
      zoneFlux: Boolean(p.zoneFlux ?? prev?.zoneFlux),
      fluxMeta: p.meta || prev?.fluxMeta || null,
      fluxKey: key || prev?.fluxKey || null,
      resumePage: p.resumePage ?? prev?.resumePage ?? 1,
      resumeIndex: p.resumeIndex ?? prev?.resumeIndex ?? null,
    };
    if (p.done === true || ((Number(p.slices || p.chunks || 0) > 0) && p.saturated !== true && p.transitoire !== true)) {
      state.fluxAttempts.delete(id);
    }
    state.layers.set(id, entry);
    if (!heavyLines) {
      state.caches.delete(id);
      if (entry.kind === 'points' || entry.kind === 'mixed' || p.done === true) window.render?.();
    }
    refreshTray();
    setStatus();
    if (p.done === true || p.saturated === true) window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
  }

  const MAX_REPRISES_FLUX = 6;
  const STATUTS_FLUX_TRANSITOIRES = [408, 425, 500, 502, 503, 504, 520, 522, 523, 524, 529];

  function estErreurTransitoireFlux(error, blocked = {}) {
    if (!error) return false;
    const message = String(error.message || '');
    const raison = String(blocked.reason || '');
    const fluxError = Boolean(error.blocked || error.partial || /^Flux |^Source |^WFS /.test(message));
    if (!fluxError) return false;
    if (/Curseur|Plafond|invalide|incomplète|incohérente|non progressif|non JSON|introuvable|inconnue/i.test(`${raison} ${message}`)) return false;
    if (error.transitoire === true || blocked.transitoire === true || blocked.type === 'transitoire' || blocked.code === 'SOURCE_TRANSITOIRE') return true;
    if (/temporairement indisponible|reprise possible/i.test(`${message} ${raison}`)) return true;
    const statusRaw = blocked.responseStatus;
    if (statusRaw == null || statusRaw === '') return true;
    const status = Number(statusRaw);
    return !Number.isFinite(status) || STATUTS_FLUX_TRANSITOIRES.includes(status);
  }

  function publierRepriseFlux(id, { desc, error, blocked = {}, partial = null, fluxKey = null }) {
    const current = state.layers.get(id);
    const saturated = error?.saturated === true || blocked.saturated === true || /satur/i.test(String(error?.message || ''));
    const transitoire = !saturated && estErreurTransitoireFlux(error, blocked);
    if (!saturated && !transitoire) return false;
    if (!state.enabled.has(id)) return false;
    const tentative = (state.fluxAttempts.get(id) || 0) + 1;
    const retryRaw = Number(blocked.retryAfterSeconds ?? error?.retryAfterSeconds);
    const partialRecords = Array.isArray(partial?.records) ? partial.records : null;
    const records = partialRecords || current?.records || [];
    const entry = {
      ...(current?.status === 'chargée' ? current : {}),
      id,
      desc: desc || current?.desc || state.catalog.find((d) => d.id === id) || { id, label: id },
      kind: current?.kind || (window.ATLAS_WFS_FLUX?.has?.(id) ? 'lines' : 'points'),
      readAt: current?.readAt ?? desc?.readAt ?? null,
      provider: current?.provider ?? desc?.provider,
      sourceUrl: current?.sourceUrl ?? desc?.sourceUrl,
      license: current?.license ?? desc?.license,
      attribution: current?.attribution ?? desc?.attribution,
      derived: current?.derived ?? null,
      records,
      count: records.length,
      objectsRead: Number(partial?.objectsRead ?? current?.objectsRead ?? blocked.objectsRead ?? 0),
      expected: partial?.matched ?? current?.expected ?? blocked.matched ?? null,
      loadedAt: Date.now(),
      status: 'chargée',
      streaming: true,
      saturated,
      transitoire: !saturated,
      retryAfterSeconds: 1,
      message: '',
      error: String(error?.message || error),
      flux: true,
      zoneFlux: current?.zoneFlux === true || Boolean(window.ATLAS_ZONE_FLUX?.has?.(id)),
      fluxMeta: { ...(current?.fluxMeta || {}), blocked },
      fluxKey: fluxKey || current?.fluxKey || null,
      resumePage: blocked.resumePage ?? partial?.resumePage ?? current?.resumePage ?? 1,
      resumeIndex: blocked.resumeIndex ?? partial?.resumeIndex ?? partial?.startIndex ?? current?.resumeIndex ?? null,
    };
    if (tentative > MAX_REPRISES_FLUX) {
      entry.streaming = false;
      entry.saturated = false;
      entry.transitoire = false;
      entry.message = null;
      entry.error = `${String(error?.message || error)} · reprise arrêtée après ${MAX_REPRISES_FLUX} tentatives`;
      state.layers.set(id, entry);
      state.fluxRetries.delete(id);
      refreshTray(); setStatus(); window.render?.();
      return false;
    }
    state.fluxAttempts.set(id, tentative);
    const delay = Math.max(1, Math.ceil(
      Number.isFinite(retryRaw) && retryRaw > 0
        ? retryRaw
        : (saturated ? 5 : Math.min(30, 2 ** Math.min(tentative - 1, 4))),
    ));
    entry.retryAfterSeconds = delay;
    entry.message = saturated ? `source saturée, réessai dans ${delay} s` : `reprise dans ${delay} s`;
    state.layers.set(id, entry);
    scheduleFluxRetry(id);
    refreshTray(); setStatus(); window.render?.();
    return true;
  }

  function scheduleFluxRetry(id) {
    if (state.fluxRetries.has(id)) return;
    const entry = state.layers.get(id);
    const waitSec = Math.max(1, Math.min(60, Math.ceil(Number(entry?.retryAfterSeconds) || 5)));
    const timer = setTimeout(() => {
      state.fluxRetries.delete(id);
      if (!state.enabled.has(id)) return;
      const live = state.layers.get(id);
      if (!live) return;
      // On garde l'état saturé/transitoire jusqu'à la première tranche réussie :
      // load() lit resumePage/resumeIndex et les objets déjà lus.
      live.streaming = true;
      live.error = null;
      state.layers.set(id, live);
      load(id).catch(() => {});
      if (state.enabled.has(id)) { refreshTray(); setStatus(); }
    }, waitSec * 1000);
    state.fluxRetries.set(id, timer);
  }

  async function load(id,{descriptor,signal}={}) {
    signal?.throwIfAborted();
    if (state.loading.has(id)) {
      if(descriptor)throw Error('Chargement déjà en cours. Nouvelle tentative au prochain cycle.');
      return state.loading.get(id);
    }
    const known=state.catalog.find(d=>d.id===id);
    if(descriptor){
      const parts=descriptor.parts??0;
      const date=Number(new Date(descriptor.readAt));
      if(descriptor.id!==id||!known||descriptor._files||!Number.isInteger(parts)||parts<0||parts>10000||
         !descriptor.readAt||!Number.isFinite(date)||date<Number(new Date(known.readAt??0)))
        throw Error('Version du relevé invalide ou antérieure.');
    }
    const desc=descriptor||known||{id,label:id};
    const previous=state.layers.get(id);
    function commit(entry){
      signal?.throwIfAborted();
      if(descriptor){
        if(entry.missing||!entry.records?.length||entry.kind!=='points'||
          (Number.isInteger(desc.points)&&entry.records.length!==desc.points))
          throw Error('Version incomplète. Dernier relevé conservé.');
        state.catalog=state.catalog.map(d=>d.id===id?desc:d);
      }
      if(previous?.status==='chargée' && previous.readAt!=null && entry.readAt!=null &&
        Number(new Date(entry.readAt))<Number(new Date(previous.readAt)))
        throw Error('Relevé antérieur. Dernière version conservée.');
      if(previous?.status==='chargée'&&!previous.missing&&previous.records.length&&
         (entry.missing||!entry.records?.length))throw Error('Relevé incomplet. Dernière version conservée.');
      state.layers.set(id,entry);
      release(id);
      return entry;
    }
    const job = (async () => {
      // Une couche en flux WFS ne lit que la zone visible, à la demande.
      const flux = window.ATLAS_WFS_FLUX;
      if (flux?.has?.(id)) {
        const cam = camera();
        const fluxKey = flux.viewKey(id, cam);
        const resume = previous && (previous.saturated || previous.transitoire) && previous.resumeIndex != null
          ? {
            startIndex: previous.resumeIndex,
            initialRecords: previous.records || [],
            initialObjectsRead: previous.objectsRead ?? 0,
            initialMatched: previous.expected ?? null,
          }
          : {};
        const snapshot = await flux.read(id, cam, {
          signal,
          ...resume,
          onProgress: (p) => publishFluxProgress(id, desc, p, fluxKey),
        });
        const entry = {
          id,
          desc,
          kind: snapshot.kind || 'lines',
          readAt: snapshot.readAt ?? desc.readAt,
          provider: snapshot.provider || snapshot.meta?.source?.name,
          sourceUrl: snapshot.sourceUrl || snapshot.meta?.source?.endpoint,
          license: snapshot.license || 'Licence Ouverte 2.0',
          attribution: snapshot.attribution || snapshot.provider,
          derived: snapshot.derived || null,
          records: snapshot.records || [],
          count: snapshot.count ?? snapshot.records?.length ?? 0,
          expected: snapshot.meta?.matched ?? snapshot.count ?? snapshot.records?.length ?? 0,
          objectsRead: snapshot.meta?.objectsRead ?? snapshot.count ?? snapshot.records?.length ?? 0,
          loadedAt: Date.now(),
          status: 'chargée',
          streaming: false,
          saturated: false,
          transitoire: false,
          message: null,
          error: null,
          flux: true,
          fluxMeta: snapshot.meta || null,
          fluxKey,
        };
        state.fluxAttempts.delete(id);
        return commit(entry);
      }
      // BAN, cadastre, DVF et Géorisques : flux par zone visible (étape 10).
      const zoneFlux = window.ATLAS_ZONE_FLUX;
      if (zoneFlux?.has?.(id) && zoneFlux.use?.(id, camera())) {
        const cam = camera();
        const fluxKey = zoneFlux.viewKey(id, cam, state.zoneFilters?.get?.(id));
        const resume = (previous?.saturated || previous?.transitoire) && previous?.zoneFlux && previous?.resumePage
          ? {
            startPage: previous.resumePage,
            initialRecords: previous.records || [],
            initialObjectsRead: previous.objectsRead ?? 0,
            initialMatched: previous.expected ?? null,
          }
          : {};
        const snapshot = await zoneFlux.read(id, cam, {
          signal,
          filters: state.zoneFilters?.get?.(id),
          ...resume,
          onProgress: (p) => publishFluxProgress(id, desc, p, fluxKey),
        });
        const entry = {
          id,
          desc,
          kind: snapshot.kind || 'points',
          readAt: snapshot.readAt ?? desc.readAt,
          provider: snapshot.provider || snapshot.meta?.source?.name,
          sourceUrl: snapshot.sourceUrl || snapshot.meta?.source?.endpoint,
          license: snapshot.license || 'Licence Ouverte 2.0',
          attribution: snapshot.attribution || snapshot.provider,
          derived: snapshot.derived || null,
          records: snapshot.records || [],
          count: snapshot.count ?? snapshot.records?.length ?? 0,
          expected: snapshot.meta?.matched ?? snapshot.count ?? snapshot.records?.length ?? 0,
          objectsRead: snapshot.meta?.objectsRead ?? snapshot.count ?? snapshot.records?.length ?? 0,
          loadedAt: Date.now(),
          status: 'chargée',
          streaming: false,
          saturated: false,
          transitoire: false,
          message: null,
          error: null,
          flux: true,
          zoneFlux: true,
          fluxMeta: snapshot.meta || null,
          fluxKey: zoneFlux.viewKey(id, cam, state.zoneFilters?.get?.(id)),
        };
        state.fluxAttempts.delete(id);
        const committed = commit(entry);
        window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
        return committed;
      }
      // Une base ouverte ne vient pas d'un fichier du dépôt : elle est lue chez
      // elle, en entier, par son propre lecteur.
      const openBases = window.ATLAS_OPEN_BASES;
      if (openBases && openBases.has(id)) {
        const snapshot = await openBases.read(id);
        const entry = {
          id,
          desc,
          kind: snapshot.kind,
          readAt:snapshot.readAt??desc.readAt,provider:snapshot.provider||snapshot.desc?.source,
          sourceUrl:snapshot.sourceUrl||snapshot.desc?.sourceUrl,license:snapshot.license||snapshot.desc?.license,
          derived: snapshot.derived || null,
          records: snapshot.records,
          count: snapshot.count ?? snapshot.records.length,
          loadedAt: Date.now(),
          status: 'chargée',
          error: null
        };
        return commit(entry);
      }
      const files = fileList(desc);
      const payloads = [];
      let missing = 0;
      for (const file of files) {
        try {
          payloads.push(await readJson(file,signal));
        } catch (error) {
          signal?.throwIfAborted();
          if (files.length > 1) { missing++; continue; }
          throw error;
        }
      }
      // Un fichier peut n'être qu'un manifeste : ses morceaux sont lus à la suite.
      for (const payload of payloads.slice()) {
        if (Array.isArray(payload.parts) && payload.parts[0]?.file) {
          for (const part of payload.parts) {
            try {
              payloads.push(await readJson(part.file,signal));
            } catch (error) {
              missing++;
            }
          }
        }
      }
      if (missing && !payloads.length) throw Error("Aucun morceau disponible");
      signal?.throwIfAborted();
      if(descriptor&&payloads.some(p=>!p||p.ok===false||p.id!=null&&p.id!==id||
         p.readAt!=null&&Number(new Date(p.readAt))!==Number(new Date(desc.readAt))))
        throw Error('Paquets de versions différentes. Dernier relevé conservé.');
      const { kind, records } = normalize(desc, payloads);
      const derived = payloads.find((p) => p && p.derived)?.derived || null;
      const origin = payloads.find(p=>p?.provider||p?.sourceUrl||p?.license)||{};
      const entry = {
        readAt:payloads.find(p=>p?.readAt)?.readAt??desc.readAt,
        provider:origin.provider||desc.provider, sourceUrl:origin.sourceUrl||desc.sourceUrl,
        license:origin.license||desc.license, attribution:origin.attribution||desc.attribution,
        id,
        desc,
        kind,
        derived,
        records,
        count: desc.count ?? records.length,
        loadedAt: Date.now(),
        missing, status: 'chargée',
        error: null
      };
      return commit(entry);
    })().catch((error) => {
      if(signal?.aborted)throw error;
      const blocked = error.blocked || {};
      const current = state.layers.get(id);
      const saturated = error.saturated === true || blocked.saturated === true || /satur/i.test(String(error.message || ''));
      const transitoire = !saturated && estErreurTransitoireFlux(error, blocked);
      if ((saturated || transitoire) && state.enabled.has(id)) {
        publierRepriseFlux(id, { desc, error, blocked, partial: error.partial || null, fluxKey: current?.fluxKey || null });
        throw error;
      }
      if (current?.status === 'chargée') {
        current.error = String(error.message || error);
        current.streaming = false;
        current.fluxMeta = { ...(current.fluxMeta || {}), blocked: error.blocked || null };
        state.layers.set(id, current);
      } else if(previous?.status==='chargée')previous.error=String(error.message||error);
      if (state.layers.get(id)?.status !== "chargée") state.layers.set(id, {
        id,
        desc,
        kind: 'points',
        records: [],
        count: desc.count ?? 0,
        loadedAt: Date.now(),
        status: 'échec',
        error: String(error.message || error),
        fluxMeta: error.blocked ? { blocked: error.blocked } : null
      });
      throw error;
    });
    state.loading.set(id, job);
    try {
      return await job;
    } finally {
      state.loading.delete(id);
    }
  }

  /* ---------- valeurs et légende ---------- */
  function priceRange(records) {
    const values = records.map((p) => p.prixM2).filter((v) => typeof v === 'number' && v > 0).sort((a, b) => a - b);
    if (!values.length) return null;
    const q = (t) => values[Math.min(values.length - 1, Math.floor(t * values.length))];
    return { p05: q(0.05), p50: q(0.5), p95: q(0.95), min: values[0], max: values[values.length - 1], n: values.length };
  }

  function dvfValue(p) {
    if (typeof p.prixM2 !== 'number' || p.prixM2 <= 0) return null;
    return p.prixM2;
  }

  /* ---------- dessin ---------- */
  // Clé exacte : aucune tolérance. Un canevas de couche n'est réutilisé que
  // pour la caméra qui l'a produit, sinon les objets glissent sur le sol.
  function cacheKey(cam) {
    return [cam.lat, cam.lon, cam.zoom, cam.lens, cam.W, cam.H, cam.CX, cam.CY].join('|');
  }

  const SLICE_MS = 8;
  function release(id) {
    const cached = state.caches.get(id);
    if (cached) cached.canvas.width = cached.canvas.height = 0;
    state.caches.delete(id);
    const zone = state.zones.get(id);
    if (zone?.timer) clearTimeout(zone.timer);
    state.zones.delete(id);
    const fluxLoad = state.fluxLoads.get(id);
    if (fluxLoad?.timer) clearTimeout(fluxLoad.timer);
    state.fluxLoads.delete(id);
    state.carto = null;
  }
  function validPoint(p) {
    return p && p.lat != null && p.lon != null && String(p.lat).trim() !== '' &&
      String(p.lon).trim() !== '' && Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180;
  }
  function themed() {
    const candidates = [state.theme,...state.enabled];
    for(const id of candidates) {
      const e = state.layers.get(id);
      if(state.enabled.has(id) && (e?.zone || (e?.kind==='points' && e.records.length && !e.missing))) return e;
    }
    return null;
  }

  // Index only the points actually painted. Cells contain record numbers, not
  // copies of attributes or geometry. They expire with the render job.
  const CELL = 32;
  function indexPoint(job, index, x, y, radius) {
    if(x+radius<0 || y+radius<0 || x-radius>job.cam.W || y-radius>job.cam.H)return;
    const key=Math.floor(x/CELL)+':'+Math.floor(y/CELL);
    let bucket=job.grid.get(key);
    if(!bucket)job.grid.set(key,bucket=[]);
    bucket.push(index);
  }

  function paths(feature) {
    const coords=feature.parts || feature.coordinates || feature.geometry?.coordinates || [];
    if(feature.geometry?.type==='MultiPolygon')return coords.flat();
    if(typeof coords[0]?.[0]==='number'||coords[0]?.lat!=null)return [coords];
    return coords;
  }
  function vertex(q,project){
    const lat=q?.[1]??q?.lat, lon=q?.[0]??q?.lon;
    if(lat==null||lon==null||!(Math.abs(lat)<=90 && Math.abs(lon)<=180))return null;
    const v=project(+lat,+lon);
    return v[2]>0.02?v:null;
  }
  // Keep the raster and hit test on the same side of the flat map seam.
  function crossesSeam(cam,a,b){
    return cam.lens==='Carte' && Math.abs(a[0]-b[0])>1.85*radius(cam);
  }
  function nearestPath(parts,polygon,closed,cam,project,x,y) {
    let distance=Infinity,inside=false,px,py;
    function segment(a,b,stroke){
      const dx=b[0]-a[0],dy=b[1]-a[1];
      if(polygon && (a[1]>y)!==(b[1]>y) && x<a[0]+(y-a[1])*dx/dy)inside=!inside;
      if(!stroke)return;
      const t=Math.min(1,Math.max(0,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
      const sx=a[0]+t*dx,sy=a[1]+t*dy,d=Math.hypot(x-sx,y-sy);
      if(d<distance){distance=d;px=sx;py=sy}
    }
    for(const part of parts){
      if(!Array.isArray(part))continue;
      let first=null,last=null;
      for(const q of part){
        const p=vertex(q,project);
        if(last && (!p || crossesSeam(cam,last,p))){
          if(polygon)segment(last,first,false);
          first=last=null;
        }
        if(!p)continue;
        if(last)segment(last,p,true);
        else first=p;
        last=p;
      }
      if(first && last!==first && (polygon||closed))segment(last,first,closed);
    }
    return inside?{distance:0,px:x,py:y}:{distance,px,py};
  }

  function location(cam,x,y) {
    const R=radius(cam), a=(x-cam.CX)/R, b=(cam.CY-y)/R;
    const lat=cam.lat*RAD, z=Math.sqrt(Math.max(0,1-a*a-b*b));
    const flat=cam.lens==='Carte';
    const la=flat?cam.lat+b*180/1.92:Math.asin(Math.min(1,Math.max(-1,b*Math.cos(lat)+z*Math.sin(lat))))/RAD;
    const lo=cam.lon+(flat?a*180/1.85:Math.atan2(a,z*Math.cos(lat)-b*Math.sin(lat))/RAD);
    return {lat:la,lon:(lo+540)%360-180};
  }
  function selectedFeature({entry,record,index,geometry,coords}){
    const layerId=entry.id;
    const catalog=layerId.startsWith('source:')?window.ATLAS_LIVE_SOURCES:
      layerId.startsWith('ckan:')?window.ATLAS_LIVE_DATASETS:null;
    const key=layerId.slice(layerId.indexOf(':')+1);
    const desc=catalog?.entries?.().find(d=>String(d.id)===key)||entry.desc||{};
    const source=entry.label||desc.label||desc.title||desc.name||layerId;
    const attributes=Object.create(null);
    for(const data of [record,record.properties,record.attributes]){
      if(!data||typeof data!=='object')continue;
      for(const [k,v] of Object.entries(data)){
        if(['lat','lon','geometry','coordinates','parts'].includes(k))continue;
        if(['string','boolean','number'].includes(typeof v))attributes[k]=v;
      }
    }
    const p=attributes;
    const zoneKey=[record?.zone,record?.zoneLabel].find((v)=>typeof v==='string'&&v.trim());
    if(zoneKey)window.ATLAS_PROGRESSIVE_GEOMETRY?.ensure?.(layerId,zoneKey);
    const price=dvfValue(p);
    const observedMeta=typeof p.meta==='string' && /^\d{4}-\d\d-\d\d(T|$)/.test(p.meta) &&
      Number.isFinite(Date.parse(p.meta)) ? p.meta : null;
    const url=p.sourceUrl||entry.sourceUrl||desc.sourceUrl||desc.url;
    return {
      id:'live:'+layerId+':'+geometry+':'+index,
      name:p.name||p.title||p.label||p.nom||source,
      ...coords,kind:'live',nature:layerId.startsWith('geofile:')?'local':'real',
      geometry,layerId,source,attributes,
      sourceUrl:typeof url==='string' && /^https?:\/\//i.test(url)?url:null,
      provider:p.provider||entry.provider||desc.provider||desc.publisher||desc.source||null,
      attribution:entry.attribution||desc.attribution||null,
      license:entry.license||desc.license||desc.licence||null,
      readAt:entry.readAt??desc.readAt??null,loadedAt:entry.loadedAt,
      date:p.date??p.timestamp??p.observedAt??p.time??p.year??observedMeta,
      unit:price!=null?'€/m²':p.unit||desc.unit||null,
      value:price??p.value??p.count??null,
      missing:entry.missing||0,error:entry.error||null,derived:Boolean(entry.derived)
    };
  }
  function pick(x,y,tolerance=6){
    const cam=camera(),key=cacheKey(cam);
    if(![x,y,tolerance].every(Number.isFinite)||x<0||y<0||x>cam.W||y>cam.H)return null;
    const limit=Math.min(40,Math.max(0,tolerance)), project=projection(cam);
    const candidates=[];
    function consider(hitDistance,distance,entry,record,index,geometry,coords,area){
      if(hitDistance<=limit)
        candidates.push({distance,entry,record,index,geometry,coords,area:geometry==='polygon'&&Number.isFinite(area)?area:0});
    }
    function points(job,entry,rows,external){
      const reach=limit+13;
      for(let i=Math.floor((x-reach)/CELL);i<=Math.floor((x+reach)/CELL);i++)
        for(let j=Math.floor((y-reach)/CELL);j<=Math.floor((y+reach)/CELL);j++){
          const bucket=job.grid.get(i+':'+j);
          if(!bucket)continue;
          for(const index of bucket){
            const p=rows[index];
            if(!validPoint(p))continue;
            const lat=+p.lat,lon=+p.lon;
            const [cx,cy]=project(lat,lon);
            const half=external?2.2:pointSize(job,lat,lon,cx,p)/2;
            const dx=Math.abs(cx-x),dy=Math.abs(cy-y);
            const reach=Math.hypot(dx,dy);
            const d=external?Math.max(0,reach-half):Math.hypot(Math.max(0,dx-half),Math.max(0,dy-half));
            if(d<=limit)consider(d,reach,entry,p,index,'point',{lat,lon},0);
          }
        }
    }
    function path(entry,record,index,parts,polygon,closed,area){
      const {distance,px,py}=nearestPath(parts,polygon,closed,cam,project,x,y);
      if(distance<=limit)consider(distance,distance,entry,record,index,polygon?'polygon':'line',location(cam,px,py),polygon?area:0);
    }
    for(const id of state.enabled){
      const zoneEntry=state.layers.get(id);
      if(zoneEntry?.zone){
        const hit=findZoneAt(id,cam,x,y);
        if(hit){
          const row=hit.row, data=hit.data, desc=zoneEntry.desc||{};
          return {id:'zone:'+id+':'+row.x+':'+row.y,name:`${desc.label||id} · zone ${nf.format(row.nbval)}`,lat:hit.pos.lat,lon:hit.pos.lon,kind:'live',nature:'real',source:desc.label||id,unit:data.metric?data.metric.unit:(desc.unit||'objets'),value:data.metric?row.value:row.nbval,nbval:row.nbval,zone:{pas:data.zonePas,level:data.level,mode:data.mode,w:row.w,s:row.s,e:row.e,n:row.n},sourceUrl:desc.sourceUrl||null,provider:zoneEntry.provider||null,attribution:zoneEntry.attribution||null,license:zoneEntry.license||null,readAt:zoneEntry.desc?.readAt??null,loadedAt:zoneEntry.loadedAt};
        }
      }
      const job=state.caches.get(id);
      if(!job||job.cameraKey!==key)continue;
      const {entry}=job;
      if(entry.kind==='points'||entry.kind==='mixed')points(job,entry,entry.records,false);
      if(entry.kind==='points')continue;
      for(let b=0;b<job.bounds.length;b+=5){
        const box=job.bounds;
        if(x+limit<box[b]||y+limit<box[b+1]||x-limit>box[b+2]||y-limit>box[b+3])continue;
        const index=box[b+4],record=entry.records[index];
        const area=Math.max(1,(box[b+2]-box[b])*(box[b+3]-box[b+1]));
        path(entry,record,index,paths(record),entry.kind==='polygons',false,area);
      }
    }
    for(const item of state.external.values()){
      if(item.job?.cameraKey!==key)continue;
      points(item.job,item,item.points,true);
      item.lines.forEach((line,index)=>{
        const meta=Array.isArray(item.lineMeta)?item.lineMeta[index]:null;
        path(item,meta||{},index,[line],Boolean(item.closed),item.closed,0);
      });
    }
    // À priorité égale, le calque posé en dernier (au-dessus) gagne.
    const ordered=candidates.reverse();
    const best=window.ATLAS_SELECTION_ORDER?.choose
      ? window.ATLAS_SELECTION_ORDER.choose(ordered)
      : ordered.sort((a,b)=>a.distance-b.distance)[0];
    return best?selectedFeature(best):null;
  }
  function populationRange(records){
    let min=Infinity,max=-Infinity;
    for(const p of records||[]){
      const v=Number(p?.properties?.population);
      if(Number.isFinite(v)&&v>0){min=Math.min(min,v);max=Math.max(max,v)}
    }
    return Number.isFinite(min)?{min,max}:{min:0,max:1};
  }

  function populationRadius(job,p){
    const pop=Number(p?.properties?.population);
    if(!Number.isFinite(pop)||pop<=0)return 2.8;
    const max=Math.max(1,Number(job.popRange?.max)||1);
    const zoom=Number(job.cam?.zoom)||1;
    const scale=zoom>400?1.1:zoom<100?0.7:1;
    return Math.max(3,Math.min(16,16*Math.sqrt(pop/max)))*scale;
  }

  function pointSize(job,lat,lon,x,p){
    if(job.population)return populationRadius(job,p)*2;
    if(job.marker==='square')return 4.4;
    if(job.marker==='circle')return 6.4;
    if(!job.cell)return 2.2;
    const [x2]=job.project(lat,lon+job.cell);
    return Math.min(job.cam.zoom>400?9:26,Math.max(job.range?1.4:1.2,Math.abs(x2-x)));
  }

  function newJob(entry, cam, project, dpr) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(cam.W * dpr);
    canvas.height = Math.ceil(cam.H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const job = { cameraKey: cacheKey(cam), grid:new Map(), bounds:[], canvas, ctx, entry, cam, project, index: 0, done: false, drawn: 0, dirty: null };
    if (entry.kind === 'points' || entry.kind === 'mixed') {
      const openColor = window.ATLAS_OPEN_BASES?.color?.(entry.id) || null;
      const fluxColor = window.ATLAS_ZONE_FLUX?.color?.(entry.id) || window.ATLAS_WFS_FLUX?.color?.(entry.id) || null;
      job.color = fluxColor || openColor || 'rgba(126,224,200,.88)';
      if (entry.id === 'fr-population-communes') {
        job.population = true;
        job.marker = 'circle';
        job.popRange = entry.popRange ??= populationRange(entry.records);
      } else if (entry.id === 'fr-permis-construire') job.marker = 'square';
      else if (entry.id === 'fr-entreprises') job.marker = 'circle';
      if (entry.kind === 'points') {
        job.maxCount = entry.maxCount ??= entry.records.reduce((m,p)=>Math.max(m,Number(p.count)||0),1);
        if (entry.id === 'fr-dvf-sales') job.range = (entry.range ??= priceRange(entry.records));
        job.cell = entry.zoneFlux ? 0
          : entry.id === 'fr-dvf-sales' ? 0.05 : entry.id === 'fr-ban-adresses' ? 0.0045 : 0;
      }
    } else {
      const openColor = window.ATLAS_OPEN_BASES?.color?.(entry.id) || null;
      const fluxColor = window.ATLAS_WFS_FLUX?.color?.(entry.id) || window.ATLAS_ZONE_FLUX?.color?.(entry.id) || null;
      job.color = fluxColor || openColor
        || (entry.id === 'france-georisques' || entry.id === 'fr-georisques-risks' ? 'rgba(226,107,92,.42)'
        : entry.id === 'lakes' ? 'rgba(90,170,220,.55)'
        : entry.id === 'trajets' ? 'rgba(176,160,245,.62)'
        : entry.id === 'france-rail' ? 'rgba(234,200,132,.70)'
        : 'rgba(126,224,200,.68)');
      ctx.strokeStyle = entry.kind === 'polygons' || entry.kind === 'mixed'
        ? (fluxColor || openColor || 'rgba(240,160,140,.35)')
        : job.color;
      ctx.lineWidth = entry.id === 'rivers' || entry.id === 'canals' ? 1.05 : 0.9;
      ctx.lineJoin = 'round';
    }
    return job;
  }

  // Boîte englobante (coordonnées écran CSS) des primitives réellement
  // ajoutées au canevas depuis le dernier affichage : seuls ces pixels sont
  // recopiés pendant le dessin progressif.
  function salir(job, x0, y0, x1, y1) {
    const d = job.dirty;
    if (!d) { job.dirty = [x0, y0, x1, y1]; return; }
    if (x0 < d[0]) d[0] = x0;
    if (y0 < d[1]) d[1] = y0;
    if (x1 > d[2]) d[2] = x1;
    if (y1 > d[3]) d[3] = y1;
  }

  // Dessine une tranche de la couche. Aucun objet n'est écarté : la couche
  // avance d'image en image jusqu'au dernier objet chargé.
  function step(job, budget) {
    const { entry, project, ctx } = job;
    const start = performance.now();
    if (entry.kind === 'points') {
      while (job.index < entry.records.length) {
        if ((job.index & 511) === 0 && performance.now()-start >= budget) return;
        const p = entry.records[job.index++];
        if(!validPoint(p)) continue;
        const la = Number(p.lat), lo = Number(p.lon);
        if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
        const [x, y, z] = project(la, lo);
        if (z <= 0.02) continue;
        let color;
        if (job.range) {
          const v = dvfValue(p);
          color = v == null ? 'rgba(120,150,160,.35)' : ramp(Math.log(Math.max(v, job.range.p05)) / Math.log(job.range.p95) * 0.85);
        } else if (job.cell) {
          color = ramp(0.25 + 0.6 * (Number(p.count) || 0) / job.maxCount);
        } else if (job.color) {
          color = job.color;
        } else {
          color = ramp(0.35 + 0.55 * (Number(p.count) || 0) / job.maxCount);
        }
        const size=pointSize(job,la,lo,x,p);
        indexPoint(job,job.index-1,x,y,size/2);
        ctx.fillStyle = color;
        if (job.population) {
          ctx.beginPath();
          ctx.arc(x,y,size/2,0,Math.PI*2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,.65)';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else if (job.marker === 'circle') {
          ctx.beginPath();
          ctx.arc(x,y,size/2,0,Math.PI*2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,0,0,.35)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        } else if (job.marker === 'square') {
          ctx.fillRect(x - size / 2, y - size / 2, size, size);
          if (typeof ctx.strokeRect === 'function') {
            ctx.strokeStyle = 'rgba(0,0,0,.35)';
            ctx.lineWidth = 0.8;
            ctx.strokeRect(x - size / 2, y - size / 2, size, size);
          }
        } else {
          ctx.fillRect(x - size / 2, y - size / 2, size, size);
        }
        salir(job, x - size / 2 - 1, y - size / 2 - 1, x + size / 2 + 1, y + size / 2 + 1);
        job.drawn++;

      }
      job.done = true;
      return;
    }
    // Each job owns its canvas. Keep even a very large path across frames
    // so the fill, holes and hit bounds are committed together.
    job.fi ??= 0;
    job.pi ??= 0;
    job.qi ??= 0;
    while (job.fi < entry.records.length) {
      if(!job.parts){
        const current = entry.records[job.fi];
        if (entry.kind === 'mixed' && current && current.geometry === 'point' && validPoint(current)) {
          const [x, y, z] = project(Number(current.lat), Number(current.lon));
          if (z > 0.02) {
            const size = job.marker === 'square' ? 4.4 : job.marker === 'circle' ? 6.4 : Math.max(2.4, Math.min(6, job.cam.zoom > 400 ? 3.2 : 2.8));
            job.color = job.color || window.ATLAS_ZONE_FLUX?.color?.(entry.id) || 'rgba(240,160,140,.85)';
            ctx.fillStyle = job.color;
            if (job.marker === 'circle' || job.marker === 'square') {
              ctx.beginPath();
              ctx.arc(x, y, size / 2, 0, Math.PI * 2);
              ctx.fill();
            } else {
              ctx.fillRect(x - size / 2, y - size / 2, size, size);
            }
            indexPoint(job, job.fi, x, y, size / 2);
            salir(job, x - size / 2 - 1, y - size / 2 - 1, x + size / 2 + 1, y + size / 2 + 1);
          }
          job.drawn += 1;
          job.fi += 1;
          if (performance.now() - start > budget) return;
          continue;
        }
        ctx.beginPath();
        job.parts=paths(current || entry.records[job.fi]);
        job.box=[Infinity,Infinity,-Infinity,-Infinity];
      }
      const box=job.box;
      let count=0;
      for (; job.pi<job.parts.length; job.pi++){
        const part=job.parts[job.pi];
        if(!Array.isArray(part))continue;
        for(; job.qi<part.length; job.qi++){
          if((++count&511)===0 && performance.now()-start>budget)return;
          const v=vertex(part[job.qi],project);
          if(!v){job.last=null;continue}
          const [x,y]=v;
          if(!job.last||crossesSeam(job.cam,job.last,v))ctx.moveTo(x,y);
          else ctx.lineTo(x,y);
          job.last=v;
          box[0]=Math.min(box[0],x);box[1]=Math.min(box[1],y);
          box[2]=Math.max(box[2],x);box[3]=Math.max(box[3],y);
        }
        job.qi=0;
        job.last=null;
      }
      if(box[2]>=0 && box[3]>=0 && box[0]<=job.cam.W && box[1]<=job.cam.H) {
        job.bounds.push(...box,job.fi);
        salir(job, box[0] - 2, box[1] - 2, box[2] + 2, box[3] + 2);
      }
      job.parts=null;
      job.pi=0;
      job.fi++;
      job.drawn++;
      ctx.stroke();
      if (entry.kind === 'polygons' || entry.kind === 'mixed') {
        ctx.fillStyle = job.color;
        ctx.globalAlpha = 0.55;
        ctx.fill('evenodd');
        ctx.globalAlpha = 1;
      }
      if (performance.now() - start > budget) return;
    }
    job.done = true;
  }

  function updateMetricsLive() {
    const metrics = document.getElementById('metrics');
    if (!metrics) return;
    const ids = [...state.enabled].filter((id) => state.layers.get(id)?.status === 'chargée');
    if (!ids.length) return;
    const first = themed() || state.layers.get(ids[0]);
    const legend = api.legend() || legendFor(first.id);
    const rangeText = legend ? `${nf.format(legend.min)} – ${nf.format(legend.max)}` : nf.format(first.records.length);
    const shown = first.zone ? (first.zoneStats?.nbvalTotal || 0) : first.records.length;
    const html = `<div class="metric carto-value-metric"><small>Échelle · ${esc(legend?.title || first.desc.label || ids[0])} ${esc(legend?.unit || '')}</small><div class="n">${esc(rangeText)}</div></div>` +
      `<div class="metric"><small>${first.zone ? 'Nbval réel dessiné' : 'Éléments réels dessinés'}</small><div class="n">${nf.format(shown)}</div></div>` +
      `<div class="metric"><small>Couches réelles</small><div class="n lime">${ids.length} <span class="carto-metric-unit">/ ${state.catalog.length}</span></div></div>`;
    if (metrics.innerHTML !== html) metrics.innerHTML = html;
  }

  /* ---------- la chaleur s'efface sous le niveau ville ----------
   * « Prix au m² DVF » est un fond de contexte : au zoom ville et rue, ses
   * mailles recouvrent l'imagerie, la rue et les parcelles. Elle garde son
   * rendu sur le globe et sur la France, s'efface progressivement en
   * descendant, puis se retire au zoom rue. Elle ne revient pas quand on
   * remonte : la case « Couches réelles » la rallume à la demande.
   */
  const HEAT_LAYER_ID = 'fr-dvf-sales';
  /** Chaleur pleine jusqu'à ce zoom (globe, France). */
  const HEAT_FADE_START = 90;
  /** Plus de chaleur automatique à partir de ce zoom (quartier, rue). */
  const HEAT_FADE_END = 300;
  /** Opacité gardée quand l'utilisateur a rallumé la couche lui-même. */
  const HEAT_ASKED_ALPHA = 0.25;

  function heatOpacity(zoom) {
    if (!(zoom > HEAT_FADE_START)) return 1;
    if (zoom >= HEAT_FADE_END) return 0;
    return (HEAT_FADE_END - zoom) / (HEAT_FADE_END - HEAT_FADE_START);
  }

  /* ---------- les points cadastraux s'effacent quand l'IGN prend le relais ----------
   * « Parcelles cadastrales » trace 165 844 points en carrés verts. Au zoom ville
   * et rue, ces carrés gênent la lecture et font doublon avec les vraies
   * parcelles que tile-globe dessine pour la fenêtre. La couche garde son rendu
   * sur le globe et sur la France, s'efface en continu avec le zoom, puis se
   * retire dès que les vraies parcelles sont là. Elle ne revient pas en
   * remontant : sa case la rallume, et elle passe alors sous les parcelles.
   */
  const CADASTRE_LAYER_ID = 'fr-cadastre-parcels';
  /** Couches de points dessinées en carrés : au zoom rue, elles doublonnent
   * l'imagerie et les vraies parcelles. */
  const POINT_LAYERS = new Set([CADASTRE_LAYER_ID, 'fr-ban-adresses']);
  /** Rendu d'origine jusqu'à ce zoom (globe, France). */
  const CADASTRE_FADE_START = 60;
  /** Opacité nulle ici, juste avant que l'IGN ne dessine ses parcelles. */
  const CADASTRE_FADE_END = 1000;
  /** Opacité gardée quand l'utilisateur a rallumé la couche lui-même. */
  const CADASTRE_ASKED_ALPHA = 0.18;

  /** Fondu continu, en échelle logarithmique : le zoom monte par paliers. */
  function cadastreOpacity(zoom) {
    const z = Number.isFinite(Number(zoom)) ? Math.max(1, Number(zoom)) : 1;
    if (z <= CADASTRE_FADE_START) return 1;
    if (z >= CADASTRE_FADE_END) return 0;
    const t = Math.log(z / CADASTRE_FADE_START) / Math.log(CADASTRE_FADE_END / CADASTRE_FADE_START);
    return (1 - t) * (1 - t);
  }

  /** Nombre de vraies parcelles IGN dessinées pour la fenêtre visible. */
  function realParcelsDrawn() {
    const p = window.ATLAS_TILES?.parcels?.();
    return p && Number.isFinite(Number(p.drawn)) && p.drawn > 0 ? Number(p.drawn) : 0;
  }

  /** Retire une couche de points une fois, et laisse sa case pour la rallumer. */
  function retirePoints(id) {
    if (!state.enabled.has(id)) return;
    state.enabled.delete(id); release(id);
    state.retiredPoints.add(id);
    refreshTray();
    setStatus();
    if (typeof toast === 'function') {
      const nom = id === CADASTRE_LAYER_ID ? 'Points cadastraux' : 'Adresses';
      toast(`${nom} masqués · les parcelles IGN prennent le relais`);
    }
  }

  /** Retire la chaleur une fois, et laisse la case pour la rallumer. */
  function retireHeat() {
    if (!state.enabled.has(HEAT_LAYER_ID)) return;
    state.enabled.delete(HEAT_LAYER_ID); release(HEAT_LAYER_ID);
    state.heatRetired = true;
    refreshTray();
    setStatus();
    if (typeof toast === 'function') {
      toast('Prix au m² DVF masqué au zoom rue · rallumer dans Couches réelles');
    }
  }


  /* ---------- couches lourdes : heatmap par zones puis détail réel ---------- */
  const ZONE_META_CACHE = new Map();
  function roundView(n) { return Math.round(n * 1000) / 1000; }
  function unprojectAt(cam, x, y) {
    const R = cam.R || radius(cam);
    const flat = cam.lens === 'Carte';
    const qx = (x - cam.CX) / R, qy = (cam.CY - y) / R;
    if (flat) {
      const la = cam.lat * RAD + qy * Math.PI / 1.92;
      const lo = qx * Math.PI / 1.85 + cam.lon * RAD;
      if (Math.abs(qx) > 1.85 || Math.abs(la) > Math.PI / 2) return null;
      return {lat: la / RAD, lon: ((lo / RAD + 540) % 360) - 180};
    }
    const r2 = qx * qx + qy * qy;
    if (r2 > 1) return null;
    const z = Math.sqrt(Math.max(0, 1 - r2));
    const sl = Math.sin(cam.lat * RAD), cl = Math.cos(cam.lat * RAD);
    const la = Math.asin(Math.max(-1, Math.min(1, qy * cl + z * sl)));
    const lo = cam.lon * RAD + Math.atan2(qx, z * cl - qy * sl);
    return {lat: la / RAD, lon: ((lo / RAD + 540) % 360) - 180};
  }
  function viewportBBox(cam) {
    if (cam.zoom <= 1.15) return [-180, -85, 180, 85];
    const pts = [];
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) {
      const p = unprojectAt(cam, cam.W * i / 4, cam.H * j / 4);
      if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) pts.push(p);
    }
    if (pts.length < 4) return [-180, -85, 180, 85];
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const p of pts) {
      w = Math.min(w, p.lon); e = Math.max(e, p.lon);
      s = Math.min(s, p.lat); n = Math.max(n, p.lat);
    }
    if (e - w > 300) return [-180, -85, 180, 85];
    return [Math.max(-180, w), Math.max(-85, s), Math.min(180, e), Math.min(85, n)];
  }
  async function zoneMeta(id) {
    if (ZONE_META_CACHE.has(id)) return ZONE_META_CACHE.get(id);
    const res = await fetch(`/data/atlas-zones/layers/${encodeURIComponent(id)}.json`, {cache: 'no-cache'});
    if (!res.ok) throw new Error(`HTTP ${res.status} sur index zones ${id}`);
    const meta = await res.json();
    ZONE_META_CACHE.set(id, meta);
    return meta;
  }
  async function ensureZoneEntry(id) {
    const existing = state.layers.get(id);
    if (existing?.zone && existing.status === 'chargée') return existing;
    const meta = await zoneMeta(id);
    const desc = state.catalog.find((d) => d.id === id) || {id, label: id, unit: 'objets'};
    const weight = state.weights.get(id);
    const entry = {
      id, desc, kind: meta.detailKind === 'features' ? 'polygons' : 'points',
      records: [], count: meta.totals?.objects ?? weight?.objects ?? desc.count ?? 0,
      meta, zone: true, zoneStats: null, loadedAt: Date.now(), status: 'chargée', error: null
    };
    state.layers.set(id, entry);
    if (!state.zones.has(id)) state.zones.set(id, {meta, data: null, key: null, loading: false, timer: null, error: null});
    return entry;
  }
  function statsForZoneData(data) {
    const rows = (data.zones || []).filter((z) => z.nbval > 0);
    const values = rows.map((z) => data.metric ? z.value : z.nbval).filter((v) => Number.isFinite(v));
    return {
      zones: rows.length,
      nbvalTotal: data.nbvalTotal || 0,
      cellsTotal: data.cellsTotal || 0,
      min: values.length ? Math.min(...values) : 0,
      max: values.length ? Math.max(...values) : 0,
      mode: data.mode,
      zonePas: data.zonePas,
      detailCount: data.mode === 'points' ? (data.points?.length || 0) : data.mode === 'features' ? (data.features?.length || 0) : 0,
      threshold: data.detailThreshold,
    };
  }
  async function fetchZones(id, bbox, zoom, sig) {
    const zone = state.zones.get(id);
    if (!zone || zone.loading) return;
    zone.loading = true;
    const url = `/api/atlas/zones?layer=${encodeURIComponent(id)}&zoom=${encodeURIComponent(zoom)}&bbox=${bbox.map(roundView).join(',')}`;
    try {
      const res = await fetch(url, {cache: 'no-store'});
      const payload = await res.json();
      if (!res.ok || payload.ok === false) throw new Error(payload.error || `HTTP ${res.status}`);
      if (!state.enabled.has(id)) return;
      zone.data = payload;
      zone.key = sig;
      zone.error = null;
      const entry = state.layers.get(id);
      if (entry) entry.zoneStats = statsForZoneData(payload);
    } catch (error) {
      if (state.enabled.has(id)) { zone.error = String(error.message || error); zone.key = sig; }
    } finally {
      zone.loading = false;
      if (state.enabled.has(id)) { setStatus(); refreshTray(); window.render?.(); }
    }
  }
  function scheduleZones(id, zone, cam) {
    const bbox = viewportBBox(cam);
    if (bbox[2] - bbox[0] < 1e-6 || bbox[3] - bbox[1] < 1e-6) return;
    const sig = [Math.round(cam.zoom * 1000) / 1000, ...bbox.map(roundView)].join('|');
    if (zone.key === sig || zone.timer || zone.loading) return;
    zone.timer = setTimeout(() => {
      zone.timer = null;
      fetchZones(id, bbox, cam.zoom, sig);
    }, 140);
  }
  function zoneColor(data, row, stats) {
    if (data.metric) {
      const v = Number(row.value);
      if (!Number.isFinite(v) || v <= 0) return 'rgba(120,150,160,.35)';
      const lo = Math.max(1, stats.min || 1), hi = Math.max(lo + 1, stats.max || lo + 1);
      const t = Math.max(0, Math.min(0.999, Math.log(Math.max(v, lo) / lo) / Math.log(hi / lo)));
      return ramp(0.08 + 0.84 * t);
    }
    const lo = Math.max(1, stats.min || 1), hi = Math.max(lo + 1, stats.max || lo + 1);
    const t = Math.max(0, Math.min(0.999, Math.log(Math.max(1, row.nbval)) / Math.log(hi + 1)));
    return ramp(0.08 + 0.84 * t);
  }
  function drawPolygonPath(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  function drawZoneLayer(ctx, id, entry, cam, project) {
    const zone = state.zones.get(id);
    if (!zone) return;
    scheduleZones(id, zone, cam);
    const data = zone.data;
    if (!data) {
      if (zone.error) {
        const [cx, cy] = project(cam.lat, cam.lon);
        ctx.save();
        ctx.fillStyle = 'rgba(255,190,150,.9)';
        ctx.font = '12px system-ui,sans-serif';
        ctx.fillText(`Zones ${entry.desc.label || id} : ${zone.error}`, 24, Math.min(cam.H - 24, Math.max(24, cy + 40)));
        ctx.restore();
      }
      return;
    }
    const stats = entry.zoneStats || statsForZoneData(data);
    entry.zoneStats = stats;
    if (data.mode === 'points' && Array.isArray(data.points)) {
      for (const p of data.points) {
        const lat = p[0], lon = p[1], count = p[2], value = p[3];
        const [x, y, z] = project(lat, lon);
        if (z <= 0.02 || x < -20 || x > cam.W + 20 || y < -20 || y > cam.H + 20) continue;
        const row = data.metric ? {value, nbval: count} : {nbval: count};
        ctx.fillStyle = zoneColor(data, row, stats);
        const r = Math.max(2, Math.min(6, 1.7 + Math.log10(1 + Math.max(1, count)) / 3.2));
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        if (cam.zoom >= 1200 && r >= 3 && count > 0) {
          ctx.save();
          ctx.font = '10px system-ui,sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = 'rgba(5,16,20,.85)';
          ctx.strokeText(nf.format(Math.round(count)), x, y - r - 3);
          ctx.fillStyle = '#e9faf5';
          ctx.fillText(nf.format(Math.round(count)), x, y - r - 3);
          ctx.restore();
        }
      }
      return;
    }
    if (data.mode === 'features' && Array.isArray(data.features)) {
      const color = window.ATLAS_OPEN_BASES?.color?.(id) || 'rgba(126,224,200,.72)';
      ctx.save();
      ctx.lineWidth = 1.05;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      for (const row of data.features) {
        const parts = paths(row);
        let first = null, last = null;
        ctx.beginPath();
        for (const part of parts) {
          if (!Array.isArray(part)) continue;
          first = last = null;
          for (const q of part) {
            const v = vertex(q, project);
            if (!v) { first = last = null; continue; }
            if (!last || crossesSeam(cam, last, v)) { first = v; ctx.moveTo(v[0], v[1]); }
            else ctx.lineTo(v[0], v[1]);
            last = v;
          }
          if (first && last && last !== first) ctx.lineTo(first[0], first[1]);
        }
        ctx.stroke();
        if (row.geometry === 'polygon' || row.geometry === 'Polygon' || row.geometry === 'MultiPolygon') {
          ctx.globalAlpha = 0.42;
          ctx.fill('evenodd');
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
      return;
    }
    // Heatmap par zones : une seule représentation au zoom large, avec nbval.
    ctx.save();
    ctx.lineWidth = 0.45;
    ctx.strokeStyle = 'rgba(5,18,24,.35)';
    for (const row of data.zones || []) {
      if (!(row.nbval > 0)) continue;
      const corners = [[row.w, row.s], [row.e, row.s], [row.e, row.n], [row.w, row.n]];
      const pts = [];
      let visible = true;
      for (const [lo, la] of corners) {
        const v = project(la, lo);
        if (v[2] <= 0.02) { visible = false; break; }
        pts.push(v);
      }
      if (!visible) continue;
      drawPolygonPath(ctx, pts);
      ctx.globalAlpha = 0.66;
      ctx.fillStyle = zoneColor(data, row, stats);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      ctx.globalAlpha = 1;
      const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
      const cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
      const wPx = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
      const hPx = Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]);
      if (wPx >= 46 && hPx >= 24) {
        const label = nf.format(Math.round(row.nbval));
        ctx.font = '600 11px system-ui,sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4,14,19,.82)';
        ctx.strokeText(label, cx, cy);
        ctx.fillStyle = '#f1fffb';
        ctx.fillText(label, cx, cy);
      }
    }
    ctx.restore();
  }
  function zoneLegend(entry) {
    const zone = state.zones.get(entry.id);
    const data = zone?.data;
    const stats = entry.zoneStats;
    if (!data || !stats) return null;
    const label = entry.desc.label || entry.id;
    const metric = data.metric;
    const modeLabel = data.mode === 'heatmap' ? 'heatmap par zones' : data.mode === 'features' ? 'formes réelles' : 'points réels';
    const nb = data.mode === 'heatmap' ? stats.zones : stats.detailCount;
    const total = nf.format(stats.nbvalTotal || 0);
    const note = `${label} · ${modeLabel} · nbval exact ${total} ${entry.desc.unit || 'objets'} · ${data.mode === 'heatmap' ? nf.format(stats.zones) + ' zones' : nf.format(stats.detailCount) + ' éléments réels'} · maille ${data.zonePas}° · niveau ${data.level}${data.detailThreshold ? ` · seuil détail ${nf.format(data.detailThreshold)}` : ''}`;
    return {
      title: `${label} · ${modeLabel}`,
      unit: metric ? metric.unit : (entry.desc.unit || 'objets'),
      min: stats.min || 0,
      max: stats.max || 0,
      note,
      status: data.mode === 'heatmap' ? `${nf.format(stats.zones)} zones · nbval ${total}` : `${nf.format(nb)} ${data.mode === 'features' ? 'formes' : 'points'} · nbval ${total}`,
    };
  }
  function findZoneAt(id, cam, x, y) {
    const zone = state.zones.get(id);
    const data = zone?.data;
    if (!data?.zones) return null;
    const pos = unprojectAt(cam, x, y);
    if (!pos) return null;
    for (const row of data.zones) {
      if (pos.lon >= row.w && pos.lon <= row.e && pos.lat >= row.s && pos.lat <= row.n) {
        return {row, data, pos};
      }
    }
    return null;
  }

  function scheduleFlux(id, entry, cam) {
    const wfsFlux = window.ATLAS_WFS_FLUX;
    const zoneFlux = window.ATLAS_ZONE_FLUX;
    const flux = wfsFlux?.has?.(id) ? wfsFlux : zoneFlux?.has?.(id) ? zoneFlux : null;
    if (!flux || !state.enabled.has(id)) return;
    if (flux === zoneFlux && !zoneFlux.use?.(id, cam)) return;
    const zoneFilters = flux === zoneFlux ? state.zoneFilters?.get?.(id) : undefined;
    let pin = state.fluxPins?.get?.(id) || null;
    if (pin) {
      const vb = flux.viewBBox?.(cam);
      const visible = !Array.isArray(vb) || (Math.min(vb[2], pin[2]) > Math.max(vb[0], pin[0]) && Math.min(vb[3], pin[3]) > Math.max(vb[1], pin[1]));
      // La caméra est partie ailleurs : l'épingle se libère et la couche suit la vue.
      if (!visible) { state.fluxPins.delete(id); pin = null; }
    }
    const key = flux.viewKey(id, cam, zoneFilters, pin);
    if (!entry.fluxKey) entry.fluxKey = key;
    if (entry.fluxKey === key) return;
    const current = state.fluxLoads.get(id);
    if (current?.key === key) return;
    if (current?.timer) clearTimeout(current.timer);
    const slot = { key, timer: null };
    slot.timer = setTimeout(async () => {
      if (state.fluxLoads.get(id) !== slot) return;
      try {
        const before = state.layers.get(id);
        const desc = before?.desc || state.catalog.find((d) => d.id === id) || { id, label: id };
        const resume = before && (before.saturated || before.transitoire)
          ? (flux === zoneFlux
            ? (before.resumePage
              ? {
                startPage: before.resumePage,
                initialRecords: before.records || [],
                initialObjectsRead: before.objectsRead ?? 0,
                initialMatched: before.expected ?? null,
              }
              : {})
            : (before.resumeIndex != null
              ? {
                startIndex: before.resumeIndex,
                initialRecords: before.records || [],
                initialObjectsRead: before.objectsRead ?? 0,
                initialMatched: before.expected ?? null,
              }
              : {}))
          : {};
        const snapshot = await flux.read(id, cam, {
          ...(flux === zoneFlux ? { filters: zoneFilters } : {}),
          ...(pin ? { bbox: pin } : {}),
          ...resume,
          onProgress: (p) => publishFluxProgress(id, desc, p, key),
        });
        if (!state.enabled.has(id) || state.fluxLoads.get(id) !== slot) return;
        const live = state.layers.get(id);
        if (live) {
          live.records = snapshot.records || [];
          live.count = snapshot.count ?? live.records.length;
          live.expected = snapshot.meta?.matched ?? live.count;
          live.objectsRead = snapshot.meta?.objectsRead ?? live.count;
          live.kind = snapshot.kind || live.kind;
          live.fluxMeta = snapshot.meta || null;
          live.fluxKey = key;
          live.streaming = false;
          live.saturated = false;
          live.transitoire = false;
          live.message = null;
          live.error = null;
          live.loadedAt = Date.now();
          state.layers.set(id, live);
          state.fluxAttempts.delete(id);
          state.caches.delete(id);
          release(id);
        }
      } catch (error) {
        const live = state.layers.get(id);
        const blocked = error.blocked || {};
        const saturated = error.saturated === true || blocked.saturated === true || /satur/i.test(String(error.message || ''));
        const transitoire = !saturated && estErreurTransitoireFlux(error, blocked);
        if (live) {
          live.fluxKey = key;
          if (!((saturated || transitoire) && state.enabled.has(id))) {
            live.error = String(error.message || error);
            live.fluxMeta = { ...(live.fluxMeta || {}), blocked };
          } else {
            publierRepriseFlux(id, {
              desc: live.desc, error, blocked, partial: error.partial || null, fluxKey: key,
            });
          }
        }
      } finally {
        if (state.fluxLoads.get(id) === slot) {
          state.fluxLoads.delete(id);
          window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
        }
        if (state.enabled.has(id)) { refreshTray(); setStatus(); window.render?.(); }
      }
    }, 220);
    state.fluxLoads.set(id, slot);
  }

  function drawLayers(ctx) {
    if (!state.enabled.size && !state.external.size) {state.ticking=false;return;}
    const cam = camera();
    const project = projection(cam);
    let pending = false;
    const deadline = performance.now()+SLICE_MS;
    // Share a 64 MiB backing-store target across active layer canvases.
    const dpr = Math.min(2,globalThis.devicePixelRatio || 1,Math.sqrt(16777216/Math.max(1,cam.W*cam.H*state.enabled.size)));
    const key = cacheKey(cam)+'|'+dpr;
    for (const [id,job] of state.caches) if (job.key!==key || !state.enabled.has(id)) {
      job.canvas.width=job.canvas.height=0;
      state.caches.delete(id);
    }
    let underParcels = false;
    // Copie : une couche peut se retirer pendant la boucle.
    for (const id of [...state.enabled]) {
      const entry = state.layers.get(id);
      if (!entry || entry.status !== 'chargée') continue;
      if (entry.flux) scheduleFlux(id, entry, cam);
      if (entry.zone) {
        try { drawZoneLayer(ctx, id, entry, cam, project); } catch (error) { console.warn('ATLAS_LIVE zones', error); }
        continue;
      }
      let alpha = 1;
      if (id === HEAT_LAYER_ID) {
        const fade = heatOpacity(cam.zoom);
        if (fade <= 0 && !state.dvfAsked) {
          retireHeat();
          continue;
        }
        // Rallumée à la main, elle reste : on garde une opacité faible pour
        // que la rue et les parcelles restent lisibles sous la chaleur.
        alpha = state.dvfAsked ? Math.max(HEAT_ASKED_ALPHA, fade) : fade;
      } else if (POINT_LAYERS.has(id)) {
        const fade = cadastreOpacity(cam.zoom);
        const vraies = realParcelsDrawn();
        // Les vraies parcelles IGN de la fenêtre sont dessinées : les points
        // ne servent plus, la couche se retire au lieu d'être atténuée.
        // Au zoom rue, la couche se retire : dès que l'IGN a dessiné ses
        // parcelles, ou quand le zoom a dépassé le seuil (l'IGN peut tarder).
        if (fade <= 0 && !state.askedPoints.has(id) && (vraies > 0 || cam.zoom >= CADASTRE_FADE_END)) {
          retirePoints(id);
          continue;
        }
        alpha = state.askedPoints.has(id) ? Math.max(CADASTRE_ASKED_ALPHA, fade) : fade;
        if (alpha <= 0) continue;
        // Rallumée à la main sous les vraies parcelles : on les redessine
        // par-dessus pour qu'elles restent lisibles.
        underParcels = vraies > 0;
      }
      let job = state.caches.get(id);
      if (!job || job.key !== key) {
        if(performance.now()>=deadline){pending=true;continue}
        job = newJob(entry, cam, project,dpr);
        job.key=key;
        state.caches.set(id, job);
      }
      if (!job.done) {
        const left=deadline-performance.now(); if(left>0)step(job,left);
        if (!job.done) pending = true;
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(job.canvas, 0, 0, job.canvas.width, job.canvas.height, 0, 0, cam.W, cam.H);
      ctx.globalAlpha = 1;
      job.dirty = null;
    }
    if (underParcels) {
      try {
        window.ATLAS_TILES?.drawParcels?.(ctx, window.__atlasCam || cam);
      } catch (error) {
        console.warn('ATLAS_LIVE parcelles', error);
      }
    }
    // Points posés depuis le catalogue de sources (ils ne viennent pas des relevés).
    for (const item of state.external.values()) {
      const color = item.color || '#8ff0d0';
      ctx.globalAlpha = Number.isFinite(item.alpha) ? item.alpha : 1;
      ctx.fillStyle = color;
      const cameraKey=cacheKey(cam);
      const build=item.job?.cameraKey!==cameraKey;
      if(build)item.job={cameraKey,cam,grid:new Map()};
      for (let index=0;index<item.points.length;index++) {
        const p=item.points[index];
        const [x, y, z] = project(Number(p.lat), Number(p.lon));
        if (z <= 0.02) continue;
        ctx.beginPath();
        if(build)indexPoint(item.job,index,x,y,2.2);
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Tracés poussés (trace de cyclone, contour de périmètre) : la ligne
      // entière est projetée, sommet par sommet, sans échantillonnage.
      const lines = Array.isArray(item.lines) ? item.lines : [];
      if (lines.length) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (const line of lines) {
          ctx.beginPath();
          let first=null,last=null;
          for(const p of line){
            const v=vertex(p,project);
            if(!v){first=last=null;continue}
            if(!last||crossesSeam(cam,last,v)){
              first=v;
              ctx.moveTo(v[0],v[1]);
            }else ctx.lineTo(v[0],v[1]);
            last=v;
          }
          if(item.closed && first && last!==first)ctx.lineTo(first[0],first[1]);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
    state.ticking = pending;
    updateMetricsLive();
  }

  // Suite du dessin sans rendu complet : la caméra et les couches statiques
  // n'ont pas changé, seul le canevas de la couche avance. On recopie la zone
  // nouvellement dessinée de son canevas vers l'écran, sans refaire le globe,
  // le relief ni les autres couches. Un seul rendu complet restaure l'ordre
  // exact des couches à la fin.
  function drawIncremental(ctx) {
    try {
      if (!state.enabled.size) { state.ticking = false; return false; }
      const cam = camera();
      const keyBase = cacheKey(cam);
      let pending = false, drew = false;
      const deadline = performance.now() + SLICE_MS;
      for (const id of [...state.enabled]) {
        const entry = state.layers.get(id);
        if (!entry || entry.status !== 'chargée' || entry.zone) continue;
        if (entry.flux) scheduleFlux(id, entry, cam);
        let alpha = 1;
        if (id === HEAT_LAYER_ID) {
          const fade = heatOpacity(cam.zoom);
          if (fade <= 0 && !state.dvfAsked) continue;
          alpha = state.dvfAsked ? Math.max(HEAT_ASKED_ALPHA, fade) : fade;
        } else if (POINT_LAYERS.has(id)) {
          const fade = cadastreOpacity(cam.zoom);
          if (fade <= 0 && !state.askedPoints.has(id)) continue;
          alpha = state.askedPoints.has(id) ? Math.max(CADASTRE_ASKED_ALPHA, fade) : fade;
          if (alpha <= 0) continue;
        }
        const job = state.caches.get(id);
        if (!job || job.done || !job.key || !job.key.startsWith(keyBase + '|')) continue;
        const left = deadline - performance.now();
        if (left > 0) step(job, left);
        if (!job.done) pending = true;
        if (job.dirty) {
          const sx = job.canvas.width / cam.W, sy = job.canvas.height / cam.H;
          const x0 = Math.max(0, Math.floor(job.dirty[0])), y0 = Math.max(0, Math.floor(job.dirty[1]));
          const x1 = Math.min(cam.W, Math.ceil(job.dirty[2])), y1 = Math.min(cam.H, Math.ceil(job.dirty[3]));
          if (x1 > x0 && y1 > y0) {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.drawImage(job.canvas, x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy, x0, y0, x1 - x0, y1 - y0);
            ctx.restore();
            drew = true;
          }
          job.dirty = null;
        }
      }
      state.ticking = pending;
      updateMetricsLive();
      if (!pending && drew && !state.finalPending) {
        state.finalPending = true;
        const finish = () => {
          state.finalPending = false;
          if (typeof window.ATLAS_REDRAW === 'function') window.ATLAS_REDRAW();
          else window.render?.();
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish);
        else setTimeout(finish, 0);
      }
      return drew;
    } catch (error) {
      console.warn('ATLAS_LIVE', error);
      state.ticking = false;
      return false;
    }
  }

  /* ---------- état affiché ---------- */
  function setStatus() {
    try { window.ATLAS_CARTO_UI?.refresh?.(); } catch (error) { /* panneau non monté */ }
    const hasDvf = themed()?.id==='fr-dvf-sales';
    const live = $('statusMetier');
    if (live) live.textContent = hasDvf ? 'METIER · DVF RÉELLE' : 'METIER · DONNÉES RÉELLES';
    const base = $('timeBase');
    if (base) base.textContent = state.enabled.size ? '2026 / RÉEL' : '2026 / DEMO';
  }

  function legendFor(id) {
    const entry = state.layers.get(id);
    if (!entry) return null;
    if (entry.derived) {
      return {
        title: `${entry.desc.label || id} · point dérivé`,
        unit: entry.desc.unit || '',
        min: 1,
        max: entry.records.reduce((m,p)=>Math.max(m,Number(p.count)||0),1),
        note: entry.derived.note || `${nf.format(entry.derived.placed || entry.records.length)} ${entry.desc.unit || 'objets'} sur ${nf.format(entry.derived.total || entry.count)} · ${entry.records.length} points dérivés · ${entry.derived.method}`,
        status: `${nf.format(entry.records.length)} points dérivés`
      };
    }
    if (id === 'fr-dvf-sales') {
      const range = (entry.range ??= priceRange(entry.records));
      if (!range) return null;
      return {
        title: 'Prix au m² · DVF · réel',
        unit: '€/m²',
        min: Math.round(range.p05 * 10) / 10,
        max: Math.round(range.p95),
        note: `DVF réelle · ${nf.format(entry.records.length)} mailles de 0,05° · ${nf.format(entry.count)} ventes · p05 ${nf.format(Math.round(range.p05 * 10) / 10)} €/m² · p95 ${nf.format(Math.round(range.p95))} €/m²`,
        status: `${nf.format(entry.records.length)} mailles · statique`
      };
    }
    if (id === 'fr-ban-adresses') {
      return {
        title: 'Adresses BAN · mailles réel',
        unit: 'adresses',
        min: 1,
        max: entry.records.reduce((m,p)=>Math.max(m,Number(p.count)||0),0),
        note: `BAN réelle · ${nf.format(entry.records.length)} mailles · ${nf.format(entry.count)} adresses`,
        status: `${nf.format(entry.records.length)} mailles · statique`
      };
    }
    const fluxColor = window.ATLAS_ZONE_FLUX?.color?.(id) || window.ATLAS_WFS_FLUX?.color?.(id) || null;
    if (id === 'fr-population-communes') {
      const range = entry.popRange ??= populationRange(entry.records);
      return {
        title: `${entry.desc.label || 'Population légale par commune'} · cercles proportionnels`,
        unit: 'habitants',
        min: range.min,
        max: range.max,
        color: fluxColor,
        type: 'proportional-circles',
        scale: true,
        note: `INSEE Melodi · ${nf.format(entry.records.length)} commune(s) · ${nf.format(entry.count ?? entry.records.length)} habitants au total · rayon proportionnel à la population (min ${nf.format(range.min)} · max ${nf.format(range.max)} hab.)`,
        status: `${nf.format(entry.records.length)} cercles proportionnels`
      };
    }
    if (id === 'fr-entreprises' || id === 'fr-permis-construire') {
      const isPermis = id === 'fr-permis-construire';
      const loc = entry.fluxMeta?.localization;
      const locText = isPermis && loc
        ? ` · localisation ${nf.format(loc.localized)}/${nf.format(loc.total)} (${loc.rate != null ? `${(loc.rate * 100).toFixed(1)} %` : '—'}) · source=${nf.format(loc.byMethod?.source || 0)}, BAN=${nf.format(loc.byMethod?.ban || 0)}, cadastre=${nf.format(loc.byMethod?.cadastre || 0)}, géocodage=${nf.format(loc.byMethod?.geocode || 0)}`
        : '';
      return {
        title: `${entry.desc.label || id} · points`,
        unit: entry.desc.unit || (isPermis ? 'autorisations' : 'établissements'),
        min: 1,
        max: Math.max(1, entry.records.length),
        color: fluxColor,
        type: isPermis ? 'points-square' : 'points-circle',
        scale: false,
        note: `${entry.desc.label || id} · ${nf.format(entry.records.length)} ${isPermis ? 'autorisation(s) localisée(s)' : 'établissement(s) actif(s)'}${locText}`,
        status: `${nf.format(entry.records.length)} points${isPermis && loc ? ` · ${nf.format(loc.localized)}/${nf.format(loc.total)} localisés` : ''}`
      };
    }
    return {
      title: entry.desc.label || id,
      unit: entry.desc.unit || '',
      min: 0,
      max: entry.records.length,
      note: `${entry.desc.label || id} · ${nf.format(entry.count)} objets · ${entry.kind === 'points' ? 'points' : 'tracés en polyligne'}`,
      status: `${nf.format(entry.records.length)} éléments`
    };
  }

  /* ---------- état de lecture complète PLU (serveur) ---------- */
  const pluDate = (iso) => (iso ? new Date(iso).toLocaleString('fr-FR') : '—');
  const pluLayerState = (id) => (state.pluRead?.layers || []).find((l) => l.id === id) || null;
  function pluStateLine(l) {
    const nbval = l.nbval ? ` · nbval ${nf.format(l.nbval.valides || 0)}/${nf.format(l.nbval.tirages || 0)}` : '';
    const blocages = (l.blocages || []).length
      ? `<small class="muted">Blocages : ${(l.blocages || []).slice(0, 4).map((b) => `${esc(nf.format(b.entites || 0))} entité(s) ${esc(b.debut)}–${esc(b.fin)} (${esc(b.raison || 'illisible')})`).join(' · ')}</small>`
      : '';
    return `<small class="muted">annoncé ${nf.format(l.annonce || 0)} · lu ${nf.format(l.lu || 0)} · échecs ${nf.format(l.echecs || 0)} · ${esc(l.statut || '—')} · lecture ${esc(pluDate(l.dateLecture || l.dateFin))}${esc(nbval)}</small>${blocages}`;
  }
  function pluReadPanel() {
    if (!state.pluRead) return '<div id="pluReadState" class="item"><small class="muted">Lecture complète PLU : état serveur indisponible.</small></div>';
    const data = state.pluRead;
    const lignes = (data.layers || []).map((l) => `<div class="item"><div class="t"><span>${esc(l.label || l.id)}</span><small>${esc(l.id)}</small></div>${pluStateLine(l)}</div>`).join('');
    const communes = data.communes?.indexees != null
      ? `${nf.format(data.communes.indexees)} commune(s) indexée(s) · ${nf.format(data.communes.nonLues ?? 0)} non lue(s)`
      : 'index des communes non chargé';
    return `<div id="pluReadState" style="margin:10px 0 14px"><h3 style="margin:0 0 4px">Lecture complète PLU — état serveur</h3><p class="muted" style="margin:0 0 6px">${esc(data.statut || '—')} · révision ${esc(data.revision ?? '—')} · mis à jour ${esc(pluDate(data.updatedAt))} · ${esc(communes)}</p>${lignes}<p class="muted" style="margin:4px 0 0">${esc(data.methode || '')}</p></div>`;
  }

  function placeSheetSourcesPanel() {
    const rows = window.ATLAS_PLACE_SHEET?.sources?.() || [];
    if (!rows.length) return '';
    const lignes = rows.map((s) => `<div class="item"><div class="t"><span>${esc(s.label || s.id)}</span><small>${esc(s.family || '')}</small></div><small>${esc(s.status || 'branché')} · ${esc(s.cadence || 'à la demande')}${s.count != null ? ' · ' + nf.format(s.count) : ''}${s.lastReadAt ? ' · lu ' + esc(new Date(s.lastReadAt).toLocaleString('fr-FR')) : ''}${s.url ? ' · <a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">source ↗</a>' : ''}</small>${s.detail ? `<small class="muted">${esc(s.detail)}</small>` : ''}</div>`).join('');
    return `<div id="placeSheetSources" style="margin:10px 0 14px"><h3 style="margin:0 0 4px">Sources de la fiche de lieu — flux branchés</h3><p class="muted" style="margin:0 0 6px">${rows.length} flux enregistrés pour les fiches de lieu (catégories En direct, Identité, Histoire, Actualités, Autour, Liens).</p>${lignes}</div>`;
  }

  /* ---------- catalogue cliquable (les 126 relevés) ---------- */
  function row(entry) {
    const on = state.enabled.has(entry.id);
    const loaded = state.layers.get(entry.id);
    const derived = loaded && loaded.derived;
    const plu = pluLayerState(entry.id);
    return `<div class="item"><div class="t"><span>${esc(entry.label || entry.id)}</span><button data-live="${esc(entry.id)}">${on ? 'Masquer' : 'Afficher'}</button></div><small>${esc(entry.id)} · ${nf.format(entry.count || 0)} ${esc(entry.unit || 'objets')} · ${bytes(entry.bytes)} · ${entry.readAt ? new Date(entry.readAt).toLocaleString('fr-FR') : 'date inconnue'}</small>${plu ? pluStateLine(plu) : ''}${derived ? `<small class="muted">${esc(derived.note || derived.method)}</small>` : ''}</div>`;
  }

  let openCatalogRender = null;
  function openCatalog() {
    window.ATLAS_LOAD_OPEN_BASES?.();
    ensurePluReadState();
    const total = state.catalog.reduce((s, d) => s + (d.bytes || 0), 0);
    const el = panel('live-sources', 'Sources réelles', `<h2>${state.catalog.length} relevés Sextant</h2>
      <p class="muted">Chaque ligne est un fichier de <code>public/data/layers</code>. Le compteur est le nombre d'objets lus par le serveur. ${bytes(total)} au total.</p>
      ${pluReadPanel()}
      ${placeSheetSourcesPanel()}
      <input id="liveSearch" placeholder="Filtrer par nom ou identifiant">
      <div id="liveRows" class="scroll"></div>`);
    const render = () => {
      const q = ($('liveSearch').value || '').toLowerCase();
      const list = state.catalog.filter((d) => !q || `${d.id} ${d.label}`.toLowerCase().includes(q));
      $('liveRows').innerHTML = list.map(row).join('') || '<p class="muted">Aucun relevé.</p>';
      $('liveRows').querySelectorAll('[data-live]').forEach((b) => {
        b.onclick = () => toggle(b.dataset.live, true).then(() => { render(); refreshTray(); });
      });
    };
    $('liveSearch').oninput = render;
    openCatalogRender = () => {
      if ($('liveRows')) render();
      else openCatalogRender = null;
    };
    render();
    return el;
  }

  // Tous les relevés sont des lignes de la liste unique : aucun catalogue
  // intermédiaire. Les neuf couches principales passent en tête.
  function refreshTray() {
    const rows = $('liveTray');
    if (!rows) return;
    const main = ['fr-dvf-sales', 'france-georisques', 'fr-georisques-risks', 'fr-ban-adresses', 'fr-entreprises', 'fr-population-communes', 'fr-permis-construire', 'canals', 'rivers', 'lakes', 'trajets', 'france-rail', 'lignes-france-waterways', 'lignes-france-lakes', 'lignes-france-roads', 'lignes-france-limites', 'lignes-france-limites-regions', 'lignes-france-limites-epci', 'lignes-france-limites-communes'];
    const known = new Set(state.catalog.map((d) => d.id));
    const ordered = [...main.filter((id) => !known.size || known.has(id)), ...state.catalog.map((d) => d.id).filter((id) => !main.includes(id))];
    const ids = ordered.length ? ordered : main;
    rows.innerHTML = ids.map((id) => {
      const d = state.catalog.find((x) => x.id === id) || { id, label: id };
      const e = state.layers.get(id);
      const on = state.enabled.has(id);
      const zoneText = e?.zone ? (e.zoneStats ? `${nf.format(e.zoneStats.nbvalTotal)} nbval · ${e.zoneStats.mode === 'heatmap' ? 'zones' : 'détail'}` : (state.zones.get(id)?.error ? 'échec zones' : 'zones…')) : null;
      const stateText = e ? (e.status === 'chargée'
        ? (e.saturated
            ? `${e.message || 'source saturée'} · ${nf.format(e.objectsRead ?? e.count ?? 0)} lus${e.expected != null ? ` / ${nf.format(e.expected)}` : ''}`
            : e.transitoire
              ? `${e.message || `reprise dans ${e.retryAfterSeconds || 2} s`} · ${nf.format(e.objectsRead ?? e.count ?? 0)}${e.expected != null ? ` / ${nf.format(e.expected)}` : ''} lus`
              : e.streaming
                ? (e.expected != null
                    ? `${nf.format(e.objectsRead ?? e.count ?? 0)} / ${nf.format(e.expected)} lus`
                    : `chargement… ${nf.format(e.objectsRead ?? e.count ?? 0)} lus`)
                : (e.error
                    ? `échec · ${String(e.error).slice(0, 160)}`
                    : (e.missing ? 'partiel' : (zoneText || nf.format(e.count)))))
        : e.status === 'échec' ? (e.error ? `échec · ${e.error}` : 'échec')
        : e.status === 'attente' ? (e.message || `réessai dans ${e.retryAfterSeconds || 5} s`)
        : 'chargement…') : (on ? 'chargement…' : '—');
      const swatch = window.ATLAS_ZONE_FLUX?.color?.(id) || window.ATLAS_WFS_FLUX?.color?.(id) || window.ATLAS_OPEN_BASES?.color?.(id) || (id === 'fr-dvf-sales' ? '#dcf587' : id === 'france-georisques' || id === 'fr-georisques-risks' ? '#e26b5c' : '#7ee0c8');
      const row = `<label class="layer"><input type="checkbox" data-live="${id}" ${on ? 'checked' : ''}><i class="swatch" style="background:${esc(swatch)}"></i>${esc(d.label || id)}<small>${stateText}</small></label>`;
      if (!window.ATLAS_ZONE_FLUX?.has?.(id) && !e?.zone) return row;
      return `<div class="zr-layer-row">${row}<button class="zr-open" data-open-zone-results="${esc(id)}" title="Résultats par zone : liste, filtres, export, tournée">Résultats</button></div>`;
    }).join('');
    rows.querySelectorAll('[data-live]').forEach((input) => {
      input.onchange = () => toggle(input.dataset.live, true).then(refreshTray);
    });
    rows.querySelectorAll('[data-open-zone-results]').forEach((button) => {
      button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        window.ATLAS_ZONE_RESULTS?.open?.(button.dataset.openZoneResults);
      };
    });
    window.ATLAS_LAYERS_SEARCH?.apply?.();
  }

  // `fromUser` : la case ou le catalogue. Une activation automatique (app.js au
  // zoom rue) ne compte pas comme une demande, sinon rien ne se retirerait.
  async function toggle(id, fromUser = false) {
    if (state.enabled.has(id)) {
      state.enabled.delete(id); release(id);
      const retryTimer = state.fluxRetries.get(id);
      if (retryTimer) { clearTimeout(retryTimer); state.fluxRetries.delete(id); }
      state.fluxAttempts.delete(id);
      refreshTray();
      setStatus();
      window.render?.();
      window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
      return;
    }
    state.enabled.add(id);
    // Rallumée à la main : elle reste, même au zoom rue.
    if (fromUser && id === HEAT_LAYER_ID) state.dvfAsked = true;
    if (fromUser && POINT_LAYERS.has(id)) state.askedPoints.add(id);
    refreshTray();
    try {
      const weight = state.weights.get(id);
      const zoneFlux = window.ATLAS_ZONE_FLUX;
      const useZoneFlux = zoneFlux?.has?.(id) && zoneFlux.use?.(id, camera());
      if (weight?.zoneCapable && !useZoneFlux) {
        const entry = await ensureZoneEntry(id);
        scheduleZones(id, state.zones.get(id), camera());
        if (typeof toast === 'function') toast(`${entry.desc.label || id} · heatmap par zones (nbval exact)`);
      } else {
        const result = await load(id);
        if(result.missing) window.toast?.('Couche partielle · '+result.missing+' morceaux manquants');
        else if (typeof toast === 'function') {
          const loaded = state.layers.get(id);
          const adapter = window.ATLAS_WFS_FLUX?.has?.(id) ? window.ATLAS_WFS_FLUX : zoneFlux?.has?.(id) ? zoneFlux : null;
          const fluxStatus = loaded?.flux ? adapter?.statusText?.(loaded) : '';
          toast(`${(loaded.desc.label || id)} · ${nf.format(loaded.count)} objets réels${fluxStatus ? ' · ' + fluxStatus : ''}`);
        }
      }
    } catch (error) {
      if (state.layers.get(id)?.status === 'échec' || (state.weights.get(id)?.zoneCapable && !(window.ATLAS_ZONE_FLUX?.has?.(id) && window.ATLAS_ZONE_FLUX.use?.(id, camera())))) { state.enabled.delete(id); release(id); }
      if (typeof toast === 'function') toast(`Échec ${id} : ${error.message}`);
    }
    setStatus();
    refreshTray();
    window.render?.();
  }

  /* ---------- recherche BAN officielle ---------- */
  async function banSearch(query) {
    const res = await fetch(`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(query)}&limit=6`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).features || [];
  }

  function showBan(features) {
    const root = $('results');
    if (!root || !features.length) return;
    const html = features.map((f, i) => `<button class="result" data-ban="${i}"><span>${esc(f.properties.label)}</span><small>BAN</small></button>`).join('');
    root.insertAdjacentHTML('beforeend', html);
    root.querySelectorAll('[data-ban]').forEach((b) => {
      b.onclick = () => {
        const f = features[+b.dataset.ban];
        const lat = f.geometry.coordinates[1], lon = f.geometry.coordinates[0];
        if (typeof focus === 'function') focus({ id: 'ban-' + f.properties.id, name: f.properties.label, lat, lon, kind: 'city' }, 6);
        root.classList.remove('open');
      };
    });
  }

  function askBan(text) {
    const q = String(text || '').trim();
    if (q.length < 3) return;
    banSearch(q).then(showBan).catch((error) => {
      if (typeof toast === 'function') toast(`BAN ${q} : ${error.message}`);
    });
  }

  function wireSearch() {
    const base = window.search;
    if (typeof base === 'function' && !base.__live) {
      const wrapped = function (query) {
        base(query);
        askBan(query);
      };
      wrapped.__live = true;
      window.search = wrapped;
    }
    // La touche Entrée du champ ne passe pas par window.search dans ce front :
    // on écoute le champ pour que la recherche BAN parte aussi de là.
    const input = $('search');
    if (input && !input.__live) {
      input.__live = true;
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') askBan(input.value);
      });
    }
  }

  /* ---------- montage ---------- */
  function mountTray() {
    const tray = document.querySelector('#edgeLayers .tray');
    if (!tray || $('liveTray')) return;
    const block = document.createElement('div');
    block.innerHTML = '<h3 style="margin-top:10px">Couches réelles</h3><div id="liveTray"></div>';
    tray.append(block);
    refreshTray();
  }

  const api = {
    pick,
    load,
    /** Épingle la bbox exacte d'une action IA pour une couche (même total chat/carte/fiche). */
    pinFluxBBox(id, bbox) {
      const parts = (Array.isArray(bbox) ? bbox : String(bbox || '').split(',')).map(Number);
      if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return false;
      state.fluxPins?.set?.(id, parts);
      const entry = state.layers.get(id);
      if (entry) entry.fluxKey = '';
      const current = state.fluxLoads.get(id);
      if (current?.timer) clearTimeout(current.timer);
      state.fluxLoads.delete(id);
      return true;
    },
    clearFluxBBox(id) {
      const had = state.fluxPins?.delete?.(id) || false;
      const entry = state.layers.get(id);
      if (had && entry) entry.fluxKey = '';
      return had;
    },
    drawIncremental,
    toggle,
    open: openCatalog,
    enabledIds: () => [...state.enabled],
    thematicId: () => themed()?.id || null,
    setThematic(id) {
      if (id!=null && (!state.enabled.has(id)||!api.samples(id)?.length)) return false;
      state.theme=id;
      state.carto=null;
      setStatus();
      window.render?.();
      return true;
    },
    isOn: (id) => state.enabled.has(id),
    /** Opacité de la chaleur DVF à un zoom donné (1 = rendu d'origine). */
    heatOpacity: (zoom) => heatOpacity(zoom),
    heatRetired: () => state.heatRetired === true,
    heatAsked: () => state.dvfAsked === true,
    /** Opacité des points cadastraux à un zoom donné (1 = rendu d'origine). */
    cadastreOpacity: (zoom) => cadastreOpacity(zoom),
    pointsRetired: (id) => state.retiredPoints.has(id),
    pointsAsked: (id) => state.askedPoints.has(id),
    cadastreRetired: () => state.retiredPoints.has(CADASTRE_LAYER_ID),
    cadastreAsked: () => state.askedPoints.has(CADASTRE_LAYER_ID),
    realParcelsDrawn,
    hasReal: () => state.enabled.size > 0 || state.external.size > 0,
    setExternal(id, points, options = {}) {
      const list = (points || []).filter(validPoint);
      const lines = (Array.isArray(options.lines) ? options.lines : [])
        .map((line) => (Array.isArray(line) ? line : [])
          .map((q) => (Array.isArray(q) ? { lon: Number(q[0]), lat: Number(q[1]) } : { lon: Number(q?.lon), lat: Number(q?.lat) }))
          .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)))
        .filter((line) => line.length >= 2);
      const lineMeta = Array.isArray(options.lineMeta) ? options.lineMeta : [];
      const alpha = Number.isFinite(Number(options.alpha)) ? Math.max(0.05, Math.min(1, Number(options.alpha))) : 1;
      if (!list.length && !lines.length) state.external.delete(id);
      else state.external.set(id, { id,desc:options,loadedAt:Date.now(),points: list, lines, lineMeta, closed: Boolean(options.closed), color: options.color, label: options.label || id, alpha });
      window.render?.();
      return list.length + lines.length;
    },
    externalCount: () => [...state.external.values()].reduce((s, e) => s + e.points.length + (e.lines?.length || 0), 0),
    aggregatedFrom: () => state.cartoFrom || 0,
    cartoPoints() {
      // Public multi-series export. The renderer requests a single named surface.
      const primary=themed();
      const rows=api.surfacePoints();
      if(!primary||state.enabled.size<2)return rows;
      const out=rows.slice();
      for(const id of state.enabled){
        const e=state.layers.get(id);
        if(!e||e===primary||e.kind!=='points'||e.missing)continue;
        for(const p of api.surfacePoints(e))out.push(p);
      }
      return out;
    },
    surfacePoints(independent) {
      // A thematic surface has exactly one source, timestamp and metric.
      // Other enabled layers keep their separate point/line canvases.
      const entry=independent||themed();
      if(!entry){state.cartoFrom=0;return []}
      if(state.carto?.entry===entry)return state.carto.points;
      const {id,records,desc}=entry;
      const prices=id==='fr-dvf-sales'||(desc.unit==='€/m²'&&records.some(p=>p.prixM2!=null));
      const population=id==='fr-population-communes';
      const source=desc.label||id,unit=prices?'€/m²':population?'habitants':desc.unit||'objets';
      const measurements=!prices && records.some(p=>p?.count==null && p?.value!=null);
      const out=[], bins=records.length>60000 && !measurements ? new Map() : null;
      let n=0;
      for(const p of records){
        if(!validPoint(p)) continue;
        const lat=+p.lat,lon=+p.lon;
        const value=prices?dvfValue(p):population?Number(p.properties?.population??p.count??p.value??1):Number(p.count??p.value??1);
        if(!Number.isFinite(value))continue;
        n++;
        if(!bins) {
          out.push({id:id+':'+n,name:p.title||p.label||source,lat,lon,value,kind:'live',nature:'real',source,unit});
          continue;
        }
        const key=Math.round(lat*4)+':'+Math.round(lon*4);
        let b=bins.get(key);
        if(!b){b={lat:0,lon:0,v:0,n:0};bins.set(key,b)}
        b.lat+=lat;b.lon+=lon;b.v+=value;b.n++;
      }
      if(bins)for(const [key,b] of bins)out.push({
        id:id+':cell:'+key,name:nf.format(b.n)+' points agrégés',
        lat:b.lat/b.n,lon:b.lon/b.n,value:prices?b.v/b.n:b.v,
        kind:'live',nature:'real',source,unit,aggregated:b.n
      });
      if(independent)return out;
      state.cartoFrom=bins?n:0;
      state.carto={entry,points:out};
      return out;
    },
    label() {
      // Les compteurs affichés sont ceux des fichiers réellement chargés, pas
      // les totaux déclarés de l'index : la ligne sous le titre ne mélange plus
      // un total de démonstration avec les couches réelles.
      let loaded = 0;
      let layers = 0;
      let zoneCount = 0;
      let zoneLayers = 0;
      for (const id of state.enabled) {
        const entry = state.layers.get(id);
        if (!entry || entry.status !== 'chargée') continue;
        layers += 1;
        if (entry.zone) {
          zoneLayers += 1;
          zoneCount += entry.zoneStats?.zones || 0;
          loaded += entry.zoneStats?.nbvalTotal || 0;
        } else loaded += Array.isArray(entry.records) ? entry.records.length : 0;
      }
      const posed = [...state.external.values()].reduce((sum, item) => sum + item.points.length + (item.lines?.length || 0), 0);
      const catalogues = state.external.size;
      const zoneText = zoneLayers ? ` · ${nf.format(zoneCount)} zones nbval` : '';
      return `${nf.format(layers)} couche${layers > 1 ? 's' : ''} réelle${layers > 1 ? 's' : ''} · ${nf.format(loaded)} objets ${zoneLayers ? 'nbval agrégés' : 'chargés'}${zoneText}` +
        (posed ? ` · ${nf.format(posed)} élément${posed > 1 ? 's' : ''} posé${posed > 1 ? 's' : ''} (${nf.format(catalogues)} entrée${catalogues > 1 ? 's' : ''} de catalogue)` : '');
    },
    entry: (id) => state.layers.get(id) || null,
    style(id) {
      const e = state.layers.get(id);
      if (!e) return null;
      const color = window.ATLAS_ZONE_FLUX?.color?.(id) || window.ATLAS_WFS_FLUX?.color?.(id) || window.ATLAS_OPEN_BASES?.color?.(id) || null;
      const marker = id === 'fr-population-communes' ? 'proportional-circle' : id === 'fr-entreprises' ? 'circle' : id === 'fr-permis-construire' ? 'square' : 'square';
      return { id, color, marker, geometry: e.kind, legend: legendFor(id) };
    },
    zoneFilters: (id) => state.zoneFilters.get(id) || null,
    async setZoneFilters(id, filters = {}) {
      const clean = {
        naf: filters.naf != null ? String(filters.naf).trim() : '',
        effectif: filters.effectif != null ? String(filters.effectif).trim() : '',
      };
      const active = clean.naf || clean.effectif ? clean : null;
      if (active) state.zoneFilters.set(id, active);
      else state.zoneFilters.delete(id);
      const zoneFlux = window.ATLAS_ZONE_FLUX;
      const entry = state.layers.get(id);
      if (!zoneFlux?.has?.(id) || !entry || !state.enabled.has(id)) {
        window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
        return null;
      }
      const cam = camera();
      const key = zoneFlux.viewKey(id, cam, active);
      try {
        const snapshot = await zoneFlux.read(id, cam, { filters: active || {} });
        const live = state.layers.get(id);
        if (!live || !state.enabled.has(id)) return null;
        live.records = snapshot.records || [];
        live.count = snapshot.count ?? live.records.length;
        live.kind = snapshot.kind || live.kind;
        live.fluxMeta = snapshot.meta || null;
        live.fluxKey = key;
        live.error = null;
        live.loadedAt = Date.now();
        state.layers.set(id, live);
        release(id);
        setStatus();
        refreshTray();
        window.render?.();
        window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
        return snapshot;
      } catch (error) {
        const live = state.layers.get(id);
        if (live) {
          live.fluxKey = key;
          live.error = String(error.message || error);
          live.fluxMeta = { ...(live.fluxMeta || {}), blocked: error.blocked || null };
          state.layers.set(id, live);
        }
        refreshTray();
        window.render?.();
        window.ATLAS_ZONE_RESULTS?.entryChanged?.(id);
        return null;
      }
    },
    catalog: () => state.catalog.slice(),
    inventory: () => state.inventory,
    zones: (id) => state.zones.get(id)?.data || null,
    zoneError: (id) => state.zones.get(id)?.error || null,
    isHeavy: (id) => Boolean(state.weights.get(id)?.heavy),
    isZoneLayer: (id) => Boolean(state.weights.get(id)?.zoneCapable),
    pluReadState: () => state.pluRead,
    inspect(id) {
      const e = state.layers.get(id);
      return {provider:e?.provider,license:e?.license,attribution:e?.attribution,sourceUrl:e?.sourceUrl,loading:state.loading.has(id), status:e?.status, error:e?.error, missing:e?.missing||0,
        size:e?.records.length, type:e?.kind, derived:Boolean(e?.derived), at:e?.desc.readAt??e?.readAt};
    },
    samples(id) {
      const e=state.layers.get(id);
      return e?.status==='chargée' && e.kind==='points' && !e.missing ? e.records : null;
    },
    legend: () => {
      const e=themed();
      if(!e)return null;
      if(e.zone)return zoneLegend(e);
      const points=api.surfacePoints();
      if(!points.length)return null;
      if(state.carto.legend)return state.carto.legend;
      const legend=legendFor(e.id);
      if(!legend)return null;
      if(e.id!=='fr-dvf-sales'&&legend.scale!==false){
        let min=Infinity,max=-Infinity;
        for(const p of points){min=Math.min(min,p.value);max=Math.max(max,p.value)}
        legend.min=min;legend.max=max;
      }
      if(state.cartoFrom)legend.note+=' · 0,25° · '+(e.id==='fr-dvf-sales'?'moyenne des prix des mailles':'somme des effectifs');
      return state.carto.legend=legend;
    },
    draw(ctx) {
      try {
        drawLayers(ctx);
      } catch (error) {
        console.warn('ATLAS_LIVE', error);
      }
    },
    count(id) {
      const e = state.layers.get(id);
      return e ? e.count : 0;
    },
    wantsFrame: () => state.ticking,
    progress(id) {
      const job = state.caches.get(id);
      const entry = state.layers.get(id);
      if (!job) return null;
      return { drawn: job.drawn, total: entry ? entry.records.length : 0, done: job.done };
    },
    refreshCatalog() {
      state.catalog = mergedCatalog();
      refreshTray();
      setStatus();
      openCatalogRender?.();
      return state.catalog.length;
    }
  };

  function mergedCatalog() {
    const base = [...(state.repoCatalog || [])];
    const seen = new Set(base.map((entry) => entry.id));
    const extras = [
      ...(window.ATLAS_OPEN_BASES?.catalog?.() || []),
      ...(window.ATLAS_WFS_FLUX?.catalog?.() || []),
      ...(window.ATLAS_ZONE_FLUX?.catalog?.() || []),
    ];
    for (const entry of extras) {
      if (!entry?.id || seen.has(entry.id)) continue;
      seen.add(entry.id);
      base.push(entry);
    }
    return base;
  }

  window.ATLAS_LIVE = api;

  let pluStatePromise = null;
  async function loadPluReadState() {
    try {
      const res = await fetch(PLU_STATE_URL, { cache: 'no-store' });
      if (res.ok) state.pluRead = await res.json();
    } catch (error) {
      console.warn('ATLAS_LIVE état PLU', error);
    }
  }
  function ensurePluReadState() {
    if (state.pluRead) return Promise.resolve(state.pluRead);
    if (!pluStatePromise) pluStatePromise = loadPluReadState().then(() => {
      if (state.pluRead) refreshTray();
      return state.pluRead;
    });
    return pluStatePromise;
  }

  const boot = async () => {
    try {
      const [res, invRes] = await Promise.all([
        fetch(CATALOG_URL, { cache: 'no-cache' }),
        fetch('/data/atlas-zones/inventory.json', { cache: 'no-cache' }).catch(() => null)
      ]);
      const data = await res.json();
      // Une seule liste : les relevés du dépôt et les bases ouvertes lues en
      // direct y figurent côte à côte, sous la même case.
      state.repoCatalog = data.layers || [];
      state.catalog = mergedCatalog();
      if (invRes?.ok) {
        state.inventory = await invRes.json();
        state.weights = new Map((state.inventory.layers || []).map((l) => [l.id, l]));
      }
    } catch (error) {
      console.warn('ATLAS_LIVE catalogue', error);
      state.catalog = mergedCatalog();
    }
    state.ready = true;
    mountTray();
    wireSearch();
    // L'état PLU (351 Ko décodé) attend l'ouverture du tiroir Couches.
    const edge = document.querySelector('#edgeLayers');
    if (edge && typeof edge.addEventListener === 'function') {
      const warm = () => { ensurePluReadState(); };
      edge.addEventListener('click', warm, { capture: true });
      edge.addEventListener('focusin', warm, { capture: true });
    }
    setStatus();
    // Aucune couche lourde n'est chargée à l'ouverture : la heatmap par zones
    // ne part que quand l'utilisateur active une couche.
    refreshTray();
    window.render?.();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
