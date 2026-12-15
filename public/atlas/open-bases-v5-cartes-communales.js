/* ATLAS — vague 5, famille 4 : cartes communales (Géoportail de l'urbanisme, WFS GPU). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T19:30:00Z';
  const LAYER = 'wfs_du:secteur_cc';

  v2.register({
    id: 'ouv-fr-cartes-communales',
    label: 'Cartes communales — zonage (Géoportail de l’urbanisme, WFS GPU)',
    unit: 'secteurs de carte communale',
    source:
      'Géoportail de l’urbanisme — WFS national Géoplateforme data.geopf.fr/wfs/ows, couche wfs_du:secteur_cc (25 637 secteurs de cartes communales publiées)',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme',
    count: 25637,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'lecture intégrale du WFS GPU par pages GeoJSON COUNT=2000 et STARTINDEX croissant, jusqu’au total annoncé ; chaque secteur garde tous ses anneaux et sommets ; aucun point dérivé',
    color: 'rgba(190,140,255,.5)',
    read: () =>
      lireWfsJson(LAYER, 'polygons', (p) => {
        const nom = p.libelong || p.libelle || 'Secteur de carte communale';
        const code = p.libelle && p.libelong && p.libelle !== p.libelong ? ` (${p.libelle})` : '';
        const doc = p.partition || p.insee || '';
        return `${nom}${code}${doc ? ` · ${doc}` : ''}`;
      }),
  });
})();
