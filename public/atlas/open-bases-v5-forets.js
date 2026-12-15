/* ATLAS — vague 5, famille 2 : forêts publiques relevant de l'ONF (WFS Géoplateforme). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T19:30:00Z';
  const LAYER = 'ONF.FORETS_PUBLIQUES:ONF_FORETS_PUBLIQUES';

  v2.register({
    id: 'ouv-fr-forets-publiques',
    label: 'Forêts publiques ONF — WFS Géoplateforme',
    unit: 'forêts publiques',
    source:
      'ONF — WFS Géoplateforme data.geopf.fr/wfs/ows, couche ONF.FORETS_PUBLIQUES:ONF_FORETS_PUBLIQUES (17 445 forêts publiques, régime forestier)',
    license: 'Licence Ouverte 2.0 — ONF / IGN',
    count: 17445,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=for%C3%AAts%20publiques',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant, jusqu’au total annoncé ; chaque forêt garde tous ses anneaux et sommets ; aucun point dérivé',
    color: 'rgba(86,180,120,.5)',
    read: () =>
      lireWfsJson(LAYER, 'polygons', (p) => {
        const nom = p.llib_frt || p.iidtn_frt || 'Forêt publique';
        const regime = p.cdom_frt ? ` · ${p.cdom_frt}` : '';
        const dep = p.cinse_dep ? ` · dép. ${p.cinse_dep}` : '';
        return `${nom}${regime}${dep}`;
      }),
  });
})();
