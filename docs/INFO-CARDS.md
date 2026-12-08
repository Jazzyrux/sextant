# Fiches d'information — un seul modèle

Une fiche répond à quatre questions, toujours les mêmes : **quoi**, **d'où**,
**quand**, **ce qu'on peut en faire**. Chaque famille y répondait dans sa propre
forme — une carte FIRMS avec une ligne « confiance · âge · satellite », une carte
photo iNaturalist avec une ligne de crédit, une vignette CCTV avec un âge de
trame, et rien du tout dans plusieurs couches. Le modèle vit maintenant dans
[`src/ui/cards/model.mjs`](../src/ui/cards/model.mjs) et le pont vers le globe
dans [`src/ui/cards/overlay.mjs`](../src/ui/cards/overlay.mjs).

## Contrat

```js
createInfoCard({
  id,
  title,
  subtitle,
  source,
  accent,
  lines: [{ key, label, value, kind, unit, precision, href, missing }],
  available,
  state,
  stateReason,
  observedAt,
  now,
  staleAfterMs,
  actions: [{ id, label, enabled, reason, run, text }],
  locale,
  timeZone,
  emptyText,
});
```

| Champ                         | Règle                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `id`                          | Obligatoire. Une fiche sans identité est refusée (`TypeError`).                                                  |
| `title`, `subtitle`, `source` | Chaînes nettoyées (espaces compactés), jamais inventées.                                                         |
| `lines[].kind`                | `text`, `number`, `percent`, `date`, `duration`, `link`. Aucune autre valeur.                                    |
| `lines[].value`               | La valeur mesurée. `null`/`undefined`/`''` ⇒ ligne `absent`, avec `reason` (`missing`, sinon « not published »). |
| `number`                      | `Intl.NumberFormat(locale)` + `unit`, `precision` bornée à 6.                                                    |
| `percent`                     | Une **fraction** (`0.87` ⇒ « 87 % »), pas un pourcentage déjà multiplié.                                         |
| `date`                        | Millisecondes ou ISO ; `timeZone` vaut `UTC` par défaut pour que la fiche lise pareil partout.                   |
| `duration`                    | Une **durée** en ms (« 2 h 05 min »), jamais un horodatage.                                                      |
| `link`                        | `https`/`http` uniquement ; la valeur affichée est l'hôte, `href` porte l'URL. Un `javascript:` est refusé.      |
| `state`                       | `fresh` \| `stale` \| `unavailable`, déduit de `available`, `observedAt`, `now` et `staleAfterMs`.               |
| `actions[].id`                | `focus`, `copy`, `source`. `copy` sans texte et `source` sans lien sont désactivées **avec leur raison**.        |
| `empty`                       | Vrai quand aucune ligne n'est mesurée : la fiche affiche `emptyText` au lieu de zéros.                           |

Ce que le modèle ne fait jamais : fabriquer une valeur, afficher `0` pour une
mesure absente, proposer un bouton qui ne peut pas s'exécuter, ou déclarer
« frais » un relevé dont l'instant de mesure est inconnu.

Deux pièges corrigés par les tests, à garder en tête : `Number(null)` vaut `0`
(une durée absente lisait « 1 s ») et un titre n'est pas une mesure (une fiche
avec un titre mais aucune valeur est `empty`).

## Aides

- `cardLine`, `cardAction` : construire et valider une ligne / une action isolée.
- `resolveCardState` : l'état, à partir des seules dates.
- `cardValueOf(card, key)`, `cardLineFor(card, key)` : lecture typée.
- `cardSpokenText(card)` : ce que lit un lecteur d'écran et ce que dit la voix.
- `cardCopyText(card)` : le texte qu'une action « copier » copie.
- `cardTone(card)` : `normal`, `warn` (périmé ou vide) ou `unavailable`.
- `toOverlayEntry(card, { position, accent, extras })` : la fiche devient une
  entrée du `worldOverlay` — titre, `details`, `tone`, `accessibilityLabel`,
  `activate` (seulement si l'action `focus` peut s'exécuter) et la fiche
  elle-même dans `infoCard`.

## Adoption

| Famille                              | Où la fiche est construite                                                | Ce qu'elle porte                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feux (FIRMS)                         | `buildFireInfoCard`, `buildCellInfoCard` dans `src/layers/firms/cards.js` | puissance radiative, confiance, acquisition, satellite, position, lien FIRMS ; une cellule agrégée dit son nombre de détections et n'offre aucun lien par feu |
| Observations (iNaturalist / Acartia) | `buildWildlifeInfoCard` dans `src/layers/wildlifeSightings/cards.js`      | date d'observation, grade, précision, crédit photo, licence, lien ; périmée après 48 h                                                                        |
| Caméras (CCTV)                       | `buildCctvInfoCard` dans `src/data/cctvCards.js`                          | âge de trame, ville, opérateur, lien ; « no frame yet » au lieu de « 0 s », périmée après 10 min                                                              |

Dans les trois cas le rendu ne change pas : l'entrée de survol garde ses pixels
et gagne `infoCard`, que le panneau, une fiche de survol ou la voix lisent sans
re-parser les chaînes du canvas. `src/ui/cards/adoption.test.mjs` vérifie les
trois familles.

## Ce qui reste à migrer

Chaque fichier construit encore ses propres `details` :

- `src/layers/vessels/cards.js`
- `src/layers/shipwrecks/cards.js`
- `src/layers/localAdsb/card.js`
- `src/layers/alpr/presentation.js`
- `src/layers/cyclones/labels.js`
- `src/layers/news/index.js`
- `src/layers/rail/stopLabels.js`
- `src/layers/installations/rendering.js`
- `src/layers/directions/index.js`
- `src/data/trackedReadout.js` (le relevé de l'objet suivi)
- `src/layers/firms/model.js` (le constructeur d'entrées FIRMS lui-même : la
  fiche est attachée un cran au-dessus, dans `cards.js`)
- `src/voice/voiceCardPresentation.js` (la carte de l'assistant : même questions,
  autre surface — à aligner champ par champ, pas à remplacer)

La migration d'une famille tient en trois gestes : remplacer le corps de
`buildXCard` par un `createInfoCard`, renvoyer `toOverlayEntry` quand l'appelant
veut une entrée de globe, et supprimer les `details` écrits à la main.

## Vérifier

```bash
node --test src/ui/cards/*.test.mjs
node --test src/layers/firms/*.test.mjs \
  src/layers/wildlifeSightings/*.test.mjs \
  src/data/cctvCards.test.mjs src/data/firmsCards.test.mjs
```

`npm run check:boundaries` exige que tout module importé soit déclaré dans
`scripts/package-boundaries.json` : les trois fichiers ci-dessus importent
`src/ui/cards/model.mjs`, qui doit donc être listé dans les groupes
`fire-layer`, `wildlife-sightings` et `cctv-layer` (ou dans un groupe partagé
qu'ils autorisent déjà).
