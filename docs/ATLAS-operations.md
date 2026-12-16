# ATLAS · vérification avant mise en service

La page racine charge les scripts de public/atlas. Le mode statique garde la
carte et les brouillons locaux. Le serveur Vite du conteneur installe les routes
ATLAS et relaie `/api/starnet/*` (sauf `/api/starnet/mandate` servi par Atlas)
vers StarNet sur le port 4180. Sur Worker, l'entrée `site-worker-starnet.mjs`
relaie les routes StarNet (`/api/starnet/*`, `/api/macro`, `/api/businesses`,
`/api/intel`, `/api/platform`, `/api/admin/connections`) et les routes Atlas
vers le service privé `ATLAS_SERVICE`. Sans ce service, le Worker renvoie 503.
Quand Sites ne fournit pas de binding service Cloudflare, le Worker branche
`ATLAS_SERVICE` sur le service embarqué `scripts/atlas-service.mjs`, qui sert
les lectures réelles capturées depuis le serveur StarNet par
`node scripts/starnet-public-snapshot.mjs` dans `public/data/starnet/`.
Un binding `ATLAS_SERVICE` injecté reste prioritaire.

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
