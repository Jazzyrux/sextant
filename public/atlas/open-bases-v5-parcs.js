/* ATLAS — vague 5, famille 3 : parcs naturels régionaux et parcs nationaux (INPN / PatriNat). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T19:30:00Z';

  v2.register({
    id: 'ouv-fr-pnr',
    label: 'Parcs naturels régionaux — INPN / PatriNat (WFS Géoplateforme)',
    unit: 'parcs naturels régionaux',
    source:
      'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_pnr:pnr (60 parcs naturels régionaux, métropole et outre-mer)',
    license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
    count: 60,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=parcs%20naturels%20r%C3%A9gionaux',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant, jusqu’au total annoncé ; chaque parc garde tous ses anneaux et sommets ; aucun point dérivé',
    color: 'rgba(110,200,120,.45)',
    read: () =>
      lireWfsJson('patrinat_pnr:pnr', 'polygons', (p) => {
        const nom = p.nom_site || 'Parc naturel régional';
        const fiche = p.url_fiche ? ` · ${p.url_fiche}` : '';
        return `${nom}${fiche}`;
      }),
  });

  v2.register({
    id: 'ouv-fr-pn',
    label: 'Parcs nationaux — INPN / PatriNat (WFS Géoplateforme)',
    unit: 'parcs nationaux',
    source:
      'INPN / PatriNat (OFB-MNHN) — WFS Géoplateforme data.geopf.fr/wfs/ows, couche patrinat_pn2:pn (26 cœurs et aires d’adhésion de parcs nationaux)',
    license: 'Licence Ouverte 2.0 — INPN / PatriNat / OFB',
    count: 26,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=parcs%20nationaux',
    method:
      'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant, jusqu’au total annoncé ; chaque parc garde tous ses anneaux et sommets ; aucun point dérivé',
    color: 'rgba(50,150,100,.5)',
    read: () =>
      lireWfsJson('patrinat_pn2:pn', 'polygons', (p) => {
        const nom = p.nom_site || 'Parc national';
        const partie = p.id_local ? ` · ${p.id_local}` : '';
        return `${nom}${partie}`;
      }),
  });
})();
