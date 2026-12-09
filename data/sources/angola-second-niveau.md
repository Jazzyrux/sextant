# Angola : second niveau par entreprise

Question : existe-t-il une couche par entreprise utilisable hors du canal GUE ?
Réponse : **non, aucune n'a été prouvée**. Ce fichier donne la preuve des essais.

Passe 3, 2026-12-09, `data/sources/probe-regions.sh`. Sans compte, sans clé, deux passes, mêmes
codes HTTP.

## 1. Essais et réponses

| id | URL | HTTP | ce qui revient | UTC |
|---|---|---|---|---|
| ao-gue-pub | `gue.gov.ao/portal/publicacao` | 200 | page de publication, 40 464 o, formulaire `GET` vers elle-même, champs `nome`, `empresa`, `ndi` | 01:30:10Z |
| ao-gue-consulta | `gue.gov.ao/portal/publicacao?nome=SONANGOL` | 200 | 56 534 o, mais **zéro ligne de société** : le mot `SONANGOL` n'apparaît que dans le champ du formulaire | 01:30:12Z |
| ao-gue-raiz | `gue.gov.ao/portal/` | 200 | portail, 325 056 o | 01:30:16Z |
| p4-ao-gue-api | `gue.gov.ao/portal/api/publicacao?nome=SONANGOL` | 404 | pas d'API à ce chemin | 01:32:45Z |
| p4-ao-gue-rest | `gue.gov.ao/api/publicacao?nome=SONANGOL` | 404 | pas d'API à ce chemin | 01:32:46Z |
| p6-ao-gue-post | `gue.gov.ao/portal/publicacao/sonangol` | 404 | pas de fiche par nom dans l'URL | 01:33:46Z |
| ao-agt | `www.agt.minfin.gov.ao` | 000 | nom non résolu (deux passes) : le validateur de NIF est hors service à cette adresse | 01:30:51Z |
| p4-ao-agt | `agt.gov.ao` | 000 | nom non résolu | 01:32:47Z |
| ao-agt-nif | `www.agt.minfin.gov.ao/PortalAGT/Pages/Validar-NIF.aspx` | 000 | nom non résolu | 01:31:26Z |
| ao-pc | `www.portaldocidadao.gov.ao` | 000 | nom non résolu | 01:31:26Z |
| p4-ao-cidadao | `cidadao.gov.ao` | 000 | nom non résolu | 01:32:47Z |
| ao-oc-ao | `opencorporates.com/companies/ao` | 403 | « Verify your browser », `server: Google Frontend` | 01:31:29Z |
| ao-oc-search | `api.opencorporates.com/v0.4/companies/search?q=sonangol` | 401 | `Invalid Api Token` | 01:31:29Z |
| ao-gleif-ao | `api.gleif.org/api/v1/lei-records?filter[entity.legalAddress.country]=AO` | 200 | 86 LEI (`meta.pagination.total`), fiche par LEI utilisable | 01:31:28Z |
| p4-ao-minjusdh | `minjusdh.gov.ao` | 200 | site du ministère, pas un registre de sociétés | 01:32:51Z |
| ao-inapem | `www.inapem.gov.ao` | 200 | registre des marques et brevets, pas des sociétés | 01:31:28Z |

## 2. Ce que cela prouve

- Le GUE est un **canal humain** : la recherche passe par son formulaire, et une requête `GET`
  directe rend la page sans résultat. Aucune API n'est exposée sur les trois chemins testés.
- Aucun service de l'État angolais testé ne rend une fiche société par URL : AGT, Portal do Cidadão
  et Cidadão ne répondent même pas au nom de domaine.
- OpenCorporates, seul agrégateur connu pour l'Angola, refuse : 401 par l'API, 403 par le web, et ses
  conditions interdisent l'usage en société sans contrat.
- Le seul canal par entreprise qui répond est **GLEIF** : 86 LEI pour l'Angola, fiche par LEI, avec
  `validatedAs` qui porte le numéro du GUE quand il est renseigné. Il relaie le GUE ; il ne le
  remplace pas, et il ne couvre que 86 entités.

## 3. Conséquence dans `layers.json`

`countries[].AO.replis` reste `L01 -> L03 -> L02`, et le plafond reste `catalogued` : le second
niveau par entreprise n'existe pas hors du GUE, donc une société sans LEI n'a aucun relais.
