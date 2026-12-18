/* ATLAS — huitième vague, famille 6 : arrêts GTFS Normandie (Atoumod). */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'normandie',
    id: 'ouv-fr-arrets-transport-normandie',
    label: 'Arrêts de transport collectif — Normandie (GTFS agrégé Atoumod)',
    region: 'Normandie',
    reseau: 'Atoumod',
    zipUrl:
      'https://static.data.gouv.fr/resources/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands/3873ccc7-44d9-40f3-a133-920944af0c29/20261217-144023/pt-th-offer-atoumod-gtfs-20261217-856-opendata.zip',
    zipBytes: 48789162,
    stopsCompBytes: 266136,
    stopsRawBytes: 1074841,
    count: 12512,
    bbox: [48.0, 50.2, -2.2, 2.0],
    readAt: '2026-12-18T09:12:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands',
    source:
      'data.gouv.fr / Syndicat mixte Atoumod — « Base de données multimodale des réseaux de transport public normands » (5ced52ed8b4c4177b679d377), archive ZIP 48 789 162 octets découverte dynamiquement dans l’API data.gouv (repli sur l’URL connue) ; seule l’entrée stops.txt (266 136 octets compressés, 1 074 841 octets décompressés, 12 557 arrêts lus) est lue par Range',
    license: 'Licence Ouverte 2.0 — Syndicat mixte Atoumod / data.gouv.fr',
    method:
      'requêtes HTTP Range sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 12 557 arrêts lus, 12 512 posés dans l’emprise Normandie, 45 hors emprise (liaisons maritimes et internationales) non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(190,225,140,.95)',
  });
})();
