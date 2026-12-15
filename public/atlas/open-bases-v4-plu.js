/* ATLAS — vague 4, famille 1 : PLU / PLUi (Géoportail de l'urbanisme).
 *
 * Le WFS national du Géoportail de l'urbanisme (`data.geopf.fr/wfs/ows`,
 * couche `wfs_du:zone_urba` pour le zonage et `wfs_du:prescription_lin`
 * pour les prescriptions linéaires) publie l'ensemble des documents
 * d'urbanisme publiés, avec CORS `*`. Le lecteur parcourt toutes les pages
 * JSON (COUNT=5000, STARTINDEX croissant) jusqu'à la dernière entité
 * annoncée par `totalFeatures`, sans plafond. Chaque polygone de zonage garde
 * tous ses anneaux et sommets ; chaque prescription linéaire garde sa ligne
 * complète. Les 1 926 fiches data.gouv « PLU » sont les reprises
 * départementales du même flux GPU (WFS/WMS GeoIDE) : le flux national est
 * lu ici une seule fois, sans double comptage.
 *
 * Le mode `stream` rend chaque page WFS avant de demander la suivante :
 * l'écran affiche les zones au fil de la lecture sans garder tous les
 * sommets en mémoire, et la lecture continue jusqu'au total annoncé.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const { pathsOf } = v4.helpers;
  const GPU = 'https://data.geopf.fr/wfs/ows';
  const PAGE = 5000;
  const READ_AT = '2026-12-15T18:30:00Z';

  function gpuUrl(layer, start, count) {
    const q = new URLSearchParams({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: layer,
      COUNT: String(count),
      STARTINDEX: String(start),
      OUTPUTFORMAT: 'application/json',
      SRSNAME: 'EPSG:4326',
    });
    return `${GPU}?${q.toString()}`;
  }

  async function lireGpu(layer, kind, libelleDe, options = {}) {
    const onBatch = typeof options.onBatch === 'function' ? options.onBatch : null;
    const records = [];
    let start = 0;
    let total = null;
    let pages = 0;
    let sommets = 0;
    let parties = 0;
    let sansGeometrie = 0;
    let vus = 0;
    for (;;) {
      if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const res = await fetch(gpuUrl(layer, start, PAGE), { cache: 'no-store', signal: options.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} sur ${GPU} (${layer}, STARTINDEX=${start})`);
      const data = await res.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      const announced = Number(data?.totalFeatures ?? data?.numberMatched);
      if (total == null && Number.isFinite(announced)) total = announced;
      if (!features.length) break;
      pages += 1;
      const lot = onBatch ? [] : records;
      for (const feature of features) {
        vus += 1;
        const parts = pathsOf(feature.geometry, kind === 'lines');
        if (!parts.length) {
          sansGeometrie += 1;
          continue;
        }
        let s = 0;
        for (const part of parts) s += part.length;
        sommets += s;
        parties += parts.length;
        const p = feature.properties || {};
        lot.push({
          parts,
          label: libelleDe(p),
          properties: {
            gpuDocId: p.gpu_doc_id || '',
            partition: p.partition || '',
            insee: p.insee || '',
            libelle: p.libelle || p.libelong || '',
            type: p.typezone || p.typepsc || p.typeinf || '',
            idzone: p.idzone || p.id_urb || '',
            datappro: p.datappro || '',
            datvalid: p.datvalid || '',
          },
        });
      }
      if (onBatch && lot.length) {
        await onBatch(lot);
        if (options.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      }
      start += features.length;
      if (total != null && start >= total) break;
    }
    const placed = vus - sansGeometrie;
    const note =
      `${vus.toLocaleString('fr-FR')} entité(s) lue(s) en ${pages.toLocaleString('fr-FR')} page(s)` +
      `${total != null ? ` sur ${total.toLocaleString('fr-FR')} annoncée(s)` : ''} · ` +
      `${parties.toLocaleString('fr-FR')} partie(s) · ${sommets.toLocaleString('fr-FR')} sommet(s)` +
      `${sansGeometrie ? ` · ${sansGeometrie.toLocaleString('fr-FR')} sans géométrie` : ''}`;
    return {
      kind,
      records,
      count: onBatch ? placed : records.length,
      derived: {
        method:
          kind === 'lines'
            ? 'lignes publiées par le WFS Géoplateforme du Géoportail de l’urbanisme (wfs_du:prescription_lin, GeoJSON, COUNT=5000, STARTINDEX croissant) ; chaque ligne garde tous ses sommets ; aucun point dérivé'
            : 'polygones publiés par le WFS Géoplateforme du Géoportail de l’urbanisme (wfs_du:zone_urba, GeoJSON, COUNT=5000, STARTINDEX croissant) ; chaque polygone garde tous ses anneaux et sommets ; aucun point dérivé',
        placed,
        total: total != null ? total : vus,
        note,
      },
    };
  }

  const LIBELLE_ZONAGE = (p) => {
    const nom = p.libelle || p.libelong || p.typezone || 'Zone';
    const u = p.insee || p.partition || '';
    return u ? `${nom} · ${u}` : nom;
  };
  const LIBELLE_PRESCRIPTION = (p) => {
    const nom = p.libelle || p.txt || p.typepsc || 'Prescription linéaire';
    const u = p.insee || p.partition || '';
    return u ? `${nom} · ${u}` : nom;
  };

  const lireZonage = (extra = {}) =>
    lireGpu('wfs_du:zone_urba', 'polygons', LIBELLE_ZONAGE, extra);
  const lirePrescriptions = (extra = {}) =>
    lireGpu('wfs_du:prescription_lin', 'lines', LIBELLE_PRESCRIPTION, extra);

  v2.register({
    id: 'ouv-fr-plu-zonage',
    label: 'PLU / PLUi — zonage (Géoportail de l’urbanisme, WFS GPU)',
    unit: 'zones de PLU',
    source:
      'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:zone_urba (1 350 427 zones, tous documents d’urbanisme publiés) ; les 1 926 fiches data.gouv « PLU » sont les reprises départementales du même flux GPU',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 1350427,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages JSON COUNT=5000 et STARTINDEX croissant, jusqu’à la dernière entité annoncée ; polygones de zonage complets, tous anneaux et sommets ; aucun plafond',
    color: 'rgba(255,120,120,.5)',
    read: () => lireZonage(),
    streamKind: 'polygons',
    stream: (handlers = {}) => lireZonage({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });

  v2.register({
    id: 'ouv-fr-plu-prescriptions-lineaires',
    label: 'PLU / PLUi — prescriptions linéaires (WFS GPU)',
    unit: 'prescriptions linéaires',
    source:
      'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:prescription_lin (4 276 554 prescriptions linéaires publiées)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 4276554,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages JSON COUNT=5000 et STARTINDEX croissant, jusqu’à la dernière entité annoncée ; chaque prescription linéaire est une ligne complète, tous sommets conservés ; aucun plafond',
    color: 'rgba(120,160,255,.9)',
    read: () => lirePrescriptions(),
    streamKind: 'lines',
    stream: (handlers = {}) => lirePrescriptions({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });
})();
