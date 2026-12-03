# StarNet — outillage du plan de contrôle

La frontière entre Sextant et StarNet est définie **une seule fois**, dans le plan
directeur « Sextant — plan de cohérence : un produit, trois plans », section 12.2.
Ce document ne la reformule pas : il décrit seulement l'outillage ajouté, pour
qu'on sache où regarder.

## Où vit quoi

- `services/starnet/runtime/` — mémoire commune, registre de skills, lecture du
  signal de couverture, boucle d'évolution. Quatre modules, quatre fichiers de
  tests co-localisés.
- `scripts/starnet/` — les deux commandes : `cycle.mjs`, `skills-inventory.mjs`.
- `.agents/skills/` — la bibliothèque, lue et écrite par la boucle.
- `.gev/starnet/memory.sqlite` — la mémoire locale (ignorée par git).
- `.github/workflows/starnet-runtime.yml` — le gate.

## Commandes

```sh
npm run test:starnet      # tests du runtime (node --test)
npm run starnet:skills    # inventaire réel de .agents/skills
npm run starnet:cycle     # lit la couverture, propose, passe les trois portes, journalise
```

`npm run starnet:cycle -- --dry-run` exécute les mêmes portes sans écrire ; c'est
ce que fait la CI.

## Hors d'atteinte, pour l'instant

- Aucune mémoire en ligne : SQLite local sous `.gev/starnet/`.
- Aucun runner CI dans cet espace : le workflow décrit le gate, ses commandes ont
  été exécutées en local.
