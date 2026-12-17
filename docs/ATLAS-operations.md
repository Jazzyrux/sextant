# ATLAS · vérification avant mise en service

La page racine charge les scripts de public/atlas. Le mode statique garde
la carte et les brouillons locaux. Le serveur Vite du conteneur installe les routes
ATLAS et relaie `/api/starnet/*` (sauf `/api/starnet/mandate` servi par Atlas)
vers StarNet sur le port 4180. Sur Worker, l'entrée `site-worker-starnet.mjs`
relaie les routes StarNet (`/api/starnet/*`, `/api/macro`, `/api/businesses`,
`/api/intel`, `/api/platform`, `/api/admin/connections`) et les routes Atlas
vers le service privé `ATLAS_SERVICE`. Sans ce service, les routes
`/api/atlas/missions`, `/api/atlas/studies` et `/api/starnet/mandate` renvoient
503 ; en revanche les quatre routes de calcul `/api/atlas/plans`, `/shards`,
`/market` et `/collab` sont servies directement par le Worker avec
`scripts/atlas-compute.mjs` (même logique pure que les modules Node).
Quand Sites ne fournit pas de binding service Cloudflare, le Worker branche
`ATLAS_SERVICE` sur le service embarqué `scripts/atlas-service.mjs`, qui sert
les lectures réelles capturées depuis le serveur StarNet par
`node scripts/starnet-public-snapshot.mjs` dans `public/data/starnet/`.
Un binding `ATLAS_SERVICE` injecté reste prioritaire.

## Routes de calcul ATLAS (étape 17)

- `POST /api/atlas/plans` : `{action:'get'|'save', missionId, version?, steps?, mission?}`. Révisions immuables, validation budget/DAG, conflit de version HTTP 409.
- `POST /api/atlas/shards` : `{id, origin:{lat,lon}, limits, readAt, part?, slices?, fingerprint?}`. Recompte les points réels de `/data/layers/index.json` (et des parties) en 5 classes de rayon ; aucune donnée de point renvoyée.
- `POST /api/atlas/market` : `publish`, `search`, `get`, `withdraw`, `compose`. Offres et missions réelles, composition au centime près.
- `POST /api/atlas/collab` : `get`, `comment`, `opinion`, `decision`, versions incrémentales, page de 40 entrées.

Les quatre routes exigent `Content-Type: application/json`, plafond 131 072 octets, et partagent `scripts/atlas-compute.mjs` avec les modules Node (`atlas-plans/shards/market/collab.mjs`). L'état est stocké dans R2/KV `AI_SESSIONS`, clé `atlas-compute/state.json` (repli mémoire par instance si le binding est absent). L'outil IA `atlas_compute` appelle cette même route Worker, sans 503 `ATLAS_SERVICE_UNAVAILABLE`.

Identité : avec `ATLAS_IDENTITIES` (objet JSON `{sha256(token): {id, role}}`), l'en-tête `Authorization: Bearer <jeton>` est strict et obligatoire. Sans `ATLAS_IDENTITIES`, le mode ouvert documenté utilise un acteur `owner` (`id: public`) et accepte les en-têtes `x-atlas-role` (`owner|provider|reviewer`) et `x-atlas-id` pour distinguer les rôles dans les tests et démonstrations ; ces en-têtes sont ignorés dès que `ATLAS_IDENTITIES` est configuré.

`GET /api/atlas/zones?layer=<id>&bbox=w,s,e,n&zoom=<n>` (ou `focus=lat,lon`) : index de zones existant pour les couches lourdes ; sans index, délégation à `/api/atlas/zone-flux` pour les couches de flux (`fr-ban-adresses`, `fr-cadastre-parcels`, `fr-dvf-sales`, `fr-georisques-risks`, `fr-entreprises`, `fr-population-communes`, `fr-permis-construire`) ; sinon agrégation dynamique des `nbval` réels de la couche publiée (`fallback: 'layer-dynamic'`). Une couche publiée ne rend plus de 404 sec ; les blocages amont restent chiffrés (`blocked`).

Pour régénérer les couches des sources et vérifier : `node scripts/atlas-sources-branch.mjs` puis `npm run cases:build && npm run cases:verify`.

## Contrôles sur Node 24

```sh
npm ci --include=dev
npm install --prefix src/front --no-package-lock --no-audit --no-fund
node scripts/check-atlas-entry.mjs
node --test tests/atlas*.test.* src/atlas*.test.mjs
npm run build
npm run lint:all
npm run check:boundaries
node scripts/check-front-layers.mjs
npm test
```

Le build écrit dist/data/atlas-integrity.json. Comparer les empreintes à celles de
la dernière livraison et examiner les écarts bytesDiffer. Une empreinte atteste le
contenu du fichier local. La disponibilité actuelle du fournisseur et la
validité de sa licence demandent une vérification distincte.

Sur le conteneur candidat, vérifier /health, /api/shipwrecks et
/api/atlas/inventory puis lancer `node scripts/check-atlas-entry.mjs http://127.0.0.1:4173/`.
Vérifier le SHA de /health avant de changer l'image utilisée. Conserver le
digest de l'image précédente et une sauvegarde cohérente du volume. En cas de
régression, suspendre les écritures, rétablir l'image par digest, vérifier à
nouveau le SHA et les trois routes. Conserver les écritures récentes pour
rapprochement avant toute restauration des données.

## Configuration du service

- Conserver les connexions et les variables existantes des fournisseurs.
  Fournir séparément ATLAS_IDENTITIES côté serveur, sous forme d'un objet
  JSON associant chaque empreinte hexadécimale SHA-256 de jeton à un objet
  contenant id et role. Utiliser des jetons aléatoires distincts, avec les
  rôles owner, provider et reviewer pour trois personnes distinctes. Ne jamais
  exposer ce réglage au client. Servir le navigateur en HTTPS.
- Monter ATLAS_DB_FILE sur un volume privé persistant hors des fichiers du
  site. Par défaut, le registre est dans ~/.atlas/ledger.sqlite. Utiliser une
  seule instance d'écriture. Conserver aussi le répertoire des reçus mandates
  voisin du fichier configuré et les livrables .gev/starnet/city-runs.
- Garder ATLAS_STARNET_EXECUTION désactivé tant que les budgets et les accès
  de production ne sont pas vérifiés. La valeur 1 permet les demandes
  confirmées. Après un délai dépassé ou un arrêt, rapprocher la réservation
  du journal et du livrable avant toute reprise. La fermeture d'un onglet
  ne stoppe pas une prestation en cours.

## Recette manuelle

1. Sur deux appareils, créer un dossier et demander au fournisseur de le
   charger par identifiant. Contrôler la source de l'offre, le lieu, le prix,
   la capacité et le créneau. Une référence HTTPS ou SHA-256 doit être
   vérifiée par le responsable avant clôture.
2. Rejouer une étude après changement des données. Vérifier le signalement
   de l'écart et la revue par une autre identité. Conserver séparément une
   copie autorisée des entrées pour rejouer une version retirée.
3. Sur un appareil de référence, relever navigateur, taille, mémoire et p95
   des temps d'image avec cinq couches. Viser moins de 33 ms et comparer
   la mémoire après vingt ouvertures et fermetures.
4. Ouvrir Missions et Cockpit au tactile, filtrer les sources, sélectionner
   un point et revenir au globe. Vérifier aussi la réouverture de la scène
   après rechargement et la présence des imports privés.
