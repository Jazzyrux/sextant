# Régions sans redondance : registres nationaux testés

Cellule SOURCES, ATLAS/Sextant. Passe 3, 2026-12-09. Script : `data/sources/probe-regions.sh`.
Une URL, une fois, sans compte, sans clé, sans CAPTCHA franchi. Deux passes, mêmes codes : 0 écart
sur 91 sondes. Colonne « LEI » : `meta.pagination.total` de L01, filtre pays, à l'heure de la sonde.

Chaque ligne dit ce que la page a réellement renvoyé. Une page d'accueil à 200 n'est pas une source
de champs : elle prouve seulement que le registre existe et répond.

## 1. Union européenne et EEE

| pays | registre qui fait autorité | URL testée | HTTP | ce que la réponse contient | LEI | UTC |
|---|---|---|---|---|---|---|
| DE | Unternehmensregister (Bundesanzeiger) | `www.unternehmensregister.de/ureg/` | 200 | plateforme unique, 573 926 o, « JavaScript erforderlich », renvoie vers `/de` | 261 747 | 01:29:37Z |
| DE | Handelsregister (portail des Länder) | `www.handelsregister.de/rp_web/mask.do?Typ=e` | 400 | refus, 43 358 o | — | 01:29:36Z |
| FR | Annuaire des entreprises (DINUM) | `annuaire-entreprises.data.gouv.fr` | 200 | coquille SPA de 212 o : aucun champ sans JavaScript | 196 777 | 01:29:38Z |
| FR | INPI, données ouvertes | `data.inpi.fr` | 403 | refus du site (5 080 o) | — | 01:29:38Z |
| ES | Registradores de España | `www.registradores.org` | 200 | accueil, 162 246 o ; pas de recherche par entreprise sans compte | 197 252 | 01:29:39Z |
| IT | Registro Imprese (InfoCamere) | `www.registroimprese.it` | 200 | accueil « I dati Ufficiali della Camera di Commercio », 256 377 o | 265 449 | 01:29:41Z |
| NL | KVK | `www.kvk.nl/zoeken/` | 200 | page de recherche, 147 463 o | 203 063 | 01:29:42Z |

Lien mondial : **BRIS**, `webgate.ec.europa.eu/bris/rules.do?lang=fr` 200 (94 452 o) : coquille
seule, pas de données ; **e-Justice** 403 sur la page pays et sur la notice légale. Repli quand le
national refuse : L01 (LEI) -> L03 (numéro d'autorité) -> L02 (masse). Aucun repli machine ne rend le
numéro national d'une société non enregistrée au LEI.

## 2. Afrique hors Angola

| pays | registre qui fait autorité | URL testée | HTTP | ce que la réponse contient | LEI | UTC |
|---|---|---|---|---|---|---|
| ZA | CIPC | `www.cipc.co.za` ; `eservices.cipc.co.za` | 200 ; 200 | 1 342 037 o ; portail eServices 41 292 o | 3 536 | 01:29:48Z |
| ZA | CIPC, recherche entreprise | `eservices.cipc.co.za/Search.aspx` | 200 | « PLEASE LOG IN TO START TRANSACTING » : recherche derrière compte | — | 01:32:38Z |
| ZA | BizPortal (guichet) | `www.bizportal.gov.za` | 200 | guichet d'enregistrement, 26 709 o | — | 01:29:50Z |
| KE | BRS, eCitizen | `brs.ecitizen.go.ke` ; `/auth/login` | 403 ; 403 | refus du site (5 085 o) | 314 | 01:32:42Z |
| NG | CAC, portail d'enregistrement | `icrp.cac.gov.ng` ; `www.cac.gov.ng` | 200 ; 200 | accueil avec lien « Public Search » ; pas de champ sans compte | 1 029 | 01:32:44Z |
| NG | CAC, recherche publique | `search.cac.gov.ng` | 403 | refus (4 987 o) | — | 01:29:52Z |
| MA | OMPIC | `www.ompic.ma` | 200 | accueil, 170 350 o | 215 | 01:29:56Z |
| EG | GAFI | `gafi.gov.eg/en` | 200 | accueil, lien « Register Your Company » | 352 | 01:29:59Z |

Lien mondial : L01 par pays (3 536 / 314 / 1 029 / 215 / 352 LEI). Repli quand le national refuse :
L01 -> L03 -> L02 ; OpenCorporates reste fermé (401 API, 403 web) et ses conditions interdisent
l'usage en société.

## 3. Océanie hors Australie

| pays | registre qui fait autorité | URL testée | HTTP | ce que la réponse contient | LEI | UTC |
|---|---|---|---|---|---|---|
| NZ | Companies Office, registre des sociétés | `companies-register.companiesoffice.govt.nz` | 200 | registre public, 187 336 o, accès par recherche | 4 162 | 01:30:03Z |
| NZ | NZBN (identifiant d'entreprise) | `www.nzbn.govt.nz` ; `api.business.govt.nz/services/v4/nzbn/entities` | 200 ; 404 | coquille SPA de 212 o ; l'API v4 et v5 ne répond pas | — | 01:30:04Z |
| PG | IPA, Registry Services | `www.ipa.gov.pg` | 200 | accueil du registre, 34 696 o | 19 | 01:30:08Z |
| FJ | FRCA ; registre | `www.frca.org.fj` ; `www.registry.gov.fj` | 000 ; 000 | nom non résolu, deux passes | non testé | 01:30:04Z |

Lien mondial : L01 (4 162 LEI pour NZ, 19 pour PG). Aucun accès machine au registre NZ dans cette
passe : l'API annoncée ne répond pas (404 sur deux versions).

## 4. Ce qui reste sans redondance

- **UE/EEE** : 5 pays ont un registre qui répond, aucun ne rend un champ sans compte ou sans
  JavaScript ; BRIS ne donne rien par machine ; e-Justice refuse. Pas de second niveau.
- **Afrique hors Angola** : 4 pays sur 5 répondent (KE refuse) ; aucun ne rend un champ par
  entreprise sans compte ; le seul relais par entreprise reste le LEI.
- **Océanie hors Australie** : NZ répond et laisse chercher, mais l'API est absente ; PG répond sans
  recherche publique prouvée ; FJ ne répond pas.
- **Angola** : voir `angola-second-niveau.md`.
