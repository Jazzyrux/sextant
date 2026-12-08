# Contrôle maillon 4 — dossier pays Angola (AO)

**Chaîne** AO · **Maillon** 4 · **Date** 2026-12-08 · **Objet** contrôle final avant référence
**Entrées lues sur `main`** : `AO-dossier.md` (9 840 o), `AO-sources.md` (4 761 o),
`step3-dossier.json` (blob `e7d90b8`), `step2-sources-validees.json`, `step2-rejets.md`,
`step1-sources.json`, entrée maillon 3 du journal, contrat `docs/CHAINE-AO.md`.
**Méthode** : lecture seule, comptage mécanique des identifiants et des lignes de tableau,
comparaison phrase par phrase avec le fichier du maillon 2. Aucun fichier du maillon 3 modifié.

## Résultats

| # | Contrôle | Résultat | Constat | Correction |
|---|---|---|---|---|
| 1 | Identifiants cités = les 19, aucun interdit en preuve | **VERT** | 120 occurrences `AO-Sxx` dans le dossier : 19 ids autorisés en preuve (§2 à §8), 0 id interdit hors tableau d'exclusion. Les 8 interdits (S03, S08, S12, S20, S21, S22, S25, S27) n'apparaissent qu'au §9, tableau des sources écartées. `step3-dossier.json` : 0 id interdit dans `claims`. | — |
| 2 | Chaque affirmation (AF-01 → AF-31) a une source listée | **ORANGE** | 31/31 affirmations du JSON ont ≥ 1 source, et toutes ces sources sont dans les 19 lignes de `AO-sources.md`. Aucune affirmation sans source. Les seules lignes du dossier sans crochet sont l'en-tête, les 3 puces de périmètre du §1 (déclarées « métadonnée de chaîne, pas une source ») et les en-têtes de tableaux. **Écart** : §2 affirme que « IRN » est une entité portugaise ; `[AO-S23]` ne porte que l'absence de résolution du nom. | K1, K2, K3 |
| 3 | Aucun volume du registre, aucun chiffre de contrôle | **VERT** | « 75 733 observations » n'apparaît qu'au §4, qualifié de « mesure historique, pas le registre d'aujourd'hui ». « 12 résultats SONANGOL » est qualifié de « fiches trouvées, pas un volume » (§4), et « nombre de fiches, jamais un volume » dans la ligne AO-S02. Aucun chiffre de contrôle NIF ou matrícula : `check_digit: unknown` partout, aucun algorithme affirmé. `3 118 784 o` est une taille de PDF, pas un volume de registre. | — |
| 4 | État ≤ `catalogued`, conditions de montée cohérentes | **VERT** | Dossier §7 et JSON : `state: catalogued`, `state_ceiling_reached: true`. Le contrat (`docs/CHAINE-AO.md` §4) plafonne à `catalogued` quand la clé de contrôle n'est pas documentée : la condition 1 du dossier (algorithme NIF ou validation AGT) est exactement ce plafond. Les 6 conditions sont tenues par les sources citées : AGT en maintenance [S13], structure de matrícula absente [S02, S04], volume absent [S07], aucune autorisation écrite [S05, S06], couverture et débit non testés [S02], DSE muette [S20 non citée, §9]. | — |
| 5 | Éléments non testés toujours marqués | **VERT** | Les deux PDF (REMPE 2019 [S15], Diário da República [S11]), la validation du NIF par l'AGT [S13], DSE, Imprensa Nacional et `gue.minjusdh` sont marqués « non testé » au §5, et repris au §7 (point 6) et au §9. Le JSON les porte dans `unverified`. Aucun d'eux n'est présenté comme faux ni comme prouvé. | — |
| 6 | 19 lignes avec URL, fait prouvé, code HTTP, date de test | **VERT** | 19 lignes de données (`| AO-Sxx | url | fait | code | test | limite |`), 8 lignes d'exclusion à 2 colonnes. 19/19 ont une URL `http(s)://`, un fait dans « Ce qu'elle prouve », un code à 3 chiffres (000 compris) et un horodatage ISO UTC du 2026-12-08. | — |
| 7 | Comptes concordants : 31 / 19 / 11 / 3 | **ORANGE** | JSON : 31 `claims`, 19 `sources_cited`, 11 `unverified`, 3 preuves d'absence ; `AO-sources.md` : 19 lignes citables ; dossier : « 19 sources » (§5, §9) et « trois sources » d'absence (§8). **Écart** : le dossier ne dit jamais 31 affirmations ni 11 points non vérifiés. Il montre 7 des 11 points au §5 et 3 autres en prose (§2, §4, §7), mais l'entité `DNIRN` (11e point) est absente du dossier. | K6 |
| 8 | Aucune donnée inventée, aucune citation fabriquée | **ORANGE** | Aucun exemple fictif, aucun montant, aucun texte juridique absent des entrées. Deux défauts de citation : §6 donne « © Copyright 2026 \| Todos os direitos reservados » alors que la chaîne consignée est « © Copyright 2026 \| GUE \| Todos os direitos reservados » (mot « GUE » retiré d'une citation) ; la citation OKFN « not openly licensed » est une paraphrase de « not openly licenced ». Un ajout non tenu par le maillon 2 : §4 « l'acte lu ne contient ni bilan ni donnée financière ». | K4, K5 |
| 9 | Sources rejetées seulement dans les tableaux d'exclusion | **VERT** | Les 8 ids écartés figurent au §9 du dossier et dans le tableau d'exclusion de `AO-sources.md`, jamais en crochet de preuve, jamais dans `claims`, `usable_for_dossier` ou `proven_facts`. AO-S20, S21, S22 y sont explicitement dits « échecs réseau datés, pas des preuves d'inexistence ». | — |

**Résultat** : 6 verts, 3 oranges, 0 rouge. Aucun contrôle rouge : le dossier n'affirme pas un
volume, un chiffre de contrôle ou un état supérieur à ce que disent les sources.

**Règle appliquée** : quand un écart existe, c'est le dossier qui a tort, jamais la source.
Les trois oranges portent sur des phrases ajoutées par le maillon 3, pas sur des faits
mesurés au maillon 2.

## Corrections à faire

Chaque correction donne le fichier et la phrase exacte à changer. Aucune n'est appliquée ici :
elles touchent toutes une phrase du maillon 3 et deux d'entre elles changent une affirmation
(`AF-10`) ou une citation ; l'arbitrage revient à Jules.

**K1 — défaut de source sur « IRN » (contrôle 2) — `chain/AO/dossier/AO-dossier.md`, §2.**
Phrase à changer : « **Aucun hôte `irn.gov.ao` n'existe** : « IRN » est une entité portugaise, pas angolaise [AO-S23]. Ce sigle n'est pas employé pour l'Angola ici. »
Remplacer par : « **Aucun hôte `irn.gov.ao` n'existe** : le nom ne résout pas, deux passes [AO-S23]. Ce sigle n'est pas employé ici. »
Tenue par le maillon 2 (AO-S23 : « aucun hôte irn.gov.ao ; preuve négative rejouée »). Non appliquée : la même phrase est une affirmation du JSON (K3), et corriger le texte seul désynchronise les deux sorties.

**K2 — même défaut, §8 — `chain/AO/dossier/AO-dossier.md`.**
Phrase à changer : « **Aucun hôte `irn.gov.ao`** : « IRN » ne s'applique pas à l'Angola [AO-S23]. »
Remplacer par : « **Aucun hôte `irn.gov.ao`** : le nom ne résout pas, deux passes [AO-S23]. »

**K3 — affirmation à réécrire (contrôle 2) — `chain/AO/step3-dossier.json`, `AF-10`.**
Phrase à changer : « "claim":"Aucun hote irn.gov.ao n'existe ; IRN n'est pas une entite angolaise." »
Remplacer par : « "claim":"Aucun hote irn.gov.ao ne resout pas (000, deux passes)." »
Arbitrage : cette réécriture change une affirmation, elle n'est pas purement mécanique.

**K4 — citation altérée (contrôle 8) — `chain/AO/dossier/AO-dossier.md`, §6.**
Phrase à changer : « **GUE** : aucune licence ; « © Copyright 2026 | Todos os direitos reservados » [AO-S05]. »
Remplacer par : « **GUE** : aucune licence ; pied de page « © Copyright 2026 | GUE | Todos os direitos reservados » [AO-S02, AO-S05]. »
La chaîne complète est consignée au maillon 1 sous AO-S02 ; AO-S05 ne porte que « todos os direitos reservados ». Correction hors maillon 2 : à valider par Jules.

**K5 — absence non mesurée (contrôle 8) — `chain/AO/dossier/AO-dossier.md`, §4.**
Phrase à changer : « **Comptes annuels** : l'acte lu ne contient ni bilan ni donnée financière [AO-S04]. »
Remplacer par : « **Comptes annuels** : l'acte tel que décrit par le maillon 2 ne liste ni bilan ni donnée financière [AO-S04]. »
Ni le maillon 1 ni le maillon 2 ne consignent cette absence ; le maillon 3 n'a pas eu accès à la page. À arbitrer : garder la formulation prudente ou retirer la phrase.

**K6 — comptes du dossier incomplets (contrôle 7) — `chain/AO/dossier/AO-dossier.md`, §5.**
Phrase à changer : « - **Non testé, à ne pas lire comme faux** : » (liste de 5 puces).
Remplacer par la même phrase suivie d'une ligne de synthèse : « - **Onze points non vérifiés au total** (`step3-dossier.json`, `unverified`) : les deux PDF, la validation du NIF par l'AGT, la clé de contrôle, le volume, la couverture avant 2015, les limites de débit, le contenu de la DSE, celui de l'Imprensa Nacional, le statut de `gue.minjusdh`, et l'existence de l'entité DNIRN. »
Le dossier ne nomme aujourd'hui que 10 des 11 points ; `DNIRN` manque.

## Verdict

**Utilisable après corrections.** L'état `catalogued` est confirmé et plafonné par le contrat.
Trois corrections de forme et de source, une de complétude. Aucune ne change l'état du pays,
aucune ne touche un fait mesuré.

Corrections que seul Jules peut arbitrer : **K3** (réécriture de `AF-10`), **K4** (citation
complète à rétablir, la chaîne exacte venant du maillon 1 et non du maillon 2), **K5**
(absence non consignée : garder ou retirer la phrase), **K6** (ajout d'une ligne de synthèse
sur les 11 points non vérifiés).
