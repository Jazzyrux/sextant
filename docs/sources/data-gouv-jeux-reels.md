# data.gouv.fr — combien de jeux réellement différents ?

**Chiffre final : 39 468 jeux réellement différents.**
Fourchette de sensibilité : **38 141 à 42 506** (41 915 au réglage strict ;
47 180 si l'on interdit toute agrégation entre deux libellés voisins).

Mesure du **15 décembre 2026, entre 08:55 et 11:05 UTC**, sur le catalogue
national data.gouv.fr branché par le « MCP France » (portail `data-gouv-fr`,
lu par l'API v1, voir `docs/FRANCE.md`). À cet instant, l'API annonce
**77 779 fiches** (`/api/1/datasets/?page_size=1`, champ `total`), **399 965
ressources** déclarées, dont **71 286 fiches avec au moins une ressource** et
**6 493 sans aucune**. Aucune fiche n'est perdue en route (contrôle plus bas).

## 1. Ce qui a été lu, et ce qui ne l'a pas été

Le catalogue complet a été listé par l'API : **78 pages de 1 000 fiches**,
**77 779 identifiants uniques**. Pour chaque fiche, un représentant de
ressource est choisi par ordre de qualité : profil tabulaire data.gouv, WFS,
OGC API Features, ArcGIS REST, ODS API, Atom, puis fichier direct (CSV, JSON,
XLSX, ODS, ZIP, SHP/DBF, GeoPackage, MapInfo, XLS ancien). Aucun gros fichier
n'est téléchargé en entier : lecture par **HTTP Range** sur le début, ZIP/XLSX
par **Range sur le répertoire central** ou téléchargement complet seulement
sous 6 Mo, WFS par **DescribeFeatureType**, ODS par l'API `/api/explore/`,
ArcGIS par `?f=json` sur le service et ses couches.

| Ce que la fiche donne | Fiches | Part |
| --- | ---: | ---: |
| **En-têtes / schéma lus directement** | **55 891** | **71,86 %** |
| — profil tabulaire data.gouv | 16 359 | 21,03 % |
| — WFS DescribeFeatureType | 19 522 | 25,10 % |
| — HTTP Range direct | 12 920 | 16,61 % |
| — ZIP/XLSX/ODS/Atom/ArcGIS/OGC API | 7 090 | 9,12 % |
| Schéma rattaché sans en-tête lu | 4 898 | 6,30 % |
| — même organisation, titre proche | 2 383 | 3,06 % |
| — même organisation, même sujet | 1 272 | 1,64 % |
| — même sujet, schéma unique | 1 110 | 1,43 % |
| — champs extraits de la description | 133 | 0,17 % |
| Repli schéma SCDL nommé, sans en-tête lu | 273 | 0,35 % |
| Aucune ressource tabulaire lisible | 7 149 | 9,19 % |
| Lecture en échec (bloquée) | 9 568 | 12,30 % |
| **Total** | **77 779** | **100 %** |

**Taux de fiches lues directement : 71,86 %.** Avec les schémas rattachés,
**78,16 % des fiches ont un schéma connu** (60 789 fiches) ; **16 990 fiches
(21,84 %) n'ont aucun schéma**, même rattaché.

Octets explicitement comptés : **324 609 478 o** de réponses Range simples et
**722 841 318 o** pour les téléchargements complets sous 6 Mo ; les réponses
de profil JSON, les lectures incrémentales de ZIP et les appels WFS/ODS ne
sont pas inclus dans ces deux totaux.

### Blocages, chiffrés et nommés

- **7 149 fiches sans ressource tabulaire lisible** :
  - **4 647** n'ont **aucune ressource** dans la fiche ;
  - **2 502** ont des ressources, mais aucune table lisible : **PDF seul 990**,
    **formats mélangés 752**, **shapefile seul 315**, **DOC/DOCX seul 143**,
    **page/lien seul 137**, **image seul 122**, **7z seul 32**, **météo
    binaire (GRIB/NetCDF) 11**.
- **9 568 fiches en échec de lecture**, par cause principale :
  - **URLError 1 917** (DNS mort, hôte injoignable, TLS) ;
  - **WFS sans schéma 1 795** (`wfs-empty`) ;
  - **page vide 1 415** (`page-empty`) ;
  - **ODS sans champs 974** (`ods-empty`) ;
  - **HTTPError 748** ; **HTML à la place du fichier 696** ;
  - **ArcGIS sans champs 647** ; **page-HTTPError 489** ;
  - **ZIP sans table 427** ; **Atom-URLError 169** ; **page-URLError 115** ;
  - **XLS binaire 43** ; autres (KML, ZIP corrompu, timeout, etc.) 133.
- **Blocages nommés, avec le nombre de fiches concernées** :
  - `datacat.datalocale.fr` : **508** fiches (DNS mort ; Ressourcerie
    datalocale 462) ;
  - `webcarto.agglo-accm.fr` : **260** ; `geo.compiegnois.fr` : **178** ;
    `www.ccomptes.fr` : **172** (timeouts) ; `ckan.openig.org` : **176**
    (DNS mort) ;
  - `georchestra.cbnbl.org` : **400** et `georchestra.cbnhdf.fr` : **600**
    (Conservatoires botaniques nationaux ; WFS vide ou timeout) ;
  - `atom.geo-ide.developpement-durable.gouv.fr` : **538** (WFS vide,
    Atom en erreur ou métadonnées seules) ;
  - `perpignan-mediterranee-metropole-perpignan-mediterranee.hub.arcgis.com` :
    **483** ; `portail-agglo-plainevallee.opendata.arcgis.com` : **448** ;
    `map.geoportail.lu` : **479** et `wms.geoportail.lu` : **332** (SIG-GR) ;
  - `telechargement.sigena.fr` : **305** (HTML à la place du fichier) ;
  - `data.paysdelaloire.fr` : **149**, `numerique.brocaslesforges.fr` :
    **101**, `data.iledefrance.fr` : **101** (ODS sans champs).
- **273 fiches** n'ont qu'un nom de schéma SCDL officiel comme repli : elles
  ne comptent pas comme en-têtes lus.
- **4 898 fiches** ont un schéma **rattaché** par titre, sujet ou description,
  pas lu dans le fichier : elles sont comptées séparément et figurent dans la
  liste annexe avec la mention « non lue directement ».

La liste exacte des **21 888 fiches sans en-tête lu** (4 898 rattachées,
9 568 en échec, 7 149 sans ressource tabulaire, 273 SCDL) est dans
**`docs/sources/data-gouv-jeux-reels-non-lues.csv`** : une ligne par fiche,
avec `id`, `titre`, `organisation`, `statut`, `raison`, `formats` et `urls`.
Les blocages ci-dessus ne sont pas présentés comme acceptables : ce sont les
hôtes ou formats précis qui empêchent encore la lecture, et ils sont tous
comptés dans ce fichier.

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
   génériques (`données`, `jeu`, `millésime`, `csv`, `commune`, `france`…),
   avec acronymes et familles canoniques (`PPRN`/`PPRT`/`PPRI`, `PLU`/`PLUi`,
   `BAL`, `IRVE`, `DVF`, `DAE`, `TRI`…). Pour PPRN/PPR, seul le type de
   document est retenu (zonage réglementé, aléa, périmètre, enjeux, etc.) :
   les noms de plans, communes et bassins ne créent pas de jeux distincts.
   Lorsqu'une fiche porte un schéma SCDL nommé dans ses ressources, ce schéma
   officiel sert de sujet normalisé.

**Fusion** : deux fiches du même sujet normalisé dont les schémas sont
identiques ou proches sont **un seul jeu réel** (on garde un représentant et
on note le nombre de fiches, territoires et années). Deux libellés très
voisins (mots en commun, Jaccard ≥ 0,5 ou inclusion) portant le même schéma
sont aussi fusionnés. Une fiche sans en-tête lu est rattachée au seul schéma
lu de son sujet, sinon au plus grand ; sinon elle reste un groupe « non lu »
par sujet. Les titres trop génériques (`test`, vide…) ne sont jamais fusionnés
entre organisations.

## 3. Résultat

- **77 779 fiches avant → 39 468 jeux après** (dont **33 211** jeux à une
  seule fiche et **5 224** regroupements de 2 à 5 fiches ; **44 568 fiches
  (57,3 %)** sont dans un regroupement de ≥ 2 fiches).
- Répartition des tailles : 1 fiche = 33 211 groupes ; 2–5 = 5 224 ;
  6–20 = 818 ; 21–100 = 169 ; > 100 = 46.
- Les 30 plus gros regroupements couvrent **15 158 fiches (19,5 %)** et
  **12 694 en-têtes lus**.

### Les 30 plus gros regroupements

« Lus » = fiches dont les en-têtes ont été lus directement ; « dép. » =
départements ou codes détectés dans le titre, l'organisation ou l'emprise
(indicatif, pas exhaustif) ; « années » = millésimes trouvés dans les titres
ou la couverture temporelle.

| # | Regroupement réel | Fiches | Lus | Dép. | Années | Champs représentatifs (début) |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | Données essentielles des marchés publics — Région Auvergne Rhône-Alpes | 2 125 | 2 099 | 3 | 1 | `technique, concessionnaires, considerationssociales, attributionavance, typeprix` |
| 2 | Part des véhicules à faibles émissions (LOM/VFE) | 1 672 | 1 574 | 52 | 7 | `sirendeclarant, sirencouvert, nom, naf, cj, annee` |
| 3 | IRVE statique — bornes de recharge | 1 280 | 1 172 | 65 | 5 | `nom_amenageur, siren_amenageur, contact_amenageur, nom_operateur` |
| 4 | PPRN — zonage réglementé (dont PPRI) | 1 175 | 990 | 80 | 18 | `id_map, id_zone, id_gaspar, nom, codezone, typereg` |
| 5 | PPRN — périmètre | 863 | 744 | 66 | 11 | `id_map, id_gaspar, id_uniq, libelle, type, datevalid` |
| 6 | Zones de bruit stratégiques (infrastructures) | 840 | 831 | 78 | 5 | `idzonbruit, idcbs, uueid, annee, codedept, typeterr` |
| 7 | Réemploi / matières recyclées — déclarations | 581 | 569 | 54 | 4 | `annee, siret, raison_sociale, type_produit_acquis, montant_total` |
| 8 | PLU — document / dossier | 523 | 194 | 50 | 24 | `libelle, txt, typepsc, nomfic, urlfic, insee` |
| 9 | PPRN — zone d'aléa | 504 | 435 | 68 | 9 | `nom, id_map, id_zone, id_gaspar, descript, coderisque` |
| 10 | PPRN — documents / plans approuvés (autres) | 479 | 317 | 63 | 25 | `id_map, id_gaspar, descript, categorie, identannee, id` |
| 11 | Base Adresse Locale (BAL) | 446 | 435 | 42 | 5 | `id_ban_commune, id_ban_toponyme, id_ban_adresse, commune_insee` |
| 12 | Indice de réparabilité (produits) | 421 | 415 | 8 | 1 | `id_unique, id_modele, referentiel_id_modele, nom_modele, categorie_produit` |
| 13 | Déclaration / profil acheteur | 389 | 352 | 35 | 5 | `siretacheteur, urlprofilacheteur, urldcat, coordonnees` |
| 14 | PPRN — plans (titre brut d'harvest) | 363 | 209 | 53 | 25 | `id_map, id_gaspar, nom, nom_si_ext, id_si_ext, id_uniq` |
| 15 | TRI — rapportage directive inondation | 317 | 1 | 23 | 2 | `id_carte, id_tri, scenario, typ_inond1, typ_inond2, datappro` |
| 16 | PLU — prescription surfacique | 286 | 241 | 47 | 20 | `libelle, txt, typepsc, nomfic, urlfic, insee` |
| 17 | PLU — information surfacique | 279 | 228 | 41 | 15 | `id_map, libelle, txt, typeinf, nomfic, urlfic` |
| 18 | PPR incendie de forêt — zonage réglementé | 274 | 255 | 47 | 8 | `id_map, id_gaspar, id_zone, nom, codezone, nomrisque` |
| 19 | PPRN — plans approuvés (schéma 22 champs) | 261 | 260 | 44 | 8 | `id, id_map, id_gaspar, nom, nom_si_ext, id_si_ext` |
| 20 | Indice de durabilité — téléviseur | 250 | 245 | 28 | — | `id_unique, id_modele, referentiel_id_modele, nom_modele, categorie_produit` |
| 21 | PPRN — tassements différentiels (document) | 226 | 69 | 25 | 2 | `id_map, id_gaspar, nom, etat, dateappro, datefinval` |
| 22 | PPR — aléa (PPRI / zones inondables) | 216 | 181 | 35 | 5 | `id_map, id_zone, id_gaspar, descript, coderisque, nomrisque` |
| 23 | Recensement économique des achats (commande publique) | 198 | 14 | 43 | 9 | `pkg_package, pkg_part, pkg_xmldata, relationships, w_document` |
| 24 | PLU — prescription linéaire | 193 | 161 | 47 | 18 | `libelle, txt, typepsc, nomfic, urlfic, insee` |
| 25 | PPRN/PPRT — plans (titre brut d'harvest) | 177 | 40 | 19 | — | `id_map, id_gaspar, descript, categorie, identannee` |
| 26 | PLU — zonage | 170 | 142 | 51 | 18 | `libelle, libelong, typezone, destdomi, nomfic, urlfic` |
| 27 | Carte communale | 170 | 126 | 46 | 15 | `libelle, txt, typei, typep, nomfic, urlfic` |
| 28 | PPR mouvement de terrain — périmètre | 163 | 119 | 40 | 7 | `id_map, id_gaspar, libelle, type, lib_type, date_presc` |
| 29 | PPRT — zonage réglementé | 161 | 153 | 41 | 1 | `id_map, id_zone, id_gaspar, nom, codezone, typereg` |
| 30 | Horaires du réseau de bus (GTFS) | 156 | 123 | 46 | 3 | `agency_id, agency_name, agency_url, agency_timezone, agency_lang` |

Exemples attendus : le **zonage réglementé PPRN** regroupe 1 175 fiches sur
80 départements en un seul jeu (#4), les **périmètres PPRN** 863 fiches sur
66 départements (#5), la **BAL** 446 fiches sur 42 départements (#11), les
**IRVE statiques** 1 280 fiches sur 65 départements (#3). Les millésimes
2014→2026 des VFE (#2) et les zones de bruit 2017→2027 (#6) sont bien une
seule série temporelle chacun.

### Le dédoublonnage ne mange pas les jeux distincts

Deux fiches de même schéma mais de sujet différent ne sont **pas** fusionnées
quand leurs sujets ne convergent pas :

- un schéma de 1 champ partagé par **207 regroupements distincts** garde
  séparés Déchèterie (34 fiches), Occupation du sol Camargue (28),
  Aménagements cyclables (17), Espace de mobilité résiduel (16), etc. ;
- un schéma de 2 champs partagé par **110 regroupements** garde séparés des
  tableaux de résidences principales, consommations d'énergie, etc. ;
- le schéma « profil acheteur » à 4 champs (`siretacheteur`,
  `urlprofilacheteur`, `urldcat`, `coordonnees`) fusionne bien 389 fiches
  (#13), tandis que les marchés publics essentiels (#1, 34 champs) restent
  un jeu distinct.

## 4. Vérification avant conclusion

- **Avant / après** : 77 779 fiches dans le catalogue, 77 779 fiches
  assignées, 77 779 identifiants uniques assignés, **0 fiche manquante**,
  **0 doublon d'affectation**, **39 468 groupes**. Aucune fiche n'est
  supprimée : chaque fiche appartient à un groupe et un seul.
- **Bornes de sensibilité** (même code, paramètres changés) :

| Règle | Groupes |
| --- | ---: |
| Central : schéma 0,75, union sujets voisins, non lus rattachés | **39 468** |
| Large : schéma 0,60 | 38 141 |
| Strict : schéma 0,90, groupes non lus séparés | 41 915 |
| Schéma exact (1,0) | 42 506 |
| Sans union entre sujets voisins | 47 180 |

La fourchette retenue est **38 141–42 506** ; 47 180 est la borne si l'on
refuse toute union de libellés voisins (par exemple `PPRN` + `zonage` +
`réglementé` écrit de deux façons).

## 5. Limites, dites franchement

- **21 888 fiches (28,14 %) n'ont pas d'en-tête lu** : 4 898 schémas
  rattachés, 9 568 échecs, 7 149 sans ressource tabulaire et 273 replis SCDL.
  **16 990 fiches (21,84 %) n'ont aucun schéma**, même rattaché. Elles sont
  regroupées par titre, organisation, schéma SCDL nommé et sujet normalisé ;
  si certaines cachent des schémas distincts, le chiffre réel est **plus
  haut** (borne haute).
- Les blocages nommés au §1 restent des blocages : sites morts
  (`datacat.datalocale.fr`, `ckan.openig.org`), timeouts
  (`www.ccomptes.fr`, `georchestra.cbnhdf.fr`), WFS vide
  (`georchestra.cbnbl.org`, `atom.geo-ide…`), pages ArcGIS sans champs
  (Perpignan, Plaine Vallée), ODS sans champs (Pays de la Loire, Île-de-
  France), PDF seul (990 fiches), 7z seul (32), images seules (122). Ils sont
  comptés, pas excusés.
- La normalisation territoriale retire les communes de ≥ 2 000 habitants et
  les noms composés ; les petites communes à nom simple ne sont pas retirées
  pour ne pas effacer des mots courants (`Plan`, `Marches`…). Des variantes
  locales portant un nom de petite commune peuvent donc rester séparées :
  le chiffre central surestime alors légèrement le nombre de jeux.
- Les regroupements par schéma proche (Jaccard ≥ 0,75) et par sujet voisin
  peuvent fusionner deux contenus très proches ; l'écart central / strict
  mesure cet effet (≈ +2 447 groupes au strict).
- Les départements et années du tableau sont déduits des titres, organisations
  et couvertures ; ils sont indicatifs et peuvent sous-compter (ex. données
  nationales sans département nommé).
- Les titres bruts d'harvest peuvent être des chaînes JSON (`{'#text': …}`,
  cas #25) ; ils sont traités comme du texte.

## 6. Fichiers et reproduction

- Méthode et résultat : ce fichier.
- Liste exacte des fiches sans en-tête lu :
  `docs/sources/data-gouv-jeux-reels-non-lues.csv` (21 888 fiches, une par
  enregistrement, avec la raison).
- Script unique (Python 3, sans dépendance hors stdlib) :
  `docs/sources/data-gouv-jeux-reels.py`.
- Aucune modification de `public/`, aucune nouvelle couche, aucun ajout dans
  `Couches`, aucune modification d'interface.

```bash
python3 docs/sources/data-gouv-jeux-reels.py --fetch
python3 docs/sources/data-gouv-jeux-reels.py --extract
python3 docs/sources/data-gouv-jeux-reels.py --complete --existing=/tmp/dg/schemas2.jsonl --out=/tmp/dg/schemas3.jsonl
python3 docs/sources/data-gouv-jeux-reels.py --attach --schemas=/tmp/dg/schemas3.jsonl --out=/tmp/dg/schemas4.jsonl --details=/tmp/dg/details.jsonl
python3 docs/sources/data-gouv-jeux-reels.py --report --schemas=/tmp/dg/schemas4.jsonl --report-out=/tmp/dg/report.json --unread-out=/tmp/dg/non-lues.csv
```

Les fichiers de travail (catalogue, schémas, rapport) restent dans `/tmp/dg`,
jamais dans le dépôt. Durées mesurées : catalogue 78 pages en ~8 min ;
complétion des 31 397 fiches manquantes en 531 s ; reprise des 19 295 fiches
restantes en 584 s ; rattachement 14 s ; agrégation ~40 s.
