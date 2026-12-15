/* ATLAS — huitième vague, famille 6 : arrêts GTFS Nouvelle-Aquitaine. */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'nouvelle-aquitaine',
    id: 'ouv-fr-arrets-transport-nouvelle-aquitaine',
    label: 'Arrêts de transport collectif — Nouvelle-Aquitaine (GTFS agrégé Nouvelle-Aquitaine Mobilités)',
    region: 'Nouvelle-Aquitaine',
    reseau: 'Nouvelle-Aquitaine Mobilités',
    zipUrl:
      'https://www.pigma.org/public/opendata/nouvelle_aquitaine_mobilites/publication/naq-aggregated-gtfs.zip',
    zipBytes: 76895261,
    stopsCompBytes: 988814,
    stopsRawBytes: 3942131,
    count: 44908,
    bbox: [42.6, 47.3, -1.9, 2.7],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/arrets-horaires-et-parcours-theoriques-des-reseaux-nva-mobilite-agreges-1',
    source:
      'data.gouv.fr / Nouvelle-Aquitaine Mobilités — « Arrêts, horaires et parcours théoriques des réseaux de transport public des membres du syndicat Nouvelle-Aquitaine Mobilités » (6246416dbd6bdfe8bceb4ce1), archive ZIP 76 895 261 octets ; seule l’entrée stops.txt (988 814 octets compressés, 3 942 131 octets décompressés, 44 972 arrêts lus) est lue par Range',
    license: 'ODbL 1.0 — Nouvelle-Aquitaine Mobilités / data.gouv.fr',
    method:
      'requêtes HTTP Range sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 44 972 arrêts lus, 44 908 posés dans l’emprise Nouvelle-Aquitaine, 64 hors emprise non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(255,205,120,.95)',
  });
})();
