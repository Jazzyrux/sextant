# Déployer ATLAS sur le serveur Hetzner

Une machine, trois services Compose : `socle` (site ATLAS, port 4173),
`starnet` (4180) et `pipeline` (4190). Le serveur public actuel est
`37.27.83.112` (Ubuntu 24.04, 4 vCPU, 8 Go RAM, 150 Go SSD, Docker CE 27.5.1,
Compose 2.32.4), dépôt dans `/opt/sextant`.

## 1. Accès SSH

Le SSH écoute sur les ports **22 et 443** (le port 443 sert aux réseaux qui
bloquent la sortie 22). Depuis une machine qui ne sort pas sur 22 :

```bash
ssh -p 443 -i atlas_server_key root@37.27.83.112
```

La clé `atlas_server_key` n'est pas dans le dépôt. Ne jamais la committer.

## 2. Ports ouverts

| Port | Service | Exposition |
|---|---|---|
| 22, 443 | SSH (sshd) | public |
| **4173** | `socle` (site ATLAS) | **public — `http://37.27.83.112:4173`** |
| 4180 | `starnet` | boucle locale `127.0.0.1` seulement |
| 4190 | `pipeline` | boucle locale `127.0.0.1` seulement |

Le pare-feu local (ufw) est inactif : c'est le pare-feu Hetzner qui filtre.
Il faut y ouvrir TCP 4173 pour rendre le site public. Pour 80/443 en reverse
proxy : 443 est déjà pris par sshd, 80 est fermé par le pare-feu Hetzner, et
aucun nom de domaine n'est configuré ; un proxy TLS (Caddy) demande un domaine
et un des deux ports.

Le site est servi sans authentification (`GEV_PUBLIC_ACCESS` non défini) : à
garder présent à l'esprit avant d'y mettre des clés payantes dans `.env`.

## 3. Premier déploiement

```bash
git clone --branch main https://github.com/Jazzyrux/sextant.git /opt/sextant
cd /opt/sextant
cp .env.example .env
chmod 600 .env
mkdir -p .gev
chown -R 1000:1000 /opt/sextant       # l'image tourne en `node` (uid 1000)
docker compose -f deploy/compose.yaml up -d --build
```

`.env` contient les clés facultatives (fournisseurs de cartes, OpenAI, etc.).
Sans clé, le site démarre et les panneaux nomment la clé qui manque.

## 4. Vérifier

```bash
docker compose -f deploy/compose.yaml ps
docker compose -f deploy/compose.yaml logs --tail=50 socle
curl -sS -o /dev/null -w '%{http_code}\n' http://37.27.83.112:4173/
curl -sS http://37.27.83.112:4173/atlas/referentiels/couverture.json | head -c 200
```

Vérifier aussi dans un navigateur : l'écran ATLAS s'affiche et le dossier de la
commune de Cherval (code INSEE `24119`) répond dans l'agent ATLAS.

## 5. Mise à jour

```bash
cd /opt/sextant
tar -czf "/root/sextant-$(date +%F).tgz" .env .gev
git pull
chown -R 1000:1000 .gev
GIT_SHA=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yaml up -d --build
```

Les services redémarrent seuls (`restart: unless-stopped`) et au boot parce que
le service Docker est activé. Les données persistent dans `.gev` (hébergé par
l'hôte) et dans le volume nommé `pipeline-layers`.

## 6. Ancien chemin mono-image avec Caddy

`deploy/Caddyfile` et `deploy/systemd/sextant.service` décrivent la publication
mono-image (`Dockerfile.prod`) derrière Caddy sur 80/443. Ce chemin n'est pas
utilisé sur `37.27.83.112` (pas de domaine, 443 pris par sshd) ; il reste
disponible pour une machine avec domaine et ports 80/443 libres.
