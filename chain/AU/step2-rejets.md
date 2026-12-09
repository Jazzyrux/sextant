# Maillon 2 — corrections, exclusions et plafond (AU)

Compagnon de `chain/AU/step2-sources-validees.json` et de sa partie 2. Une entrée par
source qui change de statut, avec la mesure et ce qu'il faudrait pour la lever.

Passe du **2026-12-09**, fenêtre `01:02:43Z` → `01:07:20Z`. Table brute des 30 sondes :
`chain/AU/RUNLOG-probes.md` (passe 1 du 2026-12-09T00:08Z) ; cette passe 2 est décrite dans
`chain/AU/RUNLOG.md`. Aucune source du maillon 1 n'a été supprimée ni ajoutée.

## 1. Rejets au sens du contrat : aucun (`rejected[]` est vide)

Aucune source ne porte une affirmation assez fausse pour être écartée entièrement.
Compte : **26 confirmées, 4 corrigées, 0 rejetée, 0 invérifiable, 28 citables** (sur 30).
Taux de rejet = **0 %**, sous le seuil de 30 % qui déclencherait `REJECTED_STEP1`.

## 2. Quatre corrections (la source reste, le champ change)

| id | ce qui était écrit | ce qui est mesuré le 2026-12-09 | effet |
|---|---|---|---|
| AU-S01 | « hub des 18 registres » | 200, 108 773 o ; « Showing 18 items » **absent** du HTML ; le 18 venait d'un extrait de moteur de recherche | le nombre est retiré ; le hub reste cité |
| AU-S04 | `per_company_data: true` | 200, 4 778 o de coquille OutSystems ; aucun nom, ACN ni statut observable sans navigateur | `per_company_data: null` ; le portail reste cité comme canal |
| AU-S12 | « texte de la 1re page lu » | PDF téléchargé (200, 6 685 446 o, 26 p.) ; page 1 : « A44/26 », « Wednesday 4 November 2026 », « Published by ASIC », « all rights are reserved » | la citation est juste, mais elle n'avait pas été lue : elle l'est maintenant |
| AU-S19 | 871 paquets pour `q=ABN%20lookup` | la même URL rend `count: 5` ; 871 correspond à une autre requête (`q=ABN`) | `count` = 5 pour l'URL citée ; 871 non reproduit |

**Point de méthode.** Trois de ces quatre erreurs (S01, S12, S19) viennent du même défaut :
un chiffre ou une phrase pris dans un extrait de moteur de recherche et écrit comme une
lecture de la page. Le maillon 1 les a introduits ; le maillon 2 les corrige et ne les
répète pas. Tout chiffre de ce maillon vient d'un corps téléchargé et parsé ici.

## 3. Sources écartées de l'usage sans être rejetées (2)

### AU-S03 — ASIC Connect (registre interactif)
- **Mesure** : 403, 4 546 o, titre « Attention Required! | Cloudflare ». Deux passes.
- **Raison** : aucun contenu atteint. Non contourné (le contrat interdit de forcer).
- **Pour la lever** : un navigateur avec exécution JavaScript, ou un accès réseau non filtré.
  Hors périmètre du maillon 2.

### AU-S13 — Published notices
- **Mesure** : 202, corps de 0 o. Deux passes.
- **Raison** : challenge anti-robot, aucun contenu. Ce n'est pas une preuve d'indisponibilité.
- **Pour la lever** : résoudre le défi (JavaScript, cookie) depuis un client qui l'exécute.

## 4. Faits confirmés qui portent le dossier

- **Base légale** : Corporations Act 2001, s 1274, corps lu dans l'édition du 2026-09-19 :
  « ASIC must, subject to this Act, keep such registers as it considers necessary in such
  form as it thinks fit » ; le même texte ouvre l'inspection des documents déposés.
- **Identifiants** : ACN 9 chiffres, ABN 11 chiffres ; modulus 10 (annexe B, p. 144 du
  *ASIC Messaging Specification*) et modulus 89 (page ABR) documentés. Sur le fichier ASIC
  retéléchargé ce jour : **4 468 610 lignes, 0 ACN invalide, 2 759 312 ABN renseignés,
  0 ABN invalide**. Aucun plafond d'état dû aux identifiants.
- **Volume et licence** : ASIC Company Dataset 401 762 684 o (CSV) / 79 509 098 o (ZIP),
  CC BY 3.0 AU ; ABN Bulk Extract 2 × 502 737 384 / 502 491 387 o, CC BY 3.0 AU.
- **C1 — cadence ABN : tranchée, pas de contradiction.** La page dit « published weekly ».
  Les deux ZIP portent `last-modified` 2026-12-08T21:34:32Z et 21:36:10Z, la métadonnée
  CKAN `2026-12-08T21:36:10Z`. Le 2026-12-08 est un **mardi** : mise à jour hebdomadaire du
  mardi, cohérente. Reste non vérifié : la fraîcheur du **contenu** XML (fichier non ouvert).

## 5. Plafond d'état : `documented`, et rien de plus

Le contrat ne nomme pas d'état supérieur et n'en autorise aucun par analogie. Les critères
écrits sont remplis : opérateur nommé (ASIC), base légale citée (s 1274), clés de contrôle
publiées et validées à l'échelle du fichier, volume mesuré, licence de réutilisation écrite
(CC BY 3.0 AU). Ce qui manque pour aller plus loin n'est pas nommé dans le contrat ; le
maillon 3 ne doit donc pas l'inventer.

## 6. Ce que le maillon 3 ne peut pas faire

- Citer AU-S03 ou AU-S13 : aucun contenu mesuré.
- Attribuer un fait par entreprise à AU-S04 : la coquille ne rend rien.
- Ingérer en masse les pages ASIC : réutilisation soumise à permission écrite. Seuls les
  deux jeux CC BY 3.0 AU le permettent, avec attribution.
- Écrire sur les personnes physiques (administrateurs) : Privacy Act 1988 non traité ici.
- Donner un volume du registre ABN : 4 468 610 est le fichier ASIC, pas le registre ABN.
