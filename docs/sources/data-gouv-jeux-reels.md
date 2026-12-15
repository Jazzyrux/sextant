# data.gouv.fr — combien de jeux réellement différents ?

**Chiffre final : 40 196 jeux réellement différents.**
Fourchette de sensibilité : **39 126 à 42 477** (et **45 655** si l'on
interdit toute agrégation entre deux libellés voisins).

Mesure du **15 décembre 2026**, entre 08:55 et 09:40 UTC, sur le catalogue
national data.gouv.fr branché par le « MCP France » (portail `data-gouv-fr`,
lu par l'API v1, voir `docs/FRANCE.md`). À cet instant, l'API annonce
**77 779 fiches** (`/api/1/datasets/?page_size=1`, champ `total`). L'écart de
+8 avec les 77 771 cités au départ est la croissance du portail pendant la
journée (77 741 le 12 décembre dans `docs/FRANCE.md`) ; aucune fiche n'est
perdue en route (contrôle plus bas).

## 1. Ce qui a été lu, et ce qui ne l'a pas été

Le catalogue complet a été listé par l'API : **78 pages de 1 000 fiches**,
**77 779 identifiants uniques**, **399 965 ressources** déclarées, dont
**71 286 fiches avec au moins une ressource** et **6 493 sans aucune**.

Pour chaque fiche, un seul représentant de ressource a été choisi (profil
tabulaire ou première ressource de contenu directe ; WFS en second choix).
Aucun gros fichier n'a été téléchargé en entier : les fichiers directs sont
lus par **HTTP Range** sur le début (au plus 64 Kio ; 128 Kio pour le JSON),
les ZIP/XLSX soit par Range incrémental, soit en entier seulement s'ils font
moins de 3 Mo ; les ressources tabulaires traitées par data.gouv sont lues par
leur **profil JSON** (`tabular-api.data.gouv.fr/api/resources/{id}/profile/`),
les services WFS par **DescribeFeatureType** (schéma XSD, noms de champs).

| Ce que la fiche donne | Fiches | Part |
| --- | ---: | ---: |
| **En-têtes / schéma lus** | **46 109** | **59,28 %** |
| — profil tabulaire data.gouv | 16 271 | 20,92 % |
| — WFS DescribeFeatureType | 16 148 | 20,76 % |
| — HTTP Range direct | 12 414 | 15,96 % |
| — petit ZIP téléchargé (< 3 Mo) | 562 | 0,72 % |
| — ZIP/XLSX lu en mémoire depuis les premiers octets | 547 | 0,70 % |
| — ZIP shapefile lu par Range | 167 | 0,21 % |
| Repli schéma SCDL nommé, sans en-tête lu | 273 | 0,35 % |
| Aucune ressource de contenu lisible | 19 992 | 25,70 % |
| Lecture en échec (bloquée) | 11 405 | 14,66 % |
| **Total** | **77 779** | **100 %** |

Octets explicitement comptés : **300 726 923 o** de réponses Range simples
(+ 230 451 536 o pour les petits ZIP téléchargés en entier) ; les réponses de
profil JSON et les lectures incrémentales de ZIP ne sont pas incluses dans
ces deux totaux.

### Blocages, chiffrés

- **19 992 fiches sans ressource de contenu lisible** : 6 493 fiches sans
  aucune ressource ; 13 499 fiches dont les seules ressources sont des
  services, PDF, pages ou formats propriétaires (ex. `mapinfo tab` 1 126,
  `pdf` 1 064, `ogc:wms` 775, `web page` 659, `esri shapefile (shp)` souvent
  une page Atom 601, etc.).
- **11 405 fiches en échec de lecture**, dont :
  - **6 347** erreurs réseau/HTTP/DNS/timeout (`URLError` 2 168,
    `profile-HTTPError` 1 172, `HTTPError` 1 114, `wfs-URLError` 1 078,
    timeouts 655, JSON profil invalide 99, autres 61) ;
  - **5 058** contenus non exploitables : ZIP sans `.dbf/.csv/.json` lisible
    ou trop gros 1 344, WFS sans schéma (`wfs-empty`) 1 234, page HTML à la
    place du fichier 1 170, ancien `.xls` binaire 914, réponse Range vide ou
    non parsable 298, autres 98.
- **273 fiches** n'ont qu'un nom de schéma SCDL officiel comme repli (elles
  ne comptent pas comme en-têtes lus).

## 2. Règle appliquée

Une fiche est rangée dans un **jeu réel** par deux clés :

1. **Empreinte de contenu** = ensemble trié et normalisé des noms de colonnes
   lus (minuscules, accents retirés, non-alphanumériques remplacés par `_`,
   colonnes techniques `geometry`, `geom`, `geo_point_2d`, `objectid`, `fid`,
   `bbox`… retirées). Deux schémas identiques ou proches (Jaccard ≥ 0,75) sont
   le même contenu.
2. **Sujet normalisé** = titre sans année (19xx/20xx), sans territoire
   (régions, départements, codes ; communes INSEE de ≥ 2 000 habitants ou à
   nom composé, lus sur `geo.api.gouv.fr`), sans nom d'organisation, sans mots
   génériques (`données`, `jeu`, `millésime`, `csv`, `commune`, `france`…),
   avec acronymes et familles canoniques (`PPRN`/`PPRT`/`PPRI`, `PLU`/`PLUi`,
   `BAL`, `IRVE`, `DVF`, `DAE`, `TRI`…). Pour PPRN/PPR, seul le type de
   document est retenu (zonage réglementé, aléa, périmètre, enjeux, etc.) :
   les noms de plans, communes et bassins ne créent pas de jeux distincts.
   Lorsqu'une fiche porte un schéma SCDL nommé dans ses ressources
   (`etalab/schema-irve-statique`, `scdl/deliberations`…, 4 957 fiches), ce
   schéma officiel sert de sujet normalisé.

**Fusion** : deux fiches du même sujet normalisé dont les schémas sont
identiques ou proches sont **un seul jeu réel** (on garde un représentant et
on note le nombre de fiches, territoires et années). Deux libellés très
voisins (mots en commun, Jaccard ≥ 0,5 ou inclusion) portant le même schéma
sont aussi fusionnés. Une fiche sans en-tête lu est rattachée au seul schéma
lu de son sujet, sinon au plus grand ; sinon elle reste un groupe « non lu »
par sujet. Les titres trop génériques (`test`, vide…) ne sont jamais fusionnés
entre organisations.

## 3. Résultat

- **77 779 fiches avant → 40 196 jeux après** (dont **34 234** jeux à une
  seule fiche et **5 962** regroupements couvrant **43 545 fiches, 56,0 %** du
  catalogue).
- Répartition des tailles : 1 fiche = 34 234 groupes ; 2–5 = 4 958 ;
  6–20 = 822 ; 21–100 = 140 ; > 100 = 42.
- Les 30 plus gros regroupements couvrent **16 116 fiches (20,7 %)**.

### Les 30 plus gros regroupements

« Lus » = fiches dont les en-têtes ont été lus ; « dép. » = départements ou
codes détectés dans le titre, l'organisation ou l'emprise (indicatif, pas
exhaustif) ; « années » = millésimes trouvés dans les titres ou la couverture
temporelle.

| # | Regroupement réel | Fiches | Lus | Dép. | Années | Champs représentatifs (début) |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | Marchés publics — données essentielles | 2 130 | 2 097 | 7 | 1 | `id, acheteur, objet, nature, technique, modaliteexecution` |
| 2 | Part des véhicules à faibles émissions (LOM/VFE) | 1 711 | 1 544 | 52 | 13 | `sirendeclarant, sirencouvert, nom, naf, cj, annee` |
| 3 | IRVE statique — bornes de recharge | 1 268 | 1 167 | 62 | 5 | `id, nom_amenageur, siren_amenageur, contact_amenageur` |
| 4 | PPRN — zonage réglementé (dont PPRI) | 1 257 | 961 | 87 | 18 | `id_map, id_zone, id_gaspar, nom, codezone, typereg` |
| 5 | PPRN — documents / plans approuvés (autres) | 1 109 | 314 | 77 | 36 | `id_map, id_gaspar, descript, categorie, identannee, id` |
| 6 | PPRN — périmètre | 870 | 741 | 67 | 12 | `id_map, id_gaspar, id_uniq, libelle, type, datevalid` |
| 7 | Zones de bruit stratégiques (infrastructures) | 825 | 824 | 78 | 5 | `idzonbruit, idcbs, uueid, annee, codedept, typeterr` |
| 8 | PLU — document / dossier | 720 | 194 | 63 | 24 | `libelle, txt, typepsc, nomfic, urlfic, insee` |
| 9 | Réemploi / matières recyclées — déclarations | 577 | 565 | 54 | 4 | `annee, siret, raison_sociale, type_produit_acquis, montant_total` |
| 10 | PPRN — zone d'aléa | 531 | 418 | 70 | 9 | `nom, id_map, id_zone, id_gaspar, descript, coderisque` |
| 11 | Base Adresse Locale (BAL) | 473 | 433 | 45 | 5 | `id_ban_commune, id_ban_toponyme, id_ban_adresse, commune_insee` |
| 12 | Indice de réparabilité (produits) | 421 | 415 | 8 | 1 | `id_unique, id_modele, nom_modele, categorie_produit` |
| 13 | Déclaration / profil acheteur | 396 | 348 | 35 | 11 | `siretacheteur, urlprofilacheteur, urldcat, coordonnees` |
| 14 | TRI — rapportage directive inondation | 315 | 1 | 23 | 2 | `id_carte, id_tri, scenario, typ_inond1, typ_inond2` |
| 15 | PLU — information surfacique | 307 | 227 | 46 | 21 | `id_map, libelle, txt, typeinf, nomfic, urlfic` |
| 16 | PLU — prescription surfacique | 292 | 233 | 48 | 20 | `libelle, txt, typepsc, nomfic, urlfic, insee` |
| 17 | PPR incendie de forêt — zonage réglementé | 276 | 254 | 47 | 9 | `id_map, id_gaspar, id_zone, nom, codezone, nomrisque` |
| 18 | PPRN/PPRT — plans (titre brut d'harvest) | 259 | 52 | 48 | — | `id_map, id_gaspar, nom, nom_si_ext, id_si_ext, codezone` |
| 19 | Indice de durabilité — téléviseur | 249 | 245 | 28 | — | `id_unique, id_modele, nom_modele, categorie_produit` |
| 20 | PLU — zonage | 246 | 140 | 55 | 22 | `libelle, libelong, typezone, destdomi, nomfic, urlfic` |
| 21 | PPRN — plans approuvés (schéma 22 champs) | 233 | 233 | 43 | 8 | `id, id_map, id_gaspar, nom, nom_si_ext, id_si_ext` |
| 22 | PPR — aléa (PPRI / zones inondables) | 217 | 181 | 36 | 5 | `id_map, id_zone, id_gaspar, descript, coderisque, nomrisque` |
| 23 | PPRN — entités linéaires à l'origine du risque | 209 | 209 | 27 | — | `id_map, id_gaspar, nom, nom_si_ext, id_si_ext, id_uniq` |
| 24 | Recensement économique des achats (commande publique) | 199 | 14 | 43 | 9 | `pkg_package, pkg_part, pkg_xmldata, relationships, w_document` |
| 25 | PLU — prescription linéaire | 198 | 151 | 47 | 19 | `libelle, txt, typepsc, nomfic, urlfic, insee` |
| 26 | PPR miniers — plans / zonage | 178 | 60 | 45 | 8 | `id_map, id_zone, id_gaspar, nom, codezone, typereg` |
| 27 | PPRT — zonage réglementé | 170 | 149 | 45 | 2 | `id_map, id_zone, id_gaspar, nom, codezone, typereg` |
| 28 | PPR mouvement de terrain — périmètre | 167 | 118 | 41 | 7 | `id_map, id_gaspar, libelle, type, lib_type, date_presc` |
| 29 | Carte communale | 157 | 126 | 46 | 15 | `libelle, txt, typei, typep, nomfic, urlfic` |
| 30 | Délibérations | 156 | 100 | 19 | 18 | `coll_nom, coll_siret, delib_id, delib_date, delib_matiere_code` |

Exemples attendus : le **zonage réglementé PPRN** regroupe 1 257 fiches sur
87 départements en un seul jeu (#4), les **périmètres PPRN** 870 fiches sur
67 départements (#6), la **BAL** 473 fiches sur 45 départements (#11), les
**IRVE statiques** 1 268 fiches sur 62 départements (#3). Les millésimes
2014→2026 des VFE (#2) et les zones de bruit 2017→2027 (#7) sont bien une
seule série temporelle chacun.

### Le dédoublonnage ne mange pas les jeux distincts

Deux fiches de même schéma mais de sujet différent ne sont **pas** fusionnées
quand leurs sujets ne convergent pas :

- un schéma de 1 champ partagé par **197 regroupements distincts** garde
  séparés Déchèterie (35 fiches), Point d'apport volontaire (29), Occupation
  du sol Camargue (27), Aménagements cyclables (21), etc. ;
- un schéma de 5 champs partagé par **100 regroupements** garde séparés
  Élections législatives 2024 (16 fiches), Plan ville (15), Modèle numérique
  de surface (7), Budget primitif (4), etc. ;
- un schéma de 13 champs partagé par **65 regroupements** garde les cartes de
  sensibilité par espèce (Murin d'Alcathoé, Pipistrelle, etc.) séparées : même
  table, sujets et mesures différents.
- Le schéma « profil acheteur » à 4 champs (`siretacheteur`,
  `urlprofilacheteur`, `urldcat`, `coordonnees`) fusionne bien 396 fiches
  (#13), tandis que les marchés publics essentiels (#1, 34 champs) restent
  un jeu distinct.

## 4. Vérification avant conclusion

- **Avant / après** : 77 779 fiches dans le catalogue, 77 779 fiches
  assignées, 77 779 identifiants uniques assignés, **0 fiche manquante**,
  **0 doublon d'affectation**, **40 196 groupes**. Aucune fiche n'est
  supprimée : chaque fiche appartient à un groupe et un seul.
- **Bornes de sensibilité** (même code, paramètres changés) :

| Règle | Groupes |
| --- | ---: |
| Central : schéma 0,75, union sujets voisins, non lus rattachés | **40 196** |
| Large : schéma 0,60 | 39 126 |
| Strict : schéma 0,90, groupes non lus séparés | 42 477 |
| Schéma exact (1,0) | 42 648 |
| Sans union entre sujets voisins | 45 655 |

La fourchette retenue est **39 126–42 477** ; 45 655 est la borne si l'on
refuse toute union de libellés voisins (par exemple `PPRN` + `zonage` +
`réglementé` écrit de deux façons).

## 5. Limites, dites franchement

- **40,72 % des fiches (31 670) n'ont pas d'en-tête lu** : 19 992 sans
  ressource de contenu (dont 6 493 vides), 11 405 en échec (6 347 réseau,
  5 058 format/HTML/XLS/ZIP/WFS vide) et 273 replis sur un schéma SCDL nommé. Elles sont regroupées par titre,
  organisation, schéma SCDL nommé et sujet normalisé ; si certaines cachent
  des schémas distincts, le chiffre réel est **plus haut** (borne haute).
- La normalisation territoriale retire les communes de ≥ 2 000 habitants et
  les noms composés ; les petites communes à nom simple ne sont pas retirées
  pour ne pas effacer des mots courants (`Plan`, `Marches`…). Des variantes
  locales portant un nom de petite commune peuvent donc rester séparées :
  le chiffre central surestime alors légèrement le nombre de jeux.
- Les regroupements par schéma proche (Jaccard ≥ 0,75) et par sujet voisin
  peuvent fusionner deux contenus très proches ; l'écart central / strict
  mesure cet effet (≈ +2 281 groupes au strict).
- Les départements et années du tableau sont déduits des titres, organisations
  et couvertures ; ils sont indicatifs et peuvent sous-compter (ex. données
  nationales sans département nommé).
- Les titres bruts d'harvest peuvent être des chaînes JSON (`{'#text': …}`,
  cas #18) ; ils sont traités comme du texte.

## 6. Fichiers et reproduction

- Méthode et résultat : ce fichier.
- Script unique (Python 3, sans dépendance hors stdlib) :
  `docs/sources/data-gouv-jeux-reels.py`.
- Aucune modification de `public/`, aucune nouvelle couche, aucun ajout dans
  `Couches`, aucune modification d'interface.

```bash
python3 docs/sources/data-gouv-jeux-reels.py --fetch
python3 docs/sources/data-gouv-jeux-reels.py --extract
python3 docs/sources/data-gouv-jeux-reels.py --report --report-out=/tmp/dg/report.json
```

Les fichiers de travail (catalogue, schémas, rapport) restent dans `/tmp/dg`,
jamais dans le dépôt. Durées mesurées : catalogue 78 pages en ~8 min ;
en-têtes 77 779 fiches en 1 222 s (+ 126 s pour la passe de rattrapage des
exports Opendatasoft) ; agrégation 37 s.
