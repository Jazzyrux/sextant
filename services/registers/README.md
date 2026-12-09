# API des registres d'entreprises

Service de lecture seule qui sert ce que les chaînes pays ont réellement produit :
l'identité d'un pays, son opérateur, l'état qu'il a atteint, son plafond, ses
sources, ses canaux d'accès et ses entités d'entreprise.

Zéro dépendance npm. Node 24 (même contrainte que le reste du dépôt).

## Lancer

```sh
node services/registers/server.mjs
# API sur http://localhost:4310
```

Options, par variables d'environnement :

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `4310` | Port d'écoute (`REGISTERS_PORT` accepté aussi) |
| `SEXTANT_ROOT` | racine du dépôt | Racine où lire `chain/` et `services/registers/data/` |

Exemple : `PORT=8081 SEXTANT_ROOT=/chemin/du/depot node services/registers/server.mjs`

## Tester

```sh
node --test services/registers/*.test.mjs
```

La suite démarre l'API sur un port libre et l'appelle en HTTP. Elle lit les vrais
fichiers de `chain/AO/` et `chain/AU/` : aucune donnée de test n'est inventée. Un
écart entre le dépôt et l'API fait échouer le test au lieu d'être masqué.

Le résultat n'est pas recopié dans ce fichier : il dépend du dépôt au moment où
la commande tourne. Lancez la commande pour l'obtenir.

## Endpoints

| Méthode | Chemin | Réponse |
| --- | --- | --- |
| GET | `/` | Index : version, modèle de données, liste des routes |
| GET | `/health` | `status: ok`, nombre de pays, d'entités, de fichiers de preuve |
| GET | `/v1/jurisdictions` | Liste des pays (`?stage=`, `?state=`) |
| GET | `/v1/jurisdictions/{iso2}` | Identité, opérateur, état atteint, plafond, compteurs, provenance |
| GET | `/v1/jurisdictions/{iso2}/sources` | Sources avec leur état (`?state=`, `?usable=`) |
| GET | `/v1/jurisdictions/{iso2}/sources/{id}` | Une source : URL, code HTTP, date de test, licence, ce qu'elle prouve |
| GET | `/v1/jurisdictions/{iso2}/channels` | Canaux dérivés des sources typées, comptés par état et par accès |
| GET | `/v1/jurisdictions/{iso2}/entities` | Entités prouvées du pays |
| GET | `/v1/entities` | Toutes les entités (`?jurisdiction=`) |
| GET | `/v1/entities/{id}` | Une entité avec sa provenance |
| GET | `/openapi.json` | Contrat OpenAPI 3.1 |

### Exemples d'appels

Ces commandes sont à lancer. Aucune réponse n'est recopiée ici comme si elle
avait été observée.

```sh
curl -s localhost:4310/v1/jurisdictions/AO | head -40
curl -s 'localhost:4310/v1/jurisdictions/AO/sources?state=proven' | head -40
curl -s localhost:4310/v1/entities/AO-ENT-01
```

## Le modèle d'état : trois valeurs, jamais un booléen

Chaque source porte un champ `state` :

| `state` | Sens | Champs qui l'accompagnent |
| --- | --- | --- |
| `proven` | Re-testée au maillon 2, verdict `confirme` ou `corrige`, `usable: true` | `retested_at`, `retest_http_code`, `verdict` |
| `partial` | Mesurée une seule fois (maillon 1) sans re-test contradictoire, **ou** re-testée puis écartée (`usable: false`) | `verdict`, `state_note` |
| `untested` | Aucune preuve exploitable : sonde non atteinte, ou verdict `unverifiable` | `verdict: "unverifiable"` |

`usable` vaut `true`, `false`, ou `null`. `null` veut dire « non tranché » : le
pays n'a pas de maillon 2. `null` n'est jamais converti en `true`.

Cas particulier : une source avec `http_code: 0` et `state: "proven"` est une
**preuve d'absence** (DNS inexistant, aucun TCP). `absence_proof: true` le dit.
Un code `0` n'est pas un code HTTP et ne prouve aucun contenu.

### État d'un pays

- `state.reached` vient du dossier pays (`chain/<ISO>/step3-dossier.json`).
- `state.ceiling` vient du même dossier, ou du maillon 2 si le dossier n'existe pas.
- Sans dossier, `state.reached` vaut `null` et `state.basis` dit pourquoi.
  L'API n'affiche jamais un état plus flatteur que le dossier.

## Ce qui nourrit l'API

Uniquement des fichiers versionnés :

| Chemin | Rôle |
| --- | --- |
| `chain/AO/step1-sources.json` | Maillon 1 — 27 sources (`counts.sources` = 27 dans le fichier) |
| `chain/AO/step2-sources-validees.json` | Maillon 2 — 27 verdicts, 19 `usable` (comptes lus dans `counts`) |
| `chain/AO/step3-dossier.json` | Maillon 3 — dossier, `state: catalogued`, plafond atteint |
| `chain/AU/step1-sources*.json` | Maillon 1 de l'Australie, annoncé en 4 parties (`parts_total: 4`) ; l'API fusionne les fichiers `step1-sources*.json` présents, par `id` |
| `services/registers/data/entities.json` | Entités réelles, une par ligne, avec source et affirmation du dossier |

Attention à un faux ami : `counts.channels` compte les sources qui portent un
`channel_type` (27 pour AO). Ce n'est pas `channels_tested` du dossier AO (14),
qui compte les canaux re-testés au maillon 2. Deux mesures différentes ; l'API
expose la première et la nomme par sa source.

Le service calcule et recopie ; il n'enrichit rien. `GET /health` et l'index
donnent `built_at` (heure de chargement) ; le champ `provenance.step1.parts` de
chaque pays liste les fichiers réellement lus.

Le contrat `openapi.json` est écrit sans indentation pour rester sous la limite
de poussée du projet (~10 Ko). Un schéma peut donc omettre un champ que la
réponse contient encore : `open_data_verdict`, `state_note` ou `corrections`
par exemple. La réponse réelle fait foi ; le contrat décrit les champs dont
l'état et les codes dépendent.

## Erreurs

Enveloppe unique :

```json
{ "error": { "code": "not_found", "message": "…", "details": null } }
```

| Code HTTP | `code` | Quand |
| --- | --- | --- |
| 404 | `jurisdiction_not_found` | Code pays valide mais absent de `chain/` |
| 404 | `source_not_found` | Id de source inconnu pour ce pays |
| 404 | `entity_not_found` | Id d'entité inconnu |
| 404 | `not_found` | Route inconnue |
| 422 | `invalid_iso2` | Code pays qui n'est pas deux lettres |
| 422 | `invalid_parameter` | `state`, `usable` ou `stage` hors des valeurs admises |
| 405 | `method_not_allowed` | Toute méthode autre que `GET`/`HEAD` ; en-tête `Allow` posé |
| 500 | `internal_error` | Erreur interne, avec le message |

Le contrat `openapi.json` ne liste pas la réponse 500 sur chaque route : la place
manquait pour rester sous la limite de poussée. Le serveur la renvoie quand
même (`internal_error`).

## Limites connues

- **Lecture seule.** Aucun `POST`, aucune écriture, aucun rechargement à chaud :
  un fichier de chaîne modifié demande un redémarrage.
- **Pas d'authentification.** Le service n'expose que des faits déjà publics dans
  le dépôt. À placer derrière un proxy si l'exposition change.
- **Pas de pagination.** Les volumes actuels (27 sources) ne la justifient pas.
- **Deux pays seulement.** `AO` (chaîne finie, `catalogued`) et `AU` (maillon 1).
  Ce n'est pas une couverture mondiale.
- **Une seule entité.** `AO-ENT-01` : c'est une fiche lue, pas un échantillon.
- **Aucune clé.** Le service ne lit ni n'écrit de secret. Aucune clé d'API n'est
  nécessaire pour le lancer, et aucune n'est stockée dans le dépôt.

## Intégration continue

Le fichier `.github/workflows/api-registers.yml` (workflow « API registres », job
« Tests de l'API des registres ») lance :

1. la présence des fichiers de chaîne attendus ;
2. la validation JSON de `openapi.json` et `data/entities.json` ;
3. `node --test services/registers/*.test.mjs`.

Déclencheurs : chaque poussée (`push`) et chaque pull request (`pull_request`).
Aucun `npm install` : le service et ses tests n'ont pas de dépendance. Aucun
secret n'est nécessaire ; `permissions: contents: read` suffit.

Le workflow existant `.github/workflows/starnet-runtime.yml` n'est pas modifié.
