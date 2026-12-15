/* ATLAS — septième vague, famille 6 : patrimoine mondial UNESCO, Grands Sites de France et Géoparcs (INPN / PatriNat). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const { lireWfsPolygones } = v6.helpers;
  const READ_AT = '2026-12-15T21:00:00Z';

  const communes = [
    {
      id: 'ouv-fr-unesco-patrimoine-mondial',
      layer: 'patrinat_bpm:Bien_patrimoine_mondial_UNESCO',
      label: 'Biens du patrimoine mondial UNESCO (INPN / PatriNat, WFS Géoplateforme)',
      unit: 'biens du patrimoine mondial UNESCO',
      count: 7,
      color: 'rgba(245,200,70,.55)',
      source:
        'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_bpm:Bien_patrimoine_mondial_UNESCO (7 biens du patrimoine mondial UNESCO)',
    },
    {
      id: 'ouv-fr-grands-sites-france',
      layer: 'patrinat_gsf:gsf',
      label: 'Grands Sites de France (INPN / PatriNat, WFS Géoplateforme)',
      unit: 'Grands Sites de France',
      count: 42,
      color: 'rgba(230,140,70,.55)',
      source:
        'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_gsf:gsf (42 Grands Sites de France)',
    },
    {
      id: 'ouv-fr-geoparcs',
      layer: 'patrinat_geoparc:geoparc',
      label: 'Géoparcs mondiaux UNESCO (INPN / PatriNat, WFS Géoplateforme)',
      unit: 'géoparcs',
      count: 9,
      color: 'rgba(190,110,230,.55)',
      source:
        'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_geoparc:geoparc (9 géoparcs mondiaux UNESCO)',
    },
  ];

  for (const item of communes) {
    v2.register({
      id: item.id,
      label: item.label,
      unit: item.unit,
      source: item.source,
      license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
      count: item.count,
      bytes: 0,
      readAt: READ_AT,
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=patrimoine%20mondial%20UNESCO',
      method:
        'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=200 et STARTINDEX croissant ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
      color: item.color,
      read: () =>
        lireWfsPolygones(
          item.layer,
          (p) => {
            const nom = p.nom_site || item.unit;
            const surf = p.surf_off ? ` · ${p.surf_off} ha` : '';
            const fiche = p.url_fiche ? ` · ${p.url_fiche}` : '';
            return `${nom}${surf}${fiche}`;
          },
          {
            page: 200,
            workers: 2,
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
  }
})();
