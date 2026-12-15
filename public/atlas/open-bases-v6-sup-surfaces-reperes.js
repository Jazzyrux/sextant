/* ATLAS — sixième vague, famille 1 : repère de l'assiette surfacique sans géométrie.
 *
 * La couche source `wfs_sup:assiette_sup_s` publie 140 630 entités, dont 1
 * avec une géométrie null (`AC4bis_AvapGIVET_20200306_ass`, partition
 * `210801734_SUP_08190_AC4bis`). Le code commune 08190 est celui de Givet.
 * Le point est dérivé au centre de la commune (API géo), jamais inventé
 * ailleurs ; il est déclaré dans le libellé et la fiche.
 */
(function () {
  'use strict';

  const v2 = window.ATLAS_OPEN_BASES_V2;
  if (!v2) return;
  const READ_AT = '2026-12-15T20:10:00Z';
  const RECORDS = [{
    lat: 50.1473,
    lon: 4.8374,
    count: 1,
    label: 'AC4bis_AvapGIVET_20200306_ass · Périmètre du PVAP · point dérivé au centre de la commune de Givet (08190) (géométrie absente de la source)',
    derived: true,
    properties: {
      nomass: 'AC4bis_AvapGIVET_20200306_ass',
      typeass: 'Périmètre du PVAP',
      suptype: 'ac4bis',
      partition: '210801734_SUP_08190_AC4bis',
      commune: 'Givet',
      codeCommune: '08190',
      pointDérivé: true,
    },
  }];

  v2.register({
    id: 'ouv-fr-sup-assiettes-surfaciques-reperes',
    label: 'Servitudes d’utilité publique — repère de l’assiette surfacique sans géométrie',
    unit: 'repères d’assiettes surfaciques dérivés',
    source:
      'Géoplateforme — couche wfs_sup:assiette_sup_s : 1 entité sur 140 630 a une géométrie null (AC4bis_AvapGIVET_20200306_ass, partition 210801734_SUP_08190_AC4bis) ; point dérivé au centre de la commune de Givet (08190) via l’API géo',
    license: 'Licence Ouverte 2.0 — IGN / Géoportail de l’urbanisme / API géo',
    count: 1,
    bytes: 0,
    readAt: READ_AT,
    sourceUrl: 'https://www.geoportail-urbanisme.gouv.fr/',
    method:
      'point dérivé au centre de la commune de Givet (code 08190, API géo geo.api.gouv.fr) pour l’unique entité wfs_sup:assiette_sup_s dont la géométrie est null ; aucun autre point inventé ; le libellé et la fiche déclarent le point dérivé',
    color: 'rgba(230,120,160,.95)',
    read: () => Promise.resolve({
      kind: 'points',
      records: RECORDS,
      count: RECORDS.length,
      derived: {
        method:
          'point dérivé au centre de la commune de Givet (code 08190, API géo geo.api.gouv.fr) pour l’entité wfs_sup:assiette_sup_s dont la géométrie est null ; libellé et fiche déclarent le point dérivé',
        placed: RECORDS.length,
        derived: RECORDS.length,
        total: 1,
        note: '1 point dérivé au centre de la commune de Givet (08190) pour 1 entité wfs_sup:assiette_sup_s sans géométrie (geometry null)',
      },
    }),
  });
})();
