/* ATLAS — sixième vague, famille 1 : servitudes d'utilité publique surfaciques (WFS Géoplateforme). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const { lireWfsPolygones } = v6.helpers;
  const READ_AT = '2026-12-15T20:10:00Z';

  const LIBELLE_ASSIETTE = (p) => {
    const nom = p.nomass || p.nomsuplitt || 'Assiette de servitude';
    const type = p.typeass ? ` · ${p.typeass}` : '';
    const sup = p.suptype ? ` · ${p.suptype}` : '';
    const doc = p.partition ? ` · ${p.partition}` : '';
    return `${nom}${type}${sup}${doc}`;
  };
  const PROPS_ASSIETTE = (p) => ({
    nomass: p.nomass || '',
    typeass: p.typeass || '',
    suptype: p.suptype || '',
    partition: p.partition || '',
    nomsuplitt: p.nomsuplitt || '',
    gpuDocId: p.gpu_doc_id || '',
  });
  const LIBELLE_GENERATEUR = (p) => {
    const nom = p.nomgen || p.nomsuplitt || 'Générateur de servitude';
    const type = p.typegen ? ` · ${p.typegen}` : '';
    const tension = p.tension ? ` · ${p.tension}` : '';
    const sup = p.suptype ? ` · ${p.suptype}` : '';
    const doc = p.partition ? ` · ${p.partition}` : '';
    return `${nom}${type}${tension}${sup}${doc}`;
  };
  const PROPS_GENERATEUR = (p) => ({
    nomgen: p.nomgen || '',
    typegen: p.typegen || '',
    tension: p.tension || '',
    suptype: p.suptype || '',
    partition: p.partition || '',
    nomsuplitt: p.nomsuplitt || '',
    gpuDocId: p.gpu_doc_id || '',
  });

  const lireAssiettes = (extra = {}) =>
    lireWfsPolygones('wfs_sup:assiette_sup_s', LIBELLE_ASSIETTE, {
      page: 200,
      workers: 16,
      proprietesDe: PROPS_ASSIETTE,
      ...extra,
    });
  const lireGenerateurs = (extra = {}) =>
    lireWfsPolygones('wfs_sup:generateur_sup_s', LIBELLE_GENERATEUR, {
      page: 200,
      workers: 16,
      proprietesDe: PROPS_GENERATEUR,
      ...extra,
    });

  v2.register({
    id: 'ouv-fr-sup-assiettes-surfaciques',
    label: 'Servitudes d’utilité publique — assiettes surfaciques (WFS Géoplateforme)',
    unit: 'assiettes surfaciques de servitude',
    source:
      'Géoplateforme / Géoportail de l’urbanisme — WFS data.geopf.fr/wfs/ows, couche wfs_sup:assiette_sup_s (140 630 assiettes surfaciques de servitudes d’utilité publique)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 140630,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=200 et STARTINDEX croissant, pages chargées à la demande à l’activation de la couche ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(230,120,160,.55)',
    read: () => lireAssiettes(),
    streamKind: 'polygons',
    stream: (handlers = {}) => lireAssiettes({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });

  v2.register({
    id: 'ouv-fr-sup-generateurs-surfaciques',
    label: 'Servitudes d’utilité publique — générateurs surfaciques (WFS Géoplateforme)',
    unit: 'générateurs surfaciques de servitude',
    source:
      'Géoplateforme / Géoportail de l’urbanisme — WFS data.geopf.fr/wfs/ows, couche wfs_sup:generateur_sup_s (65 492 générateurs surfaciques de servitudes d’utilité publique)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 65492,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=200 et STARTINDEX croissant, pages chargées à la demande à l’activation de la couche ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(210,80,120,.55)',
    read: () => lireGenerateurs(),
    streamKind: 'polygons',
    stream: (handlers = {}) => lireGenerateurs({ onBatch: handlers.onBatch, signal: handlers.signal }),
  });
})();
