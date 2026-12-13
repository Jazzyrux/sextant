# France — le recensement mesuré et les cinq couches branchées

État au 12 décembre 2026, mesuré sur `main` = `a9133fec` plus le lot France.
Chaque chiffre ci-dessous vient d'une lecture faite ce jour-là ; aucun chiffre
annoncé n'est repris sans sa mesure.

## 1. Le recensement CKAN : une seule famille, un seul chemin

data.gouv.fr n'est pas un CKAN : il est lu par son API v1, traduite page par
page au format `package_search` (`services/pipeline/ckanCensus/schema.mjs`,
dialecte `datagouv`, portail `data-gouv-fr`). Il n'existe **aucun second
recenseur** : `scripts/datagouv-census.mjs` et `scripts/ckan-census.mjs`
appellent tous deux `scanCensus()` de `services/pipeline/ckanCensus.mjs`.

Mesure du 2026-12-12T22:54:52Z, 78 pages de 1 000 jeux, passe complète :

| Mesure | Valeur |
| --- | ---: |
| Jeux annoncés par le portail | 77 741 |
| Jeux lus | 77 741 |
| Pages lues | 78 |
| Ressources de ces jeux | 285 494 |
| Ressources géographiques (géo, service) | 118 925 |
| Jeux portant au moins une ressource géographique | 27 995 |
| Organisations | 7 340 |

Licences déclarées, les plus fréquentes :

| Licence | Jeux |
| --- | ---: |
| Licence Ouverte 2.0 | 38 706 |
| non déclarée (`notspecified`) | 22 843 |
| Licence Ouverte 1.0 (`fr-lo`) | 9 325 |
| ODbL | 4 765 |
| autre attribution (`other-at`) | 1 179 |
| **CC BY** | **339** |
| CC BY-SA | 161 |
| autre domaine public (`other-pd`) | 152 |

### Les deux écarts, dits en clair

- **77 736 / 338 annoncés → 77 741 / 339 mesurés.** Le portail a grandi entre
  l'annonce et la lecture (5 jeux, 1 jeu en CC BY). Le chiffre publié ici est
  celui de la passe complète, daté ; il n'est pas un chiffre d'annonce.
- **6 015 points France annoncés → 2 013 réels.** Les 6 015 venaient d'une
  somme de snapshots non versionnés ; l'inventaire par indicateur comptait
  2 013 points (Paris : 362 écoles + 125 parkings + 1 524 stations Vélib’, et
  2 stations microclimat de Saint-Louis). Cette somme n'est pas reproductible
  depuis le dépôt : le chiffre 6 015 est **retiré**, pas « corrigé ». Depuis,
  les cinq couches nationales ajoutent leurs points mesurés, et la France
  compte **26 451 points** (2 013 + 24 438), tous datés.

## 2. Les cinq couches, lues et posées

Chaque source a sa fiche machine dans `services/pipeline/qualification.fiches/`
et n'est pas relue deux fois : le chargement ci-dessous est la mesure de
référence du jour, avec `force: true`, sur les lecteurs du dépôt.

| Couche (indicateur) | Source | Forme | Points lus | Points posés | Plafond de dessin | Licence | Position |
| --- | --- | --- | ---: | ---: | --- | --- | --- |
| `fr-ban-adresses` (`addresses`) | Base Adresse Nationale, 102 fichiers départementaux | point | 26 056 276 | 26 056 276 | aucun | LO 2.0 | publiée (`lon`, `lat`) |
| `fr-cadastre-parcels` (`cadastral-parcels`) | PCI, WFS IGN, fenêtre de Montpellier | surface | 17 537 | 17 537 | aucun | LO 2.0 | centroïde, `positionEstimated` |
| `fr-dvf-sales` (`property-sales`) | DVF, département 2A, millésime 2024 | point | 7 390 | 7 390 | aucun | LO 2.0 | publiée |
| `fr-georisques-risks` (`natural-hazards`) | Géorisques Gaspar, 10 communes | point | 10 | 10 | aucun | LO 2.0 | centre de commune (`geo.api.gouv.fr`) |
| `fr-gtfsrt-vehicles` (`transit-vehicles`) | Atoumod (Normandie), GTFS-RT | point | 38 | 38 | aucun | LO 2.0 | publiée ; heure du flux sur chaque point |

**Ce qui est lu est posé.** Il ne reste aucun plafond de dessin dans une
couche : `maxPoints`, `plafondDessin` et la coupe du stockage ont disparu du
runtime et des 150 sources. Une réponse d'API garde une taille de page
(50 000 points, 200 000 mailles) et dit `hasMore` ; la couche, elle, garde
tout.

Aucune de ces sources n'est morte ni à clé : GTFS-RT Atoumod répond sans clé
(200, protobuf, 38 véhicules à la lecture), Géorisques sans clé, BAN et DVF
en fichier ouvert, le WFS de l'IGN en `GetFeature` public. Il n'y a donc rien
à inscrire dans `docs/COUCHES-INDISPONIBLES.md` pour la France.

## 3. La BAN entière : 26 056 276 adresses, 102 départements

Mesure du 2026-12-13, lecture complète des fichiers `adresses/latest` :

| Mesure | Valeur |
| --- | ---: |
| Fichiers départementaux disponibles | 102 (96 métropolitains, 6 outre-mer) |
| Fichiers lus sans échec | 102 |
| Adresses lues | 26 056 276 |
| Adresses posées sur la carte | 26 056 276 |
| Lignes sans coordonnée publiée | 0 |
| Octets gzip téléchargés | 946 444 822 (902,6 Mo) |
| Durée de la lecture complète | 331,4 s (5 min 31 s) |
| Magasin compact écrit | 587 480 156 o (560,3 Mo), dans `.gev/`, non versionné |
| Plus gros département | 59 Nord : 1 011 965 adresses |
| Plus petit | 975 Saint-Pierre-et-Miquelon : 3 049 |

Le fichier départemental n'est jamais coupé : le CSV est lu jusqu'à sa
dernière ligne, une ligne sans coordonnée est comptée (`sansCoordonnee`) et
jamais posée à (0, 0). Un département en échec est inscrit dans `failed` avec
son motif et sa date, et les autres continuent ; sur cette passe, `failed`
est vide.

Les 26 millions de points ne tiennent pas dans un JSON. `banStore.mjs` écrit
un fichier de géométrie par département (enregistrements de 20 octets : lon et
lat à 1e-6, voie, numéro+répétition, type) trié par latitude puis longitude,
et un fichier de dictionnaires (voies, communes, numéros, types). Le serveur
sert :

- une fenêtre : `?bbox=…` (Paris, 3 596 adresses, 56 ms) ;
- une page : `?limit=&offset=` avec `hasMore` (total exact 26 056 276) ;
- une maille calculée sur les points réels : `?grid=0.05` (25 087 978 adresses
  comptées en 3,8 s), jamais une couche séparée.

À l'écran, la couche demande la maille au dézoom et les points exacts de la
fenêtre en zoomant. La couleur suit le type publié (`entrée`, `logement`,
`bâtiment`, `parcelle`, `lieu-dit`, `segment`, `délivrance postale`,
`cage d’escalier`, `service technique`, `autre`) et le libellé reste le nom de
la voie : la couleur n'efface pas le nom.

## 4. Le cadastre, toutes les parcelles de la fenêtre

Le WFS de la Géoplateforme annonce 17 537 parcelles dans la fenêtre de 0,04°
autour du centre de Montpellier. Elles sont lues en 4 pages de 5 000, en
3,8 s, et **les 17 537 sont posées** à leur centroïde (`positionEstimated`).
Aucune page n'est gardée seule : `readPaged` refuse une lecture qui
s'arrêterait à son plafond de pages, et une réponse `numberMatched` plus
grande que les lignes lues lève une erreur au lieu de publier un total
partiel.

## 5. Ce que chaque fiche dit, et ce qu'elle ne promet pas

Chaque fiche porte la même forme : mesure, forme géométrique, granularité,
couverture lue, période, cadence, licence, fraîcheur, **trois rendus proposés**
et ce que chacun trahit, puis les impossibles — **ce que la source ne publie
pas**, jamais ce que la couche a décidé de ne pas lire.

- **BAN** : ce que les communes versent, pas un contrôle terrain ; une adresse
  est un point d'entrée, pas une parcelle ni un logement ; le CSV ne date pas
  chaque ligne.
- **Cadastre** : la forme est perdue au centroïde ; les propriétaires ne sont
  pas publics.
- **DVF** : une mutation peut couvrir plusieurs lots, le point ne le dit pas ;
  le prix au mètre carré comparable manque quand la surface n'est pas
  renseignée.
- **Géorisques** : le point est le centre de la commune, **pas** la zone de
  risque ; l'API ne publie aucune géométrie.
- **GTFS-RT** : un instant, pas un historique ni une vitesse ; un seul réseau.

## 6. Poids et durée mesurés

| Mesure | Avant | Après |
| --- | ---: | ---: |
| Relevé de la couche adresses | 11 625 786 o (12 000 points) | 22 383 o d'index + 587 480 156 o de magasin (26 056 276 points) |
| Relevés atlas dans `.gev/pipeline/atlas` | 37 861 645 o (36,1 Mo) | 613 738 398 o (585,3 Mo) |
| Fichiers de relevé au-dessus de 2 Mo | 1 (le JSON des 12 000 points) | 91, dont 89 dans le magasin non versionné (plus gros : `59.bin`, 20 239 300 o) |
| Durée d'une lecture complète | une page du 976 | 331,4 s pour les 102 départements |

Le magasin est un cache : `.gev/` n'est jamais versionné. L'index
(`manifest.json`) dit chaque département, son compte et son poids ; une
lecture ultérieure retrouve les points sans retélécharger. Le relevé statique
de la couche (`public/data/layers/fr-ban-adresses.json`) ne porte que cet
index : 26 millions de points ne se copient pas dans un fichier publié, ils
sont servis par le service `pipeline`.

## 7. Département par département

| Dept | Adresses posées | Dept | Adresses posées |
| --- | ---: | --- | ---: |
| 01 | 263 219 | 02 | 250 773 |
| 03 | 192 980 | 04 | 103 746 |
| 05 | 81 916 | 06 | 221 788 |
| 07 | 198 051 | 08 | 132 759 |
| 09 | 116 524 | 10 | 147 590 |
| 11 | 242 074 | 12 | 179 982 |
| 13 | 460 258 | 14 | 317 625 |
| 15 | 103 515 | 16 | 210 945 |
| 17 | 436 493 | 18 | 183 562 |
| 19 | 160 704 | 2A | 57 597 |
| 2B | 78 458 | 21 | 213 592 |
| 22 | 376 428 | 23 | 94 046 |
| 24 | 273 369 | 25 | 197 889 |
| 26 | 235 047 | 27 | 285 647 |
| 28 | 201 372 | 29 | 504 055 |
| 30 | 339 966 | 31 | 458 430 |
| 32 | 115 631 | 33 | 725 761 |
| 34 | 453 385 | 35 | 438 973 |
| 36 | 139 492 | 37 | 274 888 |
| 38 | 429 063 | 39 | 130 488 |
| 40 | 251 291 | 41 | 187 775 |
| 42 | 272 564 | 43 | 147 554 |
| 44 | 583 960 | 45 | 288 500 |
| 46 | 127 506 | 47 | 203 919 |
| 48 | 63 473 | 49 | 353 554 |
| 50 | 302 755 | 51 | 217 126 |
| 52 | 97 447 | 53 | 161 707 |
| 54 | 266 632 | 55 | 100 066 |
| 56 | 436 321 | 57 | 382 105 |
| 58 | 141 987 | 59 | 1 011 965 |
| 60 | 314 720 | 61 | 176 748 |
| 62 | 690 598 | 63 | 327 207 |
| 64 | 272 642 | 65 | 126 206 |
| 66 | 254 868 | 67 | 339 092 |
| 68 | 259 286 | 69 | 354 052 |
| 70 | 130 689 | 71 | 276 592 |
| 72 | 261 424 | 73 | 185 264 |
| 74 | 283 344 | 75 | 152 628 |
| 76 | 465 033 | 77 | 452 936 |
| 78 | 344 038 | 79 | 209 086 |
| 80 | 275 704 | 81 | 221 977 |
| 82 | 136 479 | 83 | 403 260 |
| 84 | 257 206 | 85 | 440 244 |
| 86 | 214 315 | 87 | 182 812 |
| 88 | 189 163 | 89 | 198 612 |
| 90 | 45 114 | 91 | 336 612 |
| 92 | 166 254 | 93 | 235 164 |
| 94 | 202 521 | 95 | 286 936 |
| 971 | 163 495 | 972 | 138 403 |
| 973 | 62 295 | 974 | 340 829 |
| 975 | 3 049 | 976 | 53 091 |

Total : **26 056 276 adresses posées**, aucune ligne écartée faute de
coordonnée.

Rien n'est publié : le site publié n'est pas chargé, le quota d'hébergement
est épuisé jusqu'à la remise à zéro.
