# Preuve brute — agent `AO-qa-reviewer` (maillon 2)

Rôle : qa-reviewer (mandats `AL-WO-04`, `DZ-WO-04`, `AF-WO-04`). Périmètre : arbitrer les
contradictions, attribuer un verdict par source, tenir le compte. Fichier possédé : celui-ci.
Il ne produit aucun fait nouveau : il juge sur `step2-channels.md` et `step2-data.md`, tous
deux écrits pendant cette passe (`2026-12-08T22:41Z` → `22:51Z`).

## 0. État de l'entrée

- `chain/AO/step1-sources.json` : lu, SHA du blob `8fed3b64dcd13b07a5986609e740915d437e5e23`,
  35 188 octets, 27 sources. JSON valide.
- `chain/AO/raw/agent-operator.md`, `agent-channels.md`, `agent-data.md` : **absents du dépôt**.
  `GET /repos/Jazzyrux/sextant/contents/chain/AO/raw?ref=main` → 404, le dossier n'existe pas.
  Les 27 champs `evidence` de l'entrée pointent donc vers des fichiers inexistants.
  Conséquence : aucun verdict ne s'appuie sur eux. Toute la preuve du maillon 2 est refaite
  et écrite dans `chain/AO/raw/step2-*.md`.
- Aucun fichier du maillon 1 n'a été modifié.

## 1. Arbitrage C1 — nombre de résultats « SONANGOL »

Trois chiffres étaient en présence : 10 × 40 pages, 21, 12.

Mesure : compteur `12 Resultado(s)` sur la page 1 **et** sur la page 2 ; énumération réelle
10 fiches + 2 fiches = 12 ; 12 identifiants de détail distincts ; même compteur en minuscules.

**C1 tranchée : 12.** Cause de l'écart : « 10 lignes par page » a été lu comme « 10 × 40
pages » (40 n'apparaît nulle part ; la pagination va de 1 à 2). Le « 21 » n'est pas
reproduit et n'a pas de trace. Aucun volume de registre ne peut être déduit de 12 : c'est le
nombre de fiches dont la dénomination contient « SONANGOL », pas le nombre d'entreprises
enregistrées.

## 2. Arbitrage C2 — deux chemins de recherche

Les deux chemins répondent 200 et servent **le même jeu** : mêmes 12 résultats, mêmes 10
identifiants sur la page 1, mêmes 2 identifiants sur la page 2, même fiche de détail. Seul
le préfixe change, d'où un écart de taille constant (+287 / +296 octets).

**C2 tranchée : un seul contrôleur, deux alias.** Canonique retenu : `/portal/publicacao`
(chemin le plus court, et celui que produisent les liens « Ver » de la recherche).
`/portal/public/publicacao` reste vivant mais n'est pas une seconde source : il ne doit pas
être compté deux fois. AO-S03 est donc `corrige` et hors `usable_for_dossier`.

## 3. Arbitrage C3 — hôtes AGT

| hôte | DNS | HTTPS | cause mesurée |
|---|---|---|---|
| agt.minfin.gov.ao | 80.88.9.6 | 200 → /PortalAGT/ | hôte réel et joignable |
| agt.gov.ao | aucun | 000 | nom inexistant (NXDOMAIN), pas un site muet |
| www.agt.minfin.gov.ao | 80.88.9.6 | 000 | certificat `*.minfin.gov.ao` : le SAN ne couvre pas ce nom ; HTTP → 200 puis redirection vers l'apex |
| portaldocontribuinte.minfin.gov.ao | 80.88.9.120 | 000 | chaîne de certificat incomplète pour cette VM ; HTTP → 302 vers le même nom en HTTPS |

**C3 tranchée : il n'y a pas de contradiction de disponibilité de l'AGT.** L'apex est
joignable. Les trois autres noms échouent pour trois causes différentes et mesurables, dont
deux qui ne sont pas des pannes du service (nom inexistant, certificat). Le maillon 1 avait
raison de ne pas conclure à une disparition, tort de les traiter comme un seul cas « 000 ».

## 4. C4 et C5

- **C4** (date de la Lei 11/15) : la fiche AO-S04 porte les deux dates dans le même document
  (« 17 de Fevereiro » et « 17 de Junho »). Le PDF du Diário da República a été téléchargé
  (200, 1 410 609 o) mais **non parsé** (pas d'extracteur PDF). La confirmation sur le DR
  demandée par le contrat **n'a pas été faite**. C4 reste donc au statut du maillon 1, avec
  la preuve supplémentaire que l'erreur est interne au GUE lui-même.
- **C5** (entité « DNIRN ») : **non testée** au maillon 2. Aucune source de l'entrée ne permet
  de la trancher, et le contrat interdit d'ajouter une source. Elle reste `non_verifie`.

## 5. Verdict par source (27)

| id | verdict | code re-test | raison en une ligne |
|---|---|---|---|
| AO-S01 | confirme | 200 | portail GUE, redirection /portal/ reproduite |
| AO-S02 | confirme | 200 | recherche publique ; 12 résultats SONANGOL, 1 pour le NIF 5410002725 |
| AO-S03 | corrige | 200 | alias du même contrôleur, pas une seconde source |
| AO-S04 | confirme | 200 | fiche complète : matrícula 15342-26/260330, NIF 5410002725, extinction 734/25 |
| AO-S05 | confirme | 200 | aucune licence de réutilisation ; « todos os direitos reservados » |
| AO-S06 | confirme | 200 | robots.txt identique, `ai-train=no`, robots IA en Disallow |
| AO-S07 | confirme | 200 | page atteinte, aucun chiffre de volume lisible (JS), comme écrit |
| AO-S08 | confirme | 200 | mur de connexion SIGUE, non utilisé |
| AO-S09 | confirme | 200 | ministère de tutelle, lien et logo GUE présents |
| AO-S10 | confirme | 200 | page de procédure « Registo Comercial », aucune recherche |
| AO-S11 | confirme | 200 | I Série gratuite, PDF 1 410 609 o ; licence non établie |
| AO-S12 | confirme | 200 | page de connexion JURISNET, paywall non franchi |
| AO-S13 | confirme | 200 | hôte AGT vivant ; consultation NIF renvoie « Manutenção » |
| AO-S14 | confirme | 200 | portail INE, agrégats seulement, droits réservés |
| AO-S15 | confirme | 200 | page REMPE 2019 réelle, PDF 3 118 784 o non parsé : aucun chiffre citable |
| AO-S16 | confirme | 200 | exports JSON/DDI 200 ; idno AGO-INE-FUE-2012, 75 733 obs., 33 variables |
| AO-S17 | confirme | 200 | clause « will not be redistributed or sold » : réutilisation interdite |
| AO-S18 | confirme | 000 | DNS inexistant pour dados.gov.ao, www.dados, opendata : deux passes |
| AO-S19 | corrige | 000 | pas d'API confirmé, mais `in.ine.gov.ao` ne résout pas (pas 404) |
| AO-S20 | unverifiable | 000 | DNS OK (85.88.153.159), aucun TCP 80/443, timeout ×2 |
| AO-S21 | unverifiable | 000 | DNS OK (196.29.207.101), aucun TCP 80/443, timeout ×2 |
| AO-S22 | corrige | 000 | DNS OK (105.174.37.245), timeout ×2 : `unreached`, pas `dead` |
| AO-S23 | confirme | 000 | irn.gov.ao inexistant : preuve négative rejouée |
| AO-S24 | confirme | 200 | textes juridiques gratuits ; aucune licence publiée |
| AO-S25 | confirme | 403 | mur anti-robot reproduit ; contenu et licence non lus |
| AO-S26 | confirme | 200 | questionnaire OKFN : « not openly licenced » = No, « up-to-date » = Yes |
| AO-S27 | corrige | 000 | un nom inexistant + deux noms vivants en HTTP, HTTPS en échec TLS |

## 6. Compte et conditions de passage

- `confirme` = 21 ; `corrige` = 4 (S03, S19, S22, S27) ; `unverifiable` = 2 (S20, S21) ;
  `rejete` = 0.
- Taux de rejet = 0 % → pas de `REJECTED_STEP1` (seuil 30 %).
- Aucune entreprise ne perd sa source : le GUE reste atteint et documenté.
- Une source `confirme` par entreprise avec licence documentée : AO-S02 (`not_stated`
  explicite, pied de page lu). Condition 3 du contrat remplie, avec plafond.
- `rejete` et `unverifiable` absents de `usable_for_dossier` : oui.
- `step2-rejets.md` écrit : oui.

Aucune source validée au maillon 1 ne s'avère fausse sur son fait principal. Quatre
enregistrements portent une cause mal écrite (alias présenté comme source, 404 au lieu de
DNS, `dead` au lieu de `unreachable`, trois hôtes fondus en un) : corrigés, pas rejetés.
Le maillon 2 n'a donc pas à s'arrêter.
