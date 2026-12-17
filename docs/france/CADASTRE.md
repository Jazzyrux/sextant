# Cadastre — l'état publié, le lecteur à la demande, et le disque

## Ce qui est publié au 13 décembre 2026

| Mesure | Valeur |
| --- | ---: |
| Départements publiés | **101 sur 101** |
| Parcelles publiées | **94 796 585** |
| Octets de géométrie | **29 374 007 656** (29,37 Go), hors du dépôt |
| Morceaux | 1 447, tous en assets de Release |
| Empreinte | un `sha256` par morceau, dans `index.json` |

La liste comptait 102 codes : Saint-Pierre-et-Miquelon (`975`) est une
collectivité, pas un département, et Etalab ne publie aucune archive pour elle
(`cadastre-975-departements.geojson.gz` répond 404). Le compte juste est donc
101. Aucun morceau n'est versionné : le dossier `france-cadastre/` fait 644 Ko
(`index.json`, `etat.json`, `lots.json`).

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

## La géométrie sort du dépôt : Releases GitHub

Décision du 13 décembre 2026 : les morceaux ne sont plus versionnés. Ils sont
posés en assets de Release, un fichier par morceau, et l'index porte l'URL
HTTPS de chacun :

`https://github.com/Jazzyrux/sextant/releases/download/<tag>/<DEPT>.part-NN.json`

Un tag par lot : `cadastre-2026-12-lot-00` (les douze premiers), `-lot-01`
(01 à 04), `-lot-2b` (2B). `manifest.json`, joint à chaque Release, porte pour
chaque département ses parcelles, ses octets, ses mailles et le `sha256` de
chaque morceau. Le lecteur le vérifie toujours avant dessin.

Le workflow `.github/workflows/cadastre-release.yml` publie un lot avec le
`GITHUB_TOKEN` du dépôt : aucun jeton personnel, aucun compte à créer. Si les
morceaux ne sont pas sur le disque, il les fabrique sur le runner à partir de
l'archive Etalab, sans jamais les committer.

Mesure d'une URL de Release, `01.part-01.json` :
**HTTP 200, 20 970 988 octets, sha256 `3074d682…a0121`**, identique à l'index.

GitHub ne donne aucun en-tête CORS à ses assets : un navigateur ne peut pas
lire l'octet d'une Release en direct. Deux relais servent le même chemin
`/api/cadastre/asset?url=…`, même origine, avec la même liste blanche
`Jazzyrux/sextant/releases/download/` : `server/standalone/cadastreAssets.js`
pour `vite` et `vite preview`, et `scripts/site-worker.mjs` pour le site publié
(mesure en ligne : HTTP 200, 20 971 531 o, sha256 `f9336221…369e3f`).
Le lecteur réécrit l'URL de Release par ce relais (`relayFetch`), et le
`sha256` porte sur les octets reçus : la vérification ne bouge pas.
L'écran de preuve charge le 973 en 390 px par ce chemin : **81 447 parcelles,
27,1 Mo, sha256 vérifié**, deux morceaux de `cadastre-2026-12-lot-00`.

## Le disque

La géométrie ne pèse plus dans le dépôt. Le seuil de 2 Go qui avait arrêté la
publication au lot 1 ne s'applique plus : les 29 Go iront en Releases, où un
fichier peut faire 2 Gio et où le téléchargement HTTPS est direct.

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

## Étape 18 — 975 nommé et repli local sans débordement de pile

- **975 Saint-Pierre-et-Miquelon** : aucune archive Etalab (404) et WFS
  `PARCELLAIRE_EXPRESS` 0 parcelle. Le département est désormais dans
  `index.json` et `etat.json` sous `missing` et `blocked` (archive 404, WFS 0,
  jamais publié), au lieu d'être implicitement compté dans 101.
- **Repli local `/api/atlas/zone-flux?layer=cadastre`** : `readLocalFallback`
  recopiait les points avec `push(...rows)`. Sur une grosse couche, le nombre
  d'arguments dépassait la pile (`RangeError: Maximum call stack size
exceeded`). Le remplacement par des boucles permet de lire 165 844 points
  et de répondre HTTP 200 en mode repli ; la source amont coupée reste
  chiffrée dans `blocked`. Test : `tests/atlas-etape18-france.test.mjs`
  (165 844 points, HTTP 503 amont simulé, réponse 200 `fallback: true`).
