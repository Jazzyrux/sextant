# Australie (AU) — pays n°6

**État `documented`** · 30 affirmations · 28 sources citables · verdict **utilisable tel quel**,
signé après trois passes de contrôle le 2026-12-09. Le plafond `documented` est tenu : aucun état
supérieur n'est nommé par le contrat.

## Géographie réelle — quatre couches

Le pays n'est plus un point : il est dessiné. Quatre couches lisent des paquets
fabriqués par `scripts/build-australia-geography.mjs` (aucune coordonnée saisie à la
main) à partir de sources déjà validées.

| Couche | Objets dessinés | Source | Licence | Cadence |
|---|---|---|---|---|
| États et territoires | **9 aires** (6 États, NT, ACT, baie de Jervis), 30 anneaux, 2 890 sommets, 7 701 159 km² | Natural Earth admin-1, découpé par le script | domaine public | édition figée |
| Grandes villes | **14 points**, seuil **100 000 habitants** (`pop_max`) | Natural Earth populated places | domaine public | édition figée |
| Mines et gisements | **1 195 points**, coordonnées publiées, `commod1` | USGS MRDS | domaine public américain | aucune cadence publiée (extrait daté) |
| Ports | **66 points**, sélection de la couche « Ports mondiaux » parmi 3 807 | World Port Index (NGA) | domaine public | non publiée (service interrogé à la demande) |

**La règle de découpe est écrite dans le script et dans la fiche.** Les États sont les neuf
unités du continent et de Tasmanie ; les trois îles éloignées du pack Natural Earth (Ashmore
et Cartier, Lord Howe — pourtant codée `AU-NSW` —, Macquarie) sont écartées, et la fiche le
dit. La superficie est calculée sur la sphère (R = 6371 km), anneaux extérieurs moins les
trous : ce n'est pas un chiffre d'institut, et la fiche le précise.

**Les villes** sont les points réels de Natural Earth dont `pop_max` atteint 100 000. La
population est une estimation d'agglomération, d'année variable ; ce n'est pas un
recensement et ce n'est pas la population du conseil municipal. Le seuil est écrit dans la
fiche, jamais deviné.

**Les mines sont le seul jeu de cette étape qui publie ses coordonnées.** MRDS donne
latitude et longitude par site ; aucun point n'est dérivé. MRDS mélange gisements, mines et
usines : la fiche le dit, et le minerai affiché est `commod1`, le premier publié.

**Les ports ne sont pas un second jeu de données.** La couche `au-ports` est une sélection
de la couche existante `world-ports` (même service NGA, même lecteur) ; la fiche nomme la
couche d'origine. La sélection est géométrique — le point tombe dans la forme du pays ou à
moins de 30 km de sa côte —, parce que le World Port Index ne publie pas de pays. Au 2026-12-12, 66 des 3 807 ports publiés passent ce filtre.

## L'atlas australien — mesuré le 2026-12-13

L'atlas lit quatre sources : trois paquets versionnés de
`src/data/local_data/australia/` et l'export GeoJSON de la ville de Brisbane.
Aucune coordonnée n'est saisie à la main ; un polygone est posé à son
centroïde, et le relevé le déclare.

| Couche atlas | Indicateur | Objets posés | Position | Licence |
|---|---|---:|---|---|
| `au-states` | Découpage administratif | **9** | label publié de l'unité (`unit-label`) | domaine public (Natural Earth) |
| `au-cities` | Population | **14** | coordonnée publiée | domaine public (Natural Earth) |
| `au-mines` | Sites miniers et gisements | **1 195** | coordonnée publiée (MRDS) | domaine public américain |
| `au-brisbane-catchments` | Bassins versants | **58** | centroïde de polygone (`polygon-centroid`, estimé) | CC BY 4.0 |

Avec les trois sources CKAN déjà branchées (Kingston : 797 bacs et 259 demandes
d'urbanisme ; Wimmera : 29 zones d'eau), l'Australie sert **2 361 points**
dans l'atlas, contre 1 085 avant. Chaque source garde son pays, sa licence, son
niveau et sa date de lecture.

Les quatre sources australiennes ont leur relevé dans `public/data/layers/` et
leur fiche de qualification. Un relevé n'est pas une source : seuls l'index et
les fiches sont versionnés ; le test `services/pipeline/atlas/releves.test.mjs`
échoue si une source déclarée n'a ni donnée ni fiche.

Les quatre couches du registre (ASIC, ABN, gazette, fiche ABN Lookup) restent
au point dérivé du centre du pays : leurs fichiers ne publient aucune
coordonnée par société, et la fiche continue de le dire. Elles ne sont pas
déplacées pour faire nombre.

**Lecture entière.** Une couche lit sa source en entier, page par page ; il
n'y a plus de plafond de dessin. Si la boucle atteint son plafond de pages,
elle lève une erreur au lieu de rendre une page comme un total. La règle est
appliquée à la BAN (102 départements, 26 056 276 adresses posées) et au
cadastre (17 537 parcelles lues en quatre pages et posées).

## data.gov.au — le recensement mesuré

data.gov.au est un CKAN ouvert, sans clé. Il est recensé par le même
`scanCensus()` que les autres portails, au dialecte CKAN (le dialecte
`datagouv` est réservé à data.gouv.fr). Mesure du 2026-12-13T00:02:31Z,
143 pages de 1 000 jeux :

| Mesure | Valeur |
| --- | ---: |
| Jeux annoncés | 142 907 |
| Jeux lus | 142 907 |
| Pages lues | 143 |
| Ressources | 467 105 |
| Ressources géographiques | 51 376 |
| Jeux portant une ressource géographique | 30 238 |

Licences déclarées, les plus fréquentes :

| Licence | Jeux |
| --- | ---: |
| non déclarée (`notspecified`) | 94 315 |
| CC BY 3.0 AU | 18 458 |
| `lsba` (Local Station Baseline Agreement) | 11 096 |
| CC BY 4.0 (`cc-by-4` et `CC-BY-4.0` confondus) | 4 714 |
| `Other` | 2 789 |
| CC BY 2.5 AU | 4 621 |
| CC BY-NC-SA 3.0 AU | 675 |

**Poids entré dans le dépôt : 228 Ko** pour les trois paquets australiens
(`cities.json` 1 874 o, `states.json` 53 624 o, `mines.json` 172 022 o).
Aucun fichier ne dépasse 2 Mo. Le nouveau bassin versant est lu en ligne, pas
copié.

## Les jeux retenus, et ceux refusés

Un jeu n'entre que s'il sert une couche utile, sous licence ouverte, avec une
ressource lisible par le lecteur générique. Chaque refus porte sa raison, datée
du 2026-12-13.

| Jeu | Licence | Décision | Raison |
| --- | --- | --- | --- |
| Waterway — Catchment — Catchment areas (Brisbane) | CC BY 4.0 | **retenu** : `au-brisbane-catchments`, 58 bassins posés au centroïde | export GeoJSON direct, polygones |
| Leased Federal Airports | CC BY 3.0 AU | refusé | le WFS répond HTTP 400 (typeName refusé) et les autres ressources sont des KMZ : aucun GeoJSON lisible |
| Key Freight Route Airports | CC BY 4.0 | refusé | ressources ZIP, QGIS et SHP seulement ; le lecteur générique ne lit pas un shapefile |
| Designated Bushfire Prone Area (BPA) Simplified | CC BY 3.0 AU | refusé | DWG, DXF, GDB et SHP seulement, sans GeoJSON ni CSV |
| Operating Mines / Abandoned Mines (WA) | CC BY 3.0 AU | refusé | ressources derrière une page produit (GDB, SHP, TAB) ; les mines sont déjà servies par le MRDS, une seconde couche serait un doublon |
| Population Density, Australian Population Data | `notspecified` | refusé | aucune licence ouverte déclarée |
| Barwon Water Water Pipes | `cc-nc-nd` | refusé | pas d'usage commercial et pas de dérivé : incompatible avec la carte |
| Bushfire Last Resort Refuges | `cc-by-nc-nd` | refusé | pas de dérivé : le point dérivé serait interdit |

**Ports.** Aucune meilleure source portuaire australienne n'a été trouvée dans
cette passe. `world-ports` reste la seule lecture, `au-ports` en dérive : aucune
seconde couche n'est créée.

**Les quatre couches du registre** (ASIC, ABN bulk, gazette, fiche ABN Lookup)
ont désormais leur fiche machine dans `services/pipeline/qualification.fiches/`.
Elles déclarent `positionEstimated: true` et `positionBasis: country-centre` :
leurs fichiers ne publient aucune coordonnée par société, donc le point est le
centre du pays (ou de sa boîte englobante), jamais une position inventée.
Les limites sont écrites : pas de personnes physiques, Privacy Act 1988,
licence de la gazette et de la page ABN Lookup distincte des jeux CC BY.

## Ce qui est sur la carte

Quatre couches de registre AU, une par donnée localisable des sources citables.

| Couche | Donnée | Sources | Licence | Cadence |
|---|---|---|---|---|
| ASIC Company Dataset | 4 468 610 sociétés, 15 colonnes ; CSV 401 762 684 o, ZIP 79 509 098 o | AU-S22, AU-S23, AU-S24 | CC BY 3.0 AU | hebdomadaire (mardi) |
| ABN Bulk Extract | 2 ZIP de 502 737 384 et 502 491 387 o ; XML jamais ouvert | AU-S18, AU-S20, AU-S21 | CC BY 3.0 AU | hebdomadaire (mardi) |
| Fiche ABN Lookup | BHP GROUP LIMITED, ABN 49 004 028 077 ; 16 674 o de HTML | AU-S14, AU-S15 | page sans licence ; jeux sous CC BY 3.0 AU | non publiée (consultée à la demande) |
| ASIC Gazette | A44/26 du 4 novembre 2026, 26 pages, 6 685 446 o | AU-S11, AU-S12 | tous droits réservés | hebdomadaire (mardi) |

**Point dérivé du centre du pays : la source ne publie aucune coordonnée.** C'est vrai des quatre
couches. Le fichier ASIC ne contient ni adresse, ni dirigeant, ni capital, ni actionnariat ; la
fiche ABN Lookup n'a pas de coordonnée ; la gazette et l'extrait en masse sont nationaux. Le point
est donc calculé sur la forme du pays (Natural Earth), et la fiche de la couche écrit la règle de
dérivation et sa date de mesure, le 2026-12-09. Trois ancres distinctes évitent que les quatre
couches se superposent : centre du pays pour le jeu ASIC et la gazette, centre de la masse
continentale pour l'extrait ABN, centre de la boîte englobante pour la fiche ABN Lookup. Aucun
point n'est inventé au niveau d'une entreprise : il n'existe pas de coordonnée par société dans
ces sources.

Deux clés sont documentées par leurs opérateurs et validées à l'échelle : ACN modulus 10
(AU-S06) et ABN modulus 89 (AU-S16), sur 4 468 610 ACN et 2 759 312 ABN renseignés, 0 échec
(AU-S24).

## Flux et cadence

| Flux | Nature | Cadence | Dernière publication observée |
|---|---|---|---|
| ASIC Company Dataset | jeu en masse | hebdomadaire (mardi) | 2026-12-08 |
| ABN Bulk Extract | jeu en masse | hebdomadaire (mardi) | 2026-12-08 (métadonnée 21:36:10Z) |
| ASIC Gazette | publication légale | hebdomadaire (mardi) | exemplaire lu : A44/26 du 2026-11-04 |

Les deux jeux sont **hebdomadaires du mardi** : « updated weekly every Tuesday » depuis le
2018-08-07 pour l'ASIC (AU-S22), « published weekly » pour l'ABN (AU-S18). **Rien n'est mensuel.
Rien n'est en temps réel.** Aucune autre cadence n'est écrite, et aucune promesse de fraîcheur
n'est faite sur le contenu de l'extrait ABN, qui n'a jamais été ouvert.

## Limites visibles

Huit points non testés. Ce ne sont pas des faits négatifs.

1. **Portail bêta ASIC** : jamais exécuté dans un navigateur ; la coquille JavaScript de 4 778 o
   ne prouve aucune donnée (AU-S04).
2. **ASIC Connect** : contenu inconnu, refus Cloudflare non contourné.
3. **Avis publiés** : contenu inconnu, réponse 202 sans corps.
4. **Contenu XML de l'extrait ABN** : jamais ouvert ; ni champs, ni qualité, ni fraîcheur.
5. **API ABN avec un GUID réel** : seul le refus sans GUID a été mesuré (AU-S17).
6. **Extraits ASIC payants** : ni achetés, ni testés (AU-S10).
7. **Noms commerciaux** : hors périmètre, non testés.
8. **Données personnelles** : Privacy Act 1988 non traité ; aucun dirigeant, aucune personne
   physique.

**Interdites de citation** : **AU-S03** (403 Cloudflare, 4 546 o, aucun contenu) et **AU-S13**
(202 sans corps, défi anti-robot). Elles restent dans la table de preuve pour montrer qu'elles ont
été testées, jamais comme preuve. **AU-S19** est utilisable mais non citée : elle n'a aucun fait
propre, son compteur est couvert par AU-S20.

La section 1274 du Corporations Act ouvre l'inspection **avec des exclusions** : ne pas la citer
sans elles (AU-S27). Les pages ASIC exigent une permission écrite hors des classes listées
(AU-S07) ; la gazette porte « Apart from any use permitted under the Copyright Act 1968, all
rights are reserved » (AU-S12).

## Attribution

**ASIC Company Dataset** et **ABN Bulk Extract** : **CC BY 3.0 AU**. L'attribution est visible
dans l'application, sur la fiche de chaque couche : source ASIC et ABR/ATO, licence, date de
mesure. L'usage massif est limité à ces deux jeux. Les pages ASIC et la gazette ne sont pas
ingérées : permission écrite requise, consultation ponctuelle avec provenance.

## Où lire les preuves

- [Dossier pays](../chain/AU/dossier/AU-dossier.md) — les 30 affirmations et les 8 limites.
- [Table de preuve](../chain/AU/dossier/AU-sources.md) — une ligne par source, code HTTP, octets, heure.
- [Dossier machine](../chain/AU/step3-dossier.json) — claims, `unverified`, `constraints`.
- [Journal de la chaîne](../chain/AU/RUNLOG.md) — six maillons, trois passes de contrôle.
- [Paquets de géographie](../src/data/local_data/australia/README.md) — sources, empreintes, règle de découpe.
- [Registre machine](../data/sources/layers.json) — l'entrée `AU` : état, sources citables,
  sources interdites, limites, cadence, attribution.
- [Couches AU](../src/layers/australia/) — le code des couches et de leurs fiches.
