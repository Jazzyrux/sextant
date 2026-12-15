# Culture et patrimoine — huit couches du ministère de la Culture dans `Couches`

Relevé et branchement du **15 décembre 2026**, dans le dépôt `Jazzyrux/sextant`
(branche `main`, tête de départ `0b4e98d6`). Les huit sources sont des jeux
data.gouv.fr du ministère de la Culture, absents des trente-deux couches France
déjà posées dans `public/atlas/open-bases.js`. Aucun échantillon, aucun plafond
de lignes : chaque fichier officiel est lu en entier par
`node scripts/build-france-layers.mjs culture`, en flux pour Mérimée (100 Mo)
et Palissy (365 Mo), puis découpé sous `public/atlas/referentiels/culture/`.

Méthode commune : un point par musée, immeuble, édifice, jardin, maison,
librairie ou commune avec SPR. Quand la source publie une latitude et une
longitude, le point est exact (arrondi à 4 décimales) ; quand la coordonnée
manque, le point est le centre de la commune INSEE (`geo.api.gouv.fr`, noté
dans la fiche) ; quand la source ne publie aucune coordonnée (Palissy,
Librairies), la méthode est dite dans la fiche et le compteur garde le nombre
d'objets réels.

## 1. Couches posées

| Identifiant | Jeu data.gouv.fr (id) | Lignes lues | Posés | Directs | Centre commune | Sans point |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `ouv-fr-musees-france` | Répertoire des Musées de France : base Muséofile (`5d12ee8206e3e762c0c89a4c`) | 1 216 | 1 216 | 1 215 | 1 | 0 |
| `ouv-fr-monuments-historiques` | Immeubles protégés au titre des Monuments Historiques (`5af120e5b595087cfabcde81`) | 46 785 | 46 685 | 44 517 | 2 168 | 100 |
| `ouv-fr-objets-mh` | Liste des objets protégés au titre des Monuments historiques (`615bcdd729be9185b3b0681a`) | 296 316 | 291 574 objets dans 24 747 communes | 0 | 291 574 | 4 742 |
| `ouv-fr-sites-patrimoniaux-remarquables` | Liste des sites patrimoniaux remarquables (`628da9ff836d8bf454c7fd48`) | 1 164 | 1 164 communes (1 057 SPR numérotés) | 1 164 | 0 | 0 |
| `ouv-fr-maisons-illustres` | Liste des Maisons des illustres (`5c90a51306e3e731ee4d34ca`) | 273 | 273 | 273 | 0 | 0 |
| `ouv-fr-librairies` | Base des librairies en France (`69e5fb301c888dce6cd521e9`) | 3 237 | 3 237 | 0 | 3 237 | 0 |
| `ouv-fr-architecture-contemporaine` | Édifices labellisés Architecture contemporaine remarquable (`6042fe6ba3ef9e914a7ce5a3`) | 1 841 | 1 841 | 1 762 | 79 | 0 |
| `ouv-fr-jardins-remarquables` | Liste des jardins remarquables (`5ee2fe1cba88d5c5a1179ef2`) | 481 | 481 | 481 | 0 | 0 |
| **Total** | **8 jeux distincts** | **351 313** | **346 471** | | | |

Poids des référentiels : **4,18 Mo** (Mérimée 24 morceaux, Palissy 13 morceaux,
Librairies 2 morceaux, les autres un morceau), plus `culture/index.json`
(10 772 o) qui porte les comptages, la méthode et la date de chaque couche.
Licence commune : **Licence Ouverte 2.0 (Etalab) — ministère de la Culture** ;
les coordonnées publiées par la source et les points dérivés sont distingués
dans chaque fiche (`derived.method`, `derived.note`).

## 2. Blocages chiffrés

- **Mérimée — 100 notices sans point** sur 46 785 lues : la notice n'a pas de
  coordonnée WGS84 et son code INSEE historique ou son arrondissement
  (`Manaurie` 24249, `Paris 12e Arrondissement` 75112, `Kientzheim` 68164,
  communes fusionnées) n'est plus dans l'API géo 2026. Les 2 168 notices sans
  coordonnée dont la commune existe sont posées au centre de la commune
  (première commune listée pour un édifice multi-communes).
- **Palissy — 4 742 lignes sans commune** sur 296 316 lues : 511 n'ont ni code
  INSEE ni nom de commune (le département seul est publié), 4 231 portent un
  code INSEE historique ou un nom absent de l'API géo 2026. La base Palissy ne
  publie aucune coordonnée : les 291 574 autres objets sont comptés dans les
  24 747 communes (un point par commune, compteur = nombre d'objets).
- Aucune autre ligne n'est perdue : Muséofile, SPR, Maisons des Illustres,
  Librairies, ACR et Jardins remarquables posent 100 % de leurs lignes.

## 3. Vérification (100 valeurs tirées au hasard par source)

Chaque construction tire un réservoir déterministe de 100 valeurs au hasard
dans le fichier source pendant la lecture complète, puis vérifie que chacune
est présente dans la couche écrite (identifiant, ou commune pour Palissy) :

| Source | Vérification |
| --- | ---: |
| Muséofile | 100/100 |
| Mérimée | 100/100 |
| Palissy (lignes localisées) | 100/100 |
| SPR | 100/100 |
| Maisons des Illustres | 100/100 |
| Librairies | 100/100 |
| Architecture contemporaine remarquable | 100/100 |
| Jardins remarquables | 100/100 |

Le chargeur `public/atlas/open-bases.js` a aussi été exécuté hors navigateur
avec les huit référentiels : 79 644 points chargés, 0 point hors bornes,
0 morceau manquant, compteurs = 346 471 objets posés.
