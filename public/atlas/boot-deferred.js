/* ATLAS — chargement différé des styles, scripts et bases ouvertes.
 *
 * Le document ne porte que les styles critiques ; les feuilles secondaires
 * (pensées pour les panneaux et ateliers) sont chargées après la première
 * image, et les scripts cœur plus les modules différés partent à l'événement
 * load puis au premier temps libre (requestIdleCallback, sinon minuterie
 * courte), dans l'ordre d'origine. Les scripts sont insérés avec async=false :
 * le réseau les télécharge en parallèle et le navigateur les exécute dans
 * l'ordre, sans retarder le premier rendu, DCL ni load.
 * Les bases ouvertes (85 fichiers) ne partent qu'à la première demande
 * (tiroir Couches, recherche de couches, catalogue ou restauration de scène).
 */
(function () {
  'use strict';

  const loaded = new Map();
  const styled = new Set();

  function loadStyle(href) {
    if (!href || styled.has(href)) return;
    styled.add(href);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  }

  function styleHref(pattern) {
    for (const placeholder of document.querySelectorAll('link[rel="atlas-stylesheet"][href]')) {
      const href = placeholder.getAttribute('href');
      if (href && pattern.test(href)) return href;
    }
    return null;
  }

  function loadStyles() {
    for (const placeholder of document.querySelectorAll('link[rel="atlas-stylesheet"][href]')) {
      const href = placeholder.getAttribute('href');
      if (!href || /\/ai-workspace\.css(\?|$)/.test(href)) continue;
      loadStyle(href);
    }
  }

  function coreSources() {
    return [...document.querySelectorAll('script[type="text/plain"][src^="/atlas/"]')]
      .map((placeholder) => placeholder.getAttribute('src'))
      .filter(Boolean);
  }

  function loadSources(sources, version = '') {
    return Promise.all(sources.map((source) => {
      const src = typeof source === 'string'
        ? (/^(\/|https?:)/.test(source) ? source : '/atlas/' + source + (version ? '?' + version : ''))
        : source.src;
      if (loaded.has(src)) return loaded.get(src);
      const promise = new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = false;
        script.onload = () => resolve(true);
        script.onerror = () => {
          console.warn('ATLAS script différé introuvable', src);
          resolve(false);
        };
        document.head.append(script);
      });
      loaded.set(src, promise);
      return promise;
    }));
  }

  function list(files) {
    return files.map((src) => '/atlas/' + src);
  }

  let placePromise = null, optionalPromise = null, aiPromise = null;
  function loadPlace() {
    if (!placePromise) placePromise = loadSources(LAZY_PLACE);
    return placePromise;
  }
  function loadOptional() {
    if (!optionalPromise) optionalPromise = loadSources(LAZY_OPTIONAL);
    return optionalPromise;
  }
  function loadAI() {
    if (!aiPromise) {
      const href = styleHref(/\/ai-workspace\.css(\?|$)/);
      if (href) loadStyle(href);
      aiPromise = loadSources(LAZY_AI);
    }
    return aiPromise;
  }

  function installLazyAI() {
    const current = window.aiPanel;
    if (typeof current === 'function' && !current.__atlasLazyAI) {
      const wrapped = function (pref = '') {
        if (window.ATLAS_AI_WORKSPACE) return window.ATLAS_AI_WORKSPACE.open(pref);
        return loadAI().then(() => window.ATLAS_AI_WORKSPACE?.open(pref));
      };
      wrapped.__atlasLazyAI = true;
      window.aiPanel = wrapped;
    }
    const exp = window.ATLAS_EXPERIENCE;
    if (exp && typeof exp.action === 'function' && !exp.action.__atlasLazyAI) {
      const original = exp.action;
      const wrapped = function (name, payload) {
        if (name === 'ai' && !window.ATLAS_AI_WORKSPACE) {
          return loadAI().then(() => window.ATLAS_EXPERIENCE?.action?.(name, payload));
        }
        return original.call(this, name, payload);
      };
      wrapped.__atlasLazyAI = true;
      exp.action = wrapped;
    }
  }

  function bindInteraction() {
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    const trigger = () => {
      for (const type of events) document.removeEventListener(type, trigger, true);
      loadPlace();
      loadOptional();
    };
    for (const type of events) document.addEventListener(type, trigger, { capture: true, passive: true });
  }

  // Premier lot après la première image : ce qui construit le globe, le relief,
  // la cartographie et les panneaux de base. Le reste part à la première
  // interaction ou à l'ouverture de son outil (voir LAZY_PLACE / LAZY_OPTIONAL /
  // LAZY_AI), pour ne pas charger ni analyser des modules inutilisés au premier écran.
  const DEFERRED = [
    '/atlas/legacy-user-data.js?v=20261224i',
    '/atlas/legacy-spatial-data.js?v=20261224i',
    '/atlas/cartography-data.js?v=20261224i',
    '/atlas/cartography-controls.js?v=20261224i',
    '/atlas/cartography-integration.js?v=20261224i',
    '/atlas/experience-shell.js?v=20261224i',
    '/atlas/experience-workspaces.js?v=20261224i',
    '/atlas/experience-map-tools.js?v=20261224i',
    '/atlas/experience-integration.js?v=20261224i',
    '/atlas/dossier-atelier.js?v=20261224i',
    '/atlas/terrain-dem.js?v=20261224i',
    '/atlas/buildings3d.js?v=20261224i',
    '/atlas/infocards.js?v=20261224i',
    '/atlas/hub.js?v=20261224i',
    '/atlas/simulation-orchestre.js?v=20261224i',
  ];

  const LAZY_PLACE = [
    '/atlas/place-engine.js?v=20261224i',
    '/atlas/place-services.js?v=20261224i',
    '/atlas/place-layers.js?v=20261224i',
    '/atlas/place-card.js?v=20261224i',
    '/atlas/place-sheet.js?v=20261224i',
  ];

  const LAZY_OPTIONAL = [
    '/atlas/model3d.js?v=20261224i',
    '/atlas/spatial-join.js?v=20261224i',
    '/atlas/atlas-session.js?v=20261224i',
    '/atlas/connectors-layers.js?v=20261224i',
    '/atlas/insights.js?v=20261224i',
    '/atlas/geo-files.js?v=20261224i',
    '/atlas/explorer.js?v=20261224i',
    '/atlas/starnet-desk.js?v=20261224i',
    '/atlas/scenarios.js?v=20261224i',
    '/atlas/twin.js?v=20261224i',
    '/atlas/orchestrator.js?v=20261224i',
    '/atlas/collab.js?v=20261224i',
    '/atlas/market.js?v=20261224i',
    '/atlas/compute.js?v=20261224i',
    '/atlas/imagery.js?v=20261224i',
    '/atlas/reconstruction-render.js?v=20261224i',
    '/atlas/reconstruction-glb.js?v=20261224i',
    '/atlas/reconstruction-bridge.js?v=20261224i',
    '/atlas/reconstruction-events.js?v=20261224i',
    '/atlas/reconstruction-tsunamis.js?v=20261224i',
    '/atlas/reconstruction.js?v=20261224i',
  ];

  const LAZY_AI = ['/atlas/ai-workspace.js?v=20261224i'];

  const OPEN_BASES = [
    'open-bases.js?v=20261215e',
    'mcp-bases.js?v=20261216b',
    'mcp-data-gouv.js?v=20261216b',
    'mcp-open-meteo.js?v=20261216b',
    'mcp-eurostat.js?v=20261216b',
    'mcp-worldbank.js?v=20261216b',
    'mcp-openstreetmap.js?v=20261216b',
    'mcp-nws.js?v=20261216b',
    'open-bases-v2.js?v=20261216b',
    'open-bases-v2-irve.js?v=20261218a',
    'open-bases-v2-covoiturage.js?v=20261216b',
    'open-bases-v2-icpe.js?v=20261216b',
    'open-bases-v2-bruit-tri.js?v=20261216b',
    'open-bases-v2-res.js?v=20261216b',
    'open-bases-v3.js?v=20261216b',
    'open-bases-v3-bal-data-01.js?v=20261216b',
    'open-bases-v3-bal-data-02.js?v=20261216b',
    'open-bases-v3-bal-data-03.js?v=20261216b',
    'open-bases-v3-bal.js?v=20261216b',
    'open-bases-v3-rep-data-01.js?v=20261216b',
    'open-bases-v3-rep-data-02.js?v=20261216b',
    'open-bases-v3-rep-data-03.js?v=20261216b',
    'open-bases-v3-reparabilite.js?v=20261216b',
    'open-bases-v3-dur-data-01.js?v=20261216b',
    'open-bases-v3-dur-data-01-fix.js?v=20261216b',
    'open-bases-v3-dur-data-02.js?v=20261216b',
    'open-bases-v3-dur-data-03.js?v=20261216b',
    'open-bases-v3-durabilite.js?v=20261216b',
    'open-bases-v3-ree-data-01.js?v=20261216b',
    'open-bases-v3-ree-data-02.js?v=20261216b',
    'open-bases-v3-ree-data-03.js?v=20261216b',
    'open-bases-v3-ree-data-04.js?v=20261216b',
    'open-bases-v3-ree-data-05.js?v=20261216b',
    'open-bases-v3-ree-data-06.js?v=20261216b',
    'open-bases-v3-ree-data-07.js?v=20261216b',
    'open-bases-v3-ree-data-08.js?v=20261216b',
    'open-bases-v3-reemploi-helpers.js?v=20261216b',
    'open-bases-v3-reemploi.js?v=20261216b',
    'open-bases-v4.js?v=20261216b',
    'open-bases-v4-pprn-data-01.js?v=20261216b',
    'open-bases-v4-pprn-data-02.js?v=20261216b',
    'open-bases-v4-pprn-data-03.js?v=20261216b',
    'open-bases-v4-pprn-data-04.js?v=20261216b',
    'open-bases-v4-pprn-data-05.js?v=20261216b',
    'open-bases-v4-pprn-data-06.js?v=20261216b',
    'open-bases-v4-pprn-data-07.js?v=20261216b',
    'open-bases-v4-pprn-data-08.js?v=20261216b',
    'open-bases-v4-pprn-data-09.js?v=20261216b',
    'open-bases-v4-pprn-data-10.js?v=20261216b',
    'open-bases-v4-pprn-data-11.js?v=20261216b',
    'open-bases-v4-pprn.js?v=20261216b',
    'open-bases-v4-plu.js?v=20261216b',
    'open-bases-v5.js?v=20261216b',
    'open-bases-v5-gares.js?v=20261216b',
    'open-bases-v5-forets.js?v=20261216b',
    'open-bases-v5-parcs.js?v=20261216b',
    'open-bases-v5-cartes-communales.js?v=20261216b',
    'open-bases-v5-servitudes.js?v=20261216b',
    'open-bases-v6.js?v=20261216b',
    'open-bases-v6-sup-surfaces.js?v=20261216b',
    'open-bases-v6-sup-surfaces-reperes.js?v=20261216b',
    'open-bases-v6-zaer.js?v=20261216b',
    'open-bases-v6-zaer-reperes.js?v=20261216b',
    'open-bases-v7.js?v=20261216b',
    'open-bases-v8-stream.js?v=20261216b',
    'open-bases-v8.js?v=20261218a',
  ];

  let openBasesPromise = null;
  function openBases() {
    if (!openBasesPromise) {
      openBasesPromise = loadSources(list(OPEN_BASES)).then(() => {
        window.ATLAS_LIVE?.refreshCatalog?.();
      });
    }
    return openBasesPromise;
  }

  function startStyles() {
    loadStyles();
  }

  function startScripts() {
    loadSources([...coreSources(), ...DEFERRED]).then(() => {
      installLazyAI();
      bindInteraction();
    });
  }

  function whenIdle(callback) {
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback : window.requestIdleCallback;
    if (typeof idle === 'function') idle(callback, { timeout: 300 });
    else setTimeout(callback, 50);
  }

  window.ATLAS_SCRIPT_LOADER = { load: loadSources, styles: loadStyles, openBases, loadAI, loadPlace, loadOptional };
  window.ATLAS_LOAD_OPEN_BASES = openBases;
  window.ATLAS_LOAD_AI = loadAI;
  window.ATLAS_LOAD_PLACE = loadPlace;

  // Les bases ouvertes partent à la première demande locale au tiroir.
  for (const type of ['click', 'focusin', 'input']) {
    document.addEventListener(type, (event) => {
      if (event.target?.closest?.('#edgeLayers')) openBases();
    }, true);
  }

  const beginStyles = () => requestAnimationFrame(() => setTimeout(startStyles, 0));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', beginStyles, { once: true });
  else beginStyles();

  const beginScripts = () => whenIdle(startScripts);
  if (document.readyState === 'complete') beginScripts();
  else window.addEventListener('load', beginScripts, { once: true });
})();
