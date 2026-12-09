---
name: deployer-une-instance
description: Déployer et superviser une instance Sextant — image Docker, Caddy, Compose et unité systemd sur une machine — et vérifier que le serveur, l'API et l'armée répondent après redémarrage. À utiliser pour mettre une instance en production, la faire survivre à un crash ou diagnostiquer un service qui ne repart pas.
---

# Déployer une instance

Un seul processus : le serveur Vite porte le client, les routes `/api/*` **et**
l'armée par pays. Superviser le serveur suffit à superviser le recensement, les
scouts et la file d'enrichissement. Il n'y a pas de second service à lancer.

## Docker Compose

```bash
docker compose up -d --build
docker compose ps
docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' \
  "$(docker compose ps -q sextant)"   # unless-stopped
```

Le `Dockerfile` porte le healthcheck ; `compose.yaml` ajoute `init: true`
(SIGTERM transmis), `stop_grace_period: 30s` (SQLite et timers ferment), le
bind mount `.:/app:z` et un volume anonyme `/app/node_modules`. Le port publié
est `127.0.0.1:4173` : l'élargir est un choix, pas un défaut.

Mise à jour : `git pull` puis `docker compose up -d --build`.

## Publication unique

Une machine, une commande : `deploy/compose.yaml` construit `Dockerfile.prod`
(le client, `/api` et `/health` dans un processus) et lance Caddy devant.

```bash
GIT_SHA=$(git rev-parse --short HEAD) SEXTANT_DOMAIN=app.example.com \
  ACME_EMAIL=you@example.com \
  docker compose --env-file .env -f deploy/compose.yaml up -d --build
```

`deploy/systemd/sextant.service` relance cette même pile au boot. Le fichier
d'environnement reste hors du dépôt, en `0600`. Les détails sont dans
`deploy/README.md` ; il n'y a pas d'autre chemin de publication.

## Watchdog 24/7

`npm run serve` → `scripts/watchdog.mjs`. Il possède le processus Vite (lancé
directement, pas via `npm`, pour que le pid tué soit le vrai serveur, avec
`--strictPort`), le relance à la sortie **et** quand il ne répond plus :
3 échecs de sonde consécutifs, sonde `/api/macro/datasets/status`, 30 s de
délai, 180 s d'échauffement. Chaque démarrage, sortie et minute de vie va dans
`.gev/watchdog.log` : c'est la preuve que l'app a tourné.

Réglages : `GEV_PORT`, `GEV_HOST`, `GEV_SERVE=preview` (exige un `npm run build`
dans `dist/`), `GEV_HEALTH_PATH`, `GEV_HEALTH_TIMEOUT_MS`,
`GEV_HEALTH_WARMUP_MS`, `GEV_HEALTH_FAILURES`.

## Vérifier après déploiement

```bash
curl -fsS http://127.0.0.1:4173/ >/dev/null
curl -fsS http://127.0.0.1:4173/api/businesses/status >/dev/null
curl -fsS http://127.0.0.1:4173/api/businesses/army
```

`/api/businesses/army` est propriétaire : un `403` prouve que le serveur répond
mais que `GEV_OWNER_ACCESS=1` n'est pas actif. `running` doit être `true` et
`units` refléter le roster pays. Après un redémarrage volontaire, l'état repart
du curseur persisté dans `.gev/agents/country-army.json`, pas de zéro.

Sur la machine publiée, suivre `deploy/README.md` (DNS, pare-feu 22/80/443,
ne pas ouvrir 4173) ; la connexion propriétaire se fabrique avec
`npm run public:hash-password` → `GEV_AUTH_PASSWORD_HASH`, plus
`GEV_PUBLIC_ACCESS=1` et `GEV_AUTH_USER` (`GEV_PUBLIC_ORIGIN` est posé par
Compose).

## Ce que la supervision ne fait pas

- Elle ne sauvegarde pas `.gev/` (base entreprises, état de l'armée, snapshots
  macro) : c'est à prévoir à côté.
- Elle n'ouvre pas le port au public et ne pose pas de TLS.
- Elle ne rend pas l'instance multi-utilisateur : authentification et
  `GEV_BILLING_ENFORCE=1` restent des prérequis.
- Les anciennes pages publiques séparées (donjons, offre, point d'entrée,
  Pages) sont **supprimées** : une seule publication reste, `deploy/compose.yaml`.

## Pièges

- `vite preview` en production nue laisse `/api/businesses` et les agents
  dehors : c'est la panne la plus silencieuse de ce dépôt.
- Après un `git pull` qui change les dépendances :
  `docker compose down -v && docker compose up --build`, sinon le volume
  `node_modules` garde les anciennes.
- Sonder `/api/businesses/status` comme health check fatigue une base de
  ~332 000 lignes et redémarre un serveur simplement occupé : le watchdog a
  choisi une route plus légère pour cette raison.
- Élargir le port sans `GEV_ALLOWED_HOSTS` donne un serveur qui répond
  « Blocked request. This host is not allowed. ».
- Node 24.x ou 26.x (`engines`) ; Node 25 est en fin de vie.

## Où lire

`deploy/README.md`, `deploy/compose.yaml`, `deploy/Caddyfile`,
`deploy/systemd/sextant.service`, `compose.yaml`, `scripts/watchdog.mjs`,
`Dockerfile.prod`.
