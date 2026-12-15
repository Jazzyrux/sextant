/* ATLAS — septième vague, famille 2 : réserves biologiques (INPN / PatriNat). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const { lireWfsPolygones } = v6.helpers;
  const READ_AT = '2026-12-15T21:00:00Z';

  v2.register({
    id: 'ouv-fr-reserves-biologiques',
    label: 'Réserves biologiques — intégrales et dirigées (INPN / PatriNat, WFS Géoplateforme)',
    unit: 'réserves biologiques',
    source:
      'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_rb:rb (285 réserves biologiques)',
    license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
    count: 285,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=r%C3%A9serves%20biologiques',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=200 et STARTINDEX croissant ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(70,160,120,.5)',
    read: () =>
      lireWfsPolygones(
        'patrinat_rb:rb',
        (p) => {
          const nom = p.nom_site || 'Réserve biologique';
          const surf = p.surf_off ? ` · ${p.surf_off} ha` : '';
          const fiche = p.url_fiche ? ` · ${p.url_fiche}` : '';
          return `${nom}${surf}${fiche}`;
        },
        {
          page: 200,
          workers: 4,
          proprietesDe: (p) => ({
            idLocal: p.id_local || '',
            nomSite: p.nom_site || '',
            dateCrea: p.date_crea || '',
            urlFiche: p.url_fiche || '',
            surfOff: p.surf_off ?? null,
            marin: p.marin || '',
            operateur: p.operateur || '',
            precision: p.precision || '',
          }),
        }
      ),
  });
})();
