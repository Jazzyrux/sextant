/* ATLAS — septième vague, famille 5 : points de rencontre de secours en forêt (PRSF). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T21:00:00Z';

  v2.register({
    id: 'ouv-fr-prsf',
    label: 'Points de rencontre de secours en forêt — PRSF (WFS Géoplateforme)',
    unit: 'points de rencontre de secours en forêt',
    source:
      'Géoplateforme — WFS data.geopf.fr/wfs/ows, couche PROTECTEDAREAS.PRSF:prsf (25 137 points de rencontre de secours en forêt, édition 2026-10-01)',
    license: 'Licence Ouverte 2.0 — IGN / Géoplateforme',
    count: 25137,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=points%20de%20rencontre%20secours%20for%C3%AAt',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant ; points publiés en WGS 84 ; aucun point dérivé',
    color: 'rgba(255,90,80,.95)',
    read: () =>
      lireWfsJson('PROTECTEDAREAS.PRSF:prsf', 'points', (p) => {
        const code = p.code_prsf || 'PRSF';
        const desc = String(p.desc_prsf || '').trim();
        const commune = p.nom_com ? ` · ${p.nom_com}` : '';
        const insee = p.insee_com ? ` (${p.insee_com})` : '';
        return `${code}${desc ? ` · ${desc}` : ''}${commune}${insee}`;
      }),
  });
})();
