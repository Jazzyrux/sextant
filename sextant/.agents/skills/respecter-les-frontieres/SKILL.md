---
name: respecter-les-frontieres
description: Respecter les frontières d'import et de package de Sextant — exports déclarés, graphes portables, conditions Node, libellés monde — et savoir ce qui casse quel contrôle. À utiliser avant d'ajouter un module, un export, une couche, ou de déplacer un fichier entre src/ et server/.
---

# Respecter les frontières

`npm run check:boundaries` lance deux contrôles complémentaires :
`scripts/check-import-directions.mjs` (graphes d'import) et
`scripts/check-package-boundaries.mjs` (construction réelle de chaque export,
sans la config Vite de l'app ni les fichiers d'environnement).

## Les règles qui coincent

- `package.json` est l'inventaire d'exports qui fait autorité : consommer un
  export déclaré, jamais un fichier interne.
- Un graphe navigateur ne joint ni Node, ni `server/`, ni un module de test.
- Les graphes portables (`sources/*`, `layers/*/source`, exports
  d'enregistrement et d'ingestion vols/militaires/navires, schémas d'actions,
  session, cycle de vie, état de flux) ne joignent ni Cesium, ni DOM, ni
  l'assemblage applicatif ; les noms `document`/`window` y sont réservés.
- Un module réutilisable ne choisit pas la configuration standalone ; un
  fournisseur n'importe ni l'application ni le rendu.
- Import dynamique calculé et `require` CommonJS sont rejetés : seuls les
  imports statiques, littéraux et les ré-exports passent.
- Nouveau texte sur le globe : hôte d'overlay monde obligatoire, les libellés
  texte Cesium sont interdits.

## Ajouter un export

`scripts/package-boundaries.json` assigne chaque export **une seule fois**, avec
ses modules possédés et ses dépendances externes. Les exports Node n'ont que la
condition `node` ; un groupe navigateur n'a pas d'exception de dépendance de
build. Les imports inutilisés comptent quand même.

## Formatage

`npm run format` / `npm run format:check` couvrent la portée déclarée
(`scripts/format-scope.json` + runtime découvert sous les racines possédées).
Un nouveau module runtime est découvert seul ; ses tests s'ajoutent à la liste
explicite.

## Pièges

- La seule exception standalone existante est
  `server/providers/local.js` → `server/standalone/key-setup.js` ; elle
  n'autorise aucune nouvelle arête de compatibilité.
- Les entrées de compatibilité de `docs/CODE-BOUNDARIES.md` sont délibérées :
  les supprimer casse des appelants et des tests.
- Déplacer un fichier ou changer un retour à la ligne peut casser une assertion
  de régression sur le texte source : préserver la couverture, ne pas la retirer.
- Ne pas étiqueter tout `ingestion.js` comme portable par son nom : la
  propriété est celle d'un graphe revu, pas d'un suffixe.

## Où lire

`docs/CODE-BOUNDARIES.md` (propriétaires, conditions, exceptions),
`scripts/package-boundaries.json`, `docs/APPLICATION.md`.
