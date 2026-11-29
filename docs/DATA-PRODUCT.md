# Le produit données

Le produit données est distinct de l'abonnement : l'abonnement donne accès à
Sextant, la licence donne le droit de réutiliser un export. Les deux sont
commercialisés depuis le même site, mais l'export n'est pas un plan Stripe : il
se traite sur devis, parce que le périmètre et l'usage changent le prix et les
obligations.

## Ce qui est réellement dans la base

Mesuré le 29 novembre 2026, par requête sur `.gev/business.sqlite` (la base que
sert l’application) et `.gev/census.sqlite` (le recensement qui l’alimente) :

| Élément                    | Valeur mesurée                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Fiches dans la base servie | **31 167 912**                                                                                                           |
| Sources distinctes         | 27                                                                                                                       |
| Lignes du recensement      | 30 795 029                                                                                                               |
| France (SIRENE)            | **2 007 030** (7 105 avant l’import)                                                                                     |
| Registres recensés = promus | 15 sources, à l’unité près                                                                                              |
| Source plafonnée           | SIRENE : fichier complet de 984 970 049 octets téléchargé, import borné à 2 000 000 de lignes, 1 999 925 écrites          |
| Licence des sources        | par source, dans `docs/DATASET-COVERAGE.md` (NLOD, OGL, Licence Ouverte, CC BY…)                                          |
| Champs renseignés          | par source, mesurés : nom, pays, identifiant, ville, adresse, coordonnées, effectifs, NACE, site, téléphone, e-mail       |
| Champs jamais inventés     | latitude/longitude, chiffre d’affaires, e-mail déduit, dirigeant                                                         |
| Détail source par source   | `docs/DATASET-COVERAGE.md` + `docs/dataset-coverage.json`, générés par `node scripts/business-coverage-report.mjs`       |

La base n’est plus un échantillon norvégien : Australie (9 425 723), Japon
(5 850 621), Royaume-Uni (5 711 779), Singapour (2 133 906), Colombie
(1 329 387), Norvège (1 296 236) et quatorze autres sources sont promues en
entier depuis le recensement. Une source n’est dite complète que si le compte
du recensement et celui de la base servie coïncident ; le rapport le vérifie à
chaque génération.

Le manifeste `manifest.json` accompagne chaque export avec les comptages, la
répartition par secteur et par pays, la licence, l'attribution, la règle de score
et la version du modèle. Un acheteur peut donc auditer ce qu'il reçoit sans faire
confiance à une plaquette.

## Ce que veut dire « vendable »

`sellable_tier` est un **score de complétude**, pas une autorisation juridique :

- **A (≥ 80)** : nom, identifiant, pays, adresse, au moins un contact, effectif,
  secteur et date de création ;
- **B (55–79)** : la plupart des champs, souvent sans coordonnées ;
- **C (< 55)** : identité seule.

`exportable` est vrai seulement si la licence de la source permet la
réutilisation commerciale et si la ligne a un nom, un pays et un identifiant
source. Une ligne exportable n'est pas automatiquement libre de droits : NLOD
impose l'attribution, et le client doit vérifier les obligations liées aux
données personnelles qu'il choisit de traiter.

## Ce que l'acheteur reçoit

1. `companies.csv` — une ligne par établissement, colonnes stables, UTF-8.
2. `companies.jsonl.gz` — le record complet, evidence et provenance inclus.
3. `manifest.json` — comptages, licences, attributions, version du modèle,
   règle de score, date de génération.

L'export ne contient pas les clés, les journaux, les cookies, les données de
facturation ni les fiches de démonstration. Il ne contient pas non plus de
coordonnées inventées : seules les coordonnées publiées par la source sont
présentes.

## Interroger la base

L'application lit le livre de démonstration par défaut. Pour interroger la base
norvégienne sans la copier dans le livre de démo :

```bash
GEV_BUSINESS_DB=.gev/business-norway.sqlite npm run dev
```

Les lignes importées n'ont pas de coordonnées ; la carte ne les affiche donc pas.
L'API les expose avec `GET /api/businesses/companies?mapped=0&limit=50`, et le
chat les compte dans ses réponses. C'est volontaire : une adresse publiée ne
devient pas un point sur la carte sans géocodage vérifié.

## Commandes

```bash
# Importer le registre préparé (1,18 M de lignes, ~90 s)
npm run ingest:register

# Exporter tout avec manifeste
npm run export:dataset

# Échantillon pour une démo commerciale
node scripts/export-business-dataset.mjs --limit 50000 --out .gev/exports-demo
```

La base par défaut est `.gev/business-norway.sqlite`, séparée du livre de démo.
L'export par défaut est `.gev/exports-norway`.

## Modèle économique

- **Abonnement** : accès au produit, quotas et sièges (voir `COMMERCIAL.md`).
- **Licence de données** : sur devis, par périmètre (pays, secteurs, champs),
  durée et usage (analyse interne, CRM, produit dérivé, redistribution).
- **Enrichissement sur mesure** : branchement d'un registre client ou d'une base
  interne, avec normalisation et rapport de qualité.
- **Mise à jour** : le dump norvégien est daté ; une licence annuelle inclut une
  révision à chaque nouveau dump, pas un flux temps réel inventé.

Aucun prix de licence n'est publié dans l'application tant qu'il n'est pas
enforceable par Stripe. Le bouton du site ouvre un devis ; il ne prétend pas
vendre en un clic.

## Checklist avant de signer une licence

- [ ] Vérifier la licence de chaque source présente dans l'export (NLOD 2.0 pour
      Brreg) et conserver l'attribution dans le produit du client.
- [ ] Définir si l'export contient des données personnelles (nom de personne
      physique, e-mail, téléphone) et qui est responsable du traitement.
- [ ] Écrire la base légale, la durée, la finalité et les sous-traitants dans le
      contrat.
- [ ] Interdire la ré-identification et la revente non autorisée.
- [ ] Livrer le manifeste et la version du modèle avec les fichiers.
- [ ] Prévoir une procédure de correction/suppression si une source publie un
      erratum.
- [ ] Ne pas promettre une exactitude supérieure à celle mesurée : le modèle de
      secteur est à 50,5 % d'exactitude, pas à 95 %.

## Limites assumées

- Un seul pays en volume : la Norvège. Les autres registres sont catalogués,
  testés quand ils sont ouverts, mais pas encore importés en masse.
- Les coordonnées ne sont présentes que si la source les publie ; la carte ne
  complète pas au hasard.
- Le chiffre d'affaires n'est pas dans l'export norvégien : il n'est pas publié
  par Brreg pour toutes les sociétés, et l'estimer sans le marquer serait une
  donnée inventée.
- Le modèle de secteur est un fallback norvégien, pas un classifieur
  international.
