/* ATLAS — vague 5, famille 1 : gares de voyageurs (IGN / SNCF, WFS Géoplateforme). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T19:30:00Z';
  const LAYER = 'UTILIYANDGOVERNMENTALSERVICES.IGN.POI.GARES:gares';

  v2.register({
    id: 'ouv-fr-gares-voyageurs',
    label: 'Gares de voyageurs — IGN / SNCF (WFS Géoplateforme)',
    unit: 'gares',
    source:
      'IGN / SNCF — WFS Géoplateforme data.geopf.fr/wfs/ows, couche UTILIYANDGOVERNMENTALSERVICES.IGN.POI.GARES:gares (7 476 gares et points d’arrêt) ; jeu data.gouv « Gares de voyageurs » (SNCF)',
    license: 'Licence Ouverte 2.0 — IGN / SNCF / data.gouv.fr',
    count: 7476,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/gares-de-voyageurs/',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant, jusqu’au total annoncé ; un point par gare, aucun point dérivé',
    color: 'rgba(255,176,86,.9)',
    read: () =>
      lireWfsJson(LAYER, 'points', (p) => {
        const nom = p.toponyme || p.designations || 'Gare';
        const nature = p.nature && p.nature !== nom ? ` · ${p.nature}` : '';
        const gare = p.identifiant_gestionnaire ? ` · ${p.identifiant_gestionnaire}` : '';
        return `${nom}${nature}${gare}`;
      }),
  });
})();
