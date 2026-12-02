# Consolidation des entités

Un registre national par pays, empilé vingt-sept fois, n'est pas une base de
données : c'est une pile. Ce document décrit ce qui a été mesuré, ce qui a été
construit pour rapprocher les sources, et ce qui reste à faire.

## 1. Le constat de départ

Mesuré sur `D:\sextant-db\business.sqlite` avant tout rapprochement :

| Indicateur | Valeur |
|---|---|
| fiches | 31 170 557 |
| sources distinctes | 27 |
| lignes absorbées (`company_aliases`) | 12 (résidus de test) |
| fiches portant un `siren` | 2 |
| fiches portant un `vat` | 0 |
| fiches portant un `registration` | 10 551 |
| fiches avec site web | 148 918 |
| fiches avec téléphone | 246 967 |
| groupes `(name_key, country)` en collision | 612 038 |

Conclusion : aucun rapprochement inter-sources n'avait été exécuté. Le moteur
`merge.js` existait et était testé, mais aucun script ne l'appelait, et
`mergeBook()` chargeait tout le livre en mémoire — impossible sur 31 M lignes.

## 2. Ce qui empêchait le rapprochement

1. **Les identifiants nationaux n'étaient pas normalisés.** `identifiers()`
   ne lisait que `sourceId` : un SIREN devenait `reg:sirene:123456789`, une clé
   interne au registre, jamais comparable à une autre source. Un SIREN publié
   par un annuaire ne produisait pas la même clé.
2. **Aucune clé ne traversait la frontière d'un registre.** Sans LEI, sans
   numéro national partagé, sans domaine ni téléphone indexé, deux fiches
   décrivant la même société restaient invisibles l'une à l'autre.
3. **Le moteur ne passait pas à l'échelle.** Union-find sur 31 M lignes en RAM,
   puis un `dryRun` exposé par `GET /merge` qui tentait exactement cela : une
   requête qui ne pouvait pas répondre.

## 3. Ce qui a été construit

### `services/starnet/agents/identity.js`

Dérive les clés qui voyagent d'un registre à l'autre : LEI (depuis
l'identifiant, la preuve ou l'URL GLEIF), numéro national (SIREN 9, SIRET 14,
CNPJ 14, ABN 11, CVR, Y-tunnus, CRO, UEN…), TVA, domaine, téléphone.

Deux règles empêchent les faux liens :

- un numéro national n'est lu **que dans son pays** — neuf chiffres valent un
  SIREN en France, rien du tout en Australie ;
- le pays fait partie de la clé (`siren:FR:123456789`), donc Paris et São Paulo
  ne peuvent pas se rejoindre sur une coïncidence de chiffres.

`nameKeyOf()` ne produit une clé de nom que si un lieu peut la confirmer
(adresse, ou ville + code postal) : un nom seul n'est pas une identité.

### `merge.js`

`identifiers()` délègue désormais à `identity.js` : l'importeur qui remplit les
colonnes et le moteur qui joint dessus ne peuvent plus diverger. Les types
d'identifiants nationaux sont traités comme **forts** (ils identifient la
société elle-même, le nom peut différer) ; domaine et téléphone restent
**faibles** (ils identifient une marque ou un standard) et exigent un nom ou une
adresse compatible.

### `scripts/consolidate-business.mjs`

Deux passes, sans charger le livre en mémoire :

- **identité** : balayage en streaming des seules colonnes d'identité, en ne
  gardant que les clés qui apparaissent plus d'une fois. Une clé interne à un
  registre est écartée par construction : elle ne peut pas collisionner.
- **nom** : groupes `(name_key, country)` via l'index `companies_name_key`,
  puis les garde-fous du moteur (jamais deux lignes de la même source, pas de
  fusion d'une chaîne sur son domaine partagé, un nom seul ne suffit pas).

Chaque fusion passe par `store.consolidate()` : la ligne absorbée est écrite
dans `company_aliases` **avant** sa suppression, dans la même transaction. Un
reçu JSON est écrit dans `.gev/merge/`.

### Surface applicative

- `GET /api/businesses/consolidation` — dernier passage, alias, pays traités.
- `GET /api/businesses/merge` — ne charge plus le livre : renvoie le même
  rapport.
- `POST /api/businesses/merge` — exige `limit` (≤ 50 000) et renvoie vers le
  script pour le livre entier.
- Panneau AgentOps : bloc « Consolidation des sources » avec le nombre d'alias
  et le détail par type de clé.

## 4. Mesures du premier passage (plan, aucune écriture)

Sur `D:\sextant-db\business.sqlite`, 31 172 770 lignes balayées :

| Indicateur | Valeur |
|---|---|
| clés d'identité calculées | 12 094 465 |
| clés en collision (> 1 fiche) | 26 257 |
| groupes fusionnables après garde-fous | 1 198 |
| lignes qui seraient absorbées | 1 425 |
| clés rejetées par les garde-fous | 25 066 |
| dont domaine | 691 |
| dont téléphone | 502 |
| dont SIREN | 4 |
| dont LEI | 1 |

Deux classes de faux positifs ont été trouvées **pendant l'audit de
l'échantillon**, avant toute écriture :

1. deux entités GLEIF différentes absorbées sur une clé `siren` issue de leur
   champ `registration` — corrigé par un garde-fou : un numéro national ne
   fusionne jamais deux lignes de la même source ;
2. un enregistrement GLEIF attribuant à « VD HOLDING » un SIREN que SIRENE
   donne à un syndicat des eaux — corrigé par une seconde règle : un numéro
   national ne fusionne que si les deux lignes s'accordent aussi sur un nom ou
   une adresse.

Ces deux règles font passer les fusions SIREN de 43 à 4 : la précision a primé
sur le volume.

## 5. Comment lancer un passage

```bash
# plan, aucune écriture
node scripts/consolidate-business.mjs --mode identity

# application, par type
node scripts/consolidate-business.mjs --apply --mode identity
node scripts/consolidate-business.mjs --apply --mode name --country FR
```

Le curseur de reprise vit dans `.gev/consolidation-state.json` ; un passage
interrompu reprend où il s'est arrêté. Un `--dry-run` ne déplace jamais le
curseur.

## 6. Limites assumées

- Un registre qui ne publie ni identifiant partagé, ni site, ni téléphone, ni
  adresse ne peut être rapproché que par son nom : ces lignes restent des
  candidates, pas des fusions.
- La fusion est **réversible** (alias), mais pas automatiquement réversible :
  `unmerge` reste à écrire (les alias contiennent tout ce qu'il faut).
- Les passes de nom sont coûteuses sur les pays de 10 M de lignes ; elles se
  lancent pays par pays.
