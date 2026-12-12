/**
 * Couche « GPS Jamming » : les cellules H3 du fichier du jour de gpsjam.org.
 *
 * L'entrée `gps-jamming` du catalogue amont embarque son relevé dans le code de
 * la source. gpsjam.org publie deux documents ouverts, sans clé :
 *
 *   - `data/manifest.csv` : une ligne par jour (`date,suspect,hexes,source`) ;
 *     la dernière date est le jour disponible, et sa colonne
 *     `num_bad_aircraft_hexes` donne le compte publié par la source ;
 *   - `data/<date>-h3_4.csv` : une cellule par ligne
 *     (`hex,count_good_aircraft,count_bad_aircraft`).
 *
 * Le fichier ne donne aucune latitude ni longitude : il donne des identifiants
 * de cellule H3 à la résolution 4. Chaque point est donc le centre de sa
 * cellule, calculé par la bibliothèque `h3-js` (Apache-2.0, version épinglée) :
 * c'est un point dérivé, et la fiche le dit. Un point ne sort jamais de la
 * cellule dont il vient, et aucun point par défaut n'est dessiné.
 *
 * Le nom du fichier et la date du manifeste voyagent dans le relevé. La date du
 * manifeste est la fraîcheur de la couche ; à défaut, la fiche dit
 * « lu le <date ISO> ».
 */
import { msg } from '../../i18n/marker.js';

export const GPS_JAM_ENTRY = Object.freeze({
  id: 'gps-jamming',
  kind: 'layer',
  label: msg('GPS Jamming'),
  category: 'infrastructure',
  provider: 'gpsjam.org',
  attribution: msg(
    'Source : gpsjam.org, fichier du jour (cellules H3, ADS-B Exchange)',
  ),
  license: 'Données gpsjam.org ; h3-js Apache-2.0',
  licenseUrl: 'https://github.com/uber/h3-js',
  access: 'live',
  reader: 'gpsjam',
  unit: 'cellules',
  sourceUrl: 'https://gpsjam.org/data/manifest.csv',
  // Le fichier du jour pèse quelques mégaoctets ; le manifeste, quelques lignes.
  maxBytes: 12_000_000,
  timeoutMs: 60_000,
  cacheMs: 60 * 60 * 1000,
});
