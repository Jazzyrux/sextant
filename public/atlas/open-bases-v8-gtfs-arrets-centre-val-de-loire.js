/* ATLAS — huitième vague, famille 6 : arrêts GTFS Centre-Val de Loire (JVMALIN). */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'centre-val-de-loire',
    id: 'ouv-fr-arrets-transport-centre-val-de-loire',
    label: 'Arrêts de transport collectif — Centre-Val de Loire (GTFS agrégé JVMALIN)',
    region: 'Centre-Val de Loire',
    reseau: 'JVMALIN',
    zipUrl: 'https://fr.ftp.opendatasoft.com/centrevaldeloire/OKINAGTFS/GTFS_AGREGE/JVMALIN.zip',
    zipBytes: 41255473,
    stopsCompBytes: 371241,
    stopsRawBytes: 1697823,
    count: 17450,
    bbox: [46.2, 49.0, -0.2, 3.3],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/arrets-itineraires-et-horaires-theoriques-des-reseaux-de-transport-des-membres-de-jvmalin',
    source:
      'data.gouv.fr / JVMALIN — « Arrêts, itinéraires et horaires théoriques des réseaux de transport des membres de JVMALIN » (5e6435f59ce2e71b24f4c8c0), archive ZIP 41 255 473 octets ; seule l’entrée stops.txt (371 241 octets compressés, 1 697 823 octets décompressés, 17 450 arrêts lus) est lue par Range via le relais du site',
    license: 'ODbL 1.0 — JVMALIN / data.gouv.fr',
    method:
      'requêtes HTTP Range via le relais du site sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 17 450 arrêts lus, 17 450 posés dans l’emprise Centre-Val de Loire ; aucun hors emprise, aucune coordonnée invalide, aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(180,180,245,.95)',
  });
})();
