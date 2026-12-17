# BAN — magasin reproductible et vérification

Mesure du 17 décembre 2026. La couche publiée reste
`public/data/layers/fr-ban-adresses.json` (26 056 276 adresses, 102
départements, 5 morceaux, `partsBytes: 91 041 680` o) : aucun point n'est recopié dans le
  dépôt.

## Ce qui est déclaré et reproductible

Le manifeste porte désormais :

- `storeReproducible: true` ;
- `storeSchema: "ban-store/1"` ;
- `storeCommand: "npm run ban:build"` (reconstruit `.gev/pipeline/atlas/ban`
  depuis les 102 fichiers départementaux, hors dépôt) ;
- `storeVerifyCommand: "npm run ban:verify"` ;
- les chemins du magasin attendu (`storePath`, `storeManifest`, `storeVerifyRule`).

`scripts/ban-verify.mjs` (`npm run ban:verify`) vérifie :

1. la couche publiée : 26 056 276 points, 102 départements, somme des
   morceaux égale au total, chaque morceau présent et lisible ;
2. le magasin s'il existe : `manifest.json`, un fichier par département,
   compte et empreinte ;
3. en mode strict `--require-store`, l'absence du magasin est une erreur.

## État mesuré

`npm run ban:verify` répond `ok: true`, `layer.parts: 5`,
`store.present: false`. Le magasin `.gev/pipeline/atlas/ban` n'est pas construit
dans la VM : il est reproductible par `npm run ban:build` sans téléchargement
supplémentaire si les relevés départementaux sont là, sinon il les relit depuis
la source. Ce n'est pas une donnée écartée : la couche publiée est complète, et
le magasin est un cache local non versionné (comme `.gev/france/dvf`).

## Fichiers

- `scripts/ban-verify.mjs` — vérification couche + magasin.
- `package.json` — `ban:build` et `ban:verify`.
- `public/data/layers/fr-ban-adresses.json` — index et déclaration du magasin.
