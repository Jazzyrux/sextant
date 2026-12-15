/* ATLAS — huitième vague, famille 6 : couche de synthèse des 8 agrégats GTFS. */
(function () {
  'use strict';
  const gtfs = window.ATLAS_GTFS_STOPS;
  if (!gtfs) return;
  gtfs.registerSynthese();
})();
