/* ATLAS — huitième vague : familles France ajoutées au fil des commits.
 *
 * Chaque famille a son fichier `open-bases-v8-*.js`, chargé ici sans réécrire
 * `layers-search.js`. Les sources ne sont lues qu'à l'activation de la couche.
 */
(function () {
  if (window.ATLAS_OPEN_BASES_V8_LOADED) return;
  window.ATLAS_OPEN_BASES_V8_LOADED = true;
  const files = [
    'open-bases-v8-monuments-historiques.js',
    'open-bases-v8-georisques.js',
    'open-bases-v8-chaleur.js',
    'open-bases-v8-eurovelo.js',
    'open-bases-v8-gtfs-arrets.js',
    'open-bases-v8-gtfs-arrets-auvergne-rhone-alpes.js',
    'open-bases-v8-gtfs-arrets-nouvelle-aquitaine.js',
    'open-bases-v8-gtfs-arrets-grand-est.js',
    'open-bases-v8-gtfs-arrets-pays-de-la-loire.js',
    'open-bases-v8-gtfs-arrets-bretagne.js',
    'open-bases-v8-gtfs-arrets-centre-val-de-loire.js',
    'open-bases-v8-gtfs-arrets-normandie.js',
    'open-bases-v8-gtfs-arrets-ile-de-france.js',
    'open-bases-v8-gtfs-arrets-synthese.js',
  ];
  for (const file of files) {
    document.write('<script src="/atlas/' + file + '?v=20261216a"><' + '/script>');
  }
})();
