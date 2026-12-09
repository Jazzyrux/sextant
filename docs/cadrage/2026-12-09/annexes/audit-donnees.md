# Audit données et produit — ATLAS / Sextant

Audit en lecture du commit `a2e47abd984a15f0dc46bf48549992433dce1eb5`, le 9 décembre 2026. Ce document ne conclut pas sur une base de production distante non ouverte. Les nombres du rapport de couverture sont explicitement des mesures historiques du 29 novembre.

## Conclusion structurante

Il existe des composants utiles et substantiels : collecteurs, normalisateurs, stockage SQL, enveloppes de provenance, graphe d’entreprise, dédoublonnage, moteur nautique déterministe, vues et tests. Cependant, la garantie transversale « toute affirmation est justifiée, datée, contextualisée et reproductible » n’est pas encore tenue. Des cartes intitulées « preuve » produisent aujourd’hui une mauvaise origine, une mauvaise géographie, une stabilité historique non comparée ou une valeur censée être masquée.

**P000 proposée : rendre vraie et reproductible la chaîne connaissance → relations → possibles → étude/scénario → mission**, en commençant par les assertions effectivement émises. Ce n’est ni ajouter des sources, ni remplacer le front, ni multiplier les agents. Le nautisme sert à éprouver le noyau commun ; il ne doit pas devenir une définition réductrice d’ATLAS. Le parcours actuel sur des épaves est un banc technique de preuve, pas encore une démonstration de coordination d’acteurs capables de réaliser une mission.

## Constats prioritaires

### D01 — P0 : une source mondiale change silencieusement le périmètre de la réponse « Australie »

**Preuves.** `src/nautique/page.js:215–235` charge `/api/shipwrecks`, filtre uniquement la forme `{id,lat,lon}`, puis remplace tous les records du parcours. Aucun filtre géographique/pays n’est appliqué. `server/providers/shipwrecks.js:50–60,131–169` compose les deux sources EMODnet et Wikidata sans limitation à l’Australie. `engine.js:650–669` décrit pourtant `records.length` comme le nombre d’« épaves australiennes » et attribue la couverture à Wikidata CC0. `identityClaim`, `sinkingClaim`, la position et la réponse sur les origines fixent aussi `origins:['wikidata']` indépendamment de `record.source`.

**Reproduction.** Un record synthétique `emodnet:british-wreck`, latitude 50, longitude −2, source EMODnet, est accepté. Le comptage le qualifie d’épave australienne ; la question sur ses origines répond « Wikidata ». Cela ne requiert aucun appel externe et ne dépend pas d’une disponibilité de source.

**Conséquence.** Le mode de secours hors ligne et le mode en direct n’ont pas le même périmètre. La couverture, la provenance et la licence peuvent devenir fausses au moment même où la connexion fonctionne. Les tests sur l’extrait de 67 records masquent cette différence.

**Recette exigée.** Filtre de périmètre unique et explicite ; dénominateur rattaché au dataset courant ; origine/licence dérivées de la donnée et de ses transformations ; tests mélangeant deux sources et deux régions ; la même question garde le même sens en mode connecté et hors ligne.

Liens : [chargement](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/page.js#L215-L235), [couverture](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L650-L669), [fusion amont](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/server/providers/shipwrecks.js#L131-L169).

### D02 — P0 : l’historique W02 affirme une stabilité qu’il ne mesure pas

**Preuves.** `data/nautique/versions.json` contient deux fiches de métadonnées : 67 records et 7 979 records. `historyFor(record,records)` (`engine.js:760–794`) reçoit seulement le record courant ; il place d’office nom, identifiant, position et date dans `same`. Le seul changement construit est le compteur courant vers le compteur figé 7 979. `engine.js:917–955` appelle cela deux versions de la même origine et affirme que le nom, l’identifiant et la position ne changent pas. Aucun ancien record n’est comparé.

**Reproduction.** Un record synthétique absent du snapshot historique reçoit néanmoins un historique « inchangé ». Une liste courante d’un record devient `before:'1 enregistrements'` sous la date du snapshot historique à 67 records. La liste à 7 979 n’est pas un contenu immutable chargé par ce moteur : c’est une métadonnée.

**Conséquence.** L’interface peut donner une impression de traçabilité temporelle que les données ne soutiennent pas. Ce défaut porte directement sur l’idéologie d’un monde documenté dans le temps.

**Recette exigée.** Deux snapshots immutables réellement accessibles, avec hash/version, périmètre et origine ; jointure par identité stable ; ajout, retrait de couverture, changement et inconnu distingués ; absence d’ancienne valeur ⇒ comparaison impossible ; preuve de différence de valeur, et non uniquement variation de taille.

Lien : [historique](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L760-L794).

### D03 — P0 : le masquage des droits laisse la valeur lisible dans la réponse

**Preuves.** `applyRights` (`engine.js:494–505`) met `claim.value=null` et un masque. Mais la valeur demeure dans `claim.text`, dans `answer` et dans `vessel`. Pour la position : `engine.js:1196–1229`. La page rend `claim.text` avant le champ masqué (`page.js:450–488`).

**Reproduction.** `rights.redistribution='non établi'` produit `value:null` mais la réponse est « Position connue : 50, -2 » ; le texte de la preuve répète 50, −2 ; `vessel.lat`/`lon` restent 50 et −2.

**Conséquence.** Le contrôle n’est pas un contrôle de sortie complet. Il échoue sur des entrées synthétiques sans nécessiter d’exploiter une source privée. Ne pas affirmer qu’une fuite de production réelle a été observée : seul le défaut de contrôle est reproduit.

**Recette exigée.** Décision de droits appliquée avant toute projection vers réponse, carte, détail, export, copie et historique ; absence totale de la valeur dans la sortie sérialisée lorsqu’elle est interdite, tout en conservant provenance/raison autorisées ; test de sortie entière.

Liens : [contrôle](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L494-L505), [sortie position](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L1196-L1229), [rendu](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/page.js#L450-L488).

### D04 — P1 critique données : fraîcheur réelle, cadence déclarée et collecte réussie se confondent

**Preuves.** `fetchOsem` (`src/live/adapters.mjs:432–465`) renvoie la dernière mesure sans appliquer la règle déclarée « capteur muet depuis 24 h ⇒ à écarter ». Il convertit la chaîne vide par `Number('')` en zéro. `createLiveLayer.collect` (`layer.mjs:424–440`) pose `snapshot.at` et `lastUpdate` à l’heure de collecte ; `getStats` expose cette dernière date. Les dates de mesure par capteur restent dans `feature.at`, mais le résumé de couche ne représente pas leur fraîcheur et n’applique pas d’exclusion. `featureDetails` ne montre la date que lorsqu’il n’a aucun autre détail (`render.mjs:120–132`).

**Reproduction.** Une boîte datant de 2020, contenant une mesure vide, ressort avec `temp:0`, `sensors:1`, toujours traçable comme vieille via `feature.at` mais non rejetée. Une collecte HTTP réussie ne prouve donc pas l’actualité de sa mesure.

**Recette exigée.** `observedAt`, `fetchedAt`, `ingestedAt`, `servedAt` séparés ; TTL métier par variable ; état périmé/manquant visible ; zéro uniquement si publié comme zéro ; conserver le timestamp et l’unité de chaque mesure d’une boîte, pas seulement un timestamp global.

Liens : [adaptateur](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/adapters.mjs#L432-L465), [date de couche](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/layer.mjs#L424-L440).

### D05 — P1 fiabilité : le budget global de collecte n’arrête pas toutes les requêtes

**Preuves.** `deadline` (`adapters.mjs:12–22`) relaie l’événement abort mais ne prend pas en compte un signal déjà aborté. Dans `collectGroupSnapshot`, le worker poursuit sa boucle après expiration du budget et démarre de nouvelles collectes (`875–926`). Les nouvelles deadlines écoutent un événement qui a déjà eu lieu.

**Reproduction.** 24 URLs synthétiques, pool de 12, budget 5 ms, chaque fetch demande 40 ms et respecte son signal : 12 échouent au budget, puis les 12 suivantes réussissent ; durée observée environ 50–60 ms, supérieure au budget annoncé. La valeur exacte varie selon machine ; c’est la poursuite après expiration qui est déterminante.

**Recette exigée.** Vérifier `signal.aborted` à la création et avant chaque affectation de travail ; arrêter la file à l’échéance ; lier tous les signaux ; distinguer échoués/non démarrés ; test qui contrôle aussi le nombre d’appels après échéance.

Liens : [deadline](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/adapters.mjs#L12-L22), [pool](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/adapters.mjs#L875-L926).

### D06 — P1 : les grands compteurs ne représentent pas des capacités équivalentes

Lecture exécutée des exports du registre : **13 848 entrées sources**, **12 712 boîtes openSenseMap**, **43 couches live regroupées**. Le total `confirmed=13 846` repose sur `probe.ok`. Pour les 12 712 boîtes, `citizenSource` leur attribue toutes `ok:true` à partir de `citizenSeed.verified`, dont la valeur dit explicitement « sonde 150/12712 boîtes, toutes 2xx ». L’audit catalogué date du 2 décembre. `isRealtime` est déduit du texte de cadence, pas d’une mesure récente de l’upstream.

Le catalogue est utile ; le mot « confirmé » exige de préciser son niveau : endpoint individuellement sondé, échantillon de groupe, payload analysé, observation fraîche, couche rendue. **13 848 sources ne veulent pas dire 13 848 intégrations indépendantes validées aujourd’hui, et encore moins 13 848 couches.**

Le rapport commité `docs/dataset-coverage.json` dit 59 454 896 lignes au carnet et 384 555 localisées (environ 0,65 %) au 29 novembre. Le cockpit conserve cette date et avertit du statut de rapport. Cette mesure historique ne prouve pas qu’une base de même taille soit attachée à un déploiement au 9 décembre. `data/atlas/book-count.json` conserve également 59 454 896 avec date du 29 novembre.

Recette : inventaire par degré de preuve ; compteurs provenant du run et de la version courants ; couverture géographique, densité, fraîcheur et qualité affichées séparément du nombre brut de lignes.

Liens : [confirmation groupée](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/registry.mjs#L91-L116), [seed](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/citizenSensors.json), [cadence](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/protocols.mjs#L38-L45), [rapport daté](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/docs/dataset-coverage.json).

### D07 — P1 : l’enveloppe de provenance entreprise rebaptise des dates techniques

`services/pipeline/mcp.mjs:115–145` retourne `observedAt=updated_at` et `knownAt=now()`. Or `updated_at` est modifié par l’écriture de champs et la classification locale (`services/starnet/agents/store.js:722–733,1317–1322`). Ce n’est pas nécessairement la date du fait ni la première date de connaissance. À chaque lecture, `knownAt` avance. La projection MCP ne sélectionne pas `field_sources` dans `COMPANY_SELECT:89–91`, alors que le stockage et le rapprochement possèdent une provenance par champ.

Recette : garder les dates d’acquisition, de fait, de validité, de connaissance et de réponse avec leurs sens ; exposer la provenance par champ et la transformation ; ne pas écraser ces dates sur une reclassification ou une lecture. C’est une généralisation du correctif D02, pas une seconde usine à schémas.

Liens : [projection MCP](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/pipeline/mcp.mjs#L89-L145), [écriture](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/store.js#L722-L733).

### D08 — P1 avant raccordement : « acteur absent » devient « acteur fermé », helper non fonctionnel

`services/starnet/agents/detection-de-changement.js:51–52` classe tout acteur absent du snapshot courant comme `closedActors`. Aucune preuve de cessation n’est exigée. Une indisponibilité d’API, un filtre géographique ou une collecte partielle devient donc une fermeture supposée.

Le helper `detectChangesFromStore:95–101` appelle `store.query({dateMax:...})` mais le vrai store attend une chaîne SQL (`store.js:1313–1314`). Diagnostic sur `GEV_BUSINESS_DB=:memory:` : `TypeError`, « The "sql" argument must be a string. » Les tests présents n’exercent pas la réussite du helper : ils acceptent une exception. Aucune autre référence de production au helper n’a été trouvée dans `src/services/scripts`; il faut le présenter comme composant dormant/non raccordé défectueux, pas comme panne de tout le produit.

Recette : états `not_seen`, `out_of_coverage`, `source_failed`, `closure_reported` distincts ; suppression/fermeture exige une source et une date ; contrat SQL corrigé avec vrai snapshot versionné ; test d’intégration positif et cas de couverture partielle.

Lien : [détection](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/detection-de-changement.js#L37-L101).

## Ce qu’il faut conserver

1. **Ingestion réelle et dégradation explicite.** Le proxy d’épaves garde une dernière bonne copie, un âge par source, des états stale et une limite d’ancienneté ; le parcours hors ligne montre un extrait daté et distingue explicitement la fixture ASIC. Les contradictions D01/D02 viennent de la projection aval, pas d’une absence de toute logique de qualité.
2. **Rapprochement d’entreprises.** `identity.js` espace les clés nationales par pays ; `merge.js:476–516` choisit les champs selon les sources et conserve `fieldSources`/alias. Ce n’est pas à réécrire à zéro ; il faut exposer et versionner ses preuves.
3. **Graphe déjà présent.** `services/starnet/intel/graph.js:266–369` construit relations entreprise→secteur/ville/pays/personne/produit, voisins dérivés, faits attachés et dimensions manquantes. Les relations ont déjà des bases `observed`, `derived`, `declared`. Le graphe n’est donc pas absent. En revanche la traçabilité par relation, les dates et les incertitudes ne constituent pas encore un contrat commun traversant les modules audités.
4. **Persistance de graphe limitée.** `companyGraph.js:43–55` lit/écrit un fichier par entreprise. `saveGraph` réécrit le même fichier ; la présence d’une date ne crée pas à elle seule un historique de versions. Les commentaires promettent une comparaison mais le stockage ne garde pas ici le précédent.
5. **Cockpit honnête sur les missions.** `atlasCockpit.js:10–11,118–130,251–269` est une vue de lecture de fichiers. `data/atlas/missions.json` contient une proposition ; `engagements.json` est vide. Il faut éviter de compter les composants `MissionDetail.vue`/`MissionRoster.vue` comme le workflow ATLAS Missions : ceux-ci concernent les lancements spatiaux, comme leurs commentaires et sélecteurs le précisent.
6. **Tests existants utiles mais incomplets.** Les 48 tests exécutés `engine.test.mjs` + `adapters.test.mjs` passent. Les diagnostics D01–D05 passent en parallèle et révèlent des trous de contrat. Un compteur vert n’est pas une preuve de justesse métier générale.

Liens complémentaires : [graphe](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/intel/graph.js#L266-L369), [fusion](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/merge.js#L476-L516), [cockpit](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/core/atlasCockpit.js#L107-L130), [mission proposée](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/data/atlas/missions.json).

## Cadrage exécutable proposé

### Première livraison : rétablir la vérité des sorties existantes

- Corriger D01, D02 et D03 en petites PR indépendantes avec exemples avant/après.
- Généraliser un contrat de fait minimal : sujet/relation/valeur, nature (observé/déclaré/inféré/simulé), origine, licence/droits, périmètre, temps du fait/connaissance/collecte, identifiant de version, preuve source et transformation.
- L’adopter sur le parcours nautique, une donnée entreprise MCP et une mesure live. Ces trois familles exposent les vrais problèmes de généralisation ; ne pas finir par une abstraction seulement documentée.
- Si une valeur historique ou un droit manque, rendre explicitement cette lacune. Une capacité incomplète ne prend pas l’état terminée.

### Deuxième livraison : une chaîne de décision mesurée

Un utilisateur pose une demande contextualisée. Le système retrouve des entités et leurs preuves ; rapproche au moins deux types d’objets ; produit une possibilité argumentée et les inconnus ; compare deux scénarios sous hypothèses explicites ; produit une mission proposée avec tâches, coûts estimés, contraintes, engagements attendus et critères de résultat. Tous les objets cités remontent aux mêmes versions de preuves.

Exemple de recette utile : **« Quels opérateurs et moyens documentés pourraient assurer une prestation nautique dans cette zone et cette fenêtre, sous ces contraintes, et quelles vérifications empêchent encore de l’engager ? »** Ce cas est une proposition de test du noyau. Le système peut répondre partiellement et signaler disponibilité non confirmée. Un lien vers un registre ne prouve ni un navire exploité ni un créneau libre.

La mission ne devient engagée que lorsqu’un acteur autorisé accepte ; le résultat ne devient accompli qu’avec preuve. Cela teste les relations et capacités mobilisables, pas seulement l’affichage d’épaves historiques.

### Troisième livraison : seconde famille pour prouver l’extension

Rejouer le même contrat sur un cas d’automatisation d’entreprise ou de coordination d’infrastructures, sans coder un moteur ad hoc complet. La seconde verticale prouve la portabilité et prépare les couches, vues, études, agents et mondes possibles. L’expansion vient alors d’un noyau vérifié.

## Pièces reproductibles

- `<repertoire-des-preuves>/audit_data_repros.mjs` : script diagnostic hors dépôt, données synthétiques, aucun appel réseau ni mutation du dépôt.
- `<repertoire-des-preuves>/audit_data_repros.json` : sortie complète.
- `<repertoire-des-preuves>/audit_data_tests.log` : exécution ciblée, 48 tests, 48 succès, 0 échec.

Commandes :

```sh
node --test src/nautique/engine.test.mjs src/live/adapters.test.mjs
node <repertoire-des-preuves>/audit_data_repros.mjs <chemin-du-depot>
```

Le parent enregistre les apprentissages utiles via le MCP du coffre conformément à AGENTS.md. Cette note est un intermédiaire d’audit, pas une modification de la doctrine des volumes.
