/* ATLAS — huitième vague, famille 6 : arrêts GTFS Île-de-France Mobilités. */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'ile-de-france',
    id: 'ouv-fr-arrets-transport-ile-de-france',
    label: 'Arrêts de transport collectif — Île-de-France (GTFS agrégé Île-de-France Mobilités)',
    region: 'Île-de-France',
    reseau: 'Île-de-France Mobilités',
    zipUrl: 'https://eu.ftp.opendatasoft.com/stif/GTFS/IDFM-gtfs.zip',
    zipBytes: 175305495,
    stopsCompBytes: 1705929,
    stopsRawBytes: 5057156,
    count: 53636,
    bbox: [48.0, 49.3, 1.3, 3.7],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl:
      'https://www.data.gouv.fr/datasets/reseau-urbain-et-interurbain-dile-de-france-mobilites',
    source:
      'data.gouv.fr / Île-de-France Mobilités — « Réseau urbain et interurbain d’Île-de-France Mobilités » (6449c52caeceb71273a42dd3), archive ZIP 175 305 495 octets ; seule l’entrée stops.txt (1 705 929 octets compressés, 5 057 156 octets décompressés, 53 660 arrêts lus) est lue par Range via le relais du site',
    license: 'Licence ouverte Île-de-France Mobilités (other-open) — data.gouv.fr',
    method:
      'requêtes HTTP Range via le relais du site sur le répertoire central, l’en-tête local et le segment compressé de stops.txt ; décompression et lecture CSV en flux ; 53 660 arrêts lus, 53 636 posés dans l’emprise Île-de-France, 24 hors emprise (Transilien) non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(110,170,245,.95)',
  });
})();
