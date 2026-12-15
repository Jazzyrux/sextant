/* ATLAS — septième vague, famille 3 : zones humides BCAE 2 et sites Ramsar. */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v6 = window.ATLAS_OPEN_BASES_V6;
  if (!v2 || !v6) return;
  const { lireWfsPolygones } = v6.helpers;
  const READ_AT = '2026-12-15T21:00:00Z';

  v2.register({
    id: 'ouv-fr-zones-humides-bcae',
    label: 'Tourbières et zones humides protégées — BCAE 2 (WFS Géoplateforme)',
    unit: 'zones humides et tourbières BCAE 2',
    source:
      'Géoplateforme / MASAF — WFS data.geopf.fr/wfs/ows, couche TOURBIERES_ZONES-HUMIDES.BCAE:bcae (76 230 zones humides et tourbières protégées BCAE 2, édition 2026)',
    license: 'Licence Ouverte 2.0 — IGN / MASAF',
    count: 76230,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=zones%20humides%20BCAE',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(70,170,210,.45)',
    read: () =>
      lireWfsPolygones(
        'TOURBIERES_ZONES-HUMIDES.BCAE:bcae',
        (p) => {
          const type = p.type_zone || 'Zone humide BCAE 2';
          const commune = p.cog_commune ? ` · commune ${p.cog_commune}` : '';
          const dep = p.cog_departement ? ` · dép. ${p.cog_departement}` : '';
          return `${type}${commune}${dep}`;
        },
        {
          page: 2000,
          workers: 8,
          proprietesDe: (p) => ({
            typeZone: p.type_zone || '',
            cogCommune: p.cog_commune || '',
            cogDepartement: p.cog_departement || '',
            cogRegion: p.cog_region || '',
          }),
        }
      ),
  });

  v2.register({
    id: 'ouv-fr-zones-humides-ramsar',
    label: 'Zones humides Ramsar (INPN / PatriNat, WFS Géoplateforme)',
    unit: 'sites Ramsar',
    source:
      'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_ramsar:ramsar (56 zones humides protégées par la convention de Ramsar)',
    license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
    count: 56,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=ramsar',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=200 et STARTINDEX croissant ; polygones complets, tous anneaux et sommets conservés ; aucun point dérivé',
    color: 'rgba(40,130,190,.5)',
    read: () =>
      lireWfsPolygones(
        'patrinat_ramsar:ramsar',
        (p) => {
          const nom = p.nom_site || 'Site Ramsar';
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
})();
