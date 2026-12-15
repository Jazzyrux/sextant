/* ATLAS — huitième vague, famille 6 : arrêts GTFS Pays de la Loire (Destinéo / Aléop). */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'pays-de-la-loire',
    id: 'ouv-fr-arrets-transport-pays-de-la-loire',
    label: 'Arrêts de transport collectif — Pays de la Loire (GTFS agrégé Destinéo / Aléop)',
    region: 'Pays de la Loire',
    reseau: 'Destinéo / Aléop',
    zipUrl: 'https://mobi-iti-pdl.okina.fr/static/mobiiti_technique/gtfs_global.zip',
    zipBytes: 47613121,
    stopsCompBytes: 390312,
    stopsRawBytes: 1866122,
    count: 16757,
    bbox: [46.1, 48.7, -2.7, 1.0],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/arrets-horaires-et-circuits-des-lignes-de-transports-en-commun-en-pays-de-la-loire-gtfs-destineo-reseaux-aom-aleop-1',
    source:
      'data.gouv.fr / Région des Pays de la Loire — « Arrêts, horaires et circuits des lignes de transports en commun en Pays de la Loire (GTFS Destinéo : réseaux AOM + Aléop) » (632b2a8a8bf5b436bed4f8df), archive ZIP 47 613 121 octets ; seule l’entrée stops.txt (390 312 octets compressés, 1 866 122 octets décompressés, 16 951 arrêts lus) est lue par Range via le relais du site',
    license: 'ODbL 1.0 — Région des Pays de la Loire / data.gouv.fr',
    method:
      'requêtes HTTP Range via le relais du site sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 16 951 arrêts lus, 16 757 posés dans l’emprise Pays de la Loire, 194 hors emprise non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(140,220,170,.95)',
  });
})();
