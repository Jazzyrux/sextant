# Intelligences verticales

Dix détecteurs de métier sont entraînés sur le registre norvégien. Ils répondent
à une question plus étroite que le modèle sectoriel général : _ce nom appartient-il
à l'immobilier, au BTP, à la santé… ?_ Chaque détecteur a ses propres métriques.
Un détecteur qui ne passe pas le seuil de qualité reste au laboratoire : il est
visible dans le catalogue technique, mais il n'a pas de prix.

## Ce qui est vendable aujourd'hui

Seuil de production : **F1 ≥ 0,35**. Cinq détecteurs passent :

| Intelligence             | F1    | Précision | Rappel | Prix seul |
| ------------------------ | ----- | --------- | ------ | --------- |
| Immobilier               | 0,563 | 0,543     | 0,584  | 79 €/mois |
| Construction & BTP       | 0,492 | 0,440     | 0,557  | 79 €/mois |
| Santé                    | 0,465 | 0,412     | 0,535  | 79 €/mois |
| Transport & logistique   | 0,421 | 0,546     | 0,342  | 79 €/mois |
| Services aux entreprises | 0,604 | 0,568     | 0,644  | 79 €/mois |

Le **modèle sectoriel général** (50,5 % d'exactitude, macro-F1 41,7 %) est vendu
à 39 €/mois comme socle ; il ne remplace pas les détecteurs verticaux.

Les cinq autres détecteurs — Alimentation, Tech, Commerce de détail, Finance,
Industrie — ont un F1 inférieur au seuil. Ils restent au laboratoire, sans prix.
Les afficher comme des produits serait une vente mensongère.

## Lots

| Lot                                 | Contenu                                         | Prix       |
| ----------------------------------- | ----------------------------------------------- | ---------- |
| Pack Commercial                     | Immobilier, BTP, Services                       | 149 €/mois |
| Pack Terrain                        | Santé, Logistique, Immobilier                   | 149 €/mois |
| Toutes les intelligences production | Les cinq détecteurs + secteur général + exports | 349 €/mois |
| API Intelligence                    | Classification + base norvégienne + agrégats    | Sur devis  |

Les prix sont **HT/mois, indicatifs**, et le catalogue le dit explicitement :
`billingConfigured: false` tant que Stripe n'est pas configuré. Les boutons du
site ouvrent une demande d'accès, pas un paiement automatique.

## Modèle

- Artefact : `services/starnet/agents/models/specialists.json` (~1 Mo).
- Entraînement : `npm run train:specialists`.
- Validation : 105 432 noms, split déterministe par numéro d'organisation.
- 932 163 documents d'entraînement, 10 verticals, vocabulaire 12 000 tokens.
- Chaque vertical est un Naive Bayes un-contre-tous sur les tokens du nom,
  comparé au vocabulaire du registre entier ; les tokens banals ne comptent pas.
- Licence source : NLOD 2.0, attribution Brønnøysundregistrene.

Le rapport détaillé est `.gev/training/specialists-report.json`. Le test
`services/starnet/agents/specialists.test.mjs` vérifie l'artefact, le catalogue et deux
noms réels.

## API

| Route                                       | Réponse                                         |
| ------------------------------------------- | ----------------------------------------------- |
| `GET /api/businesses/intelligences`         | catalogue, prix, lots, métriques, statut Stripe |
| `POST /api/businesses/classify-specialists` | `{name}` → probabilités par vertical            |
| `GET /api/businesses/model`                 | modèle sectoriel + résumé des spécialistes      |
| `GET /api/businesses/sources/discovery`     | état de la veille et candidats                  |
| `POST /api/businesses/sources/discovery`    | lance un passage de veille                      |

Exemple :

```bash
curl -s -X POST localhost:3001/api/businesses/classify-specialists \
  -H 'Content-Type: application/json' \
  -H 'Origin: http://localhost:3001' \
  -d '{"name":"NORDIC EIENDOM AS"}'
```

## Veille des sources

`services/starnet/agents/sourceScout.js` interroge les portails CKAN, déduplique les
candidats par rapport au passage précédent et écrit
`.gev/discovery/scout-state.json`. Il ne promeut rien automatiquement.

```bash
npm run scout:sources              # un passage, sonde incluse
npm run scout:watch                # boucle toutes les 6 h
```

Le dernier passage a trouvé 11 candidats, dont `ASIC - Company Dataset` et
`Money services business registry`. La licence et l'accès restent à vérifier
avant toute promotion dans `bulkDirectories.js`.

## Interface

Le panneau **Intelligence** de la barre BI a un onglet **Intelligences** :

- catalogue des détecteurs production et labo, avec F1/précision/rappel ;
- test d'un nom, probabilités et statut ;
- répartition macro du livre (secteurs, couverture, contacts) en barres ;
- lots et prix ;
- scénarios cartographiques : **Densité / heatmap** (`market-cells`),
  **Marché vs population** (`market-reference`), **Tournée de conquête**
  (`market-routes`), **Couverture des registres** (`register-coverage`) ;
- état de la veille et bouton de relance.

Les couches `market-cells`, `market-routes` et `market-reference` existaient
déjà : le panneau les active, il ne recompte pas les cellules côté client.

## Limites

- Le nom seul ne suffit pas pour la finance, la tech ou l'alimentation ; c'est
  mesuré, pas caché.
- Un détecteur est norvégien : ne pas l'appliquer à la France sans réentraînement.
- Le prix est un catalogue commercial, pas un droit acquis : l'encaissement
  n'existe pas tant que Stripe n'est pas configuré.
- Aucune donnée de chiffre d'affaires n'est inventée pour rendre les fiches
  plus « vendables ».
