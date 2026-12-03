# Cycle des agents — 2026-11-13

**Statut :** cycle manuel exécuté, sans nouvelle donnée collectée.

| Élément                         | Valeur                                                          |
| ------------------------------- | --------------------------------------------------------------- |
| Fenêtre de mesure (UTC)         | `2026-11-13T15:27:29Z` → `2026-11-13T15:27:31Z`                 |
| Route                           | `POST /api/businesses/army` avec `{"action":"cycle","limit":6}` |
| Réponse HTTP                    | `200`                                                           |
| Durée observée                  | environ 2 s                                                     |
| Unités sélectionnées            | 6                                                               |
| Erreurs retournées par le cycle | 0                                                               |
| Agent cycles avant / après      | collecte `19 → 25` · enrichissement `94 → 100`                  |

## Protocole

1. Les planificateurs de la plateforme et de l’armée ont été arrêtés pour éviter qu’un cycle automatique se superpose à la mesure.
2. L’état a été laissé se stabiliser : collecte et enrichissement n’étaient plus occupés.
3. Un snapshot avant a été pris à `15:27:29Z`.
4. Le cycle manuel borné à six pays a été lancé, puis sa réponse et un snapshot après ont été enregistrés à `15:27:31Z`.
5. Les agents ont été relancés après la mesure.

Les compteurs ci-dessous sont ceux des deux snapshots horodatés. Ils ne décrivent pas l’état courant du serveur après la reprise.

## Compteurs de l’armée

| Compteur                          |           Avant |           Après |  Delta |
| --------------------------------- | --------------: | --------------: | -----: |
| Unités pays                       |             218 |             218 |      0 |
| Unités visitées                   |             218 |             218 |      0 |
| Unités à échéance                 |               0 |               0 |      0 |
| Unités avec livre                 |              70 |              70 |      0 |
| Unités avec données quantitatives |               4 |               4 |      0 |
| Unités avec données qualitatives  |              70 |              70 |      0 |
| Unités avec rôle de recensement   |             211 |             211 |      0 |
| Unités avec rôle de sources       |              67 |              67 |      0 |
| Cycles effectués (`runs`)         |             243 |             244 | **+1** |
| Erreurs historiques conservées    |               8 |               8 |      0 |
| Dernier passage                   | `15:27:19.090Z` | `15:27:29.450Z` |      — |

Les huit erreurs historiques sont d’anciens timeouts OSM déjà présents avant le cycle. La réponse du cycle ne contient aucune nouvelle erreur.

## Compteurs des deux agents

| Compteur                     |        Avant |  Après |  Delta |
| ---------------------------- | -----------: | -----: | -----: |
| Cycles de collecte           |           19 |     25 | **+6** |
| Entreprises trouvées (cumul) |           51 |     51 |      0 |
| Dernière erreur de collecte  | timeouts OSM | aucune |      — |
| Cycles d’enrichissement      |           94 |    100 | **+6** |
| Fiches mises à jour (cumul)  |           15 |     15 |      0 |

Les six passes de collecte et les six passes d’enrichissement correspondent aux six pays sélectionnés : le cycle orchestre une passe de chaque type par unité.

## Livre et couverture

| Compteur                     | Avant | Après | Delta |
| ---------------------------- | ----: | ----: | ----: |
| Fiches totales               | 1 211 | 1 211 |     0 |
| Fiches de démonstration      |    22 |    22 |     0 |
| Fiches réelles               | 1 189 | 1 189 |     0 |
| En attente d’enrichissement  |     0 |     0 |     0 |
| Enrichies                    | 1 190 | 1 190 |     0 |
| Bloquées                     |    21 |    21 |     0 |
| Localisées                   |   172 |   172 |     0 |
| Couverture quantitative      |    99 |    99 |     0 |
| Couverture qualitative       | 1 175 | 1 175 |     0 |
| Études dédiées quantitatives |     0 |     0 |     0 |
| Études dédiées qualitatives  |     0 |     0 |     0 |

La file de tâches est restée stable : 4 tâches désactivées et 1 894 tâches en attente, sans nouvelle fiche dans le livre.

## Unités sélectionnées

| Pays                   | Secteur      | Fiches avant → après | Quantitatif | Qualitatif | En attente | Enrichies | Tâches seedées |
| ---------------------- | ------------ | -------------------: | ----------: | ---------: | ---------: | --------: | -------------: |
| ML — Mali              | construction |                1 → 1 |           0 |          1 |          0 |         1 |              0 |
| MM — Myanmar           | logistics    |                0 → 0 |           0 |          0 |          0 |         0 |              0 |
| MN — Mongolie          | finance      |                0 → 0 |           0 |          0 |          0 |         0 |              0 |
| MO — Macao             | education    |                0 → 0 |           0 |          0 |          0 |         0 |              0 |
| MP — Mariannes du Nord | culture      |                0 → 0 |           0 |          0 |          0 |         0 |              0 |
| MR — Mauritanie        | agriculture  |                3 → 3 |           0 |          3 |          0 |         3 |              0 |

Les six unités terminent avec `lastHarvest: ran` et `lastEnrich: ran`. Aucune nouvelle tâche n’a été insérée (`tasksSeeded: 0`) et aucune fiche n’a été ajoutée au livre.

## Lecture

- Le cycle a réellement exécuté son orchestration : le compteur de cycles de l’armée a augmenté de 1, et les deux agents ont chacun effectué six passes.
- Aucun compteur de données n’a augmenté : ni fiches, ni couverture quantitative ou qualitative, ni fiches enrichies.
- Les six pays sélectionnés n’avaient aucune fiche en attente d’enrichissement et n’ont pas produit de nouvelle entreprise exploitable.
- Le résultat ne permet pas de conclure que la collecte est cassée : le cycle n’a simplement produit aucune donnée nouvelle dans cette fenêtre. Les anciens timeouts OSM et les 1 894 tâches en attente restent visibles séparément.

## Limite de mesure

L’armée s’est déclarée `running:false` avant et après la fenêtre, mais son compteur `runs` a continué d’avancer après le snapshot. Le mécanisme d’arrêt n’a donc pas gelé tous les cycles déjà engagés ou déjà planifiés. Les deltas de ce rapport restent ceux de la fenêtre `15:27:29Z → 15:27:31Z` ; l’état courant du serveur peut être plus avancé.

Les agents ont été relancés après la mesure (`platform.running` et `army.running` à `true`).
