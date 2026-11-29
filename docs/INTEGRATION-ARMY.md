# Armée d’intégration par pays

L’armée d’intégration est distincte de l’armée d’acquisition et de l’armée
macro. Elle ne recense ni entreprises ni indicateurs. Elle possède **une équipe
par pays** et son unique métier est l’**intégration des données**.

```
agents de découverte          armée d’intégration              équipe pays
─────────────────────  ──►  ─────────────────────────  ──►  ─────────────────────
MCP Registry                 affecte par pays                licence
inventaire des sources       déduplique                     endpoint
registres / candidats        persiste la file                mode de connexion
                                                             contrôle qualité
```

## Ce que fait une équipe

Chaque équipe porte le focus `data-integration` et quatre rôles :

- `veille-sources` ;
- `revue-licence` ;
- `constructeur-connecteur` ;
- `contrôle-qualité`.

Elle ne reçoit aucune mission de census, de macro ou de collecte d’entreprises.
Les candidats viennent des agents, jamais d’un ajout administrateur.

## Cycle d’un candidat

1. L’agent MCP ou l’inventaire des sources découvre un candidat.
2. L’armée d’intégration le range dans l’équipe de son pays (`FR`, `US`, …).
   Un candidat transfrontalier va dans l’équipe `GLOBAL`.
3. L’équipe le passe de `queued` à `reviewing` : licence, endpoint, sécurité et
   mode d’intégration.
4. Elle le passe à `needs-connector` : les métadonnées sont prêtes, mais un
   connecteur ou un client MCP doit être construit.
5. Aucun passage ne produit `integrated` ni `ready` automatiquement. Une
   intégration réelle reste une modification explicite du code, avec revue.

## État et persistance

Le fichier par défaut est `.gev/agents/integration-army.json` :

- une entrée par pays, plus `GLOBAL` ;
- les candidats dédupliqués par identifiant ;
- les compteurs `queued`, `reviewing`, `needs-connector`, `blocked`, `ready` ;
- le dernier passage, le prochain passage et les erreurs de chaque équipe.

Les identifiants, endpoints et métadonnées publiques sont conservés. Aucune
valeur de variable d’environnement, clé ou secret n’est copiée dans ce fichier.

## Démarrage

L’armée démarre avec les agents de plateforme et tourne toutes les dix minutes.
L’admin observe les équipes, peut lancer/arrêter l’écosystème, forcer un scan
MCP ou ajouter manuellement une API/source. Ces actions manuelles restent
explicites : elles ne sont jamais déclenchées seules par l’armée.

| Variable | Défaut | Effet |
| --- | --- | --- |
| `GEV_INTEGRATION_ARMY` | actif | `0` désactive l’armée |
| `GEV_INTEGRATION_STATE` | `.gev/agents/integration-army.json` | état persistant |
| `GEV_INTEGRATION_INTERVAL_MS` | `600000` (10 min) | intervalle |
| `GEV_INTEGRATION_DELAY_MS` | `30000` | premier passage |
| `GEV_INTEGRATION_COUNTRIES` | `6` | équipes traitées par cycle |

## API owner

| Route | Effet |
| --- | --- |
| `GET /api/businesses/integration` | résumé des équipes et file |
| `GET /api/businesses/integration/team?country=FR` | détail d’une équipe |
| `GET /api/businesses/platform` | inclut `integration` |

Ces routes sont en lecture seule : elles ne permettent pas d’ajouter un
candidat à la main.

## Vérifier

```bash
node --test services/starnet/agents/integrationArmy.test.mjs
```
