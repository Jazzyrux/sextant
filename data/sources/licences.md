# Licences : ce qui est réellement écrit

Cellule SOURCES, ATLAS/Sextant. Passe 3, le 2026-12-09. Script : `data/sources/probe-regions.sh`.
Deux passes (01:29:27Z-01:33:46Z puis re-test), mêmes codes HTTP. Aucune licence n'est supposée :
si la page n'a pas été lue, la ligne dit « non lue ».

## 1. Places de marché retenues (L08 à L14)

| couche | page lue | HTTP | licence écrite | permis | interdit | UTC |
|---|---|---|---|---|---|---|
| L08 Banque mondiale | `datacatalog.worldbank.org/public-licenses` | 200 | CC BY 4.0 par défaut ; ODbL si le fournisseur l'exige | copier, modifier, distribuer, y compris commercial, avec attribution et mention des changements | pas d'attribution ; microdonnées : « shall not be redistributed or sold without the Microdata Library's prior written permission » | 01:29:27Z |
| L09 ONU (UNdata) | `data.un.org/Host.aspx?Content=UNdataUse` | 200 | pas de nom de licence ; texte de réutilisation | « may be copied freely, duplicated and further distributed provided that UN data is cited as the reference » | pas de citation ; aucune garantie (clause de non-responsabilité) | 01:29:27Z |
| L10 data.gov.au | `data.gov.au/about` ; jeu « ABN Bulk Extract » via `package_search` | 200 ; 200 | CC BY 3.0 AU (portail et jeu) | réutiliser avec attribution | armoiries du Commonwealth ; « where otherwise noted » | 01:33:45Z |
| L13 dados.gov.pt | API `dados.gov.pt/api/1/datasets/` (champ `license`) | 200 | CC BY 4.0 sur le jeu lu (`cc-by`) | réutiliser avec attribution | conditions générales du site non lues (page 404) | 01:29:33Z |
| L11 data.europa.eu | voir §3 | — | **non lue** | — | — | — |
| L14 open.africa | `open.africa/api/3/action/package_search` | 200 | **non lue** : le jeu lu porte `other-license-specified`, sans texte | — | — | 01:32:34Z |

## 2. Couches refusées (L04, L05, L07, L12, L15)

| couche | page lue | HTTP | licence écrite | permis | interdit | UTC |
|---|---|---|---|---|---|---|
| L05 OpenCorporates (et L04, mêmes conditions) | `opencorporates.com/terms-of-use-2/` | 200 | conditions d'utilisation, pas une licence ouverte | usage personnel ; journalisme, ONG et recherche d'intérêt public | « financial institutions, corporations, government departments and regulatory authorities are not Permitted Users » ; tout autre usage exige « a separate contract » payant | 01:33:42Z |
| L12 catalog.data.gov | `data.gov/privacy-policy/`, section « Licensing » | 200 | données fédérales : « offered free and without restriction » ; le reste : voir chaque jeu | usage libre des données fédérales | pas de licence globale : « Non-federal data … may have different licensing » | 01:29:35Z |
| L07 e-Justice | `e-justice.europa.eu/content_legal_notice-46-en.do` ; page d'accueil | 403 ; 403 | **non lue** : l'hôte refuse la requête | — | — | 01:29:34Z |
| L15 EBR | `www.ebr.org/terms` ; `ebr.org` | 000 ; 000 | **non lue** : nom non résolu, deux passes | — | — | 01:29:35Z |

## 3. Pages testées et refusées pour L11 (data.europa.eu)

Résultat : aucune page de licence du portail n'a été lue. Les traces :

- `/en/legal-notice` 200, mais redirige vers `dataeuropa.gitlab.io/data-provider-manual/legal-notice/` :
  c'est un avertissement de documentation, pas des conditions de réutilisation (01:29:30Z).
- `/en/terms-and-conditions` 404, `/en/terms` 404, `/en/copyright` 404, `/en/about` 404,
  `/en/about-data-europa` 404, `/en/legal-notice-full` 404, `/en/terms-of-use` 404 (60016 o).
- API `licence_list` 404 ; facette `licence` vide sur une recherche `handelsregister` (200, 51128 o).
- Le seul jeu lu par l'API de recherche a `licence: {}`.

Conséquence : L11 reste « licence non lue » dans `layers.json`, et aucun jeu de data.europa.eu
n'entre comme source de champ.

## 4. Ce qui change pour l'usage

- L08, L09, L10, L13 : réutilisation possible avec attribution ; c'est écrit sur la page citée.
- L05/L04 : pas de réutilisation en société sans contrat ; le refus 401 de l'API est cohérent avec
  ces conditions.
- L07, L11, L14, L15 : aucune condition lue ; on ne peut donc pas dire qu'un usage est permis.
