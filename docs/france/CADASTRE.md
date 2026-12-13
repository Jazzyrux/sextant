# Cadastre — l'état publié, le lecteur à la demande, et le disque

## Ce qui est publié au 13 décembre 2026

| Mesure | Valeur |
| --- | ---: |
| Départements publiés | **17 sur 102** |
| Parcelles publiées | **7 172 503** |
| Octets de géométrie versionnée | **2 539 289 738** (2,54 Go) |
| Morceaux | 130, tous sous 20 Mio (le plus gros : 20 971 560 o) |
| Empreinte | un `sha256` par morceau, dans `index.json` |

Départements lus en entier : `01`, `02`, `03`, `04`, `2A`, `2B`, `75`, `90`,
`92`, `93`, `94`, `95`, `971`, `972`, `973`, `974`, `976`.

Le lot 1 (01 à 04) ajoute 3 712 983 parcelles et 1 163 702 097 octets. Le 2B
ajoute 671 727 parcelles et 411 684 139 octets. `etat.json` nomme les 85
départements restants.

## Le 2B passe par le flux

L'archive du 2B fait **661 542 933 octets décompressés**, au-delà d'une chaîne
Node (512 Mo). Elle n'est plus chargée entière : `eachFeature` décompresse en
flux et rend une parcelle à la fois, en gardant seulement la parcelle en cours.
Le 2B est publié en **20 morceaux, 671 727 parcelles, 411 684 139 octets, en
36,2 s**, avec un écart WFS de 421 parcelles (archive 671 727, WFS 671 306).

Le lecteur en flux avait un défaut : quand un bloc se terminait au milieu d'une
parcelle, le texte gardé repartait de l'accolade ouvrante mais la profondeur
d'accolades restait celle du préfixe jeté. La profondeur ne revenait jamais à
zéro et le lecteur s'arrêtait après 20 parcelles. La remise à zéro de
`depth`, `inString` et `escaped` avec le texte gardé corrige le défaut : 01
(1 369 194 parcelles, 815 239 275 octets décompressés) se lit en **11,9 s**.

## Les départements qui répondent `0` au WFS

Le filtre `code_dep` du WFS rend `0` pour `01` à `09` et pour `971` à `976`.
Deux autres requêtes ont été essayées sur le 01 :

- `code_dep = '1'` (sans le zéro) : `0` ;
- `code_insee = '01001'` (commune d'Ambérieu-en-Bugey) : `0` ;
- `code_dep = '01'` : `0`.

**La requête qui marche est l'archive départementale Etalab** :
`https://cadastre.data.gouv.fr/data/etalab-cadastre/latest/geojson/departements/<DEPT>/cadastre-<DEPT>-parcelles.json.gz`.
Elle répond pour les 102 départements, et c'est elle que lit `cadastre-lots.mjs`.
Le WFS ne porte pas ces départements dans sa couche `PARCELLAIRE_EXPRESS` : ce
n'est pas un filtre mal écrit, c'est une couche incomplète. Le compte publié
vient donc de l'archive, jamais d'un `0` du WFS.

## Le lecteur à la demande

`src/layers/franceCadastre/reader.js` :

1. lit `data/layers/france-cadastre/index.json` ;
2. `departmentsInView(index, bbox)` garde les départements dont la bbox (celle
   de l'index, sinon celle de leurs mailles) coupe la vue ;
3. `readDepartment` va chercher `<DEPT>.part-NN.json`, vérifie les octets et le
   `sha256` de chaque morceau, puis rend la géométrie entière ;
4. un morceau absent, tronqué ou d'une autre empreinte lève
   `CadastrePartError` avec le nom du fichier — jamais un dessin partiel ;
5. `createCadastreReader().loadView(bbox)` ne demande que les départements
   visibles et garde les autres en cache.

`src/layers/franceCadastre/reader.test.mjs` lit les vrais morceaux du 973 et
prouve : le compte dessiné égale le compte de l'index (81 447), aucune requête
ne part pour un département hors vue, un morceau manquant est nommé, un
`sha256` différent est refusé.

L'écran de preuve est `cadastre.html` (seconde page du build) : il déplace une
carte, appelle le même lecteur, dessine les anneaux et affiche le compte lu.

## Le disque : arrêt à 2,54 Go

La règle est de s'arrêter au-delà d'environ 2 Go de géométrie versionnée. Le
lot 1 et le 2B passent ce seuil : **2,54 Go pour 17 départements**. Les 85
départements restants demanderaient environ **26,5 Go** de plus (29 Go au
total, à 345 o par parcelle publiée). La machine a 25 Go libres : la suite ne
tient pas dans le dépôt.

Trois hébergements d'objet, prix de liste vérifiés le 13 décembre 2026 :

| Service | Stockage | Sortie | 29 Go par mois |
| --- | --- | --- | ---: |
| Cloudflare R2 | 0,015 $/Go-mois (0,0185 $ au 1ᵉʳ janvier 2027) | gratuite | **0,44 $** (0,54 $ en 2027) |
| Backblaze B2 | 6,95 $/To-mois (0,00695 $/Go) | gratuite jusqu'à 3× le stockage | **0,20 $** |
| Amazon S3 Standard | 0,023 $/Go-mois | 0,09 $/Go après 100 Go | **0,67 $** + sortie |

R2 est le choix pour servir la carte (sortie gratuite) ; B2 est le moins cher
pour garder les morceaux ; S3 ne se justifie que si l'écosystème AWS compte
plus que la facture.

## Fichiers

- `scripts/france/cadastre-lots.mjs` — télécharge, lit en flux, écrit les
  morceaux, met à jour `index.json` et `etat.json`.
- `scripts/france/cadastre-lire.mjs` — `eachFeature` (flux) et `geometryStats`.
- `src/layers/franceCadastre/reader.js` — le lecteur à la demande.
- `src/layers/franceCadastre/reader.test.mjs` — les quatre preuves.
- `cadastre.html` + `src/franceCadastreDemo.js` — l'écran de preuve.
- `public/data/layers/france-cadastre/index.json` — départements, parcelles,
  bbox, octets, `sha256` par morceau.
- `public/data/layers/france-cadastre/etat.json` — faits et restants.
