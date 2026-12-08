# Dossier pays — Angola (AO)

**Chaîne** AO · **Maillon** 3 · **2026-12-08** · **État** `catalogued`
**Entrées** `step2-sources-validees.json` (blob `c19fc94`), `step2-rejets.md`,
`step1-sources.json`, entrée maillon 2 du journal.
Fiche de faisabilité, pas une brochure : aucun chiffre inventé, aucun exemple fictif.

Les crochets renvoient à `chain/AO/dossier/AO-sources.md`. Chaque affirmation porte sa source.
Les faits non testés sont marqués dans §5 et §7.

## 1. Identité du pays et périmètre

- Angola, repères de chaîne `AO` / `AGO`. Métadonnée de chaîne, pas une source.
- Périmètre : le registre commercial des personnes morales et sa consultation publique par
  entreprise. Hors périmètre : personnes physiques, sûretés, comptes annuels, données fiscales.
- Ce dossier dit ce qu'une machine atteint ici le 2026-12-08, et ce que la loi en autorise.

## 2. Opérateur du registre et base légale

- L'opérateur actif est le **Guiché Único da Empresa (GUE)**, sous le **Ministério da Justiça
  e dos Direitos Humanos** [AO-S01], qui publie le lien et le logo du GUE [AO-S09].
- La **Conservatória do Registo Comercial de Luanda est éteinte** ; le registre est transcrit
  au GUE par le **Decreto Executivo 734/25 du 2025-12-04**, lu dans un acte publié [AO-S04].
- La recherche publique publie, pour chaque acte, la **matrícula** et le **NIF** [AO-S02].
  Formes réellement relues : `15342-26/260330` et `39-21/210104` [AO-S04].
- Le **NIF est émis par l'AGT** ; son régime est fixé par le Decreto Presidencial 245/21,
  art. 5 et 7 [AO-S13, AO-S24].
- Le NIF observé a **10 chiffres** [AO-S02, AO-S04]. Aucune **clé de contrôle** n'est publiée :
  ni le décret ni les pages atteintes ne donnent d'algorithme [AO-S24, AO-S13]. Donc
  `check_digit: unknown`, pour le NIF comme pour la matrícula.
- **Aucun hôte `irn.gov.ao` n'existe** : le nom ne résout pas, deux passes [AO-S23].
  Ce sigle n'est pas employé ici.
- L'acte est **horodaté** et nomme le conservateur [AO-S04] ; le SIAC décrit la procédure,
  sans recherche [AO-S10].

## 3. Canaux d'accès réellement testés

Tests du **2026-12-08**, 22:43:20Z → 22:46:32Z. Détail dans `AO-sources.md`.

| Canal | URL | HTTP | Donne | Refuse |
|---|---|---|---|---|
| Portail | `gue.gov.ao`, `minjusdh.gov.ao` | 200 | Guichet unique, tutelle, `/portal/` [AO-S01] ; lien GUE chez le ministère [AO-S09] | Donnée d'entreprise ; page « registos » en faux 404 [AO-S09] |
| Recherche | `gue.gov.ao/portal/publicacao` | 200 | Nom ou NIF, sans compte : 12 fiches « SONANGOL », 1 pour `5410002725` [AO-S02] | Export, compteur de registre [AO-S02] |
| Fiche | `…/publicacao/ver/9PIk4oVj` | 200 | Matrícula, firma, NIF, siège, objet, capital, administrateurs [AO-S04] | URL stable [AO-S04] |
| Statistiques | `…/portal/estatistica` | 200 | Page servie, graphiques en JavaScript [AO-S07] | **Tout chiffre** [AO-S07] |
| Accès et conditions | `gue.gov.ao/robots.txt`, `…/termos-de-uso-e-politica-de-privacidade` | 200 | `ai-train=no`, `use=reference` [AO-S06] ; confidentialité et cookies [AO-S05] | Entraînement d'IA [AO-S06] ; **toute licence** : « todos os direitos reservados » [AO-S05] |
| Fiscale | `agt.minfin.gov.ao` | 200 | Site de l'AGT, émettrice du NIF [AO-S13] | Consultation NIF, en « Em Manutenção » [AO-S13] |
| Journal officiel | `diariodarepublica.gov.ao` | 200 | I Série en PDF gratuit [AO-S11] | II et III Séries, payantes [AO-S11] |
| Statistique | `ine.gov.ao` | 200 | Agrégats d'entreprises [AO-S14] | Donnée par entreprise [AO-S14] |
| REMPE 2019 | `ine.gov.ao/publicacoes/detalhes/MTEyNzk%3D` | 200 | Page, PDF de 3 118 784 o [AO-S15] | **PDF non lu**, tout chiffre [AO-S15] |
| Microdonnées | `andine.ine.gov.ao/nada/index.php/catalog/4` | 200 | Fiche FUE 2012, exports JSON et DDI [AO-S16] | Redistribution [AO-S16] |
| ANDINE | `…/catalog/4/get-microdata` | 200 | Clauses d'accès citées [AO-S17] | Redistribution, vente [AO-S17] |
| Procédures | `siac.gov.ao/servico/registo-comercial` | 200 | Procédures et documents [AO-S10] | Recherche d'entreprise [AO-S10] |
| Textes | `lex.ao` | 200 | Textes consolidés gratuits [AO-S24] | Licence [AO-S24] |
| Absences | `api.gue.gov.ao`, `dados.gov.ao`, `opendata.gov.ao` | 000 / 404 | Néant | **Aucune API** [AO-S19] ; **aucun portail national** [AO-S18] |

## 4. Données disponibles et ce qu'elles ne contiennent pas

Présent dans l'acte [AO-S04] : matrícula, firma, NIF, siège, objet social, capital, organes
d'administration, conservateur, horodatage. Dans la recherche [AO-S02] : firma ou denominação,
NIF, origine, date, lien « Ver ». Absent, mesuré :

- **Volume du registre** : aucun chiffre lisible [AO-S07]. Les 12 résultats « SONANGOL » sont
  des fiches trouvées, **pas un volume** [AO-S02].
- **Volume actuel** : la FUE 2009-2012 compte 75 733 observations, mais c'est une **mesure
  historique**, pas le registre d'aujourd'hui [AO-S16].
- **API** : aucune [AO-S19]. **Portail open data** : aucun [AO-S18].
- **Clé de contrôle** du NIF et de la matrícula : absente des textes et pages atteints
  [AO-S24, AO-S13].

## 5. Qualité et fraîcheur

- Les 19 sources citées ont été **re-testées le 2026-12-08** ; code et heure dans
  `AO-sources.md`.
- Un enregistrement réel est vérifié de bout en bout : SONANGOL EXPLORAÇÃO & PRODUÇÃO, SA,
  matrícula `15342-26/260330`, NIF `5410002725` [AO-S04], retrouvé par son NIF [AO-S02].
- **Fraîcheur** : aucune date de mise à jour du registre n'est publiée [AO-S07] ; la date de
  l'acte est celle de sa signature électronique [AO-S04].
- **Non testé, à ne pas lire comme faux** :
  - le PDF REMPE 2019 n'a pas été lu, faute d'extracteur sur la VM [AO-S15] ;
  - le PDF du Diário da República n'a pas été lu, même raison [AO-S11] ;
  - le NIF n'a pas pu être validé par l'émetteur, consultation en maintenance [AO-S13] ;
  - la couverture des actes antérieurs à 2015 reste inconnue [AO-S02] ;
  - DSE, Imprensa Nacional et l'ancien hôte `gue.minjusdh` **ne répondent pas en TCP depuis
    cette machine** : constats réseau, pas des sources, rien n'en est cité. Contenu inconnu
    (§9).
  - **Onze points non vérifiés au total** (`step3-dossier.json`, `unverified`) : les deux
    PDF, la validation du NIF par l'AGT, la clé de contrôle, le volume, la couverture avant
    2015, les limites de débit, le contenu de la DSE, celui de l'Imprensa Nacional, le statut
    de `gue.minjusdh`, et l'existence de l'entité DNIRN.

## 6. Contraintes légales de réutilisation

- **GUE** : aucune licence ; pied de page « © Copyright 2026 | GUE | Todos os direitos
  reservados » [AO-S02, AO-S05].
- **robots.txt** : `ai-train=no`, `use=reference` ; référence seulement, IA interdite [AO-S06].
- **FUE 2012 (INE/ANDINE)** : ni redistribution ni vente sans accord écrit ; usage
  statistique et scientifique ; pas de ré-identification ni d'appariement ; citation
  obligatoire [AO-S17]. Métadonnées exportables, microdonnées non redistribuables [AO-S16].
- **INE** : droits réservés [AO-S14]. **Diário da República** : licence non établie [AO-S11].
  **LEX.AO** : aucune licence [AO-S24]. **Tiers** : licence ouverte = non, à jour = oui [AO-S26],
  contexte seulement.
- **Conséquence** : consultation ponctuelle avec provenance et mention « droits réservés ».
  **Aucune ingestion en masse, aucune redistribution, aucun jeu dérivé.**

## 7. Verdict d'état : `catalogued`

`catalogued` veut dire : canal atteint et documenté ; entreprise réelle retrouvée, fiche lue
[AO-S02, AO-S04] ; refus mesurés [AO-S05, AO-S06, AO-S07] ; identifiants **sans** clé de
contrôle publiée [AO-S13, AO-S24].

Ce qu'il faudrait pour monter d'un cran, vers `documented` :

1. un texte **AGT** qui publie l'algorithme du NIF, ou une validation par l'émetteur,
   aujourd'hui en maintenance [AO-S13, AO-S24] ;
2. une publication du **GUE** sur la structure de la matrícula [AO-S02, AO-S04] ;
3. un **chiffre de volume** du registre, aujourd'hui absent [AO-S07] ;
4. une **autorisation écrite de réutilisation**, aujourd'hui inexistante [AO-S05, AO-S06] ;
5. la couverture antérieure à 2015 et les limites de débit, non testées [AO-S02] ;
6. le contenu de la DSE, joignable depuis un second réseau seulement (§9).

Sans 1 à 3, l'état reste `catalogued` même si la licence arrive ; sans 4 et 5, aucun passage à
l'échelle n'est possible.

## 8. Preuves d'absence

Trois sources ne valent **que** comme preuve d'absence. Elles ne prouvent aucun contenu.

- **Aucun portail national open data** : `dados.gov.ao`, `www.dados.gov.ao` et
  `opendata.gov.ao` ne résolvent pas, deux passes [AO-S18].
- **Aucune API** : `api.gue.gov.ao` ne résout pas ; `/api` et `/portal/api` répondent 404 ;
  `in.ine.gov.ao` ne résout pas ; ANDINE n'expose pas d'API [AO-S19].
- **Aucun hôte `irn.gov.ao`** : le nom ne résout pas, deux passes [AO-S23].

## 9. Sources utilisables et sources écartées

**Utilisables (19), citées** : AO-S01 portail · AO-S02 recherche · AO-S04 fiche · AO-S05
conditions · AO-S06 robots.txt · AO-S07 statistiques · AO-S09 MINJUSDH · AO-S10 SIAC · AO-S11
Diário da República · AO-S13 AGT · AO-S14 INE · AO-S15 REMPE 2019 · AO-S16 catalogue FUE
2012 · AO-S17 ANDINE · AO-S18 absence de portail open data · AO-S19 absence d'API · AO-S23
absence d'IRN · AO-S24 LEX.AO · AO-S26 OKFN (contexte). Voir `AO-sources.md`.

**Écartées (8), jamais citées comme preuve** :

| id | raison de l'écart |
|---|---|
| AO-S03 | alias du même contrôleur (doublon de AO-S02) |
| AO-S08 | mur de connexion, aucun contenu |
| AO-S12 | paywall, contenu non atteint |
| AO-S20 | DSE non atteinte : DNS ok, aucun TCP |
| AO-S21 | Imprensa Nacional non atteinte en TCP |
| AO-S22 | ancien hôte : « unreached », pas « dead » |
| AO-S25 | 403, contenu non lu |
| AO-S27 | diagnostic d'hôtes, pas une source |

AO-S20, AO-S21 et AO-S22 sont des **échecs réseau datés**, pas des preuves d'inexistence ; ils
se lèvent depuis un second réseau.
