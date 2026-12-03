# Superviser Sextant en production

Le serveur Vite porte à la fois le client et les routes `/api/*` ; l’armée par
pays vit dans le même processus et démarre avec le serveur. Il n’y a donc pas
un second service à lancer : superviser le serveur suffit à superviser
l’armée, le recensement, les scouts et la file d’enrichissement.

Deux installations sont prévues. Pour une instance publique sur Hetzner avec
Docker + Caddy et un domaine stable, suivre [HETZNER.md](HETZNER.md).

## Docker Compose

Le service a déjà un **healthcheck** dans le `Dockerfile`. `compose.yaml` ajoute
`restart: unless-stopped`, un petit init pour transmettre `SIGTERM`, et un délai
de 30 s pour laisser SQLite et les timers se fermer.

```bash
docker compose up -d --build
docker compose ps
docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' \
  "$(docker compose ps -q sextant)"   # unless-stopped
```

Après un crash du processus, Docker le relance. Après un reboot, Docker le
relance si le démon Docker est activé (`sudo systemctl enable --now docker`).
`docker compose stop` reste un arrêt volontaire : `unless-stopped` ne le
contredit pas. Pour repartir : `docker compose up -d`.

Le port publié reste `127.0.0.1:4173` par défaut. Pour l’exposer sur un réseau,
élargissez le mapping **et** `GEV_ALLOWED_HOSTS` dans un fichier d’override
Compose, sans jamais mettre de clé dans un fichier versionné.

Mise à jour :

```bash
git pull
docker compose up -d --build
```

## systemd, installation nue

L’unité fournie lance le serveur avec `npm run dev`, comme le `Dockerfile` :
c’est le serveur qui contient les middlewares API. `vite preview` ne convient
pas ici, car il ne monte pas ces routes.

### 1. Utilisateur et checkout

```bash
sudo useradd --system --create-home --home-dir /opt/sextant \
  --shell /usr/sbin/nologin sextant
sudo chown -R sextant:sextant /opt/sextant
sudo -u sextant -H bash -lc 'cd /opt/sextant && npm ci'
```

Le service doit pouvoir écrire le checkout (`.env`, `.gev/`, `.cache/`,
`node_modules/.vite/`) : c’est pour cela que `ReadWritePaths=/opt/sextant` est
déclaré.

### 2. Variables d’environnement

```bash
sudo install -d -m 0750 /etc/sextant
sudo install -m 0600 deploy/systemd/sextant.env.example \
  /etc/sextant/sextant.env
sudo editor /etc/sextant/sextant.env
```

Le fichier est lu par systemd avant l’abandon des privilèges ; il peut rester
`0600 root:root`. Ne mettez jamais une clé dans le dépôt Git. `HOST` et `PORT`
sont fixés par l’unité à `127.0.0.1:4173` ; modifiez l’unité si vous devez les
changer.

### 3. Activation

```bash
sudo install -m 0644 deploy/systemd/sextant.service \
  /etc/systemd/system/sextant.service
sudo systemctl daemon-reload
sudo systemctl enable --now sextant
systemctl status sextant --no-pager
journalctl -u sextant -f
```

`Restart=always` avec `RestartSec=5s` couvre les crashes et les OOM kills ;
`enable` couvre le reboot. `StartLimitIntervalSec=0` évite qu’une panne réseau
répétée épuise la limite de démarrage.

### 4. Vérifier que le serveur et l’armée répondent

```bash
curl -fsS http://127.0.0.1:4173/ >/dev/null
curl -fsS http://127.0.0.1:4173/api/businesses/status >/dev/null
curl -fsS http://127.0.0.1:4173/api/businesses/army
```

La dernière route est réservée au propriétaire (`GEV_OWNER_ACCESS=1`) ; un
`403` signifie que le serveur répond mais que le compte n’est pas propriétaire.
Le champ `running` de l’armée doit être `true`, et `units` doit refléter le
roster pays.

Après un redémarrage volontaire, vérifiez que l’armée a repris :

```bash
sudo systemctl restart sextant
journalctl -u sextant -n 30 --no-pager
curl -fsS http://127.0.0.1:4173/api/businesses/army | head -c 500
```

L’état de l’armée est persisté dans `.gev/agents/country-army.json` : le
redémarrage reprend le curseur et les compteurs, il ne repart pas de zéro.

## Donjons spatiaux (page publique)

`deploy/dungeon-showroom/` contient la page statique qui montre le donjon d’une
faction : le moteur `src/ui/factionDungeon.js` copié tel quel, et un instantané
de `/api/businesses/factions` avec sa date.

```bash
node deploy/dungeon-showroom/build.mjs   # remplit public/ (module + instantané)
```

Le Worker ne sert que `public/` et répond `/health` ; il se déploie avec
`deploy/dungeon-showroom/deploy.json`. **Cette page est actuellement hors
ligne** (environnements dépubliés) : le même moteur tourne dans l’onglet DONJON
de l’app. Pour rafraîchir les chiffres, récupérez
un nouvel instantané (`curl http://127.0.0.1:4173/api/businesses/factions`),
relancez le build, puis redéployez. L’instantané est figé : la page ne
interroge aucune API et n’invente aucun compteur.

## Pages publiques : hors ligne

Sextant est **une seule application**, servie par ce serveur sur
`127.0.0.1:4173`. Les pages publiques séparées (donjons, offre, point d’entrée)
ont été **dépubliées** : leur code reste dans ce dépôt, mais elles ne sont plus
en ligne. Ce qu’elles montraient vit maintenant dans l’app elle-même :

- le donjon spatial est l’onglet **DONJON** de la Salle des factions, branché sur
  `/api/businesses/factions` ;
- l’offre commerciale est le panneau **L’OFFRE** du rail de gauche, branché sur
  `/api/billing/plans` (la même table que celle appliquée par le produit).

Pour les remettre en ligne plus tard, il suffit de redéployer puis de republier
l’environnement voulu : rien n’a été supprimé.

## Démo publique (point d’entrée)

`deploy/demo-proxy/` est le point d’entrée public de Sextant. Il ne redirige
plus vers un tunnel : la page statique `public/index.html` ouvre les deux
surfaces réellement publiques (le donjon spatial et l’offre commerciale) et
dit ce qui n’est pas hébergé — l’application complète tourne sur la machine du
propriétaire.

```bash
# rien à construire : la page est un fichier unique, sans dépendance
```

Le Worker répond `/health` (`{"ok":true,"site":"sextant-demo"}`) et sert
`public/`. Si une URL publique change (nouveau site, nouveau domaine), mettez
à jour les liens de `deploy/demo-proxy/public/index.html` puis redéployez avec
`deploy/demo-proxy/deploy.json`.

Aucun tunnel, aucune URL temporaire et aucun secret ne doit revenir dans ce
Worker : c’est précisément ce qui l’avait cassé.

## Ce que le superviseur ne fait pas

- Il ne remplace pas une sauvegarde de `.gev/` (base entreprises, état de
  l’armée, snapshots macro).
- Il n’ouvre pas le port au public et ne configure pas TLS. Gardez
  `127.0.0.1:4173` derrière un reverse proxy authentifié si nécessaire.
- Il ne rend pas le serveur multi-utilisateur : l’authentification et
  `GEV_BILLING_ENFORCE=1` restent des prérequis d’un hébergement public.
