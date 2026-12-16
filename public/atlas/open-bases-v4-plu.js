/* ATLAS — vague 4, famille 1 : PLU / PLUi (Géoportail de l'urbanisme).
 *
 * Le WFS national du Géoportail de l'urbanisme (`data.geopf.fr/wfs/ows`)
 * publie le zonage (`wfs_du:zone_urba`) et les trois familles de prescriptions
 * (`wfs_du:prescription_surf`, `wfs_du:prescription_lin`,
 * `wfs_du:prescription_pct`), avec CORS `*`. Le lecteur parcourt toutes les
 * pages JSON (COUNT=5000, STARTINDEX croissant) jusqu'à la dernière entité
 * annoncée par `totalFeatures`, sans plafond. Une page qui échoue est
 * redemandée puis découpée en pages plus petites ; si une page reste
 * illisible, la lecture s'arrête et le blocage est chiffré (entités et
 * communes non lues, raison), jamais présenté comme une limite acceptée.
 *
 * Chaque polygone de zonage garde tous ses anneaux et sommets ; chaque
 * prescription linéaire garde sa ligne complète ; chaque point publié par le
 * WFS est posé à ses coordonnées publiées. Toutes les propriétés de la source
 * sont conservées (libellé, texte, type, commune, document, URL de fiche).
 *
 * Le mode `stream` rend chaque page avant de demander la suivante : l'écran
 * affiche les objets au fil de la lecture sans garder tous les sommets en
 * mémoire, et la lecture continue jusqu'au total annoncé.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { pathsOf } = v4.helpers;
  const GPU = 'https://data.geopf.fr/wfs/ows';
  const PAGE = 5000;
  const READ_AT = '2026-12-16T03:00:00Z';
  const TIMEOUT_MS = 60000;

  function pause(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function gpuUrl(layer, start, count, extra = {}) {
    const q = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: layer,
      COUNT: String(count),
      STARTINDEX: String(start),
      OUTPUTFORMAT: 'application/json',
      SRSNAME: 'EPSG:4326',
      ...extra,
    });
    return `${GPU}?${q.toString()}`;
  }

  function signalDe(options) {
    if (typeof AbortSignal === 'undefined') return undefined;
    if (options?.signal && typeof AbortSignal.any === 'function' && typeof AbortSignal.timeout === 'function') {
      return AbortSignal.any([options.signal, AbortSignal.timeout(TIMEOUT_MS)]);
    }
    if (options?.signal) return options.signal;
    if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(TIMEOUT_MS);
    return undefined;
  }

  async function pageGpu(layer, start, count, options = {}, extra = {}) {
    let derniereErreur = null;
    for (let essai = 0; essai < 3; essai += 1) {
      if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      try {
        const res = await fetch(gpuUrl(layer, start, count, extra), {
          cache: 'no-store',
          signal: signalDe(options),
        });
        if (!res.ok) {
          const err = new Error(`HTTP ${res.status} sur ${GPU} (${layer}, STARTINDEX=${start}, COUNT=${count})`);
          err.status = res.status;
          if (res.status === 400 || res.status === 404 || res.status === 401 || res.status === 403) throw err;
          derniereErreur = err;
          await pause(1000 * (essai + 1));
          continue;
        }
        const data = await res.json();
        if (!data || !Array.isArray(data.features)) {
          derniereErreur = new Error(`réponse WFS sans features (${layer}, STARTINDEX=${start})`);
          await pause(1000 * (essai + 1));
          continue;
        }
        return data;
      } catch (error) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
        if (error?.status === 400 || error?.status === 404 || error?.status === 401 || error?.status === 403) throw error;
        derniereErreur = error;
        await pause(1000 * (essai + 1));
      }
    }
    throw derniereErreur || new Error(`lecture GPU impossible (${layer}, STARTINDEX=${start})`);
  }

  /** Lit exactement `count` entités à partir de `start`, en découpant si besoin. */
  async function plageGpu(layer, start, count, options = {}) {
    if (count <= 0) return [];
    try {
      const data = await pageGpu(layer, start, count, options);
      const features = data.features;
      const annonce = Number(data.totalFeatures ?? data.numberMatched);
      if (features.length === 0) {
        throw new Error(`page WFS vide (${layer}, STARTINDEX=${start}, COUNT=${count})`);
      }
      if (features.length >= count) return features.slice(0, count);
      if (Number.isFinite(annonce) && start + features.length >= annonce) return features;
      if (count > 1) {
        const moitie = Math.floor(count / 2);
        const suite = await plageGpu(layer, start + features.length, count - features.length, options);
        return features.concat(suite);
      }
      return features;
    } catch (error) {
      if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
      if (count > 1) {
        const moitie = Math.floor(count / 2);
        const a = await plageGpu(layer, start, moitie, options);
        const b = await plageGpu(layer, start + moitie, count - moitie, options);
        return a.concat(b);
      }
      throw error;
    }
  }

  /** Points GeoJSON publiés (Point, MultiPoint, GeometryCollection). */
  function pointsOf(geometry) {
    const out = [];
    const walk = (g) => {
      if (!g) return;
      if (g.type === 'Point') {
        const c = g.coordinates;
        if (Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) &&
            Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90) {
          out.push({ lat: c[1], lon: c[0] });
        }
      } else if (g.type === 'MultiPoint' || g.type === 'LineString' || g.type === 'MultiLineString') {
        const list = g.type === 'MultiPoint' || g.type === 'LineString' ? g.coordinates || [] : (g.coordinates || []).flat();
        for (const c of list) {
          if (Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) &&
              Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90) {
            out.push({ lat: c[1], lon: c[0] });
          }
        }
      } else if (g.type === 'GeometryCollection') {
        for (const child of g.geometries || []) walk(child);
      }
    };
    walk(geometry);
    return out;
  }

  /* Index des communes couvertes par les documents du GPU, lu seulement quand
   * une lecture s'arrête sur un blocage pour chiffrer les communes non lues. */
  let communesGpuPromise = null;
  function communesGpu(options = {}) {
    if (!communesGpuPromise) {
      communesGpuPromise = (async () => {
        const insee = new Set();
        let total = null;
        let start = 0;
        for (;;) {
          const data = await pageGpu(
            'wfs_du:doc_urba_com',
            start,
            PAGE,
            options,
            { PROPERTYNAME: 'insee' },
          );
          const features = data.features || [];
          const annonce = Number(data.totalFeatures ?? data.numberMatched);
          if (total == null && Number.isFinite(annonce)) total = annonce;
          if (!features.length) break;
          for (const f of features) {
            const code = f?.properties?.insee;
            if (code) insee.add(String(code));
          }
          start += features.length;
          if (total != null && start >= total) break;
        }
        return { insee, total: insee.size };
      })().catch((error) => {
        communesGpuPromise = null;
        throw error;
      });
    }
    return communesGpuPromise;
  }

  async function chiffrerBlocage(start, total, error, communesVues, options = {}) {
    let communesTotal = null;
    let communesNonLues = null;
    try {
      const idx = await communesGpu({ signal: options.signal });
      communesTotal = idx.total;
      let lues = 0;
      for (const code of communesVues) if (idx.insee.has(code)) lues += 1;
      communesNonLues = Math.max(0, idx.total - lues);
    } catch {
      communesTotal = null;
      communesNonLues = null;
    }
    return {
      entitesNonLues: total != null ? Math.max(0, total - start) : null,
      plageDebut: start,
      plageFin: total != null ? total : null,
      communesNonLues,
      communesTotal,
      communesLues: communesVues.size,
      raison: String(error?.message || error),
    };
  }

  async function lireGpu(layer, kind, libelleDe, options = {}) {
    const onBatch = typeof options.onBatch === 'function' ? options.onBatch : null;
    const records = [];
    const communesVues = new Set();
    let start = 0;
    let total = null;
    let pages = 0;
    let sommets = 0;
    let parties = 0;
    let points = 0;
    let sansGeometrie = 0;
    let vus = 0;
    let blocked = null;

    // Sonde d'une entité : donne le total annoncé sans télécharger une grosse page.
    try {
      const sonde = await pageGpu(layer, 0, 1, options);
      const annonce = Number(sonde.totalFeatures ?? sonde.numberMatched);
      if (Number.isFinite(annonce) && annonce > 0) total = annonce;
      else if (sonde.features?.length) total = sonde.features.length;
      if (!total) throw new Error(`total WFS invalide (${layer}) : ${sonde.totalFeatures ?? sonde.numberMatched}`);
    } catch (error) {
      if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
      blocked = await chiffrerBlocage(0, null, error, communesVues, options);
      total = null;
    }

    for (;;) {
      if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      if (total == null || start >= total) break;
      const count = Math.min(PAGE, total - start);
      let features = null;
      try {
        features = await plageGpu(layer, start, count, options);
      } catch (error) {
        if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
        blocked = await chiffrerBlocage(start, total, error, communesVues, options);
        break;
      }
      if (!features.length) {
        blocked = await chiffrerBlocage(
          start,
          total,
          new Error(`page WFS vide avant le total annoncé (${start}/${total})`),
          communesVues,
          options,
        );
        break;
      }
      pages += 1;
      const lot = onBatch ? [] : records;
      for (const feature of features) {
        vus += 1;
        const p = feature.properties || {};
        if (p.insee) communesVues.add(String(p.insee));
        const properties = { ...p };
        if (kind === 'points') {
          const pts = pointsOf(feature.geometry);
          if (!pts.length) {
            sansGeometrie += 1;
            continue;
          }
          for (const pt of pts) {
            points += 1;
            lot.push({
              lat: pt.lat,
              lon: pt.lon,
              label: libelleDe(p),
              properties,
            });
          }
          continue;
        }
        const parts = pathsOf(feature.geometry, kind === 'lines');
        if (!parts.length) {
          sansGeometrie += 1;
          continue;
        }
        let s = 0;
        for (const part of parts) s += part.length;
        sommets += s;
        parties += parts.length;
        lot.push({
          parts,
          label: libelleDe(p),
          properties,
        });
      }
      if (onBatch && lot.length) {
        await onBatch(lot);
        if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      }
      start += features.length;
      if (total != null && start >= total) break;
    }

    const placed = kind === 'points' ? points : vus - sansGeometrie;
    const annees = [];
    if (blocked) {
      const nonLues = blocked.entitesNonLues != null ? blocked.entitesNonLues.toLocaleString('fr-FR') : 'indéterminées';
      const communes =
        blocked.communesNonLues != null
          ? `${blocked.communesNonLues.toLocaleString('fr-FR')} / ${blocked.communesTotal.toLocaleString('fr-FR')} commune(s) non lue(s)`
          : `${blocked.communesLues.toLocaleString('fr-FR')} commune(s) lue(s), total de communes non déterminé`;
      annees.push(`BLOCAGE : ${nonLues} entité(s) non lue(s) (STARTINDEX ${blocked.plageDebut}–${blocked.plageFin}) · ${communes} · raison : ${blocked.raison}`);
    }
    const note =
      `${vus.toLocaleString('fr-FR')} entité(s) lue(s) en ${pages.toLocaleString('fr-FR')} page(s)` +
      `${total != null ? ` sur ${total.toLocaleString('fr-FR')} annoncée(s)` : ''} · ` +
      (kind === 'points'
        ? `${points.toLocaleString('fr-FR')} point(s) posé(s)`
        : `${parties.toLocaleString('fr-FR')} partie(s) · ${sommets.toLocaleString('fr-FR')} sommet(s)`) +
      `${sansGeometrie ? ` · ${sansGeometrie.toLocaleString('fr-FR')} sans géométrie` : ''}` +
      `${blocked ? '' : ' · 0 entité non lue · 0 commune non lue'}` +
      `${annees.length ? ` · ${annees.join(' · ')}` : ''}`;
    const method =
      kind === 'points'
        ? 'points publiés par le WFS Géoplateforme du Géoportail de l’urbanisme (GeoJSON, COUNT=5000, STARTINDEX croissant, découpage adaptatif des pages en échec) ; chaque point garde ses coordonnées publiées et toutes ses propriétés ; aucun point dérivé'
        : kind === 'lines'
          ? 'lignes publiées par le WFS Géoplateforme du Géoportail de l’urbanisme (GeoJSON, COUNT=5000, STARTINDEX croissant, découpage adaptatif des pages en échec) ; chaque ligne garde tous ses sommets et toutes ses propriétés ; aucun point dérivé'
          : 'polygones publiés par le WFS Géoplateforme du Géoportail de l’urbanisme (GeoJSON, COUNT=5000, STARTINDEX croissant, découpage adaptatif des pages en échec) ; chaque polygone garde tous ses anneaux, tous ses sommets et toutes ses propriétés ; aucun point dérivé';
    return {
      kind: kind === 'points' ? 'points' : 'polygons',
      records,
      count: onBatch ? placed : records.length,
      derived: {
        method,
        placed,
        total: total != null ? total : vus,
        note,
        blocked,
        communesLues: communesVues.size,
      },
    };
  }

  function libelleZonage(p) {
    const nom = p.libelle || p.libelong || p.typezone || 'Zone';
    const morceaux = [nom];
    if (p.typezone && String(p.typezone) !== String(nom)) morceaux.push(String(p.typezone));
    if (p.insee) morceaux.push(`commune ${p.insee}`);
    if (p.nomfic) morceaux.push(String(p.nomfic));
    return morceaux.join(' · ');
  }

  function libellePrescription(p) {
    const morceaux = [];
    for (const key of ['libelle', 'txt', 'lib_idpsc', 'stypepsc', 'typepsc']) {
      const v = p[key];
      if (v != null && String(v).trim() && !morceaux.includes(String(v).trim())) {
        morceaux.push(String(v).trim());
      }
    }
    if (!morceaux.length) morceaux.push('Prescription');
    const doc = p.insee || p.partition || '';
    if (doc) morceaux.push(String(doc));
    return morceaux.join(' · ');
  }

  const lireZonage = (extra = {}) =>
    lireGpu('wfs_du:zone_urba', 'polygons', libelleZonage, extra);
  const lirePrescriptionsSurfaciques = (extra = {}) =>
    lireGpu('wfs_du:prescription_surf', 'polygons', libellePrescription, extra);
  const lirePrescriptionsLineaires = (extra = {}) =>
    lireGpu('wfs_du:prescription_lin', 'lines', libellePrescription, extra);
  const lirePrescriptionsPonctuelles = (extra = {}) =>
    lireGpu('wfs_du:prescription_pct', 'points', libellePrescription, extra);

  const SOURCE_ZONE =
    'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:zone_urba (1 350 427 zones, tous documents d’urbanisme publiés) ; les 1 926 fiches data.gouv « PLU » sont les reprises départementales du même flux GPU';
  const SOURCE_SURF =
    'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:prescription_surf (4 304 396 prescriptions surfaciques publiées)';
  const SOURCE_LIN =
    'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:prescription_lin (4 276 554 prescriptions linéaires publiées)';
  const SOURCE_PCT =
    'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:prescription_pct (1 032 455 prescriptions ponctuelles publiées)';

  v2.register({
    id: 'ouv-fr-plu-zonage',
    label: 'PLU / PLUi — zonage (Géoportail de l’urbanisme, WFS GPU)',
    unit: 'zones de PLU',
    source: SOURCE_ZONE,
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 1350427,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages JSON COUNT=5000 et STARTINDEX croissant, jusqu’à la dernière entité annoncée, pages en échec redemandées et découpées ; polygones de zonage complets, tous anneaux et sommets conservés ; blocage chiffré (entités et communes non lues) si une page reste illisible, jamais de plafond accepté',
    color: 'rgba(255,120,120,.5)',
    read: () => lireZonage(),
    streamKind: 'polygons',
    stream: (handlers = {}) => lireZonage({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });

  v2.register({
    id: 'ouv-fr-plu-prescriptions-surfaciques',
    label: 'PLU / PLUi — prescriptions surfaciques (WFS GPU)',
    unit: 'prescriptions surfaciques',
    source: SOURCE_SURF,
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 4304396,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages JSON COUNT=5000 et STARTINDEX croissant, jusqu’à la dernière entité annoncée, pages en échec redemandées et découpées ; chaque prescription surfacique est un polygone complet, tous anneaux et sommets conservés, toutes propriétés publiées (libellé, texte, type, document) ; blocage chiffré si une page reste illisible, jamais de plafond accepté',
    color: 'rgba(255,170,90,.55)',
    read: () => lirePrescriptionsSurfaciques(),
    streamKind: 'polygons',
    stream: (handlers = {}) =>
      lirePrescriptionsSurfaciques({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });

  v2.register({
    id: 'ouv-fr-plu-prescriptions-lineaires',
    label: 'PLU / PLUi — prescriptions linéaires (WFS GPU)',
    unit: 'prescriptions linéaires',
    source: SOURCE_LIN,
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 4276554,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages JSON COUNT=5000 et STARTINDEX croissant, jusqu’à la dernière entité annoncée, pages en échec redemandées et découpées ; chaque prescription linéaire est une ligne complète, tous sommets conservés, toutes propriétés publiées (libellé, texte, type, document) ; blocage chiffré si une page reste illisible, jamais de plafond accepté',
    color: 'rgba(120,160,255,.9)',
    read: () => lirePrescriptionsLineaires(),
    streamKind: 'lines',
    stream: (handlers = {}) =>
      lirePrescriptionsLineaires({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });

  v2.register({
    id: 'ouv-fr-plu-prescriptions-ponctuelles',
    label: 'PLU / PLUi — prescriptions ponctuelles (WFS GPU)',
    unit: 'prescriptions ponctuelles',
    source: SOURCE_PCT,
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 1032455,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages JSON COUNT=5000 et STARTINDEX croissant, jusqu’à la dernière entité annoncée, pages en échec redemandées et découpées ; chaque point publié est posé à ses coordonnées, toutes propriétés publiées (libellé, texte, type, document) ; blocage chiffré si une page reste illisible, jamais de plafond accepté',
    color: 'rgba(255,220,100,.95)',
    read: () => lirePrescriptionsPonctuelles(),
    streamKind: 'points',
    stream: (handlers = {}) =>
      lirePrescriptionsPonctuelles({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });
})();
