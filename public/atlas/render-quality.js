/* ATLAS — qualité de rendu adaptative (une seule logique pour tout le front).
 *
 * Trois niveaux : « logiciel » (WebGL logiciel ou machine lente mesurée),
 * « mobile » (pointeur tactile) et « gpu » (bureau avec accélération).
 * Chaque niveau règle l'anticrénelage WebGL, la grille du relief, le pas de
 * l'ombre du relief, la résolution des tuiles et l'animation continue.
  * 
 * Aucun nom de machine : la classe vient du renderer WebGL exposé par le
 * navigateur, du type de pointeur et de l'écart réel entre deux images mesuré
 * par la boucle de rendu (`observe`, écart après une image rendue). Cinq
 * images lentes d'affilée (plus du triple du budget 60 Hz) font descendre d'un
 * niveau, sans remonter pendant la session.
 * Sur GPU, rien ne change : anticrénelage, grille 1024, tuiles 3072 et
 * animation des flux restent actifs.
 */
(function () {
  'use strict';

  const ORDRE = ['logiciel', 'mobile', 'gpu'];
  /** Budget d'une image à 60 Hz ; au-delà du triple, l'image est lente. */
  const BUDGET_MS = 1000 / 60;
  const SEUIL_LENT_MS = BUDGET_MS * 3;
  const IMAGES_LENTES = 5;

  const PROFILS = {
    logiciel: {
      antialias: false,
      reliefN: 512,
      overlayStep: 3,
      tileDprMax: 1,
      tileMosaicMax: 1536,
      tileScale: 1.2,
      animation: false,
      motionMs: 0,
    },
    mobile: {
      antialias: true,
      reliefN: 768,
      overlayStep: 2,
      tileDprMax: 2,
      tileMosaicMax: 2048,
      tileScale: 1.4,
      animation: true,
      motionMs: 50,
    },
    gpu: {
      antialias: true,
      reliefN: 1024,
      overlayStep: 2,
      tileDprMax: 3,
      tileMosaicMax: 3072,
      tileScale: 1.5,
      animation: true,
      motionMs: 33,
    },
  };

  /** Renderers sans accélération matérielle : SwiftShader, llvmpipe, etc. */
  const LOGICIEL = /swiftshader|llvmpipe|softpipe|lavapipe|swrast|software|basic render|mesa offscreen/i;

  function classifier(signaux = {}) {
    if (signaux.webgl === false) return 'logiciel';
    const texte = `${signaux.renderer || ''} ${signaux.vendor || ''}`;
    if (LOGICIEL.test(texte)) return 'logiciel';
    return signaux.coarse ? 'mobile' : 'gpu';
  }

  function paramsPour(niveau) {
    const nom = ORDRE.includes(niveau) ? niveau : 'gpu';
    return { ...PROFILS[nom] };
  }

  function creer(signaux = {}) {
    let niveau = classifier(signaux);
    let lentes = 0;
    let images = 0;
    let totalMs = 0;
    const anime = signaux.reducedMotion !== true;
    const lire = () => {
      const profil = PROFILS[niveau];
      return {
        niveau,
        tier: niveau,
        antialias: profil.antialias,
        reliefN: profil.reliefN,
        overlayStep: profil.overlayStep,
        tileDprMax: profil.tileDprMax,
        tileMosaicMax: profil.tileMosaicMax,
        tileScale: profil.tileScale,
        animation: anime && profil.animation,
        motionMs: profil.motionMs,
        signaux: {
          renderer: String(signaux.renderer || ''),
          vendor: String(signaux.vendor || ''),
          coarse: Boolean(signaux.coarse),
          webgl: signaux.webgl !== false,
        },
      };
    };
    const etat = {
      get niveau() { return niveau; },
      get tier() { return niveau; },
      get antialias() { return PROFILS[niveau].antialias; },
      get reliefN() { return PROFILS[niveau].reliefN; },
      get overlayStep() { return PROFILS[niveau].overlayStep; },
      get tileDprMax() { return PROFILS[niveau].tileDprMax; },
      get tileMosaicMax() { return PROFILS[niveau].tileMosaicMax; },
      get tileScale() { return PROFILS[niveau].tileScale; },
      get animation() { return anime && PROFILS[niveau].animation; },
      get motionMs() { return PROFILS[niveau].motionMs; },
      /** Une image vient d'être rendue : mesure son coût et adapte si besoin. */
      observe(ms) {
        const duree = Number(ms);
        if (!Number.isFinite(duree) || duree <= 0) return niveau;
        images += 1;
        totalMs += duree;
        if (duree > SEUIL_LENT_MS) lentes += 1;
        else lentes = Math.max(0, lentes - 1);
        if (lentes >= IMAGES_LENTES) {
          const rang = ORDRE.indexOf(niveau);
          if (rang > 0) niveau = ORDRE[rang - 1];
          lentes = 0;
        }
        return niveau;
      },
      /** Diagnostic lisible (tests, sonde de rendu). */
      profil: () => ({
        ...lire(),
        images,
        totalMs: Math.round(totalMs * 10) / 10,
        seuilLentMs: SEUIL_LENT_MS,
        imagesLentes: IMAGES_LENTES,
      }),
    };
    return etat;
  }

  function detecter() {
    let renderer = '';
    let vendor = '';
    let webgl = true;
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) {
        webgl = false;
      } else {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
        vendor = String(ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) || '');
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    } catch (error) {
      webgl = false;
    }
    const media = (query) => {
      try { return typeof matchMedia === 'function' && matchMedia(query).matches; } catch (error) { return false; }
    };
    return creer({
      renderer,
      vendor,
      webgl,
      coarse: media('(pointer: coarse)'),
      reducedMotion: media('(prefers-reduced-motion: reduce)'),
    });
  }

  const api = { classifier, paramsPour, creer, detecter, ORDRE, BUDGET_MS, SEUIL_LENT_MS, IMAGES_LENTES };
  if (typeof globalThis !== 'undefined') {
    globalThis.AtlasRenderQuality = api;
    if (!globalThis.ATLAS_QUALITY) globalThis.ATLAS_QUALITY = detecter();
  }
})();
