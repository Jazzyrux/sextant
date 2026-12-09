---
id: "DESIGN-EXISTANT"
title: "État constaté de Sextant et limites"
type: "audit_statique"
statut: "constat_date"
date_creation: "2026-12-09"
---

# État constaté de Sextant et limites

Audit ciblé du dépôt Jazzyrux/sextant au commit 495410860efe49a7823328215f5bdf905ec36b82, le 2026-12-09. Méthode : lecture statique du code et des sources de conception. Le socle de publication a ensuite intégré les changements de main au commit 87a5dcd63a6d113c36dda5170de5ee617d09f9dc ; les références techniques ci-dessous restent épinglées au commit audité.

## Ce qui est présent et ce qui reste à établir

### 1. Application et globe composés

**Constat :** Vues, scène, recherche, catalogue, contrôles, données et outils sont assemblés par createStandaloneApplication.

**Limite :** Application non lancée dans cet audit ; configuration et expérience déployée non vérifiées.

- [src/standalone/application.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/standalone/application.js#L23-L105) — Composition de l’application.

Tâches de rapprochement :

- [V02-E01-T01-S01](../volumes/02-conception/taches/V02-E01-T01-S01.md)

### 2. Cockpit ATLAS de lecture

**Constat :** Quatre espaces observations, capacités, projets et engagements sont construits à partir de fichiers.

**Limite :** La mission versionnée est une proposition ; registre livré vide ; aucune exécution commerciale démontrée ici.

- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L213-L270) — Construction des quatre espaces.
- [data/atlas/engagements.json](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/data/atlas/engagements.json#L1-L6) — Registre livré vide.

Tâches de rapprochement :

- [V01-E05-T01-S01](../volumes/01-vision/taches/V01-E05-T01-S01.md)
- [V01-E04-T01](../volumes/01-vision/taches/V01-E04-T01.md)

### 3. Matérialisation et lecture géographique CKAN

**Constat :** Ingestion SQLite transactionnelle, tables de couches et de points, index, filtres et pagination bornée.

**Limite :** Remplacement de l’état courant ; historique métier et validité à date non apportés par ce seul module.

- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L117-L134) — Transaction et remplacement.
- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L309-L370) — Filtres, limite SQL et pagination.

Tâches de rapprochement :

- [V02-E04-T01](../volumes/02-conception/taches/V02-E04-T01.md)

### 4. Écriture du carnet sur deux backends

**Constat :** Sélection PostgreSQL ou SQLite selon configuration, avec upsert PostgreSQL par lots.

**Limite :** Parité des règles de fusion non acquise ; backend actif et import réel non vérifiés.

- [services/starnet/agents/pgStore.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L10-L32) — Limites de parité et sélection.
- [services/starnet/agents/pgStore.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/pgStore.mjs#L139-L181) — Upsert par lots.

Tâches de rapprochement :

- [V02-E04-T02-S02](../volumes/02-conception/taches/V02-E04-T02-S02.md)
- [V02-E05-T02-S02](../volumes/02-conception/taches/V02-E05-T02-S02.md)

### 5. Hub de requêtes et de couches

**Constat :** Routes de catalogue, couches et requêtes, registre externe, accès SQLite de lecture.

**Limite :** La route /query auditée refuse kind postgres malgré un adaptateur séparé et une documentation différente ; capacités de production à reproduire.

- [services/hub/server.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L120-L129) — Accès SQLite.
- [services/hub/server.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/server.mjs#L672-L709) — Routes couches et query.
- [services/hub/postgres.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/hub/postgres.mjs#L96-L106) — Adaptateur PostgreSQL séparé.

Tâches de rapprochement :

- [V02-E03-T03-S02](../volumes/02-conception/taches/V02-E03-T03-S02.md)

### 6. Affichage de couches et positions estimées

**Constat :** Chargement de points, sélection du niveau géographique et comptage des positions estimées.

**Limite :** Centroïdes et points précis ne sont pas équivalents ; lastUpdate indique une tentative locale.

- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L14-L20) — Sémantique du centroïde.
- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L149-L163) — Date de dernière tentative.
- [src/layers/atlas/index.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/src/layers/atlas/index.js#L247-L255) — Positions estimées.

Tâches de rapprochement :

- [V02-E02-T03-S01](../volumes/02-conception/taches/V02-E02-T03-S01.md)
- [V02-E02-T01-S02](../volumes/02-conception/taches/V02-E02-T01-S02.md)

### 7. Micro-agents avec périmètre de compte

**Constat :** Requêtes et opérations du store filtrées par account ; carnet exposé par une façade de recherche.

**Limite :** Le compte courant vient de l’instance de facturation ; l’authentification multi-utilisateur complète n’est pas démontrée.

- [services/starnet/agents/micro.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/micro.js#L294-L319) — Filtrage account.
- [services/starnet/providers/businesses.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/providers/businesses.js#L573-L598) — Résolveur et façade de lecture.

Tâches de rapprochement :

- [V02-E01-T03-S01](../volumes/02-conception/taches/V02-E01-T03-S01.md)

### 8. Protection d’accès pour un opérateur

**Constat :** Contrôle public optionnel, hash scrypt, session et exigences TLS déclarées dans le middleware.

**Limite :** Ce module se déclare mono-opérateur ; activation et configuration de l’instance non vérifiées.

- [server/security/publicAccess.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/server/security/publicAccess.js#L10-L21) — Périmètre mono-opérateur.
- [server/security/publicAccess.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/server/security/publicAccess.js#L135-L163) — Activation et validation des identifiants configurés.

Tâches de rapprochement :

- [V02-E01-T01-S02](../volumes/02-conception/taches/V02-E01-T01-S02.md)
- [V02-E03-T03-S03](../volumes/02-conception/taches/V02-E03-T03-S03.md)

## Contrôles encore ouverts

### Identifier l’instance réellement utilisée

Commit lancé, commande de service, configuration expurgée, bases de référence et capture du parcours utile. Ne pas transmettre de secrets.

- [V02-E01-T01](../volumes/02-conception/taches/V02-E01-T01.md)

### Réconcilier le hub PostgreSQL

Résultat reproductible de /api/v1/query sur une connexion PostgreSQL isolée et commit exact du serveur.

- [V02-E03-T03-S02](../volumes/02-conception/taches/V02-E03-T03-S02.md)

### Prouver la parité des imports

Jeu contradictoire de sources et rapport avant/après portant valeurs, provenance, alias, doublons et annulation.

- [V02-E04-T02-S02](../volumes/02-conception/taches/V02-E04-T02-S02.md)
- [V02-E05-T02-S02](../volumes/02-conception/taches/V02-E05-T02-S02.md)

### Établir la première mission exécutée

Dossier de mission accepté avec mandat, capacité vérifiée, chronologie des engagements et résultat. Un fichier proposal ou une capture du cockpit ne suffit pas.

- [V01-E04-T01](../volumes/01-vision/taches/V01-E04-T01.md)
- [V01-E06-T02](../volumes/01-vision/taches/V01-E06-T02.md)

## Limites de cet audit

- Audit ciblé, pas revue exhaustive du dépôt ni certification de sécurité.
- Le fonctionnement des API et les droits ou secrets effectivement configurés ne sont pas inspectés.
- Les chiffres historiques de migration restent des déclarations documentaires, non des mesures reproduites ici.
- Les corrections alimentent un backlog prévu ; aucune tâche d’implémentation n’est déclarée terminée.

Le passage de 4954108 à 87a5dcd a été comparé : les changements observés portent sur les apprentissages du coffre et trois feuilles de style. Les fichiers techniques cités ici n’étaient pas modifiés dans cet intervalle. Cette comparaison ne vérifie pas les instances en cours d’exécution.
