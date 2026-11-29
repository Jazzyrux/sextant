# Découverte autonome de sources

Le catalogue `services/starnet/agents/bulkDirectories.js` est curé : chaque entrée a une
URL, une licence et un mode d'accès vérifiés. La découverte ajoute l'autre
moitié : demander aux portails open data ce qu'ils publient, sans clé et sans
prompt.

## Commande

```bash
npm run discover:sources
node scripts/discover-sources.mjs --probe --max-probe 20
```

Sorties :

- `.gev/discovery/candidates.json` — la file de revue, avec portails, ressources
  https, licences déclarées et erreurs ;
- `.gev/discovery/candidates.md` — la même chose en lisible ;
- `--probe` vérifie la première ressource de chaque candidat (HEAD) et note le
  statut ; un 200 ne vaut pas validation de licence. Le scout intégré crée en
  plus les tâches visuelles des candidats sans fichier.

Le script interroge les API CKAN de data.gov.au, open.canada.ca, data.gov.uk,
data.gov.ua, data.gov.hk, data.gov.il, datos.gob.cl et data.gov.ie avec quatre
requêtes : `company register`, `business register`, `companies register`,
`enterprise register`.

## Dernier passage

12 novembre 2026 : 8 portails, 11 candidats, 10 sondes, 0 erreur, 12 s. Les
résultats pertinents incluent `ASIC - Company Dataset`, `ASIC - Business Names
Dataset` et `Money services business registry` (Canada). Les autres résultats
sont des séries statistiques ou des registres de cadeaux et d'auditeurs, pas des
registres d'entreprises : le filtre de titre les garde parfois, la revue humaine
les écarte. Aucun n'a été promu automatiquement.

## Revue avant promotion

1. **Identité** : le jeu de données contient-il des entreprises nommées, ou
   seulement des agrégats ? Un tableau de statistiques n'est pas un registre.
2. **Accès** : la ressource est-elle téléchargeable en https, sans formulaire,
   sans compte payant, dans un format lisible (CSV, JSON, XML, Parquet) ?
3. **Volume et fraîcheur** : taille, date de dernière mise à jour, fréquence.
4. **Licence** : autorise-t-elle la réutilisation commerciale ? Attribution ?
   Interdiction de revente ? Une licence absente n'est pas une licence libre.
5. **Données personnelles** : le fichier contient-il des dirigeants, des
   adresses personnelles ou des e-mails ? Il faut alors une base légale et un
   traitement distinct.
6. **Sonde** : `curl -I` ou le `--probe` du script ; noter le statut et le type.
7. **Doublon** : l'identifiant source existe-t-il déjà dans le catalogue ?
8. **Promotion** : ajouter l'entrée dans `bulkDirectories.js` avec `licence`,
   `access`, `notes`, puis un test de résolution. Ne pas mettre l'URL dans le
   code avant les étapes 1–7.

## Relais visuel automatique

Le scout ne s'arrête pas à « pas de fichier ». Après chaque passage, il compare
les ressources de chaque candidat :

- un CSV, JSON, XML, XLSX, ZIP, Parquet, etc. est **téléchargeable** : le scout
  ne crée rien de plus ;
- une page HTML, une carte, un tableau de bord ou une ressource sans format
  reconnu est **exploitable visuellement** : le scout crée une tâche durable
  `visual_extract` dans `.gev/discovery/visual-queue.json` (`GEV_VISUAL_QUEUE`
  pour changer de fichier).

La tâche est dédupliquée par candidat et URL. Un agent visuel borné la traite
toutes les quinze minutes, ou à la demande :

```bash
curl -X POST http://localhost:3001/api/businesses/sources/visual/run \
  -H 'Content-Type: application/json' -d '{"limit":3}'
curl http://localhost:3001/api/businesses/sources/visual
```

Il vérifie d'abord `robots.txt`, refuse les hôtes privés et les réseaux sociaux
interdits, conserve au plus 1 Mo, et extrait uniquement les tableaux HTML
présents. Une page sans tableau (carte, graphique, application JavaScript) est
marquée `needs_visual_review` : aucune valeur n'est inventée et aucun navigateur
headless ne contourne l'interface. Les tâches bloquées et leurs raisons restent
visibles dans la file.

## Ce que la découverte ne fait pas

- Elle ne contourne pas un formulaire, un paywall ou un CAPTCHA.
- Elle ne télécharge pas un jeu de données pour « voir » : le téléchargement
  reste une action explicite (`scripts/directories.mjs download`), plafonnée et
  hachée.
- Elle ne promeut rien automatiquement : un candidat est une piste.
- Elle ne transforme pas un agrégat en registre : le nom de la ressource ne
  suffit pas.

## Ajouter un portail

Ajouter `{id, label, url}` dans `CKAN_PORTALS` (`sourceDiscovery.js`) et un test
de parsing avec une charge utile réaliste. Les portails non-CKAN (Socrata,
Opendatasoft, API maison) demandent un parseur dédié ; ne pas les faire passer
pour du CKAN.
