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

| Couche (indicateur) | Source | Forme | Points posés | Plafond / coupe | Licence | Position |
| --- | --- | --- | ---: | --- | --- | --- |
| `fr-ban-adresses` (`addresses`) | Base Adresse Nationale, fichier 976 | point | 12 000 | 12 000 sur 53 091 du fichier | LO 2.0 | publiée (`lon`, `lat`) |
| `fr-dvf-sales` (`property-sales`) | DVF, département 2A, millésime 2024 | point | 7 390 | 113 lignes sans coordonnée, non posées | LO 2.0 | publiée |
| `fr-cadastre-parcels` (`cadastral-parcels`) | PCI, WFS IGN, fenêtre de Montpellier | surface | 5 000 | 5 000 sur 17 408 annoncées | LO 2.0 | centroïde, `positionEstimated` |
| `fr-georisques-risks` (`natural-hazards`) | Géorisques Gaspar, 10 communes | point | 10 | 10 communes sur ~34 900 | LO 2.0 | centre de commune (`geo.api.gouv.fr`) |
| `fr-gtfsrt-vehicles` (`transit-vehicles`) | Atoumod (Normandie), GTFS-RT | point | 38 | instant du flux | LO 2.0 | publiée ; heure du flux sur chaque point |

Total mesuré : **24 438 points**, chacun avec son pays, sa licence, son niveau
et son jeu d'origine. Aucune couche n'est publiée vide : un lecteur qui ne
rend aucun point lève une erreur et la couche reste indisponible, elle
n'affiche pas « aucune donnée relevée ».

Aucune de ces sources n'est morte ni à clé : GTFS-RT Atoumod répond sans clé
(200, protobuf, 38 véhicules à la lecture), Géorisques sans clé, BAN et DVF
en fichier ouvert, le WFS de l'IGN en `GetFeature` public. Il n'y a donc rien
à inscrire dans `docs/COUCHES-INDISPONIBLES.md` pour la France.

## 3. Ce que chaque fiche dit, et ce qu'elle ne promet pas

Chaque fiche porte la même forme : mesure, forme géométrique, granularité,
couverture lue, période, cadence, licence, fraîcheur, **trois rendus proposés**
et ce que chacun trahit, puis les impossibles avec ce qu'il faudrait pour les
lever.

- **BAN** : un département lu sur 96 ; 41 091 adresses du même fichier
  restent hors carte à cause du plafond de la couche. Le CSV ne porte pas de
  date de mise à jour : la fiche donne la date de lecture.
- **DVF** : un département, un millésime ; une mutation peut couvrir plusieurs
  lots, le point ne le dit pas ; le prix au mètre carré comparable manque
  quand la surface n'est pas renseignée.
- **Cadastre** : la forme est perdue au centroïde ; les propriétaires ne sont
  pas publics.
- **Géorisques** : le point est le centre de la commune, **pas** la zone de
  risque ; l'API ne publie aucune géométrie.
- **GTFS-RT** : un instant, pas un historique ni une vitesse ; un seul réseau.

## 4. Couverture avant / après

| Mesure | Avant ce lot | Après ce lot |
| --- | ---: | ---: |
| Indicateurs atlas déclarés | 54 | 54 |
| Indicateurs portant de la donnée France | 8 (3 locaux + 5 nationaux codés, non mesurés ici) | 8, dont les 5 nationaux mesurés en direct |
| Points France mesurés | 2 013 connus, 24 438 non mesurés dans ce dépôt | 26 451 |
| Sources France qualifiées avec fiche | 7 | 7 |

Les cinq couches existaient déjà dans le code au sha `a9133fec` ; ce lot les
**mesure en direct** (24 438 points), écrit leur recensement daté et corrige le
chiffre France. Rien n'est publié : le site publié n'est pas chargé, le quota
d'hébergement est épuisé jusqu'à la remise à zéro.
