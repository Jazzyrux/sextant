/* ATLAS — sixième vague, famille 2 : repères des 77 ZAER sans géométrie.
 *
 * La couche source `zaer:zaer` publie 1 120 128 entités, dont 77 avec une
 * géométrie `null`. Ces 77 entités portent toutes un code commune (`cog`).
 * Le point est dérivé au centre de la commune (API géo, geo.api.gouv.fr),
 * jamais inventé ailleurs ; il est déclaré dans le libellé et la fiche.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  const v4 = window.ATLAS_OPEN_BASES_V4;
  if (!v2 || !v4) return;
  const READ_AT = '2026-12-15T20:10:00Z';
  const DATA = [
    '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',
    'NuH0sjuTzE0RxZ0PH/4P4WXDIjklAAA='
  ].join('');

  async function records() {
    const rows = await v4.helpers.decodeConfig(DATA);
    return rows.map(([lat, lon, nom, filiere, d1, d2, d3, cog, dep, epci, usage, productible, puissance, commune]) => {
      const detail = [d1, d2, d3].filter(Boolean).join(' / ');
      return {
        lat,
        lon,
        count: 1,
        label: `${nom} · ${filiere}${detail ? ` · ${detail}` : ''} · commune ${commune} (${cog}) · point dérivé au centre de la commune (géométrie absente de la source)`,
        derived: true,
        properties: {
          nom, filiere, detail_filiere1: d1, detail_filiere2: d2, detail_filiere3: d3,
          cog, dep, epci, usage_sol: usage, productible, puissance, commune, pointDérivé: true,
        },
      };
    });
  }

  v2.register({
    id: 'ouv-fr-zaer-reperes',
    label: 'ZAER — repères des entités sans géométrie (point dérivé au centre de commune)',
    unit: 'repères ZAER dérivés',
    source:
      'Géoplateforme — couche zaer:zaer : 77 entités sur 1 120 128 ont une géométrie null ; toutes portent un code commune cog ; point dérivé au centre de la commune (API géo, geo.api.gouv.fr)',
    license: 'Licence Ouverte 2.0 — IGN / data.gouv.fr / API géo',
    count: 77,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.data.gouv.fr/fr/datasets/?q=zones%20d%27acc%C3%A9l%C3%A9ration%20des%20%C3%A9nergies%20renouvelables',
    method:
      '77 points dérivés au centre de la commune (code cog, API géo) pour les 77 entités ZAER dont la géométrie est null ; aucun autre point inventé ; le libellé et la fiche déclarent le point dérivé',
    color: 'rgba(255,190,70,.95)',
    read: async () => {
      const RECORDS = await records();
      return {
        kind: 'points',
        records: RECORDS,
        count: RECORDS.length,
        derived: {
          method:
            'point dérivé au centre de la commune (code cog, API géo geo.api.gouv.fr) pour chaque entité ZAER dont la géométrie est null ; les 77 entités sont localisables par leur commune ; libellé et fiche déclarent le point dérivé',
          placed: RECORDS.length,
          derived: RECORDS.length,
          total: 77,
          note: '77 point(s) dérivé(s) au centre de commune pour 77 entité(s) ZAER sans géométrie (geometry null) · 40 commune(s) distincte(s)',
        },
      };
    },
  });
})();
