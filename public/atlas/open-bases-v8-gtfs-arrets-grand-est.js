/* ATLAS — huitième vague, famille 6 : arrêts GTFS Grand Est (Fluo Grand Est). */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'grand-est',
    id: 'ouv-fr-arrets-transport-grand-est',
    label: 'Arrêts de transport collectif — Grand Est (GTFS agrégé Fluo Grand Est)',
    region: 'Grand Est',
    reseau: 'Fluo Grand Est',
    zipUrl: 'https://tsi.grandest2.cityway.fr/ftp/opendata/REGION_GRANDEST.gtfs.zip',
    zipBytes: 99722009,
    stopsCompBytes: 1019518,
    stopsRawBytes: 3365440,
    count: 43141,
    bbox: [47.3, 50.3, 3.2, 8.4],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/agregat-des-reseaux-urbains-et-interurbains-en-region-grand-est',
    source:
      'data.gouv.fr / Fluo Grand Est — « Agrégat des réseaux urbains et interurbains en Région Grand Est » (691758cb5dede017e972500f), archive ZIP 99 722 009 octets ; seule l’entrée stops.txt (1 019 518 octets compressés, 3 365 440 octets décompressés, 43 297 arrêts lus) est lue par Range',
    license: 'Licence Ouverte 2.0 — Fluo Grand Est / data.gouv.fr',
    method:
      'requêtes HTTP Range sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 43 297 arrêts lus, 43 141 posés dans l’emprise Grand Est, 132 hors emprise et 24 coordonnées 0,0 non posés ; 0 doublon de stop_id (les stop_id sources sont conservés tels quels, sans écrasement des espaces internes) ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(240,160,140,.95)',
  });
})();
