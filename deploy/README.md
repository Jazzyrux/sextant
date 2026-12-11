# Publier Sextant — une machine, une commande

Une seule publication : l'image `Dockerfile.prod` (le front construit, `/api` et
`/health`) derrière Caddy, sur une machine. C'est le seul chemin de publication.
Aucun autre hébergement (Pages, Render, sites statiques) n'est publié.

## 1. Préparer la machine

Docker + Compose 2.24 ou plus, Git, un domaine dont l'enregistrement `A`/`AAAA`
pointe vers la machine. Ouvrir 22, 80 et 443. Ne pas ouvrir 4173.

```bash
sudo useradd --create-home --shell /bin/bash sextant
sudo -u sextant git clone https://github.com/Jazzyrux/sextant.git /opt/sextant
cd /opt/sextant
sudo -u sextant cp .env.example .env
sudo -u sextant chmod 600 .env
sudo -u sextant mkdir -p .gev
sudo chown -R 1000:1000 .gev        # l'image tourne en `node` (uid 1000)
```

Dans `.env` : les clés (facultatives), plus

```dotenv
SEXTANT_DOMAIN=app.example.com
ACME_EMAIL=you@example.com
GEV_AUTH_PASSWORD_HASH=scrypt:...   # npm run public:hash-password
```

`GEV_ALLOWED_HOSTS` et `GEV_PUBLIC_ORIGIN` sont posés par `deploy/compose.yaml`.
Sans clé, l'application démarre : les panneaux nomment la clé qui manque.

## 2. Lancer

```bash
GIT_SHA=$(git rev-parse --short HEAD) \
  docker compose --env-file .env -f deploy/compose.yaml up -d --build
```

C'est la commande unique. Caddy demande le certificat TLS au premier démarrage.
L'application écoute sur `127.0.0.1:4173` ; seul Caddy est sur 80/443.

## 3. Vérifier

```bash
curl -fsS https://app.example.com/health
curl -sS -o /dev/null -w '%{http_code}\n' https://app.example.com/
curl -sS -o /dev/null -w '%{http_code}\n' https://app.example.com/api/shipwrecks
```

`/health` doit dire `"ok": true` et `"commit"` doit être le `GIT_SHA` déployé.
Le front et `/api/shipwrecks` répondent `200`. La connexion propriétaire ouvre
`https://app.example.com/login`.

## 4. Redémarrer au boot

```bash
sudo install -d -m 0750 /etc/sextant
sudo install -m 0600 /dev/null /etc/sextant/sextant.env
sudo editor /etc/sextant/sextant.env     # SEXTANT_DOMAIN, ACME_EMAIL, SEXTANT_UID, SEXTANT_GID
sudo install -m 0644 deploy/systemd/sextant.service /etc/systemd/system/sextant.service
sudo systemctl daemon-reload
sudo systemctl enable --now sextant
systemctl status sextant --no-pager
```

L'unité relance la même pile Compose et relit `GIT_SHA` dans le dépôt.

## 5. Données, sauvegarde, mise à jour

Les bases SQLite et l'état des agents vivent dans `/opt/sextant/.gev`, monté dans
le conteneur. Sauvegarde avant chaque mise à jour :

```bash
sudo tar -czf "sextant-$(date +%F).tgz" -C /opt/sextant .env .gev
sudo -u sextant git -C /opt/sextant pull
GIT_SHA=$(git -C /opt/sextant rev-parse --short HEAD) \
  docker compose -f /opt/sextant/deploy/compose.yaml up -d --build
```

## 6. Republier à chaque poussée sur `main`

`.github/workflows/deploy-image.yml` ne tourne que sur `push: main`. Il construit
l'image avec `GIT_SHA` dans l'environnement, la lance sur 4173, puis contrôle
`/health` : si le `commit` rendu n'est pas celui de la poussée, le job s'arrête
et rien n'est envoyé. Une image refusée ne reçoit aucun nom dans le registre.

L'image acceptée est publiée sur `ghcr.io/jazzyrux/sextant:<sha>` et `:main`.
C'est la même publication qu'au point 2, avec le même `deploy/compose.yaml` :
sur la machine, `up -d --build` la reconstruit depuis le dépôt, et `pull` prend
l'image déjà vérifiée.

```bash
export SEXTANT_IMAGE=ghcr.io/jazzyrux/sextant:<sha>
docker compose --env-file .env -f deploy/compose.yaml pull
docker compose --env-file .env -f deploy/compose.yaml up -d
```

## Ce qui n'est pas publié

`services/hub` (4310), `services/starnet` (4180) et `services/pipeline` (4190)
sont des services internes facultatifs. Ils ne sont pas dans l'image et ne
doivent pas recevoir de port public. Sans eux, `/health` répond
`not-configured` et le front reste servi. `npm run base:up` les lance tous les
quatre en local, sans Render.

## Sécurité

- Garder `127.0.0.1:4173`, ne publier que Caddy.
- `.env` en `0600`, jamais dans Git.
- `GEV_PUBLIC_ACCESS=1` active la page de connexion propriétaire ; un hébergement
  public garde `GEV_BILLING_ENFORCE=1`.
- Sauvegarder `.env` et `.gev/` hors de la machine.
