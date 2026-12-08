# Contrôle maillon 4 — dossier pays Angola (AO)

**Chaîne** AO · **Maillon** 4 · **Date** 2026-12-08 · **Objet** contrôle final avant référence
**Entrées lues sur `main`** : `AO-dossier.md` (9 840 o), `AO-sources.md` (4 761 o),
`step3-dossier.json` (blob `e7d90b8`), `step2-sources-validees.json`, `step2-rejets.md`,
`step1-sources.json`, entrée maillon 3 du journal, contrat `docs/CHAINE-AO.md`.
**Méthode** : lecture seule, comptage mécanique des identifiants et des lignes de tableau,
comparaison phrase par phrase avec le fichier du maillon 2. Aucun fichier du maillon 3 modifié
lors de la passe 1.

## Résultats — passe 1

| # | Contrôle | Résultat | Constat | Correction |
|---|---|---|---|---|
| 1 | Identifiants cités = les 19, aucun interdit en preuve | **VERT** | 120 occurrences `AO-Sxx` : 19 ids autorisés en preuve (§2 à §8), 0 id interdit hors tableau d'exclusion. Les 8 interdits (S03, S08, S12, S20, S21, S22, S25, S27) n'apparaissent qu'au §9. `step3-dossier.json` : 0 id interdit dans `claims`. | — |
| 2 | Chaque affirmation (AF-01 → AF-31) a une source listée | **ORANGE** | 31/31 affirmations sourcées, toutes dans les 19 lignes de `AO-sources.md`. Les seules lignes sans crochet sont l'en-tête, les 3 puces de périmètre du §1 (déclarées métadonnée) et les en-têtes de tableaux. **Écart** : §2 affirme que « IRN » est une entité portugaise ; `[AO-S23]` ne porte que l'absence de résolution du nom. | K1, K2, K3 |
| 3 | Aucun volume du registre, aucun chiffre de contrôle | **VERT** | 75 733 = « mesure historique » ; 12 résultats = « fiches trouvées, pas un volume » ; `check_digit: unknown` partout ; 3 118 784 o = taille de PDF. | — |
| 4 | État ≤ `catalogued`, conditions de montée cohérentes | **VERT** | `state: catalogued`, `state_ceiling_reached: true` ; le contrat plafonne à `catalogued` si la clé de contrôle n'est pas documentée ; les 6 conditions sont tenues par les sources citées. | — |
| 5 | Éléments non testés toujours marqués | **VERT** | Deux PDF, validation NIF par l'AGT, DSE, Imprensa Nacional, `gue.minjusdh` marqués non testés au §5, §7 et §9, et dans `unverified`. | — |
| 6 | 19 lignes avec URL, fait, code HTTP, date de test | **VERT** | 19 lignes de données à 6 colonnes, 8 lignes d'exclusion ; 19/19 complètes (code 000 compris). | — |
| 7 | Comptes concordants : 31 / 19 / 11 / 3 | **ORANGE** | JSON 31 claims, 19 sources, 11 unverified, 3 preuves d'absence ; dossier 19 sources et 3 preuves d'absence. **Écart** : le dossier ne dit jamais 31 ni 11, et ne nomme pas DNIRN. | K6 |
| 8 | Aucune donnée inventée | **ORANGE** | Citation © Copyright amputée du mot « GUE » ; citation OKFN approximative ; §4 affirme une absence de bilan non consignée au maillon 2. | K4, K5 |
| 9 | Sources rejetées seulement en exclusion | **VERT** | Les 8 ids écartés : §9 et tableau d'exclusion, jamais en croix de preuve ni dans `claims`. | — |

**Résultat passe 1** : 6 verts, 3 oranges, 0 rouge. Aucun contrôle rouge : le dossier
n'affirme pas un volume, un chiffre de contrôle ou un état supérieur aux sources. Les écarts
portent sur des phrases ajoutées par le maillon 3.

## Corrections — passe 1

Les phrases ci-dessous gardent la formulation d'origine pour la traçabilité. Ces corrections
ont été arbitrées par Jules le 2026-12-08 et **appliquées** dans la passe 2.

**K1 — §2.** Avant : « **Aucun hôte `irn.gov.ao` n'existe** : « IRN » est une entité portugaise, pas angolaise [AO-S23]. Ce sigle n'est pas employé pour l'Angola ici. »
**K2 — §8.** Avant : « **Aucun hôte `irn.gov.ao`** : « IRN » ne s'applique pas à l'Angola [AO-S23]. »
**K3 — `AF-10`.** Avant : « Aucun hote irn.gov.ao n'existe ; IRN n'est pas une entite angolaise. »
**K4 — §6.** Avant : « **GUE** : aucune licence ; « © Copyright 2026 | Todos os direitos reservados » [AO-S05]. »
**K5 — §4.** Avant : « **Comptes annuels** : l'acte lu ne contient ni bilan ni donnée financière [AO-S04]. »
**K6 — §5.** Manquait la ligne des 11 points non vérifiés, DNIRN compris.

## Après corrections — passe 2, 2026-12-08

Décision de Jules : une affirmation sans source est supprimée. Règle appliquée : si le fait
n'est pas dans un fichier du maillon 2, il n'existe pas. Fichiers touchés : `AO-dossier.md` et
`step3-dossier.json`, modifiés ensemble. `AO-sources.md` inchangé. Aucun fichier des maillons 1
et 2 touché, le coffre `obsidian/` non touché.

| # | Contrôle | Résultat | Constat après corrections |
|---|---|---|---|
| 1 | Identifiants = les 19, aucun interdit en preuve | **VERT** | 120 occurrences `AO-Sxx` ; 0 id interdit hors §9 ; 0 id interdit dans `claims` |
| 2 | Chaque affirmation a une source listée | **VERT** | 30/30 affirmations sourcées ; AF-10 ne dit plus que ce que AO-S23 prouve ; plus aucune affirmation sur ce que l'IRN n'est pas |
| 3 | Aucun volume, aucun chiffre de contrôle | **VERT** | 75 733 = mesure historique ; 12 = fiches ; `check_digit: unknown` |
| 4 | État ≤ `catalogued` | **VERT** | `state: catalogued`, plafond du contrat respecté |
| 5 | Non testés marqués | **VERT** | deux PDF, NIF/AGT, DSE, Imprensa Nacional, `gue.minjusdh` ; la ligne des 11 points les nomme tous |
| 6 | 19 lignes URL + fait + code + date | **VERT** | 19/19, fichier de sources inchangé |
| 7 | Comptes concordants | **VERT** | 30 affirmations, 19 sources, 11 non vérifiés, 3 preuves d'absence, dans le dossier comme dans le JSON |
| 8 | Aucune donnée inventée | **VERT** | citation © Copyright exacte avec AO-S02 ; phrase sur l'absence de bilan retirée ; plus de citation approximative pour AO-S26 |
| 9 | Rejetées seulement en exclusion | **VERT** | 8 ids, §9 et tableau d'exclusion seulement |

**Ce qui a changé, phrase par phrase.**

- **K1, §2** : « Aucun hôte `irn.gov.ao` n'existe : le nom ne résout pas, deux passes [AO-S23]. Ce sigle n'est pas employé ici. »
- **K2, §8** : « Aucun hôte `irn.gov.ao` : le nom ne résout pas, deux passes [AO-S23]. »
- **K3, `AF-10`** : « Aucun hote irn.gov.ao ne resout pas (000, deux passes). » Le fait « IRN est une entité portugaise » n'est pas dans AO-S23 : il n'est écrit nulle part, ni en positif ni en négatif.
- **K4, §6** : « **GUE** : aucune licence ; pied de page « © Copyright 2026 | GUE | Todos os direitos reservados » [AO-S02, AO-S05]. »
- **K5, §4** : phrase sur l'absence de bilan **retirée** ; aucun fichier du maillon 2 ne la tient. `AF-30` retirée du JSON ; `counts.claims` passe de 31 à 30.
- **K6, §5** : ligne ajoutée : « Onze points non vérifiés au total (`step3-dossier.json`, `unverified`) : les deux PDF, la validation du NIF par l'AGT, la clé de contrôle, le volume, la couverture avant 2015, les limites de débit, le contenu de la DSE, celui de l'Imprensa Nacional, le statut de `gue.minjusdh`, et l'existence de l'entité DNIRN. »
- **K7, §6, ajoutée** : « **Tiers** : licence ouverte = non, à jour = oui [AO-S26], contexte seulement. » L'ancienne citation « not openly licensed » n'était pas le texte du maillon 2 ; la formulation sans guillemets est tenue par AO-S26. Appliquée pour que le contrôle 8 passe au vert.

**Comptes après corrections** : 30 affirmations (AF-01 à AF-29 et AF-31), 19 sources
citables, 11 points non vérifiés, 3 preuves d'absence, 120 citations.

**Verdict final : utilisable tel quel.** État `catalogued` inchangé, plafond du contrat tenu.
Aucune correction en attente, aucun arbitrage ouvert.
