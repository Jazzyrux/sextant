---
date: 2026-12-16
session: "freebuff/edb911c78c67b5c114ce57c1"
sujet: "ATLAS — fiches bloquées OMS et UE : lieu prouvé par page officielle, registre et notices CELEX"
type: best_practice
notes: "[[INDEX]], [[CONTEXTE]]"
source: "scripts/atlas-derive-points.mjs, tests/atlas-derive-points.test.mjs ; node --test, lint:atlas, check:boundaries, build"
statut: apprentissage
---

# ATLAS — fiches bloquées OMS et UE : lieu prouvé par page officielle, registre et notices CELEX

Règle : aucune fiche n’est écartée faute de géocodage ; on cherche le lieu réel par Internet et on garde la preuve. Zéro table de pays ou de sièges en dur ; cache persistant `.gev/pipeline/atlas/place-research-cache.json` pour recherches, décisions IA et résolutions ; respect des quotas (Parallel MCP : `Retry-After` ~3 370 s après ~50 appels gratuits ; Exa MCP : pause 60 s sur 429). Aucun point inventé : sans lieu unique fiable, la fiche reste un blocage chiffré avec sa cause.

## OMS `disease-outbreaks` — 579 → 105 fiches bloquées

- 474 fiches débloquées en 75 points `web-search` : pays lu dans le résumé officiel de l’avis OMS, dans son contenu, ou dans le `<h1>` de la page `who.int/emergencies/disease-outbreak-news/item/<UrlName>` consultée directement (ex. `2013_08_01-en` → Arabie saoudite, `2009_05_14-en` → Irlande, `2005_10_13-en` → Türkiye).
- Preuve sur chaque point : `derived: true`, `basis`, `proof.kind = web-search`, `text` (titre de l’avis), `query`, `url` et `source` (page OMS), `geocoder`, `matched` (extrait ou titre), `precision`.
- 105 blocages restants, tous nommés : `page OMS sans pays unique identifiable (...)` — grippe H1N1 mondiale, SRAS multi-pays, mpox région Afrique, flambées régionales ou pages ne nommant aucun pays unique ; aucun point de maladie, météo ou direction.
- Piège : le `<h1>` peut contenir des entités numériques (`2005 - T&#252;rkiye`) ; `stripHtml` doit les décoder. Un `<h1>` réduit à une année ou à une région ne donne pas un pays : chercher le pays dans le résumé/contenu puis bloquer avec le titre.

## UE `sanctions-eu` — 778 → 175 fiches bloquées

- 603 fiches débloquées avec preuve `web-search` :
  - programmes ciblés : titre du règlement officiel lu dans la notice CELEX du Publications Office (`publications.europa.eu/resource/celex/<CELEX>`) — `RUSDA` → Russie (13 arrêtés, ex. CELEX `32025R0965`, « in view of Russia’s destabilising activities »), `SDNZ` → Soudan (ex. CELEX `32026R0251`, « in view of activities undermining the stability and political transition of Sudan ») ;
  - 486 entités : pays de l’adresse ou de la nationalité publié par la source dans le XML consolidé de la liste UE (`payload.sourceUrl`), résolu par code ISO2 ou nom Natural Earth ; `proof.url` et `source` = URL du registre, `precision` = pays de l’adresse/nationalité publié par la source (registre UE, référence).
  - Les programmes globaux (TAQA, HR, TERR, CHEM, CYB, HAM, EUAQ, UNLI) n’ont pas de pays cible dans le titre officiel : aucune résolution de programme forcée, les entités sont évaluées une à une ; celles sans adresse/nationalité unique restent bloquées.
- 175 blocages restants : 120 `aucun lieu publié (adresse ou nationalité unique absente) dans le registre officiel UE`, 47 `plusieurs adresses publiées (...)`, 8 `plusieurs nationalités publiées (...)` ; aucun siège forcé.
- Pièges : `eur-lex.europa.eu` répond `202` avec un corps vide aux requêtes directes ; lire la notice RDF CELEX du Publications Office pour le titre officiel. Les agrégateurs tiers (OpenSanctions, Dato Capital, Citium, pages « pays ») mentionnent parfois un pays incident ou le pays contenu dans le nom de l’entité (Vatican, Iraq pour « ISIL in Iraq… Libya », « Cers » géocodé en commune française) : les écarter pour l’UE et ne garder que le registre officiel, sinon bloquer. Ne pas géocoder un acronyme ou un nom d’entité pour en déduire une ville.

## Preuves et tests

- `tests/atlas-derive-points.test.mjs` : 14 tests, dont `parseEuOfficialList` + résolution registre UE avec adresse publiée et blocage d’adresses multiples, `targetCountryFromOfficialTitle` (formules « in view of … », rejet d’une simple mention d’export), page OMS directe avec `<h1>` numérique et titre régional bloqué sans appel de recherche ; nbval 100/100 sur 8/8 couches.
- Suite ciblée : 71 tests verts ; `lint:atlas`, `check:boundaries`, `build`, `apprentissages-index --check` verts. `ai-analysis` reste implémenté et testé (départage multi-pays, confiance ≥ 0,55, « No single country » = blocage) ; sur le run final, les sources officielles ont tranché les cas à pays unique, et les cas ambigus sont restés nommés sans point inventé.

Mesure : UE 6 268 posés / 62 points / 175 bloqués (avant 5 665 / 24 / 778) ; OMS 3 107 posés / 237 points / 105 bloqués (avant 2 633 / 162 / 579). Couches `public/data/layers/*.json` régénérées localement, non commitées.
