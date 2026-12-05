# Sortir de Sextant ce qui n’est pas de la lecture (S5)

Sextant lit. Tout ce qui **écrit**, **sonde**, **chiffre** ou **facture** doit
vivre ailleurs ; le lecteur ne garde qu’un port et des *claims*.

Ce document remplace l’étape S5 du plan de séparation. L’ancienne version
sortait « agents + connecteurs entreprise + facturation » en bloc : c’était une
sortie unique pour trois rôles différents, et elle cassait ce que le lecteur
est le seul à pouvoir mesurer. Ce qui suit décrit l’état réel du code, puis la
sortie corrigée.

## Ce que le code montre aujourd’hui

| Fichier | Contenu | Effet sur le lecteur |
| --- | --- | --- |
| `server/billing/plans.js` | six plans (`demo`, `solo`, `business`, `scale`, `enterprise`, `owner`), prix en centimes, `stripePriceEnv`, listes de modèles IA, copie marketing | du contenu commercial compilé dans le processus qui sert les données |
| `server/billing/entitlements.js` | arithmétique pure : consommation (`queries`, `studies`, `aiCalls`) contre **stock** (`companies`, `sources`, `seats`) mesuré par `getStorage()` | le stock ne peut être mesuré que par qui possède le livre |
| `server/billing/index.js` | `createBilling` ouvre `GEV_BILLING_DB`, résout **un seul** compte (`GEV_ACCOUNT_ID`, défaut `default`), `GEV_OWNER_ACCESS`, `GEV_BILLING_ENFORCE`, `meter()` qui lève 402 | plusieurs variables d’environnement changent le comportement de lecture |
| `server/billing/instance.js` | singleton du socle, commentaire : le store métier a déjà migré dans `services/starnet` | la séparation a commencé, mais le catalogue et les charges sont restés |
| `server/billing/stripe.js` | client Stripe, clé `STRIPE_SECRET_KEY` | un secret de facturation dans le processus de lecture |

## Pourquoi l’ancien S5 était faux

1. **« Facturation dehors » cassait les jauges.** `companies`, `sources` et
   `seats` sont des métriques de stock : `usageOf()` les lit dans `storage`, pas
   dans un journal d’événements. Les évacuer en bloc, c’est perdre la seule
   source de la jauge `companies`, que le lecteur possède déjà.
2. **Le hardcode n’est pas « billing », c’est `plans.js`.** Prix, quotas,
   modèles, textes de vente et noms de variables Stripe vivent dans un module
   de code du processus de lecture. Et `GEV_OWNER_ACCESS` / `GEV_BILLING_ENFORCE`
   font dépendre le comportement d’une variable d’environnement, pas d’un droit.
3. **Il n’y a pas de principal à autoriser.** `createBilling` suppose un compte
   unique choisi par l’environnement. « Mettre l’autorisation au bord du
   lecteur » ne veut donc rien dire tant que le connecteur n’a personne à
   autoriser : il reçoit des *claims*, il ne résout pas un compte.

## La sortie corrigée

### S5.1 — L’écriture sort

Harvester, enricher, `services/starnet/agents/identity.js` et `merge.js`,
`scripts/consolidate-business.mjs`, le pipeline, le recensement et les
connecteurs qui synchronisent → `services/ingestion`.

Le lecteur ouvre `.gev/business.sqlite` en lecture seule (`mode=ro`,
`PRAGMA query_only=1`, WAL, `busy_timeout`). Le schéma devient un contrat
versionné accompagné d’un journal de synchronisation : sans cela, on déplace le
problème, le lecteur continuant de lire un fichier que d’autres services mutent
sans contrainte.

### S5.2 — La surface d’écriture sort

`POST /api/businesses/classify`, `POST /api/businesses/chat`,
`POST /api/businesses/agents`, `POST /api/businesses/merge`,
`POST /api/platform/*` et `GET /businesses/merge` quittent le lecteur. L’app les
appelle par des proxys déclarés, comme `/api/pipeline` aujourd’hui.

La surface de lecture devient strictement **GET** : un test énumère les routes
montées, exige une entrée de registre pour chacune, et échoue sur toute méthode
d’écriture.

### S5.3 — Les sondes et le coffre sortent

`/api/businesses/sources/inventory?family=enterprise`,
`/api/platform/connectors`, `/api/platform/catalog?kind=connector` → ingestion.
Le processus de lecture ne charge plus la clé AES du coffre, ni aucun jeton de
vendeur : un lecteur n’a aucune raison de pouvoir déchiffrer des identifiants
tiers.

### S5.4 — La facturation se scinde, elle ne déménage pas

| Élément | Destination |
| --- | --- |
| prix, quotas, modèles, copy, `stripePriceEnv` | `catalog/plans.json` — données pures, plus un `plans.js` réduit à lire et valider |
| `stripe.js`, `store.js`, `instance.js`, `.gev/billing.sqlite` | service produit / facturation |
| `GEV_BILLING_DB`, `GEV_ACCOUNT_*`, `GEV_OWNER_ACCESS`, `GEV_BILLING_ENFORCE` | service facturation ; plus aucune dans le lecteur |
| plan `owner` | service facturation ; le lecteur ne connaît pas de plan privilégié |
| `checkQuota` / `snapshot` (partie pure de `entitlements.js`) | port `checkLimits(claims, { metric, quantity, stock })` dans le lecteur |

Le lecteur reçoit des *claims* d’entitlement résolus à l’entrée (en-tête signé
ou cache local), jamais un compte lu dans l’environnement :

```json
{
  "account": "org_42",
  "plan": "business",
  "limits": { "companies": 50000, "queries": 20000, "seats": 10 },
  "usage": { "queries": 1200 },
  "period": "2026-12",
  "exp": 1767225600
}
```

Il ne mesure lui-même que le stock qu’il possède (`companies`). `queries`,
`studies` et `aiCalls` partent avec les fonctionnalités qui les facturent : le
lecteur ne les voit jamais, et n’a donc aucune raison de compter un appel.

Conséquences : plus de 402 calculé depuis un fichier de prix, plus de texte
commercial dans `packages/*`, plus de branche d’environnement qui change le
comportement d’une lecture.

## Ordre et bascule

`S5.1 → S5.2 → S5.3 → S5.4`. La facturation passe en dernier : `checkLimits`
reste permissif (claims absents = accès autorisé, usage enregistré) pendant
toute la migration, puis bascule en refus une fois les claims distribués.
Chaque étape laisse l’application fonctionnelle ; aucune ne touche le domaine,
le registre de ressources ni le connecteur (S1 à S4).

## Critères d’acceptation

- aucune écriture possible depuis le paquet lecteur (test + `PRAGMA query_only`) ;
- toutes les routes montées par le lecteur sont `GET` et présentes au registre ;
- échec de build si `STRIPE_`, `GEV_BILLING`, `GEV_ACCOUNT` ou `GEV_OWNER`
  apparaissent dans `packages/*` ;
- le lecteur démarre sans coffre, sans clé Stripe et sans connecteur entreprise ;
- les écrans Agents, Chat, Admin et Connexions fonctionnent via les proxys déclarés ;
- une requête de lecture ne déclenche aucun appel réseau synchrone.

## Ce que cette étape rend obsolète dans les docs

- `docs/README.md`, règle 1 : « un plan et son quota viennent de
  `server/billing/plans.js` » devient « … viennent de `catalog/plans.json` »,
  `plans.js` n’en restant que le lecteur validant. La règle de source unique ne
  change pas.
- `docs/COMMERCIAL.md` cesse de décrire des quotas lus par le processus de
  lecture ; il décrit le catalogue et les claims.
- `docs/ADMIN-CONNECTIONS.md` cesse de documenter le coffre depuis Sextant :
  l’écran Admin appelle le service d’ingestion.

## Vérification

```bash
npm test
npm run check:boundaries
```

À ajouter avec S5.1 : `npm run check:read-api` (routes montées contre registre)
et `npm run check:no-vendor-in-reader` (identifiants de vendeur et variables de
facturation absents des paquets de lecture).
