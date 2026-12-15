/* ATLAS — huitième vague, famille 6 : arrêts GTFS Bretagne (Korrigo). */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'bretagne',
    id: 'ouv-fr-arrets-transport-bretagne',
    label: 'Arrêts de transport collectif — Bretagne (GTFS agrégé Korrigo)',
    region: 'Bretagne',
    reseau: 'Korrigo',
    zipUrl: 'https://www.korrigo.bzh/ftp/OPENDATA/KORRIGOBRET.gtfs.zip',
    zipBytes: 62761251,
    stopsCompBytes: 623782,
    stopsRawBytes: 2376909,
    count: 29239,
    bbox: [47.1, 49.0, -5.3, -0.9],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl: 'https://www.data.gouv.fr/datasets/base-de-donnees-multimodale-transports-publics-en-bretagne-korrigo-gtfs',
    source:
      'data.gouv.fr / Région Bretagne — « Base de données multimodale transports publics en Bretagne - Korrigo - GTFS » (65af92d12d38ceffacb04812), archive ZIP 62 761 251 octets ; seule l’entrée stops.txt (623 782 octets compressés, 2 376 909 octets décompressés, 29 307 arrêts lus) est lue par Range',
    license: 'ODbL 1.0 — Région Bretagne / data.gouv.fr',
    method:
      'requêtes HTTP Range sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 29 307 arrêts lus, 29 239 posés dans l’emprise Bretagne, 36 hors emprise et 32 coordonnées 0,0 non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(120,210,225,.95)',
  });
})();
