# God’s Eye View × StarNet × La Source

Le projet n’est plus trois silos qui se regardent. C’est un seul organisme :

| Pièce              | Port | Docker | Rôle                                                                                                                                                                                         |
| ------------------ | ---: | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **God’s Eye View** | 4173 | 1      | Le globe, les couches live, les providers de carte, la voix. Il _montre_ le monde.                                                                                                           |
| **StarNet**        | 4180 | 2      | Le cerveau : armées, source, quart de nuit, bureaux marketing/analyses/commerce. API seule ; l’unique interface est le harness 8787. Il _fait grandir_ le globe et rend le revenu mesurable. |
| **La Source**      | 4190 | 3      | Le flux de données publiques : catalogue, lecture, qualification, journal. Elle _nourrit_ le globe et StarNet.                                                                               |

## L’idéologie

1. **God’s Eye View est la surface.** Il ne contient aucun agent. Il lit les
   résultats par des routes proxy explicites.
2. **StarNet est le moteur.** Il ne remplace pas le globe : il l’améliore, il
   étend sa couverture et il prépare les offres qui doivent le financer.
3. **La source est la matière première.** Un jeu de données n’entre pas parce
   qu’il existe : il entre parce qu’il a été lu, qualifié et daté.
4. **Une cible n’est pas un résultat.** L’objectif est **10 000 000 USD
   observés**. Sans clé Stripe, le revenu affiché est `non mesuré`, jamais `0`.
5. **Un bureau vide est une information.** Marketing, analyses et commerce sont
   déclarés avant d’être staffés : la fonction est nommée, la place est visible.

## Les six bureaux

| Bureau            | État                | Ce qu’il fait                                                                                  |
| ----------------- | ------------------- | ---------------------------------------------------------------------------------------------- |
| **Armées**        | mesuré              | Une unité par pays, les factions, les registres, les connecteurs.                              |
| **Source**        | mesuré              | Le catalogue, la lecture, le curseur et le journal.                                            |
| **Quart de nuit** | mesuré              | Il lit l’état, forge la compétence manquante, écrit et charge le module, recoupe les recettes. |
| **Marketing**     | déclaré, non staffé | Faire connaître ce que le monde montre déjà, sans promettre une donnée absente.                |
| **Analyses**      | déclaré, non staffé | Mesurer l’usage, la couverture et le revenu ; nommer les questions sans réponse.               |
| **Commerce**      | déclaré, non staffé | Transformer une capacité prouvée en offre vendable, avec prix, preuve et acheteur.             |

Tous les agents, armées, factions, providers, systèmes d’intel et le quart de
nuit vivent physiquement dans **`services/starnet/`**. Un bureau reste une
fonction, pas un sous-dossier : le registre `services/starnet/core/offices.js`
relie chaque bureau aux modules qui la réalisent déjà. Le registre complet est
visible dans l’écran StarNet et dans ces routes :

```text
GET /api/starnet/factions   les 220 factions, rôle par rôle
GET /api/starnet/armies     les unités pays et les équipes d’intégration
GET /api/starnet/systems    les modules réellement présents dans StarNet
```

## Lire StarNet

```text
GET /api/starnet/status     tous les bureaux, la source, le revenu, l’objectif
GET /api/starnet/world      le read model du monde, avec ses sources
GET /api/starnet/offices    l’état des six bureaux
GET /api/starnet/goal       la cible et la progression mesurée
GET /api/starnet/ask?q=…    le Jarvis du monde, à partir des faits ci-dessus
```

Ces routes sont **GET uniquement** : StarNet observe et répond. Les commandes
qui démarrent une armée ou lisent un jeu restent sur les routes agents, avec
leurs gardes same-site et propriétaire.

## Le Jarvis du monde

`GET /api/starnet/ask` n’est pas un LLM qui improvise. Il assemble :

- le snapshot mondial (Banque mondiale) ;
- le journal de la source (`.gev/pipeline/state.json`) ;
- l’état des bureaux (`.gev/agents`, `.gev/steward`, `.gev/smith`) ;
- le revenu Stripe (charges réussies, non remboursées, en USD) ;
- le modèle local entraîné sur nos traces (`.gev/training/model.json`).

Il répond avec la source de chaque fait, et refuse explicitement ce qu’il ne
mesure pas. C’est la base d’un Jarvis produit-agnostique : le même read model
peut servir un autre produit sans réécrire les bureaux.

## Démarrage

```bash
npm run serve       # les trois processus, supervisés
npm run starnet     # StarNet seul, port 4180
npm run source      # la source seule, port 4190
npm run socle       # God’s Eye View seul, port 4173
```

En Docker : `docker compose up --build`.

## Variables utiles

| Variable              | Défaut                   | Effet                                                 |
| --------------------- | ------------------------ | ----------------------------------------------------- |
| `GEV_STARNET_URL`     | `http://127.0.0.1:4180`  | Cible du proxy du globe et du worker.                 |
| `GEV_PIPELINE_URL`    | `http://127.0.0.1:4190`  | Cible du proxy `/api/pipeline`.                       |
| `GEV_SEXTANT_URL`     | `http://127.0.0.1:4173`  | Origine Sextant que le gateway du pipeline interroge. |
| `GEV_STARNET_GOAL`    | `.gev/starnet/goal.json` | Fichier de la cible persistante.                      |
| `STRIPE_SECRET_KEY`   | absent                   | Sans lui, le revenu est `non mesuré`.                 |
| `GEV_PIPELINE_WORKER` | actif                    | `0` arrête le worker de crawl.                        |

Une route agent indisponible répond `503` avec `code: STARNET_UNAVAILABLE` : une
panne de StarNet ne doit jamais ressembler à une absence de données dans le
monde.
