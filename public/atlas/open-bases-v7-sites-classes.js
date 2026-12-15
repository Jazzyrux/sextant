/* ATLAS — septième vague, famille 1 : sites classés au titre de la loi de 1930 (INPN / PatriNat). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const { lireWfsPolygones } = v6.helpers;
  const READ_AT = '2026-12-15T21:00:00Z';

  v2.register({
    id: 'ouv-fr-sites-classes',
    label: 'Sites classés — loi de 1930 (INPN / PatriNat, WFS Géoplateforme)',
    unit: 'sites classés',
    source:
      'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_sc:sc (2 657 sites classés au titre de la loi de 1930)',
    license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
    count: 2657,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=sites%20class%C3%A9s',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=500 et STARTINDEX croissant ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(120,210,150,.5)',
    read: () =>
      lireWfsPolygones(
        'patrinat_sc:sc',
        (p) => {
          const nom = p.nom_site || 'Site classé';
          const surf = p.surf_off ? ` · ${p.surf_off} ha` : '';
          const fiche = p.url_fiche ? ` · ${p.url_fiche}` : '';
          return `${nom}${surf}${fiche}`;
        },
        {
          page: 500,
          workers: 4,
          proprietesDe: (p) => ({
            idLocal: p.id_local || '',
            nomSite: p.nom_site || '',
            dateCrea: p.date_crea || '',
            urlFiche: p.url_fiche || '',
            surfOff: p.surf_off ?? null,
            marin: p.marin || '',
            precision: p.precision || '',
          }),
        }
      ),
  });
})();
