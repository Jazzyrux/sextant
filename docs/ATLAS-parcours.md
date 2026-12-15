# ATLAS — parité des parcours après migration

## Plan de réalisation et critères de passage

Le scénario de référence part d’un objet géographique et aboutit à un dossier qu’une autre personne peut vérifier. Chaque étape garde un résultat consultable si le service suivant est indisponible.

1. **Carte et identité.** Sélectionner A, ouvrir la fiche B et lancer une mission. Vérifier que la mission conserve B après déplacement de la caméra, changement de sélection et réouverture. Refuser les coordonnées absentes. Distinguer géométrie réelle, position dérivée et démonstration.
2. **Laboratoire et mission.** Depuis B, calculer deux rayons sur un relevé chargé. Joindre le résumé, la méthode, les paramètres et l’empreinte. Refuser le mélange de deux origines. La revue indépendante et la conservation d’une version historique des données demandent un contrôle distinct.
3. **Exécution et preuves.** Retrouver le reçu vérifié sur une autre session propriétaire. Invalider la preuve si le fichier change. Tester séparément la livraison fournisseur et la clôture du mandant. Une exécution payante nécessite un environnement configuré et un budget autorisé.
4. **Comparaison de territoires.** Dans Sources, activer un relevé ponctuel et des polygones. Ouvrir Comparer des territoires, sélectionner un ou deux noms dans les suggestions et calculer la part des positions dans chaque zone. Un point commun est compté dans chaque zone individuelle, une seule fois dans l’union. Un centre de maille ne permet pas de déduire la répartition exacte des ventes. Prochain calcul à ajouter après validation des unités et des géométries, comparer les observations hors risque sur deux territoires.
5. **Parité fonctionnelle.** Migrer en premier la recherche et la sélection, les imports géographiques et les raccourcis clavier. Poursuivre avec le suivi temporel et le cockpit, puis les médias autorisés. Pour chaque ligne ci-dessous, consigner l’usage conservé, le nouveau chemin, le test équivalent et son résultat. Retirer une assertion spécifique à un ancien composant seulement après validation de sa remplaçante ou décision explicite de retrait du parcours.

Les tests de navigateur dans `scripts/qa-front-react.mjs` démarrent au point d’entrée du laboratoire avec un relevé embarqué. Ils vérifient la création locale du brouillon et la comparaison de deux polygones synthétiques. La fiche cartographique, le serveur et les reçus sont testés séparément. Une recette sur deux appareils physiques et une mesure de fluidité sur cinq couches restent à effectuer.

## Ce que mesure le dernier rapport examiné

Le [job GitHub 152176552746](https://github.com/Jazzyrux/sextant/actions/runs/49436194954/job/152176552746) a testé le commit [f6041989](https://github.com/Jazzyrux/sextant/commit/f6041989cf31424e48e95eb95d86ce6a4893f7b5). Le lanceur rapporte **14 549 tests, 14 347 réussites, 198 échecs, 4 ignorés et 13 lots en échec sur 34**. Le comptage des lignes `test at` donne 49 fichiers distincts. Certains fichiers échouent au chargement. Un échec de balisage ancien ne démontre pas à lui seul une panne du globe actuel.

| Groupe de fichiers, classé une seule fois | Fichiers | Échecs |
| --- | ---: | ---: |
| Street Level | 3 | 45 |
| CCTV | 2 | 31 |
| Cockpit | 5 | 34 |
| Chat, dock, contexte et import géographique | 9 | 37 |
| Autres, dont localisation, affichage, radio et accessibilité | 30 | 51 |
| Total | 49 | 198 |

Reproduction du classement sur le journal brut du job, avec les motifs appliqués dans l’ordre du tableau.

```sh
awk '/test at src\// {
  sub(/^.*test at /,""); sub(/:.*/,""); p=tolower($0)
  k=(p~/streetlevel/ ? 1 : p~/cctv/ ? 2 : p~/cockpit/ ? 3 : p~/businesschat|commanddock|context|geo.*import/ ? 4 : 5)
  n[k]++; if(!seen[$0]++) f[k]++
} END { for(k=1;k<=5;k++) print k,f[k],n[k] }' job.log
```

## Arbitrages et recette

Les priorités suivent le risque utilisateur. P0 bloque une livraison de production. P1 conditionne l’ouverture à une équipe pilote. P2 nécessite une décision de périmètre. Les preuves de code ci-dessous concernent la version de travail et les symptômes concernent le job cité. Les recettes restent à jouer sur le build publié sauf mention explicite.

| Priorité et équipe | Usage antérieur et preuve de rupture | Couverture ATLAS et écart | Action et critère d’acceptation |
| --- | --- | --- | --- |
| P0 · Plateforme | Accéder aux outils dès le chargement. `src/tooling/applicationHtml.test.mjs` attend les anciennes vues et le chargement statique. | `index.html` et `scripts/check-atlas-entry.mjs` vérifient la présence des scripts. Leur exécution en navigateur reste à éprouver. | Ouvrir une session vierge puis les anciennes URL nautique, statut, sources et rendus. Vérifier une première image exploitable, le panneau attendu, le retour au globe et zéro erreur JavaScript non gérée. Tester une requête en échec puis la reprise. |
| P0 · Carte | Retrouver lieu, calques et contexte. `src/mapSourceFocus.test.mjs`, `src/mapStackChips.test.mjs` et `src/ui/contextPanel.test.mjs` échouent. | `public/atlas/app.js`, fonctions `snapshotLayers` et `restoreLayers`, conservent les références par catalogue. `tests/atlas-globe.test.mjs` couvre les homonymes. | Sélectionner deux sources de même nom, appliquer des opacités distinctes, sauvegarder, désactiver puis recharger. Vérifier les identifiants, le thème, la caméra et les opacités. Débrancher un catalogue et vérifier que les autres restent exploitables. |
| P0 · Produit et serveur | Confier une mission depuis le terrain. `src/ui/missionPanels.test.mjs` ne charge plus React. | `public/atlas/studio.js` transmet le résultat à `atlasMissionAt`. `coordination.js` fixe le lieu par `missionContext`. `scripts/atlas-store.mjs` contrôle lieu et comparaison. | Exécuter le parcours A → B décrit ci-dessous. Le serveur refuse toute divergence de lieu. Un résumé calculé reste déclaratif, même accompagné d’une empreinte. |
| P0 · Accessibilité | Explorer au clavier, fermer une fiche et retrouver le focus. `src/contextTabKeyboard.test.mjs`, `src/hudA11y.test.mjs` et `src/ui/commandDock.test.mjs` échouent. | La barre ATLAS dans `public/atlas/coordination.js` et les fenêtres de `experience-shell.js` remplacent le dock. La parité clavier reste à établir. | Depuis la recherche, utiliser Tab, Entrée, Espace et Échap. Vérifier un seul focus visible, aucune activation double et retour au déclencheur. À 390 × 844 et 1024 × 768, tester les boutons au centre et les bords du panneau. |
| P1 · Données | Import local et suivi d’un objet. `src/ui/views/panels/GeoImport.test.mjs` et `src/ui/geoFileImport.test.mjs` échouent. | `app.js` expose `openImport` et `parseCSV`. Les imports locaux ne sont pas tous transférables. | Charger CSV puis GeoJSON avec deux points valides et une ligne invalide. Vérifier comptage, sélection, motif d’exclusion, suppression et invitation à réimporter après changement d’appareil. Aucun envoi implicite de fichier privé. |
| P1 · Décision | Passer du cockpit de navigation au pilotage. `src/cockpitMarkup.test.mjs` compte 15 échecs dont sortie, réinitialisation et cycle des vues. | `coordination.js` présente budgets et mandats. Ce cockpit métier ne couvre pas toutes les commandes de navigation. | Tester un objet suivi, une variation de zoom et le retour à la caméra initiale. Préserver la mission pendant la navigation. Distinguer clairement commandes de carte et comptes de mission. |
| P1 · Assistance | Poser une question sur une sélection. Échecs de `src/ui/views/businessChatIsland.test.mjs` et `businessChatView.test.mjs`. | `app.js` présente un assistant local scénarisé. Un lien vers Missions ne reprend pas une conversation. | Rendre visible le mode local, rattacher la réponse à un objet, à la date et à sa provenance. En cas de données absentes, afficher cette limite et ne créer aucun engagement automatiquement. |
| P1 · Qualité | Quatre fichiers importent directement `src/front/node_modules/react/index.js` absent. Ils concernent awarenessPanel, missionPanels, radioPanel et radioPanelActions dans `src/ui`. | L’échec de chargement empêche de savoir quelles interactions sont encore valides. | Relier chaque assertion utile à une interaction actuelle et une preuve reproductible. Pour les scénarios retirés, documenter la décision produit. Garder les tests rouges visibles pendant la migration et refaire un bilan complet après correction. |
| P2 · Imagerie | Street Level, miniature, sélecteur et états de caméra. 76 échecs dans les groupes Street Level et CCTV. | Les vues Vue `StreetLevelPanel.vue` et `CctvPanel.vue` dirigent vers ATLAS. Un renvoi vers le globe ou le catalogue ne restitue pas le lecteur. | Décider séparément de chaque usage. Pour une imagerie autorisée, vérifier vue disponible, absence de couverture, attribution, panne et retour à la carte. Sinon rendre le retrait explicite et ne pas promettre de parité. |

## Parcours de référence A → B

1. Sur A, choisir Docklands dans un relevé identifié. Noter identifiant, couche, coordonnées, source et date. Comparer deux rayons et conserver méthode, empreinte et effectifs. Démarrer une mission depuis ce résultat.
2. Saisir douze passagers, un bateau de capacité douze et un équipage. Déclarer un budget supérieur aux offres. Enregistrer et conserver uniquement l’identifiant de la mission.
3. Sur B, dans une session vierge, se connecter avec un deuxième jeton du même responsable. Recharger le dossier par identifiant. Vérifier le lieu, les deux rayons, les effectifs, la provenance et le statut déclaratif. Répéter sans analyse. Un autre responsable doit recevoir HTTP 403.
4. Avec les identités fournisseurs, déposer les accords. Vérifier le refus du doublon sur un créneau incompatible, puis le refus de clôture sans livrable. Clôturer avec justificatif et relire depuis A. Le double clic ne doit produire ni réservation supplémentaire ni double montant.
5. Archiver le SHA, la cible, les dimensions d’écran, les statuts HTTP et les captures sans identifiants secrets. Tout écart bloque le passage en production.

Le test HTTP `tests/atlas-cross-device.test.mjs` couvre deux jetons, un redémarrage du serveur HTTP sur le même fichier SQLite, la lecture avec et sans analyse, l’isolation et quatre origines incohérentes. `tests/atlas-http.test.mjs` complète les rôles, les réservations et la clôture. Ces tests utilisent des données synthétiques. Ils ne démontrent pas la persistance d’un volume après remplacement du conteneur ni la disponibilité d’un fournisseur externe.

```sh
node --test tests/atlas-cross-device.test.mjs tests/atlas-http.test.mjs tests/atlas-globe.test.mjs
npm run lint:atlas
npm test
```
