# Sujets

L'ambition est de lire le monde sur **n'importe quel sujet**, pas seulement les
entreprises. Un sujet n'est pas une page de code : c'est un fichier qui dit ce
qui est demandé, **quel corpus déjà produit par l'app** y répond, quelle
profondeur il vise et où sont ses sources.

Ajouter « climat », « infrastructures » ou « démographie » = déposer un `.json`.
Pas de release.

## Où

| Dossier | Rôle |
| --- | --- |
| `data/subjects/` | sujets livrés, versionnés |
| `.gev/subjects/` | sujets écrits à l'exécution, même format |

`GEV_SUBJECT_DIRS` (chemins séparés par `,` ou `;`) remplace la liste.

## Format

```json
{
  "id": "entreprises",
  "label": "Entreprises",
  "question": "quelles entreprises existent dans ce pays, qui les dirige",
  "corpus": "businesses",
  "depth": ["identité légale", "dirigeants"],
  "sources": [
    { "label": "registres ouverts", "where": "connectorSmith.js", "licence": "…" }
  ]
}
```

`id`, `label`, `question` et `corpus` sont obligatoires. Un sujet sans corpus est
refusé à la lecture : sans corpus, il n'y a rien à mesurer.

## Corpus branchés

| Corpus | Ce qu'il compte | Où |
| --- | --- | --- |
| `businesses` | fiches du pays dans le livre | `factionStatusPayload()` |
| `dossiers` | juridictions explorées par pays | `countryDossiers.listDossiers()` |
| `recipes` | étapes des recettes apprises | `connectorSmith().status()` |
| `macro` | indicateurs renseignés par pays (Banque mondiale) | `macroWorld.readMacroWorldSnapshot()` |

Un corpus absent de ce processus — pas d'instantané macro, par exemple — est
rendu `measured: false` avec sa raison. **Jamais zéro** : zéro voudrait dire
« ce pays n'a rien », ce qui n'est pas la même chose que « nous ne savons pas
encore lire ce corpus ».

## Candidatures

Un sujet dont le corpus n'est **pas encore branché** peut être déposé, à une
condition : il se déclare lui-même candidat.

```json
{
  "id": "marches-publics",
  "state": "candidate",
  "corpus": "procurement",
  "sources": [{ "label": "TED", "where": "https://ted.europa.eu/…", "licence": "…" }]
}
```

Un candidat est affiché `measured: false` avec la raison `corpus non branché` :
il documente une demande et les sources vérifiées qui la rendraient mesurable,
il ne prétend aucune couverture. Le test du registre n'accepte un corpus inconnu
que si `state` vaut `candidate` — sans quoi un sujet passerait pour mesuré
sans l'être.

## Couverture

`coverage` est le **pourcentage de pays où le corpus tient au moins une unité**
sur les pays du carnet. C'est un décompte, pas une estimation de complétude : le
projet ne prétend pas qu'un pays est « couvert à 60 % ».

## Lire

`GET /api/businesses/subjects` renvoie chaque sujet avec `measured`, `countries`,
`units`, `missing` (les pays sans aucune unité) et `problem` quand il n'est pas
mesurable. Les fichiers refusés sont listés dans `rejected`.
