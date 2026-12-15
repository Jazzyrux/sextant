/* ATLAS — huitième vague, famille 6 : arrêts GTFS Auvergne-Rhône-Alpes (Oùra). */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerRegion({
    slug: 'auvergne-rhone-alpes',
    id: 'ouv-fr-arrets-transport-auvergne-rhone-alpes',
    label: 'Arrêts de transport collectif — Auvergne-Rhône-Alpes (GTFS agrégé Oùra)',
    region: 'Auvergne-Rhône-Alpes',
    reseau: 'Oùra',
    zipUrl:
      'https://api.oura3.cityway.fr/dataflow/offre-tc/download?provider=OURA&dataFormat=GTFS&dataProfil=OPENDATA',
    zipBytes: 111782888,
    stopsCompBytes: 607027,
    stopsRawBytes: 2470074,
    count: 30319,
    bbox: [44.0, 46.9, 1.8, 7.3],
    readAt: '2026-12-15T23:55:00Z',
    datasetUrl: 'https://www.data.gouv.fr/datasets/agregat-oura',
    source:
      'data.gouv.fr / Oùra — « Agrégat Oùra » (61f7b4f89e4131deaf48fe02), agrégat régional GTFS Auvergne-Rhône-Alpes, archive ZIP dynamique 111 782 888 octets au relevé ; seule l’entrée stops.txt (607 027 octets compressés, 2 470 074 octets décompressés, 30 322 arrêts lus) est lue, en flux car le serveur répond HTTP 200 sans Range',
    license: 'ODbL 1.0 — Oùra / data.gouv.fr',
    method:
      'archive lue en flux (Range ignoré, HTTP 200) ; seule stops.txt est décompressée et lue en flux ; 30 322 arrêts lus, 30 319 posés dans l’emprise Auvergne-Rhône-Alpes, 2 hors emprise (Avignon) et 1 coordonnée 0,0 non posés ; aucun doublon de stop_id ; stop_times.txt et shapes.txt jamais lus',
    color: 'rgba(255,170,110,.95)',
  });
})();
