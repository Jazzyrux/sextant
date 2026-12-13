# Inventaire honnête des sources

Ce document répond à une seule question : **qu'est-ce qui est réellement branché,
qu'est-ce qui est en double, et qu'est-ce qui manque** — en particulier pour la
France et pour CKAN. Aucun chiffre n'entre ici sans une URL lue le 2026-12-12.

Méthode : lecture unique du dépôt (`src/live/sources.json`, `src/worldFeeds/`,
registres `transitFeeds`/`railFeeds`, `docs/ATLAS-CKAN.md`,
`docs/dataset-coverage.json`), puis vérification sur les API publiques le
2026-12-12. Les chiffres du dépôt gardent leur date de mesure d'origine ; ils ne
sont pas rafraîchis par ce document.

---

## 1. Sources déjà branchées

« Servi » veut dire : ce que la couche pose réellement sur le globe ou ce que le
registre sert réellement, pas ce que la source annonce.

| Source | Couche ATLAS | Réellement servi | Date | Direct ou figé | URL vérifiée |
| --- | --- | --- | --- | --- | --- |
| OpenSky Network | `flights` | Flux `states/all` lu en direct ; le nombre d'aéronefs n'est pas stocké dans le dépôt | code lu 2026-12-12 | Direct | <https://opensky-network.org/api/states/all?extended=1> |
| adsb.lol (repli vols) | `flights`, `military` | 1 490 aéronefs pour `flights`, 28 pour `military` | 2026-12-11 | Direct | <https://api.adsb.lol/v2/lat/48.85/lon/2.35/dist/200> |
| Récepteur ADS-B local | `local-adsb` | 0 point sans matériel branché ; couche `local-only` | code lu 2026-12-12 | Direct (local) | — |
| Catalogues live (GBFS, GTFS-RT, open data) | 6 groupes `live-*` | 1 135 flux (1 133 confirmés à la sonde) + 12 712 capteurs openSenseMap = **13 847 sources** | 2026-12-02 | Direct | `src/live/sources.json`, `docs/CATALOGUE-LIVE-SOURCES.md` |
| Registre GTFS-RT | `transit` | 52 flux, 52 activés | 2026-12-12 | Direct | `src/data/transitFeeds.js` |
| Registre ferroviaire | `rail` | 30 flux, 30 activés | 2026-12-12 | Direct | `src/data/railFeeds.js` |
| GBFS | `bikeshare`, `live-bikeshare-stations` | 672 flux GBFS dans le groupe | 2026-12-02 | Direct | `src/live/sources.json` |
| worldmonitor (63 couches) | `worldFeeds` | 63 couches, 1 005 flux déclarés ; **12 couches `live`**, 10 à clé, **41 indisponibles** (jeu embarqué, aucun flux public) | 2026-12-11 | Direct ou figé selon la couche | `docs/WORLD-FEEDS-RELEVE.md` |
| — dont `flights` / `military` | `worldFeeds` | 1 490 / 28 aéronefs | 2026-12-11 | Direct | idem |
| — dont `natural` (NASA EONET) | `worldFeeds` | 41 événements, 41 points | 2026-12-11 | Direct | <https://eonet.gsfc.nasa.gov/api/v3/events?days=30> |
| — dont `weather` (NWS) | `weather-*` | 7 alertes, 7 points | 2026-12-11 | Direct | <https://api.weather.gov/alerts/active> |
| — dont `gps-jamming` | `worldFeeds` | 648 cellules, **0 point** | 2026-12-11 | Direct | `docs/WORLD-FEEDS-RELEVE.md` |
| — dont `renewable-installations` | `worldFeeds` | 24 794 centrales, 2 000 points affichés | 2026-12-11 | Direct | idem |
| — dont `fires` (NASA FIRMS) | `local-firms` | Refusé sans clé : HTTP 400 « Invalid MAP_KEY » | 2026-12-11 | Direct si clé | idem |
| CKAN (19 portails) | 49 indicateurs ATLAS | 91 051 points sur 15 pays, à partir de **84 jeux sources** | 2026-11-28 | Figé (census) | `docs/ATLAS-CKAN.md` |
| CKAN, couche statistique | `statistical-observations` | 415 450 jeux inventoriés, 225 928 placés, 23 235 points, 19 sources | 2026-11-28 | Figé (census) | idem |
| CKAN thématique | `defibrillators`, `libraries`, `pharmacies` | 429 / 13 / 57 points | 2026-11-28 | Figé (cache 24 h) | `docs/CKAN-SILO.md` |
| BAN (102 départements) | `addresses` | **26 056 276 adresses lues et posées**, 0 sans coordonnée, magasin 561 Mo (cache non versionné) | 2026-12-13 | Direct | <https://adresse.data.gouv.fr/data/ban/adresses/latest/> |
| DVF (2A, millésime 2024) | `property-sales` | 7 503 lignes lues, **7 390 points**, 113 lignes sans coordonnée comptées | 2026-12-12 | Direct (fichier) | <https://files.data.gouv.fr/geo-dvf/latest/csv/2024/departements/2A.csv.gz> |
| Cadastre (WFS IGN) | `cadastral-parcels` | 17 537 parcelles annoncées dans la fenêtre, **17 537 posées** (4 pages) | 2026-12-13 | Direct | <https://data.geopf.fr/wfs/ows> |
| Géorisques (Gaspar) | `natural-hazards` | 10 communes, 111 risques, **10 points** au centre publié de la commune | 2026-12-12 | Direct | <https://www.georisques.gouv.fr/api/v1/gaspar/risques> |
| GTFS-RT Atoumod (Normandie) | `transit-vehicles` | **187 véhicules** positionnés à la lecture | 2026-12-12 | Direct | <https://proxy.transport.data.gouv.fr/resource/atoumod-gtfs-rt-vehicle-position> |
| Carnet d'entreprises | `business-intel` et vues marché | 59 454 896 lignes, dont 384 555 localisées | 2026-11-29 | Figé (relevé) | `docs/dataset-coverage.json` |
| SIRENE (Insee) | carnet d'entreprises | 30 279 536 lignes importées, **0 localisée** | 2026-11-29 | Figé | idem |
| `live-wis2` | `live-wis2` | 0 point : client MQTT non branché | 2026-12-02 | — | `docs/LIVE-SOURCES.md` |

Ce qui n'est **pas** mesuré dans le dépôt, et n'est donc pas affirmé ici :
le nombre de points CCTU/CCTV, radio, trafic routier, caméras, et le nombre
d'aéronefs réellement rendus par OpenSky à une heure donnée.

---

## 2. Doublons

Familles présentes plusieurs fois sous des identifiants différents. « Garder »
donne l'identifiant à conserver ; l'autre devient une vue ou disparaît.

| Famille | Identifiants présents | Preuve | Garder |
| --- | --- | --- | --- |
| CKAN générique | `ckan`, `ckan-services`, `ckan-geojson` (+ `pipeline`) | Retirés du catalogue le 2026-11-26 (`docs/CKAN-SILO.md`) ; fichiers `src/app/layers/ckan*.js` encore là, non enregistrés | `statistical-observations` + couches thématiques |
| Vols | `flights` (OpenSky) et `worldFeeds.flights` (adsb.lol) | Deux fournisseurs pour le même thème ; mesure 2026-12-11 sur adsb.lol | `flights` |
| Militaire | `military` (OpenSky filtré) et `worldFeeds.military` (même URL adsb.lol) | Même `sourceUrl` dans `src/worldFeeds/catalogue.json` | `military` |
| Satellites | `satellites` (CelesTrak) et `worldFeeds.satellites` (CelesTrak) | Même endpoint `gp.php?GROUP=stations` | `satellites` |
| Incendies | `local-firms` (FIRMS) et `worldFeeds.fires` (FIRMS) | Même fournisseur NASA FIRMS ; `fire-perimeters` (NIFC) est autre chose, à garder | `local-firms` |
| Câbles sous-marins | `telegeography-submarine-cables` et `worldFeeds.cables` | La couche worldFeeds est un jeu embarqué, sans flux public ni licence déclarée | `telegeography-submarine-cables` |
| Datacenters | `local-datacenters` et `worldFeeds.datacenters` | Jeu embarqué côté worldmonitor, aucune adresse publique | `local-datacenters` |
| Transit / rail | `transit` (52 flux) et `rail` (30 flux) | **7 URL identiques** : `mbta-rail`, `rtd-denver-rail`, `capmetro-rail`, `metrotransit-rail`, `adelaide-metro`, `tbm-bordeaux`, `tam-montpellier` | `transit` ; `rail` devient un filtre de mode, pas un second registre |
| Vélos en libre-service | `bikeshare` et `live-bikeshare-stations` | Même catalogue GBFS, deux lectures | `bikeshare` (la couche), groupe `live-bikeshare-stations` comme source |
| Vélib' Paris | `fr-paris-bike-share` (ODbL, figé) et flux GBFS Vélib' | `src/live/sources.json` ligne 19669 | Flux GBFS (direct) |
| CKAN : deux chemins | `statistical-observations` et les 49 indicateurs ATLAS | Même census, mêmes 19 portails ; un jeu peut produire deux points | Indicateurs pour les thèmes, `statistical-observations` pour le reste |

Non-doublons vérifiés : `news` et `worldFeeds` sont deux familles distinctes ;
`osm-places` est une recherche locale et n'alimente pas `places` ;
`local-adsb` est un récepteur physique, pas une seconde lecture d'OpenSky.

---

## 3. France et CKAN : le chiffre vrai

### 3.1 Ce que data.gouv.fr expose réellement

Lecture API le 2026-12-12, `https://www.data.gouv.fr/api/1/` :

| Mesure | Valeur | URL |
| --- | ---: | --- |
| Jeux de données | **77 736** | <https://www.data.gouv.fr/api/1/datasets/?page_size=1> |
| Organisations | 7 335 | <https://www.data.gouv.fr/api/1/organizations/?page_size=1> |
| Jeux déclarés `lov2` (Licence Ouverte 2.0) | 38 703 | <https://www.data.gouv.fr/api/1/datasets/?license=lov2> |
| Jeux déclarés `cc-by` | 338 | <https://www.data.gouv.fr/api/1/datasets/?license=cc-by> |
| Jeux rattachés au territoire France (`geozone=country:fr`) | 4 632 | <https://www.data.gouv.fr/api/1/datasets/?geozone=country%3Afr> |
| Jeux avec au moins une ressource GeoJSON | 2 692 | <https://www.data.gouv.fr/api/1/datasets/?format=geojson> |
| Jeux France **et** GeoJSON | 94 | <https://www.data.gouv.fr/api/1/datasets/?geozone=country%3Afr&format=geojson> |

Le reste des 77 736 jeux n'a pas de licence `lov2` déclarée : licence propre,
licence absente, ou producteur qui n'a rien rempli. Ce n'est donc pas « 77 736
jeux réutilisables » : c'est 38 703 en Licence Ouverte, 338 en CC BY, le reste à
qualifier jeu par jeu.

### 3.2 Ce que CKAN expose réellement

| Mesure | Valeur | Source |
| --- | ---: | --- |
| Portails visités | 39 (19 joignables, 20 en échec) | `docs/ATLAS-CKAN.md`, 2026-11-28 |
| Jeux dans le census | **415 450** | idem |
| Jeux reliés à un point réel | 225 928 | idem |
| Jeux sans position lisible | 179 221 | idem |
| Points publiés (`statistical-observations`) | 23 235 | idem |
| Jeux réellement utilisés par les 49 indicateurs | **84** | idem, section « Ce qui a été mesuré » |
| Points des indicateurs | 91 051 sur 15 pays | idem |

### 3.3 L'écart avec « l'intégralité »

Le dépôt n'écrit nulle part « 200 000 jeux intégrés » : son propre chiffre est
**415 450 jeux inventoriés** (`docs/ATLAS-CKAN.md`, l. 12). Mais « inventorié »
n'est pas « intégré » :

- 415 450 jeux sont dans SQLite, 225 928 sont placés, 179 221 restent sans
  position ;
- **84 jeux** seulement alimentent les 49 indicateurs, soit 0,02 % du census ;
- 19 portails sur 39 répondent, et **data.gouv.fr n'est pas dans la liste** :
  `services/pipeline/ckanCensus/schema.mjs` ne connaît que 19 entrées
  (`CKAN_PORTAL_COUNTRY`), aucune pour la France.

La raison du zéro français est technique, pas mystérieuse : data.gouv.fr n'est
pas un CKAN `/api/3/action/package_search` (testé le 2026-12-12 : **HTTP 404**),
mais une API maison `/api/1/datasets/`. Le census ne sonde que les portails
DataPortals listés ; la France n'y figure pas. Le seul branchement existant est
une fiche keyless (`data-gouv-fr`, `services/starnet/agents/keylessSources.js`),
sans moisson.

### 3.4 Ce qui est branché pour la France, et ce qui manque

| Élément | Réalité mesurée | Date |
| --- | --- | --- |
| Portails CKAN français | 0 sur 19 : data.gouv.fr n'est pas un CKAN | 2026-11-28 |
| Portail data.gouv.fr dans le census | **oui**, dialecte `datagouv` (API `/api/1/datasets/`), source `ckan-fr` | 2026-12-12 |
| Jeux data.gouv.fr lus | **2 000 lus sur 77 738 annoncés** (2 pages de 1 000, lecture bornée et dite telle) | 2026-12-12 |
| Ressources data.gouv.fr qualifiées | **1 224** ressources classées sur ces 2 000 jeux, dont **888 géo** (395 WFS, 346 WMS, 144 ArcGIS, 1 GeoJSON, 2 raster) | 2026-12-12 |
| Points français du census | **2 013** points sur 4 jeux sources au 2026-11-28 : Paris écoles 362, parkings 125, Vélib' 1 524 (ODbL), 2 stations microclimat Basel. Le chiffre 6 015 de la table pays est retiré (voir §3.5). | 2026-11-28 |
| Points français de l'atlas | **24 624** points au 2026-12-12, relevés sur le service `pipeline` (`breakdown.countries[FR]`), sur 8 couches sources françaises : BAN 12 000, DVF 7 390, cadastre 5 000, GTFS-RT 202, Géorisques 10, et 22 points des couches Paris et Basel. C'est le compte des points **posés** (`stored`) par pays, pas une somme de totaux de couches ni de points construits : il bouge avec les sources vivantes (DVF, GTFS-RT). | 2026-12-12 |
| SIRENE | 30 279 536 lignes, 0 coordonnée | 2026-11-29 |
| Manque | 75 738 jeux data.gouv.fr non lus (la lecture s'arrête à 2 000), et les 4 632 jeux rattachés à la France ne sont pas distingués dans cette lecture | 2026-12-12 |

Conclusion France au 2026-11-28 : le pays était **absent du census**. Depuis le
2026-12-12, data.gouv.fr est un portail de la famille CKAN (dialecte propre,
lecture bornée) et cinq sources nationales ont une couche : BAN, DVF, cadastre
WFS, Géorisques et GTFS-RT. Aucune ne couvre la France entière : chacune dit sa
fenêtre et son plafond dans sa fiche (`services/pipeline/qualification.fiches/`).

### 3.5 L'écart de 4 002 points : ce qu'il est, et pourquoi il est retiré

Le chiffre 6 015 venait de la colonne « Points » du tableau pays de
`docs/ATLAS-CKAN.md`, généré le 2026-11-28T04:25:02Z. Cette colonne additionnait
le champ `count` du snapshot de **chaque couche source française**, alors que
l'inventaire par indicateur comptait les points **publiés** par les indicateurs.

Les deux totaux se décomposent exactement :

- 2 013 = 362 (écoles élémentaires de Paris, millésime 2025-2026) + 125
  (stationnements en ouvrage) + 1 524 (Vélib' ODbL) + 2 (stations Basel en
  France) ;
- 6 015 − 2 013 = **4 002 points** qu'aucune couche française du dépôt ne peut
  produire : l'historique complet ne définit que quatre identifiants de source
  française (`fr-paris-schools`, `fr-paris-public-parking`,
  `fr-paris-bike-share`, `basel-climate-fr`), et aucune n'a de plafond qui
  gonflerait son `count` au-delà de ses points.

Le mécanisme de cette classe d'écart est maintenant nommé et corrigé : un
snapshot de source porte deux comptes, `count` (points **construits** avant le
plafond de la couche) et `stored` (points **posés** sur la carte). La table pays
additionnait `count`, l'inventaire par indicateur comptait les points publiés.
Sur une couche plafonnée, les deux diffèrent : la BAN rend 53 091 points
construits et 12 000 posés. Le code lit désormais `stored` partout
(`pointsByCountryFrom`, `atlasCatalog`), et un test le vérifie.

Pour les quatre couches françaises de novembre, aucune n'avait de plafond : le
mécanisme n'explique donc pas à lui seul les 4 002 points. La seule couche dont
le snapshot peut dépasser les points publiés est le fichier scolaire de Paris lu
**sans** le filtre d'année : il rend 2 237 lignes aujourd'hui, soit 1 875 de plus
que les 362 publiées. Cela explique au plus 1 875 des 4 002 points. Les 2 127
restants ne s'attribuent à aucune couche du dépôt : le snapshot du 2026-11-28
n'est pas versionné (`.gev/` est ignoré) et ne peut plus être relu.

Décision : le chiffre 6 015 est **retiré**, pas réconcilié. La table pays et la
répartition par thème lisent désormais la même fonction
(`pointsByCountryFrom`, `services/pipeline/atlas/runtime.mjs`) et donc le même
snapshot que la couche ; un test vérifie cette égalité. Le chiffre France publié
est celui que la couche pose sur la carte, et il est daté : **24 624 points au
2026-12-12**, lus dans `breakdown.countries[FR]` de `GET /api/pipeline/atlas`
sur le service `pipeline` (port 4190). Le chiffre est relevé, pas recopié : il
change quand les sources vivantes publient de nouvelles lignes.

Conclusion CKAN : le chiffre vrai est **415 450 jeux inventoriés sur 19 portails,
84 jeux réellement utilisés**. Aucun total mondial de CKAN n'est mesurable : le
nombre de portails CKAN n'est pas publié par une autorité unique, et chaque
portail annonce son propre compte. Annoncer « tout CKAN » est donc faux par
construction, même avec un census complet.

---

## 4. Sources candidates nouvelles

Toutes ouvertes, toutes licenciées, toutes vérifiées le 2026-12-12. Aucune n'est
déjà branchée (sauf mention contraire).

| Source | Licence | Fréquence | Coordonnées | Flux live | URL lue |
| --- | --- | --- | --- | --- | --- |
| data.gouv.fr — catalogue national | Licence Ouverte 2.0 (38 703 jeux `lov2`) | Continu | 2 692 jeux avec ressource GeoJSON ; 4 632 rattachés France | Oui (API `/api/1`) | <https://www.data.gouv.fr/api/1/datasets/> |
| Base Adresse Nationale | Licence Ouverte 2.0 | Quotidienne (`last_update` 2026-12-12) | Point par adresse | Oui (`api-adresse`) | <https://adresse.data.gouv.fr/api-doc/adresse> |
| DVF géolocalisées (valeurs foncières) | Licence Ouverte 2.0 | Semestrielle (2026-12-11) | Parcelles et communes géolocalisées | Non (fichiers) | <https://www.data.gouv.fr/api/1/datasets/?q=demandes%20de%20valeurs%20foncieres> |
| Plan Cadastral Informatisé | Licence Ouverte 2.0 | Trimestrielle (2026-12-09) | Parcelles cadastrales | Oui (WFS/WMS) | <https://www.data.gouv.fr/api/1/datasets/?q=plan%20cadastral%20informatise> |
| Géorisques (BRGM) | Licence Ouverte 2.0 | API continue | Commune (`code_insee`) et points de risque | Oui (API testée 200) | <https://www.georisques.gouv.fr/api/v1/gaspar/risques?code_insee=75056> |
| transport.data.gouv.fr (GTFS / GTFS-RT) | Licence Ouverte 2.0 par jeu | Temps réel | Arrêts et véhicules | Oui (déjà partiellement lu par `transit`/`rail`) | <https://transport.data.gouv.fr/> |
| Vigicrues | Licence Ouverte 2.0 | Continue | Stations et tronçons | **Non confirmé** : les deux endpoints testés renvoient 404 | <https://www.vigicrues.gouv.fr/> |

Depuis le 2026-12-12, BAN, DVF, cadastre, Géorisques et GTFS-RT ont chacun une
couche et une fiche de qualification. Vigicrues reste ouvert : son endpoint est
en 404, aucune couche n'est promise.

Deux réserves, dites franchement :

- **Vigicrues** affiche la Licence Ouverte, mais son API n'est pas joignable aux
  adresses testées le 2026-12-12. Il faut retrouver l'endpoint courant avant de
  le promettre.
- **transport.data.gouv.fr** est déjà partiellement branché (7 URL communes
  `transit`/`rail`, dont TBM Bordeaux et TaM Montpellier). Ce qui manque est le
  **catalogue complet**, pas un nouveau connecteur.

---

## 5. Licences refusées — ne pas proposer

| Source | Raison du refus |
| --- | --- |
| OpenSanctions | CC BY-NC : interdit l'usage commercial |
| IODA | Conditions de l'éditeur, pas de licence ouverte |
| `cables` (worldmonitor) | Jeu embarqué, licence non déclarée, aucun flux public |
| UCDP | Jeton obligatoire (`x-ucdp-access-token`), conditions d'usage non ouvertes |
| `no2-activity` | Identifiants Copernicus requis, pas de flux ouvert |
| `reservoir-levels` | Aucun flux public : POST SlideRule par réservoir |
| `pipelines` (GEM) | Import hors ligne, aucune API sans clé, licence GEM |
| `bases` (Overpass) | Refus projet (règle interne), même si OSM est en ODbL |
| `commodity-ports` (NGA) | Jeu embarqué ; la source NGA testée répond 503 |

Le refus de `commodity-ports` porte sur l'accès (503), pas sur la licence : il
ne faut pas le présenter comme « licence fermée ».

---

## 6. Ce que je n'ai pas pu vérifier

- Le nombre de points réellement dessinés par `cctv`, `radio`, `traffic`,
  `street-level` : le dépôt ne stocke pas ce compte.
- Les 2 127 points de l'écart de 4 002 qui ne s'attribuent à aucune couche
  française : le snapshot du 2026-11-28 n'est pas versionné. Le chiffre 6 015
  est retiré, et le chiffre publié est celui de la couche (§3.5).
- L'API courante de Vigicrues (404 sur `services/v1.1/`).
- Le total mondial de CKAN : aucune autorité ne le publie, et un census limité
  à 19 portails ne peut pas le produire.
- Les licences des 38 695 jeux data.gouv.fr qui ne sont ni `lov2` ni `cc-by`.
