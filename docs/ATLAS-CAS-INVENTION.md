# ATLAS — invention continue de nouveaux cas d'usage B2B

Les 10 000 cas `ATL-*` du catalogue sont des **exemples** pour l'outil de simulation et le modèle personnel d'ATLAS. Ce mécanisme produit en plus des milliers de nouveaux cas réalistes, à chaque passe, sans jamais écrire de réponse.

## Chiffres actuels

- **25 000 nouveaux cas** `ATLX-000001` à `ATLX-025000`, sur **5 passes** de 5 000 cas (`cases-pass-01.jsonl` à `cases-pass-05.jsonl`).
- **0 doublon** entre les nouveaux cas, **0 doublon** avec les 10 000 cas `ATL-*` ; 571 candidats refusés à la passe 05 parce que leur clé existait déjà.
- 11 langues (dont 18 302 cas en français), 80 secteurs, 42 types de calcul, 21 pays, 205 zones, 7 rendus, 3 difficultés.
- Passe 05 : `ATLX-020001` à `ATLX-025000`, SHA-256 `99e353d33a1c0401c6ed464fafac34202f30aabfdfc36fd9af47b7386a555329`.

## Ce que contient un cas

Chaque cas est une **demande formulée comme un vrai utilisateur** (français d'abord, aussi anglais, italien, néerlandais, allemand, espagnol, portugais, norvégien, suédois, danois, polonais — les langues des 21 pays du catalogue), avec des attributs structurés génériques :

| Champ | Rôle |
|---|---|
| `id` | `ATLX-000001`… (préfixe distinct des `ATL-*`, aucun id existant modifié) |
| `passe` | numéro de passe de croissance |
| `langue` | code de langue (`fr`, `en`, `it`, `nl`, `de`, `es`, `pt`, `no`, `sv`, `da`, `pl`) |
| `style`, `fautes` | formulation (court, familier, détaillé, direct, opérationnel) et fautes légères éventuelles |
| `demande` | texte de la demande utilisateur |
| `famille`, `secteur` | repris des 20 familles / 80 secteurs existants |
| `pays`, `zone`, `zone_code`, `niveau`, `scope` | repris des 205 territoires / 21 pays existants |
| `type_demande` | un des 14 archétypes de décision |
| `type_calcul`, `sortie_attendue`, `rendu` | méthode parmi les 42 types de simulation, libellé de sortie et mode de rendu autorisé |
| `sources` | sources ATLAS présentes nécessaires (jamais de source non branchable) |
| `difficulte` | `facile`, `moyenne`, `exigeante` |
| `contraintes` | codes métier génériques (`delai_court`, `budget_serre`, `multi_sites`, etc.) |

Aucun champ de réponse n'existe : pas de résultat, de score, de seuil calculé, de prix ni de classement. Le cas est une question, pas une fiche de réponse.

## Stockage

- `data/atlas/invention/index.json` : version, graine, total, langues, empreinte SHA-256 et taille de chaque passe.
- `data/atlas/invention/cases-pass-01.jsonl` à `cases-pass-05.jsonl` : un fichier JSONL par passe (5 000 cas par passe par défaut).
- Les 10 000 cas existants dans `public/atlas/catalogue-cas/` ne sont ni modifiés ni utilisés comme base de réponse : ils servent seulement au contrôle de déduplication.

Déduplication stricte : clé `secteur + type de calcul + code zone`. Un nouveau cas ne peut pas réutiliser une clé des 10 000 `ATL-*` ni d'un lot précédent. Les identifiants et les demandes textuelles sont aussi uniques.

## Commandes

```bash
# Ajouter une passe de 5 000 cas (déterministe, graine explicite)
node scripts/atlas-cases-grow.mjs --count=5000
node scripts/atlas-cases-grow.mjs --pass=5 --count=5000 --seed=atlas-invention-v1

# Contrôler le stock (format, unicité, zéro doublon face aux 10 000)
node scripts/atlas-cases-grow.mjs --verify

# Tests ciblés
node --test tests/atlas-cases-invention.test.mjs
```

Chaque passe ajoute au maximum un lot de `--count` cas et refuse de réécrire une passe déjà présente. Le générateur (`scripts/atlas-cases-invention.mjs`) est déterministe : même graine, même passe et même état donnent exactement les mêmes cas. Toutes les dimensions (secteurs, archétypes, méthodes, territoires, sources) viennent des référentiels existants du dépôt.

## Consommation par le modèle personnel

Le corpus est prévu comme données d'entraînement silencieuses du modèle personnel greffé au MCP maison :

- entrée : `demande` + contexte structuré (`langue`, `zone`, `secteur`, `sources`, `contraintes`) ;
- cible d'apprentissage : le type de calcul et la sortie attendue, sans réponse pré-calculée à mémoriser ;
- l'outil de simulation exécute ensuite le vrai calcul sur les sources ATLAS, ce qui produit la réponse vérifiable.

Le format JSONL (une ligne = un cas) se lit directement par lots pour préparer un jeu d'entraînement. Aucun secret, aucune donnée personnelle et aucune réponse n'y figurent.
