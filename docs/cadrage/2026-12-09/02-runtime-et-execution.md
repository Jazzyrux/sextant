# 02 — Runtime, exécution et preuve du résultat

**Cadrage du 9 décembre 2026.** Code audité : `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Cette note donne des instructions de réalisation ; la PR de cadrage ne corrige aucun code.

## Objectif et responsabilités

**P000 : rendre démontrable un cycle ATLAS complet, de l'observation sourcée à une décision puis à son résultat, sur le socle Sextant existant.** Ce chantier garantit que l'exécution et son reçu disent la vérité. Une fin de processus, une fiche générée et un résultat métier validé sont trois états distincts.

La fonction **PLATFORM/runtime** réalise les corrections et la composition des services. **QA** vérifie les scénarios négatifs et la reprise. **DATA** fournit les observations versionnées. **PRODUIT** définit le résultat attendu du pilote. **FINOPS** définit l'enveloppe mesurable. Le pilotage arbitre les dépendances et accepte les preuves ; l'auteur d'une correction ne s'attribue pas seul son verdict final.

## Socle à conserver

Conserver la séparation web/StarNet/pipeline, la file SQLite, les adaptateurs command/HTTP/builtin, les équipes, horaires, pauses et plafonds de concurrence. Ces éléments existent et donnent une base utile. Les [32 tests runtime exécutés](annexes/audit-runtime.md) passent sur la version auditée. Les compléter sur leurs angles morts ; ne pas remplacer le runtime pour éviter de corriger ses garanties.

## Défauts établis

| Référence | Observation reproduite | Conséquence |
| --- | --- | --- |
| RT-01 | `process.exit(7)` donne job `done`, run `succeeded`, code 7. | Échec enregistré comme succès. |
| RT-02 | Un timeout de 1 s résout avec `exitCode: 0`. | Arrêt présenté comme réussite. |
| RT-03 | Après expiration/reprise, l'ancien worker clôture le job ; le nouveau run reste `running`. | Deux exécutions peuvent contredire le reçu. |
| RT-04 | POST `/api/starnet/city/rate` rend 405 avant son handler. | Validation humaine inaccessible par ce chemin. |

Ces résultats figurent dans [les preuves](preuves/audit-runtime-resultats.json) et se reproduisent avec [le diagnostic local](preuves/reproduire-runtime.mjs). Les causes sont [la résolution du processus](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L124-L166), [le succès systématique du scheduler](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/scheduler.mjs#L86-L108), [la clôture sans contrôle du propriétaire courant](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/db.mjs#L454-L515) et [l'ordre des routes](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/server.mjs#L249-L428).

Deux autres écarts interdisent d'assimiler activité et progrès. La boucle d'évolution appelle [« gain » le nombre de lignes encore manquantes](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/coverageSignal.js#L78-L112), puis promeut un SKILL sans mesure avant/après. Le chemin [driveCity](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/migrations/driveCity.mjs#L220-L258) produit une fiche de 180 mots sans outil : ce résultat est une synthèse, pas une mission exécutée.

## Ordre de réalisation imposé à Freebuff

### P0 — Supprimer les fausses preuves

**1. Corriger RT-01/02 dans un lot cohérent.** Succès seulement pour une sortie 0 sans timeout ni annulation. Conserver les motifs `failed`, `timed_out`, `cancelled` et l'erreur de démarrage. Le scheduler défend aussi ce contrat. L'arrêt doit traiter les descendants ; le nom actuel `killTree` ne constitue pas cette garantie.

**2. Corriger RT-03.** Le bail par défaut est de [120 secondes](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/scheduler.mjs#L15-L35), contre [240–300 secondes](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/config/runtime.json#L1-L43) pour les harnesses. Ajouter un renouvellement borné et une génération d'exécution vérifiée atomiquement. Refuser toute clôture obsolète, journaliser ce refus et rendre idempotents les effets métier. Éviter le simple allongement du délai, qui laisse le défaut de propriété intact.

**3. Réparer RT-04.** Tester la route HTTP réellement appelée par le cockpit, avec identité et origine contrôlées. Le verdict doit viser un run existant et son résultat, et laisser une trace. Un test de fonction interne ne suffit pas.

**4. Réparer la sémantique des mesures.** Renommer la dette de couverture en manque détecté ; distinguer proposition de correction, correction exécutée, gain comparé et promotion validée. Classer les résultats : fiche, acquisition, transformation, décision, opération. Aucun total ne fusionne ces catégories.

### P1 — Faire fonctionner le pilote

**5. Inventorier puis composer l'environnement.** Le [watchdog](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/scripts/watchdog.mjs#L30-L71) supervise trois services, sans scheduler ni harness externe. La [configuration](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/config/runtime.json) référence `starnet-harness/`, absent du clone et ignoré ; cela ne prouve pas son absence sur la station du propriétaire. Identifier versions, stockage, processus et endpoints réels avant toute reconstruction. Produire une procédure de démarrage, d'arrêt et de reprise de l'ensemble nécessaire au pilote.

**6. Ajouter le contrat minimal de tâche.** Chaque tâche relie observation/version, décision, mandat, capacité appelée, plafond de coût/durée, idempotency key, résultat attendu et preuve. Transmettre uniquement les secrets nécessaires ; l'adaptateur actuel [hérite de tout l'environnement](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L69-L76). Mesurer les coûts réellement observables et marquer les autres inconnus. Respecter les autorisations déjà accordées ; l'absence de permission pour une nouvelle action engageante reste explicite.

### P2 — Transférer et étendre

Seulement après recette, transférer le même cycle à un second cas avec peu de code spécifique. Dimensionner concurrence et équipes à partir de durée, coût, reprises et qualité mesurés. Une nouvelle équipe doit hériter des garanties acquises.

## Critères de sortie et dépendances

**Recette code :** les quatre reproductions négatives ne produisent plus les symptômes ; crash, timeout, annulation, doublon et reprise ont un verdict attendu. **Recette environnement :** même SHA identifié, services requis présents, job après redémarrage, aucun double effet. **Recette utilisateur :** partir d'une observation, suivre la décision, voir le résultat et son verdict, comprendre un refus réel. Appliquer [la recette commune](07-livraison-et-recette.md).

Dépendances : contrat de données, parcours pilote et vocabulaire des états fournis par les autres chantiers. Une dépendance manquante bloque la capacité concernée, pas l'affichage honnête de l'existant.

## Décisions et hors périmètre

P0 bloque toute augmentation de l'autonomie et tout comptage de succès non corrigé. Conserver les résultats historiques, les qualifier et invalider ceux qui ne sont pas prouvables ; ne pas les réécrire silencieusement. Les refontes visuelles, nouveaux pays, multiplication de cellules et apprentissage massif restent hors de ce lot. Aucun déploiement distant ni activité payante n'est attesté par cette note.
