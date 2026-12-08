# Preuve brute — agent `AO-retest-channels` (maillon 2)

Rôle : re-testeur canaux indépendant. Périmètre : rejouer chaque URL de
`chain/AO/step1-sources.json` et les sondes `handoff_to_step2.must_retest`. Fichier possédé :
celui-ci. Réseau : VM cloud, sortie directe, sans proxy, sans compte, sans CAPTCHA franchi.
Fenêtre : `2026-12-08T22:43:20Z` → `2026-12-08T22:47:34Z`.

Méthode : une requête HTTP par URL, code et taille mesurés par curl (`-m 25 -L`), horodatage
`date -u`. Les échecs réseau (`000`) ont été rejoués une seconde fois (colonne `A2`).

## 1. Les 27 URL de l'entrée, re-testées

| id | code | octets | heure UTC | URL effective | erreur |
|---|---|---|---|---|---|
| AO-S01 | 200 | 325056 | 22:43:20Z | https://gue.gov.ao/portal/ | — |
| AO-S02 | 200 | 40464 | 22:43:23Z | https://gue.gov.ao/portal/publicacao | — |
| AO-S03 | 200 | 40653 | 22:43:25Z | https://gue.gov.ao/portal/public/publicacao | — |
| AO-S04 | 200 | 74619 | 22:43:26Z | …/portal/publicacao/ver/9PIk4oVj | — |
| AO-S05 | 200 | 62364 | 22:43:30Z | …/termos-de-uso-e-politica-de-privacidade | — |
| AO-S06 | 200 | 2676 | 22:43:32Z | https://gue.gov.ao/robots.txt | — |
| AO-S07 | 200 | 181886 | 22:43:33Z | https://gue.gov.ao/portal/estatistica/2026 | — |
| AO-S08 | 200 | 7017 | 22:43:36Z | https://gue.gov.ao/sigue/ | — |
| AO-S09 | 200 | 116617 | 22:43:37Z | https://minjusdh.gov.ao/ | — |
| AO-S10 | 200 | 146994 | 22:43:40Z | https://siac.gov.ao/servico/registo-comercial/ | — |
| AO-S11 | 200 | 32721 | 22:43:42Z | https://diariodarepublica.gov.ao/ | — |
| AO-S12 | 200 | 3142 | 22:43:43Z | https://in.lexdata.co.ao/ | — |
| AO-S13 | 200 | 3072 | 22:43:44Z | https://agt.minfin.gov.ao/PortalAGT/ | — |
| AO-S14 | 200 | 151080 | 22:43:45Z | https://www.ine.gov.ao/ | — |
| AO-S15 | 200 | 91813 | 22:43:47Z | …/publicacoes/detalhes/MTEyNzk%3D | — |
| AO-S16 | 200 | 34909 | 22:43:51Z | https://andine.ine.gov.ao/nada/index.php/catalog/4 | — |
| AO-S17 | 200 | 15701 | 22:43:55Z | …/catalog/4/get-microdata | — |
| AO-S18 | 000 | 0 | 22:43:59Z | — | résolution DNS impossible, code curl 6 — A2 = 000 |
| AO-S19 | 000 | 0 | 22:44:00Z | — | résolution DNS impossible, code curl 6 — A2 = 000 |
| AO-S20 | 000 | 0 | 22:44:01Z | — | délai dépassé après 25 s, code curl 28 — A2 = 000 |
| AO-S21 | 000 | 0 | 22:44:51Z | — | délai dépassé après 25 s, code curl 28 — A2 = 000 |
| AO-S22 | 000 | 0 | 22:45:41Z | — | délai dépassé après 25 s, code curl 28 — A2 = 000 |
| AO-S23 | 000 | 0 | 22:46:31Z | — | résolution DNS impossible, code curl 6 — A2 = 000 |
| AO-S24 | 200 | 28088 | 22:46:32Z | https://lex.ao/ | — |
| AO-S25 | 403 | 4753 | 22:46:32Z | https://opencorporates.com/companies/ao | 403 anti-robot |
| AO-S26 | 200 | 19748 | 22:46:32Z | http://test-african-data.survey.okfn.org/entry/ao/companies.html | — |
| AO-S27 | 000 | 0 | 22:46:33Z | — | résolution DNS impossible, code curl 6 — A2 = 000 |

Aucun 403/429 sur le GUE : ni CAPTCHA, ni `Retry-After`, ni blocage.

## 2. Sonde C1 — compteur de résultats « SONANGOL »

`https://gue.gov.ao/portal/publicacao?empresa=SONANGOL` → 200, 56 674 octets, 22:41:57Z.
Texte rendu, compteur et premières lignes :

```
12 Resultado(s)
1 SONAGÁS ER - SONANGOL GÁS E ENERGIAS RENOVÁVEIS, SA (2026-01-30) 5000411370 GUE Ver
2 SONANGOL  HOLDINGS, SA (2026-03-26) 5000412643
3 ACADEMIA SONANGOL, SA (2026-07-28) 5401183429
4 SONANGOL VIDA, SA (2026-03-26) 5401184255
5 SONANGOL EXPLORAÇÃO & PRODUÇÃO, SA (2026-03-26) 5410002725
```

La page 1 porte 10 fiches (la dixième : SONIP - SONANGOL IMOBILIÁRIA E PROPRIEDADES, LDA,
2022-09-12, 5417047066). La page 2 (`&page=2`, 200, 46 501 octets, 22:46:40Z) en porte 2 :
SONANGOL INVESTIMENTOS INDUSTRIAIS-SIIND, LDA (5417111260) et BELSONANGOLA, LDA (5417115436).
Total énuméré : 10 + 2 = **12**, soit le compteur affiché. Les 12 liens « Ver » des deux pages
portent 12 identifiants distincts ; un seul est recopié ici, celui de AO-S04 (fiche testée).

Même page en minuscules (`?empresa=sonangol`, 200, 56 674 octets, 22:46:36Z) : `12 Resultado(s)`.
Recherche insensible à la casse. Un seul terme, une seule mesure : 12. Aucun volume de
registre n'en est déduit.

Requête NIF : `?empresa=5410002725` → 200, 43 043 octets, 22:41:26Z, `1 Resultado(s)`,
ligne `SONANGOL EXPLORAÇÃO & PRODUÇÃO, SA | 5410002725 | GUE`.

## 3. Sonde C2 — deux chemins de recherche

| | `/portal/publicacao` | `/portal/public/publicacao` |
|---|---|---|
| code | 200 | 200 |
| octets (page 1, SONANGOL) | 56674 | 56961 |
| compteur | 12 | 12 |
| fiches page 1 | 10, mêmes | 10, mêmes |
| fiches page 2 | 2, mêmes | 2, mêmes |
| fiche AO-S04 | 200, 74619 o | 200, 74801 o (22:46:45Z) |

Écart de taille constant (+287, +296 octets) : le préfixe d'URL seulement. Même jeu de
résultats, mêmes fiches. Un seul contrôleur, deux alias ; `/portal/publicacao` est canonique
(c'est celui que produisent les liens « Ver » de la recherche).

## 4. Sonde C3 — hôtes AGT

- `agt.minfin.gov.ao` : adresse 80.88.9.6 ; HTTPS 200, 3 072 o, page /PortalAGT/ (22:42:41Z).
- `agt.gov.ao` : aucun enregistrement DNS ; aucun échange possible (22:42:42Z). Nom inexistant.
- `www.agt.minfin.gov.ao` : adresse 80.88.9.6 ; HTTPS refusé pour cause de certificat — le nom
  n'est pas couvert par le certificat présenté (22:42:44Z) ; en HTTP, 200 puis redirection vers
  `https://agt.minfin.gov.ao/PortalAGT/` (22:42:58Z).
- `portaldocontribuinte.minfin.gov.ao` : adresse 80.88.9.120 ; HTTPS refusé pour cause de
  chaîne de certificat incomplète pour cette VM (22:42:45Z) ; en HTTP, 302 vers le même nom en
  HTTPS (22:43:01Z).

Certificat présenté par les deux noms : `CN=*.minfin.gov.ao`, SAN `*.minfin.gov.ao`,
`minfin.gov.ao`, `secure.minfin.gov.ao` (DigiCert Global G2 TLS RSA SHA256 2020 CA1,
2026-06-03 → 2026-12-18). Le joker ne couvre pas `www.agt.minfin.gov.ao` (deux labels).

Lecture : l'apex AGT répond. `agt.gov.ao` n'existe pas. Les deux autres noms existent et
répondent en HTTP ; seul leur HTTPS échoue, pour deux causes distinctes. Aucun n'est « mort ».

Consultation du NIF : `…/PortalAGT/Pages/ConsultarNIF/consultarNif.xhtml` → 200, 31 007 o,
URL effective `https://www.minfin.gov.ao/Manutencao/notfound.html` (22:43:05Z), page
« Manutenção » sans formulaire.

## 5. Sondes négatives, rejouées deux fois

| sonde | résultat 1 | résultat 2 | heure UTC |
|---|---|---|---|
| https://dados.gov.ao | 000, DNS | 000 | 22:43:59Z / 22:44:00Z |
| https://www.dados.gov.ao | 000, DNS | — | 22:46:33Z |
| https://opendata.gov.ao | 000, DNS | — | 22:46:34Z |
| https://api.gue.gov.ao/ | 000, DNS | 000 | 22:44:00Z |
| https://gue.gov.ao/api/ | 404, 862 o | — | 22:46:35Z |
| https://gue.gov.ao/portal/api | 404, 3 626 o | — | 22:46:35Z |
| https://in.ine.gov.ao/api/3/action/package_search | **000, DNS** | — | 22:46:36Z |
| https://andine.ine.gov.ao/nada/index.php/catalog/1 | 404, 1 130 o | — | 22:50:33Z |
| https://irn.gov.ao | 000, DNS | 000 | 22:46:31Z |

Le maillon 1 écrivait `in.ine.gov.ao/api/… → 404`. La mesure réelle est un échec DNS :
l'hôte ne résout pas. La conclusion (pas d'API) tient, la cause écrite était fausse.

## 6. Hôtes muets — DNS et ports

| hôte | adresse DNS | port 443 | requête |
|---|---|---|---|
| www.dse.minjusdh.gov.ao / dse.minjusdh.gov.ao | 85.88.153.159 | sans réponse (12 s) | 000, 20 s, deux schémas |
| www.imprensanacional.gov.ao | 196.29.207.101 | sans réponse (12 s) | 000, 20 s |
| gue.minjusdh.gov.ao | 105.174.37.245 | sans réponse (12 s) | 000, 20 s |

Fenêtre : 22:47:51Z → 22:48:39Z. Le DNS résout dans les trois cas : les noms existent, les
machines ne répondent pas depuis ce réseau. Ce n'est pas une preuve de disparition.
