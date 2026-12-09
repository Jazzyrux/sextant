# Audit technique ATLAS / StarNet — runtime et exploitation

Audit du code `Jazzyrux/sextant`, SHA `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Inspection et reproductions le 9 décembre 2026 UTC, Node `v24.22.3`. Aucune modification du code source, aucun appel à un modèle payant, aucune lecture de secrets, aucune manipulation des données métier. Les services testés sont des processus locaux temporaires.

## Conclusion structurante

Il existe une vraie base technique : séparation globe/API StarNet/pipeline, files SQLite, adaptateurs command/http/builtin, contraintes d'équipe et de plages horaires, mémorisation sourcée, plusieurs workflows. Mais l'exécution ne produit pas encore une vérité suffisamment fiable pour piloter une entreprise d'agents : un sous-processus en erreur est marqué réussi, un timeout devient code zéro, un ancien worker peut clôturer le travail repris par un autre, et la route de notation humaine est masquée par une route précédente. La suite runtime reste pourtant verte (32/32).

**P000 recommandée : rendre la chaîne demande → exécution → résultat → preuve → validation fiable et démontrable sur un seul cas réel.** Le nombre de cellules, de pages, de skills ou de tests ne remplace aucune de ces garanties. Les défauts ci-dessous bloquent l'augmentation de l'autonomie et la présentation de runs comme succès métier.

## Résultats reproduits, prioritaires

### RT-01 / P0 — Un processus qui échoue est enregistré comme réussi

`runCommand` appelle `finish(null, code)` sur l'événement `close`. `finish` ne rejette que si `error` est non nul ; il ignore donc le code de sortie non nul. Le scheduler considère toute promesse résolue comme `ok: true` et le store écrit `done` / `succeeded`.

- Reproduction réelle : commande Node `process.exit(7)`.
- Résultat : `jobStatus: done`, `runStatus: succeeded`, `exitCode: 7`.
- Risque concret : retry absent, fausse clôture, comptages de succès erronés ; une dépendance manquante peut ainsi être présentée comme une tâche terminée.
- Correction attendue : succès uniquement pour sortie 0, sans signal d'arrêt ni timeout ; les autres issues conservent leur motif et entrent dans le circuit d'échec/reprise. Le scheduler doit défendre également son contrat, sans supposer que tous les adaptateurs sont corrects.
- Recette : exit 0 réussi, exit 7 échoué/repris selon enveloppe, erreur de spawn échouée, signal/timeout/cancel distincts, preuve métier requise séparément de la seule fin du processus.

Sources : [harness.mjs L124-L166](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L124-L166), [scheduler.mjs L86-L108](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/scheduler.mjs#L86-L108), [db.mjs L475-L515](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/db.mjs#L475-L515).

### RT-02 / P0 — Un timeout est également converti en succès

Même racine que RT-01, mais symptôme distinct : `timedOut` est posé, le processus est tué, l'événement `close` arrive avec code `null`; `finish(null, null)` résout avec `exitCode: 0`.

- Reproduction : processus restant actif, délai configuré 1 000 ms.
- Résultat : promesse résolue, `exitCode: 0`, durée mesurée 1 005 ms dans le script de preuve.
- Recette : timeout → statut timeout/failed et motif conservé ; annulation demandée → cancelled ; aucun des deux ne produit un reçu de succès. Tester aussi un signal déjà interrompu avant démarrage.
- Attention complémentaire : `killTree` ne tue que le processus enfant direct, pas un groupe de descendants ; le nom est plus fort que l'implémentation. L'arrêt de sous-processus descendants demande une stratégie explicite selon l'OS.

Source : [harness.mjs L79-L91 et L124-L166](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L79-L166).

### RT-03 / P0 — Baux sans renouvellement ni clôture protégée

Le scheduler attribue par défaut des baux de 120 secondes. Les adaptateurs configurés disposent de 240 ou 300 secondes. Aucun heartbeat de bail n'est appelé dans le scheduler. `recoverExpired` remet le job en file (si tentatives restantes), alors que l'ancien processus peut toujours travailler. `finish` ne vérifie ni propriétaire courant, ni bail, ni relation du run courant au job avant d'écrire le résultat.

- Reproduction en base mémoire avec horloge de claim avancée : worker A prend le job, bail expiré, worker B reprend le même job ; A finit ensuite.
- Résultat : `secondClaimedSameJob: true`, job `done`, deuxième run toujours `running`.
- Ce test prouve la clôture obsolète ; le lancement de deux processus simultanés réels n'était pas nécessaire pour prouver le défaut du store.
- Recette : renouvellement ou bail couvrant la vie du run avec limites fermes ; token/génération d'exécution vérifié atomiquement à chaque clôture ; fin obsolète refusée et conservée comme événement ; opérations métier idempotentes ; test deux workers + reprise après crash.

Sources : [scheduler.mjs L15-L64](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/scheduler.mjs#L15-L64), [config/runtime.json L1-L43](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/config/runtime.json#L1-L43), [db.mjs L301-L342](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/db.mjs#L301-L342), [db.mjs L454-L515](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/db.mjs#L454-L515).

### RT-04 / P0 pour la boucle de validation — La notation humaine est inaccessible

La première route montée sur `/api/starnet` refuse toute méthode autre que GET, sauf `/produce`. Le handler POST `/api/starnet/city/rate` placé plus bas ne peut donc jamais être atteint.

- Reproduction HTTP avec `STARNET_BOOT_PROVIDERS=0`, serveur loopback éphémère, POST avec corps vide.
- Résultat : HTTP 405, « StarNet expose des lectures ; les commandes passent par les routes agents. »
- Recette : les routes de mutation reçoivent réellement leurs requêtes, valident l'identité et la demande puis rendent leur propre erreur/action ; un test HTTP appelle le chemin utilisé par l'interface, pas seulement la fonction interne.

Source : [server.mjs L249-L257 puis L370-L428](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/server.mjs#L249-L428).

## Écarts de conception importants

### RT-05 / P0 de vérité — « Gain mesuré » désigne des lignes manquantes

`signalsFromCoverage` donne à `coverageDelta` la valeur `row.missing`, donc une dette de couverture. `gate` vérifie seulement une evidence non vide, la nouveauté et `coverageDelta > 0`. `runCycle` écrit alors un SKILL d'incident générique et journalise `skill.promoted`. Aucun correctif n'est exécuté et aucun avant/après n'est comparé dans cette boucle. Le texte écrit contient littéralement `Gain mesuré : ... lignes manquantes`.

L'existence de cette boucle est réelle ; une amélioration autonome démontrée ne l'est pas. Pour la qualifier honnêtement : `gapDetected` → proposition de remédiation → exécution isolée → mesure avant/après → revue → promotion. Le défaut détecté donne une priorité de travail, pas un crédit d'amélioration.

Sources : [coverageSignal.js L78-L112](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/coverageSignal.js#L78-L112), [evolutionLoop.js L23-L48](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/evolutionLoop.js#L23-L48), [evolutionLoop.js L79-L115](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/evolutionLoop.js#L79-L115).

### RT-06 / P0 d'intégration — La recette de démarrage ne compose pas tout le système

La configuration runtime déclare trois harnesses et quatre équipes, sans ensemencer de jobs. Le harness CLI pointe vers `starnet-harness/bin/starnet.js`, dépôt externe ignoré et absent de ce clone. Le watchdog démarre seulement StarNet API, pipeline et Vite. `compose.yaml` suit ces trois services. `compose.prod.yaml`/`render.yaml` servent un seul web avec services distants optionnels. Aucun de ces chemins n'installe/démarre explicitement le scheduler ni le harness externe 8787. Le worker pipeline historique est désactivé sauf `STARNET_LEGACY_LOOPS=1`.

On ne peut donc pas déduire « agents autonomes en service » d'un `docker compose up`, du chargement du globe ni de `/health`. Un opérateur a pu lancer des services séparément ailleurs : cette vérification d'exploitation dépasse le clone et doit être exigée par inventaire des processus/endpoints/reçus. Le dépôt décrit par ailleurs des relevés locaux historiques de runs ; ils ne constituent pas un contrôle actuel de l'environnement audité.

Recette : une procédure reproductible pour web + API + pipeline + scheduler + harness + stockage, versions liées ; un job réel depuis la file jusqu'au reçu ; redémarrage puis reprise ; accès au statut depuis la même surface utilisateur. Faire l'inventaire du sidecar et des états locaux avant de reconstituer quoi que ce soit.

Sources : [config/runtime.json](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/config/runtime.json), [watchdog.mjs L30-L71](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/scripts/watchdog.mjs#L30-L71), [pipeline/server.mjs L111-L116](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/pipeline/server.mjs#L111-L116), [compose.prod.yaml](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/compose.prod.yaml), [.gitignore](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/.gitignore), [docs/STARNET.md](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/docs/STARNET.md).

### RT-07 / P0 de sémantique — « Produire » signifie ici rédiger une fiche

Le chemin `starnet-cells` / `produce` appelle `driveCity`. Son prompt demande une fiche de cellule de 180 mots, sans outil (`placed: []`, « N'appelle aucun outil »). Il est utile pour rapporter un état, mais ne coordonne aucune prestation terrain. Un livrable texte tracé prouve une génération d'une fiche, pas une mission multi-acteurs accomplie. La documentation doit annoncer ces niveaux séparément et le tableau de pilotage compter les résultats selon leur type.

Source : [driveCity.mjs L220-L258](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/migrations/driveCity.mjs#L220-L258).

### RT-08 / P1 — Health mesure la vie du web, pas l'aptitude métier

Le serveur publie toujours `ok: true` et HTTP 200, même lorsque ses probes retournent `down` ou `not-configured`. Cela peut convenir à une sonde de vie mais n'est pas un feu vert produit. La CI `deploy-image` vérifie le web et `/api/shipwrecks`, pas la chaîne mission/agents. Séparer `liveness`, readiness de chaque capacité et réussite du parcours pilote. Les informations détaillées déjà présentes dans `services` constituent un bon début.

Sources : [services/web/server.mjs L128-L152](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/web/server.mjs#L128-L152), [.github/workflows/deploy-image.yml](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/.github/workflows/deploy-image.yml).

### RT-09 / P1 avant extension d'accès — Le contrat d'autonomie ne limite pas les capacités

La file modélise équipes, horaires, priorité, tentatives et concurrence. Elle ne porte pas de budget en monnaie/tokens, de références de mandat ni de validation de résultat métier. Le command adapter hérite de tout `process.env`, contrairement à son commentaire évoquant un environnement explicite. `runBuiltin` transmet le signal mais n'applique pas son `timeoutMs`; l'adaptateur pipeline ne consomme pas ce signal et applique uniquement ses propres délais par requête. Les mandats et budgets de la vision ne sont donc pas encore des contraintes du runtime.

Évolution attendue : enveloppe du job, opérations autorisées, ressources et secrets nécessaires seulement, coûts capturés, mécanisme d'arrêt effectif, accusé et preuve validés. Ne pas introduire une usine d'autorisation pour chaque lecture ; protéger les capacités qui exécutent et dépensent.

Sources : [db.mjs schéma](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/db.mjs#L21-L97), [harness.mjs L69-L76](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L69-L76), [harness.mjs L217-L237](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harness.mjs#L217-L237), [harnesses/pipeline.mjs](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/runtime/harnesses/pipeline.mjs).

### RT-10 / P1 — Gardes inégaux et API interne à conserver privée

Le proxy front utilise un contrôle d'origine. Plusieurs providers ont des gardes same-site/owner. En revanche le handler direct `/api/starnet/produce` ne vérifie ni identité ni origine avant le traitement. Une requête de test avec `Origin: https://untrusted.example` et JSON `text/plain` invalide atteint bien sa validation métier (400, pas un refus d'accès). Aucun travail n'a été déclenché dans le test. Les recettes locales publient StarNet sur loopback, ce qui réduit l'exposition réseau ; cela ne prouve pas que tout déploiement demeure local ni que le handler est protégé. Ajouter une garde explicite aux commandes avant d'ouvrir ces API ou de relier un cockpit public. Ne pas transformer ce constat en affirmation de fuite ou d'exploitation constatée.

Sources : [server.mjs L438-L469](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/server.mjs#L438-L469), [agentServices.js](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/server/providers/agentServices.js), [compose.yaml](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/compose.yaml).

## Ce qui mérite d'être conservé

- Séparation des responsabilités web, StarNet, pipeline, registres et stockage ; aucune justification pour réécrire tout le projet.
- Schéma SQLite et requêtes paramétrées, transactions de prise en charge et journal de runs : base utile à corriger.
- Horaires, pauses et plafonds de concurrence sont codés et testés, pas seulement décrits.
- L'absence de certaines mesures est explicitée dans plusieurs read models plutôt que remplie par zéro.
- Les images et services incluent des sondes et des versions ; le système possède déjà les ingrédients d'une traçabilité déploiement.
- La suite unit utilise une découverte stable des tests dans `src`, `server`, `services`, `mcp`; la CI fait build, lint et tests. Les défauts négatifs trouvés demandent des scénarios supplémentaires, pas la suppression de cette base.

## Preuves et reproduction

Fichiers fournis au coordinateur, hors dépôt :

- `runtime_audit_repro.mjs` : reproduit RT-01, RT-02, RT-03, RT-04 ; code de sortie 1 lorsque les défauts sont encore observés.
- `runtime_audit_results.json` : sortie du script sur la version auditée.

Commandes exécutées :

```sh
node --version
node --test services/starnet/runtime/*.test.mjs
node <repertoire-des-preuves>/runtime_audit_repro.mjs <chemin-du-depot>
```

Résultats : Node 24.22.3 ; 32 tests existants, 32 pass, 0 fail ; 4 reproductions négatives confirmées. La troisième reproduction utilise une horloge simulée au niveau du store et deux identités de worker, sans attendre 120 secondes. Aucune preuve de déploiement extérieur n'est revendiquée dans cet audit. Les états historiques publiés dans `docs/STARNET.md` doivent être comparés avec la station réelle avant d'en conclure qu'ils sont actuels.

## Instruction de lot recommandée à Freebuff

1. Corriger les retours d'exécution (RT-01/02), puis verrouiller reprises et clôtures (RT-03). Un PR cohérent, scénarios négatifs obligatoires, sans refonte du cockpit.
2. Réparer et contrôler le chemin HTTP de validation (RT-04), puis un reçu utilisateur attaché à un vrai run.
3. Qualifier exactement les capacités actuelles (RT-05/07/08) : fiche, collecte, transformation, mission ; aucun compteur ne doit les fusionner.
4. Démontrer le démarrage complet avec sidecar/runtimes inventoriés et une exécution de bout en bout (RT-06), puis formaliser les budgets/mandats minimaux pour l'action suivante.
5. Débloquer l'extension seulement après preuve d'un résultat réel reproductible et d'un échec réel correctement refusé. L'expansion de pays, de skins, de cellules et de frameworks ne peut valider ces étapes à leur place.
