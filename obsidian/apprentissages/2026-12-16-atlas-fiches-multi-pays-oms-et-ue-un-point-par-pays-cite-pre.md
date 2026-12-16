---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — fiches multi-pays OMS et UE : un point par pays cité, preuve complète, région seule bloquée"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/atlas-derive-points.mjs, tests/atlas-derive-points.test.mjs ; node scripts/atlas-derive-points.mjs ; node --test (74/74) ; lint:atlas, check:boundaries, build, apprentissages-index --check"
statut: apprentissage
---

# ATLAS — fiches multi-pays OMS et UE : un point par pays cité, preuve complète, région seule bloquée

Règle de Jules : aucune fiche n’est écartée faute de lieu unique. Quand la source cite plusieurs pays, on pose le point sur chacun des pays réellement cités, avec la preuve de la citation ; jamais de point inventé (maladie, météo, direction, région sans pays nommé). Zéro table de pays, villes, sièges ou alias en dur ; cache persistant `.gev/pipeline/atlas/place-research-cache.json`.

## OMS `disease-outbreaks` — 105 → 13 fiches bloquées

- 92 fiches débloquées : 3 199 avis posés sur 3 212, 196 points pays distincts (30 nouveaux points pays), 2 104 citations fiche × pays réparties sur 172 pays.
- Lecture de la page HTML officielle `who.int/emergencies/disease-outbreak-news/item/<UrlName>` : blocs `div.don-content`, `h1`, titres de section, titre de l’avis, résumé et `Overview` de l’API. Le champ `Overview` de l’API ne contient pas toujours tout le corps (mpox 2022-DON393, tables H1N1) ; ne pas se limiter à l’API.
- Chaque point porte dans `proof` (et dans `proofs[]` pour les pays agrégés) : `kind: web-search`, `title`, `url`, `source`, `excerpt` (extrait cité), `country` (pays retenu), `matched`, `precision`, `text`, `geocoder`.
- Extraction par variantes normalisées de Natural Earth avec positions dans le texte brut (ex. `Viêt Nam`/`Viet Nam`, `Democratic Republic of the Congo`/`Dem. Rep. Congo`) ; repli adjectival strict (`Ugandan` → Uganda, `Rwandan` → Rwanda) et repli du titre par géocodage de type pays (`UK` → Royaume-Uni, `Zaire` → RDC depuis le cache).
- 13 blocages restants nommés : 7 `région sans pays nommé (...)` (West Africa, Monkeypox - African Region (AFRO) ×2, SARS - Multi-country, global ×2, Asian countries) et 6 `aucun pays résolu dans la page OMS (...)` (TSEs, déclaration grippe porcine, BSE Genève, normes de surveillance, épidémiologie H5N1, « Côte d’Ivoir »). Aucun point inventé.

## UE `sanctions-eu` — 175 → 120 fiches bloquées

- 55 entités multi-lieux débloquées (47 plusieurs adresses, 8 plusieurs nationalités) : 6 323 fiches posées sur 6 443, 69 points pays (7 nouveaux : Niger, Émirats arabes unis, Inde, Ouzbékistan, Géorgie, Tadjikistan, Trinité-et-Tobago), 136 citations entité × pays sur 35 pays.
- Un point par pays réellement publié dans le XML consolidé officiel UE (adresses et nationalités de l’entité, dédoublonné par pays). Preuve `kind: web-search` avec `entityRef` (référence entité), `noticeRef` (programme · n° notice), `noticeUrl`, `sourceField`/`field` (adresse, nationalité, ou les deux), `country`, `matched`, `precision`, `url`/`source` = registre officiel.
- Programmes globaux (TAQA, HR, TERR, CHEM, CYB, HAM, EUAQ, UNLI) : évaluation entité par entité, aucun siège de programme forcé. Les 120 entités restantes n’ont aucune adresse ni nationalité pays publiée : blocage nommé `aucun pays publié (adresse ou nationalité) dans le registre officiel UE`.

## Pièges et tests

- Piège OMS : la clé de cache doit inclure l’URL/le slug, pas seulement titre + date. Plusieurs avis partagent le même titre et la même date mais ont des pages différentes (SARS `2003DON156`, `2003DON157`, `2003DON162`) ; sans le slug, les pays d’une page sont attribués à l’autre. L’ancienne clé est conservée en lecture pour ne pas perdre le cache existant.
- Preuves agrégées par pays : `point.proof` est la première preuve (préférence web-search) et `point.proofs` contient toutes les preuves des fiches qui citent ce pays ; `placed` compte les fiches posées (une fiche multi-pays = 1 posée), pas la somme des citations.
- Tests : 16 tests atlas (74 dans la suite ciblée), nbval 100/100 sur 8/8 couches ; `lint:atlas`, `check:boundaries`, `build`, `apprentissages-index --check` verts. Couches `public/data/layers/*.json` régénérées localement, non commitées.
