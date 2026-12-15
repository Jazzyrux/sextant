/* ATLAS — septième vague, famille 4 : labels touristiques nationaux (WFS Géoplateforme). */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v5 = window.ATLAS_OPEN_BASES_V5;
  if (!v2 || !v5) return;
  const { lireWfsJson } = v5.helpers;
  const READ_AT = '2026-12-15T21:00:00Z';

  const LABEL = (p) => {
    const nom = p.toponyme || p.commune || 'Commune';
    const com = p.commune && p.commune !== nom ? ` · ${p.commune}` : '';
    const insee = p.insee_com ? ` · ${p.insee_com}` : '';
    return `${nom}${com}${insee}`;
  };

  const layers = [
    {
      id: 'ouv-fr-labels-stations-classees',
      layer: 'LABELS.TOURISTIQUES:stations_classees',
      label: 'Stations classées — labels touristiques (WFS Géoplateforme)',
      unit: 'stations classées',
      count: 500,
      color: 'rgba(255,190,80,.95)',
      source:
        'Géoplateforme — WFS data.geopf.fr/wfs/ows, couche LABELS.TOURISTIQUES:stations_classees (500 stations classées, édition 2026-12-01)',
    },
    {
      id: 'ouv-fr-labels-stations-vertes',
      layer: 'LABELS.TOURISTIQUES:stations_vertes',
      label: 'Stations vertes — labels touristiques (WFS Géoplateforme)',
      unit: 'stations vertes',
      count: 552,
      color: 'rgba(90,190,90,.95)',
      source:
        'Géoplateforme — WFS data.geopf.fr/wfs/ows, couche LABELS.TOURISTIQUES:stations_vertes (552 stations vertes, édition 2026-12-01)',
    },
    {
      id: 'ouv-fr-labels-villages-etape',
      layer: 'LABELS.TOURISTIQUES:villages_etape',
      label: 'Villages étape — labels touristiques (WFS Géoplateforme)',
      unit: 'villages étape',
      count: 79,
      color: 'rgba(190,130,220,.95)',
      source:
        'Géoplateforme — WFS data.geopf.fr/wfs/ows, couche LABELS.TOURISTIQUES:villages_etape (79 villages étape, édition 2026-12-01)',
    },
    {
      id: 'ouv-fr-labels-communes-touristiques',
      layer: 'LABELS.TOURISTIQUES:communes_touristiques',
      label: 'Communes touristiques — labels touristiques (WFS Géoplateforme)',
      unit: 'communes touristiques',
      count: 1429,
      color: 'rgba(255,150,100,.95)',
      source:
        'Géoplateforme — WFS data.geopf.fr/wfs/ows, couche LABELS.TOURISTIQUES:communes_touristiques (1 429 communes touristiques, édition 2026-12-01)',
    },
  ];

  for (const item of layers) {
    v2.register({
      id: item.id,
      label: item.label,
      unit: item.unit,
      source: item.source,
      license: 'Licence Ouverte 2.0 — IGN / Géoplateforme',
      count: item.count,
      bytes: 0,
      readAt: READ_AT,
      sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=labels%20touristiques',
      method:
        'lecture intégrale du WFS Géoplateforme par pages GeoJSON COUNT=2000 et STARTINDEX croissant ; points publiés en WGS 84 ; aucun point dérivé',
      color: item.color,
      read: () =>
        lireWfsJson(item.layer, 'points', (p) => {
          const base = LABEL(p);
          const lab = p.label_tour || '';
          return lab ? `${base} · ${lab}` : base;
        }),
    });
  }
})();
