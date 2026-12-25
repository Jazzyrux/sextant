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

## 2. Ports et pare-feu

| Port | Service | Exposition |
|---|---|---|
| 22, 443 | SSH (sshd) | public |
| **4173** | `socle` (site ATLAS, build de production) | **public — `http://37.27.83.112:4173`** |
| 4180 | `starnet` | boucle locale `127.0.0.1` seulement |
| 4190 | `pipeline` | boucle locale `127.0.0.1` seulement |

Le pare-feu local **ufw est actif** : refus par défaut en entrée, seuls TCP
22, 443 et 4173 sont ouverts. Le pare-feu Hetzner Cloud filtre aussi. Ne pas
ouvrir les ports 4180 et 4190 : le socle les joint par le réseau Compose.
Aucun port de développement Vite (3000, 5173–5180, 8080, 18083) n'est écouté
ni ouvert.

Pour 80/443 en reverse proxy : 443 est déjà pris par sshd, 80 est fermé, et
aucun nom de domaine n'est configuré ; un proxy TLS (Caddy) demande un domaine
et un des deux ports.

Le site est servi sans authentification (`GEV_PUBLIC_ACCESS` non défini) : à
garder présent à l'esprit avant d'y mettre des clés payantes dans `.env`.

## 3. Mode production seulement pour le socle

`socle` construit l'image `Dockerfile.prod` : `npm run build` produit `dist/`,
puis `services/web/server.mjs` sert ce build statique et monte les routes
`/api/*` (dont `/api/ai/*`). Le conteneur ne monte **ni le dépôt ni `.env`** :
il ne peut pas modifier le code de l'hôte et ne lit aucune clé.

Règles à ne jamais reprendre :

- Ne jamais publier le `Dockerfile` de développement (`node scripts/docker-start.mjs`,
  soit `vite dev`) sur une interface publique. Le serveur de développement lit
  et transforme des fichiers pour chaque requête ; un fichier de configuration
  modifié y exécute du code.
- Ne jamais monter le dépôt (`..:/app`) ni `.env` dans un conteneur exposé
  publiquement.
- Après toute mise à jour, vérifier que le port 4173 sert le build
  (`/health` répond, les fichiers servis sont hachés sous `/assets/`) et que
  `ss -tlnp` ne montre que 22, 443, 4173, 4180 et 4190.

## 4. Incident du 25 décembre 2026

Le 25/12 vers 22:04 UTC, le serveur a balayé `103.39.22.0/24` (ports 3000 à
8082 et 18083) ; Hetzner a ouvert l'abus `2612:4FWRTSC4FQSF`. Cause : le
conteneur `socle` servait le serveur de développement Vite (port 4173) exposé
publiquement, et `vite.config.js` sur l'hôte avait été modifié (non commité)
pour y injecter un faux plugin `vite:dep-scan` (`__FZ_DOOR_V4__`) qui lançait
`/home/node/.cache/vite/esbuild`, un binaire caché, et un dropper
`esbuildfeb`.

Mesures appliquées :

- conteneur `socle` compromis arrêté et supprimé, `vite.config.js` restauré à
  `HEAD`, volume anonyme et image `sextant-socle` supprimés ;
- `socle` reconstruit depuis `Dockerfile.prod`, sans montage du dépôt ni du
  `.env` ;
- ufw activé (refus par défaut, 22/443/4173) ;
- contrôles faits sur l'hôte (clé SSH unique, aucune crontab, aucun service
  systemd ajouté, aucun binaire suspect) et dans `starnet` et `pipeline`.

`.env` ne contenait aucune clé API (16 valeurs : noms de modèles et 1 URL
AIS), mais il était lisible par le conteneur `socle` par le montage du dépôt.
En cas de doute, refaire les clés si `.env` en reçoit un jour.

## 5. Premier déploiement

```bash
git clone --branch main https://github.com/Jazzyrux/sextant.git /opt/sextant
cd /opt/sextant
cp .env.example .env
chmod 600 .env
mkdir -p .gev
chown -R 1000:1000 /opt/sextant       # les images tournent en `node` (uid 1000)
docker compose -f deploy/compose.yaml up -d --build
```

`.env` contient les clés facultatives (fournisseurs de cartes, OpenAI, etc.).
Sans clé, le site démarre et les panneaux nomment la clé qui manque.

## 6. Vérifier

```bash
ufw status verbose
docker compose -f deploy/compose.yaml ps
ss -tlnp
docker compose -f deploy/compose.yaml logs --tail=50 socle
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4173/
curl -sS http://127.0.0.1:4173/health
curl -sS http://127.0.0.1:4173/atlas/referentiels/couverture.json | head -c 200
```

Vérifier aussi dans un navigateur : l'écran ATLAS s'affiche et le dossier de la
commune de Cherval (code INSEE `24119`) répond dans l'agent ATLAS.

## 7. Mise à jour

```bash
cd /opt/sextant
tar -czf "/root/sextant-$(date +%F).tgz" .env .gev
git pull
chown -R 1000:1000 .gev
GIT_SHA=$(git rev-parse --short HEAD) docker compose -f deploy/compose.yaml up -d --build
```

Les services redémarrent seuls (`restart: unless-stopped`) et au boot parce que
le service Docker est activé. Les données persistent dans `.gev` (hébergé par
l'hôte) et dans le volume nommé `pipeline-layers`. Le socle est sans état :
chaque mise à jour le reconstruit depuis le dépôt.

## 8. Ancien chemin mono-image avec Caddy

`deploy/Caddyfile` et `deploy/systemd/sextant.service` décrivent la publication
mono-image (`Dockerfile.prod`) derrière Caddy sur 80/443. Ce chemin n'est pas
utilisé sur `37.27.83.112` (pas de domaine, 443 pris par sshd) ; il reste
disponible pour une machine avec domaine et ports 80/443 libres.
