# ATLAS — invention continue de nouveaux cas d'usage B2B

Les 10 000 cas `ATL-*` du catalogue sont des **exemples** pour l'outil de simulation et le modèle personnel d'ATLAS. Ce mécanisme produit en plus des situations métier réalistes, à chaque passe, sans jamais écrire de réponse.

## Modèle de cas (version 2)

Chaque cas est une **situation d'exploitation réelle**, formulée une seule fois, en français :

- un acteur précis, issu du secteur (gérant-fondateur d'une chaîne de 6 boulangeries, directrice d'un EHPAD, responsable foncier d'un établissement spatial…) ;
- les **contraintes propres à son métier**, avec une valeur concrète et leur effet sur le calcul ou l'arbitrage (capacité de production, DLC, agrément, ICPE, chaîne du froid, flotte, loyer plafonné, saisonnalité, seuil de rentabilité, etc.) ;
- une zone réelle du référentiel des 205 territoires ;
- une décision précise à prendre (implantation, ciblage, accès, risque, réseau, prix foncier, rénovation, conformité, tournée, ressource, concurrence, allocation, veille, partenaires), rattachée à une méthode de simulation et à un rendu autorisé.

Il n'existe **aucune dimension de langue, de style ou de faute de frappe**. Tous les cas sont en français (`langue: "fr"`). Un cas n'est jamais la traduction ou la reformulation d'un autre. Pour un même métier, les cas diffèrent par l'acteur, la contrainte déterminante et la décision ; la zone ne suffit jamais à créer un nouveau problème.

Le référentiel métier `scripts/atlas-cases-metiers.mjs` donne à chacun des **80 secteurs** du catalogue **cinq contraintes réelles** (400 contraintes au total), chacune avec son libellé chiffré ou qualifié et son effet explicite sur l'arbitrage. Ces contraintes viennent du fonctionnement du métier et complètent les référentiels existants (familles, archétypes, méthodes, territoires, sources).

## Chiffres actuels

- **3 200 cas propres** `ATLX-000001` à `ATLX-003200`, en une passe (`cases-pass-01.jsonl`).
- Construction : 80 secteurs × 5 contraintes × 4 acteurs × 2 décisions = 3 200 situations uniques.
- **0 doublon** entre les nouveaux cas (identifiants, clés, problèmes logiques et demandes), **0 doublon** avec les 10 000 cas `ATL-*`.
- 80 secteurs, 42 types de calcul, 21 pays, 205 zones, 7 rendus, 3 difficultés.
- Passe 01 : `ATLX-000001` à `ATLX-003200`, SHA-256 `4ca99d34c279affaeeeb655b9609492c79401f0f0fd43e08d84d0c7f1ec99e6a`, 4 717 645 octets.
- Le corpus précédent de 25 000 cas multilingues à gabarits (passes 01 à 05) est retiré. Le volume est plus petit mais chaque cas est une situation métier distincte.

## Ce que contient un cas

| Champ | Rôle |
|---|---|
| `id` | `ATLX-000001`… (préfixe distinct des `ATL-*`, aucun id existant modifié) |
| `passe` | numéro de passe de croissance |
| `langue` | toujours `fr` |
| `demande` | texte de la situation et de la décision à prendre |
| `acteur` | rôle précis issu du secteur |
| `famille`, `secteur`, `activite` | repris des 20 familles / 80 secteurs existants |
| `pays`, `zone`, `zone_code`, `niveau`, `scope` | repris des 205 territoires / 21 pays existants |
| `type_demande` | un des 14 archétypes de décision |
| `contrainte_determinante` | code de la contrainte qui décide de l'arbitrage |
| `contraintes_metier` | contraintes appliquées : `{ code, libelle, effet }` |
| `contraintes` | codes des contraintes appliquées |
| `type_calcul`, `sortie_attendue`, `rendu` | méthode parmi les 42 types de simulation, libellé de sortie et mode de rendu autorisé |
| `sources` | sources ATLAS présentes nécessaires (jamais de source non branchable) |
| `difficulte` | `facile`, `moyenne`, `exigeante` |

Aucun champ de réponse n'existe : pas de résultat, de score, de seuil calculé, de prix ni de classement. Le cas est une question, pas une fiche de réponse.

## Stockage

- `data/atlas/invention/index.json` : version 2, graine, total, langue, empreinte SHA-256 et taille de chaque passe.
- `data/atlas/invention/cases-pass-01.jsonl` : un fichier JSONL par passe (3 200 cas pour une passe complète).
- Les 10 000 cas existants dans `public/atlas/catalogue-cas/` ne sont ni modifiés ni utilisés comme base de réponse : ils servent seulement au contrôle de déduplication.

Déduplication sur le fond :

- **problème logique** : `secteur + acteur + contrainte déterminante + décision`, sans la zone. Deux cas qui ne diffèrent que par la zone, la langue ou la formulation sont refusés.
- **situation complète** : problème logique + `zone_code`.
- **face aux 10 000 `ATL-*`** : clé `secteur + type de calcul + zone`, sans collision.
- **demande textuelle** : unicité stricte.

## Commandes

```bash
# Ajouter une passe complète (3 200 situations ; 3 passes paires d'archétypes au total)
node scripts/atlas-cases-grow.mjs
node scripts/atlas-cases-grow.mjs --count=1000
node scripts/atlas-cases-grow.mjs --pass=2 --seed=atlas-invention-v2

# Contrôler le stock (format, unicité, SHA-256, zéro doublon face aux 10 000)
node scripts/atlas-cases-grow.mjs --verify

# Tests ciblés
node --test tests/atlas-cases-invention.test.mjs
```

Chaque passe ajoute au maximum un lot de `--count` cas et refuse de réécrire une passe déjà présente. Le générateur (`scripts/atlas-cases-invention.mjs`) est déterministe : même graine, même passe et même état donnent exactement les mêmes cas. La capacité totale est de 9 600 problèmes logiques (3 passes de 3 200 si l'on parcourt les six archétypes de chaque famille).

## Consommation par le modèle personnel

Le corpus est prévu comme données d'entraînement silencieuses du modèle personnel greffé au MCP maison :

- entrée : `demande` + contexte structuré (`acteur`, `secteur`, `zone`, `contraintes_metier`, `sources`) ;
- cible d'apprentissage : la contrainte déterminante, le type de calcul et la sortie attendue, sans réponse pré-calculée à mémoriser ;
- l'outil de simulation exécute ensuite le vrai calcul sur les sources ATLAS, ce qui produit la réponse vérifiable.

**Le modèle personnel doit être réentraîné sur ce nouveau corpus** : les cas multilingues à gabarits de l'ancien corpus sont retirés et le format des contraintes change. Le format JSONL (une ligne = un cas) se lit directement par lots. Aucun secret, aucune donnée personnelle et aucune réponse n'y figurent.
