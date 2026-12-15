/* ATLAS — septième vague : familles France chargées à la suite de la vague 6.
 *
 * Chaque famille a son fichier `open-bases-v7-*.js` ; il est ajouté ici au fil
 * des commits, sans réécrire `layers-search.js`. Les pages WFS ne sont lues
 * qu'à l'activation de la couche.
 */
(function () {
  if (window.ATLAS_OPEN_BASES_V7_LOADED) return;
  window.ATLAS_OPEN_BASES_V7_LOADED = true;
  const files = [
    'open-bases-v7-sites-classes.js',
    'open-bases-v7-reserves-biologiques.js',
    'open-bases-v7-zones-humides.js',
    'open-bases-v7-labels-touristiques.js',
    'open-bases-v7-prsf.js',
    'open-bases-v7-patrimoine-mondial.js',
  ];
  for (const file of files) {
    document.write('<script src="/atlas/' + file + '?v=20261215t"><' + '/script>');
  }
})();
