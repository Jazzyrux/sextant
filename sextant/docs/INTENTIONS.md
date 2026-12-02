# Intentions

Une intention est un fichier JSON : **ce qui est demandé**, **ce qui se mesure**,
**ce que le quart de nuit a le droit de faire**. Le projet les lit à chaque
passage, les mesure contre son propre état, et n'agit que sur celles qui échouent.

Ajouter un objectif = déposer un fichier. Pas de code, pas de release, pas de
branche `if` à maintenir.

## Où

| Dossier | Rôle |
| --- | --- |
| `data/intentions/` | objectifs livrés avec le projet, versionnés |
| `.gev/intentions/` | objectifs écrits à l'exécution (même format, même lecture) |

`GEV_INTENT_DIRS` (chemins séparés par `,` ou `;`) remplace la liste.

## Format

```json
{
  "id": "chaque-pays-sa-recette",
  "priority": 100,
  "ask": "chaque pays du carnet doit avoir sa recette",
  "check": { "measure": "withoutRecipe", "op": "==", "value": 0 },
  "action": { "kind": "wake-country", "over": "withoutRecipe" },
  "skill": {
    "slug": "apprendre-un-registre",
    "description": "…",
    "module": "services/starnet/agents/connectorSmith.js",
    "notes": ["…"]
  }
}
```

- `id` et `ask` sont obligatoires. Les autres champs sont facultatifs.
- `priority` : plus grand passe en premier.
- `check.measure` : un champ de `stewardInventory` — une clé de ses `totals`
  (`countries`, `withRecipe`, `withoutRecipe`, `uncrossChecked`, `blockedRoles`,
  `stuckRoles`, `skills`, `roadmapItems`, `roadmapProbed`, `roadmapUnproven`,
  `roadmapBroken`) ou le nom d'une de ses listes (sa longueur est mesurée).
- `check.op` : `==`, `>=`, `<=`, `>` ou `<`. Rien d'autre.
- `check.value` : la cible numérique.
- `action.kind` : `wake-country` (réveiller la faction du premier pays de la
  liste `over`, le plus gros d'abord), `cross-check` (rejouer une recette non
  recoupée sur une seconde entreprise du pays), `forge-skill` (écrire la
  compétence) ou `probe-roadmap` (charger pour de vrai les modules que la
  feuille de route déclare, et consigner la preuve).
- `skill` : ce que la compétence doit dire. Son corps est **généré** à partir de
  l'intention et des chiffres du jour ; rien n'est écrit à la main par skill.

## Ce que le mécanisme garantit

1. **Aucune intention ne peut mentir sur son avancement** : la mesure est relue
   à chaque passage, sur l'état réel. Une mesure inconnue vaut `null`
   (« inconnue »), jamais `true`.
2. **Rien n'est inventé** : une intention sans mesure n'est pas exécutée.
3. **Le quart est borné** : deux actions par passage au maximum
   (`STEWARD_MAX_ACTIONS`), un pays réveillé par passage, avec un délai de six
   heures avant de le réveiller à nouveau.
4. **Les fichiers invalides sont visibles** : `readIntents()` renvoie les rejets
   avec leur raison, et l'atelier affiche l'intention telle qu'elle est mesurée.

## Voir l'état

`GET /api/businesses/steward` renvoie `intents` : pour chacune, `met`, la mesure
lue, la cible, et `problem` quand elle n'est pas mesurable. L'écran
« ATELIER · QUART DE NUIT » en affiche la liste.

## Ce qui reste dans le code, et pourquoi

Trois choses seulement : le **vocabulaire des mesures** (les noms que produit
`stewardInventory`) et les **quatre actions** que le quart sait faire
(`wake-country`, `cross-check`, `forge-skill`, `probe-roadmap`). Ce sont les
points où une intention touche le monde réel ; tout le reste — quels pays, quels
registres, quelles compétences, quels objectifs — est un fichier.
