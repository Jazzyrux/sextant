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
      'https://static.data.gouv.fr/resources/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands/3873ccc7-44d9-40f3-a133-920944af0c29/20261208-091741/pt-th-offer-atoumod-gtfs-20261208-561-opendata.zip',
    zipBytes: 48327005,
    stopsCompBytes: 265816,
    stopsRawBytes: 1074633,
    count: 12503,
    bbox: [48.0, 50.2, -2.2, 2.0],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/base-de-donnees-multimodale-des-reseaux-de-transport-public-normands',
    source:
      'data.gouv.fr / Syndicat mixte Atoumod — « Base de données multimodale des réseaux de transport public normands » (5ced52ed8b4c4177b679d377), archive ZIP 48 327 005 octets ; seule l’entrée stops.txt (265 816 octets compressés, 1 074 633 octets décompressés, 12 548 arrêts lus) est lue par Range',
    license: 'Licence Ouverte 2.0 — Syndicat mixte Atoumod / data.gouv.fr',
    method:
      'requêtes HTTP Range sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 12 548 arrêts lus, 12 503 posés dans l’emprise Normandie, 45 hors emprise (liaisons maritimes et internationales) non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(190,225,140,.95)',
  });
})();
