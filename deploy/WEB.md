# L’application publiée : une image, un serveur

`Dockerfile.prod` construit le client et démarre **un** processus
(`services/web/server.mjs`) qui sert `dist/`, monte les routes `/api/*` et
répond à `GET /health`. C’est la version publiée. `Dockerfile` et
`compose.yaml` restent la pile de développement locale ; ils ne changent pas.

```
npm ci → vite build → dist/            (à la construction de l’image)
node services/web/server.mjs           (à l’exécution)
  ├── dist/                 le client construit
  ├── /api/*                les mêmes modules que `npm run dev`
  └── /health               commit, heure de démarrage, état des services
```

Le serveur de prévisualisation de Vite appelle `configurePreviewServer` de
chaque greffon d’API. Pour cette raison, `vite preview` monte réellement les
routes `/api/*` : ce n’est pas un simple serveur de fichiers.

## Lancer l’image

Les noms de variables de la version publiée sont dans `deploy/env.prod.example`
(la liste complète du développement locale reste `.env.example`).

```bash
GIT_SHA=$(git rev-parse --short HEAD) docker compose -f compose.prod.yaml up -d --build
curl -sS http://127.0.0.1:4173/health | jq .
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4173/api/shipwrecks
```

Sans Compose :

```bash
docker build -f Dockerfile.prod --build-arg GIT_SHA=$(git rev-parse --short HEAD) -t sextant-web .
docker run --rm -p 4173:4173 --env-file .env sextant-web
```

## `GET /health`

```json
{
  "ok": true,
  "service": "sextant-app",
  "version": "b782f1a",
  "commit": "b782f1a",
  "startedAt": "2026-12-09T03:31:51.408Z",
  "uptimeSeconds": 7,
  "services": {
    "web": { "status": "up" },
    "api": { "status": "up" },
    "registers": { "status": "not-configured" },
    "voice": { "status": "no-key", "mode": "browser-webrtc" },
    "realtime": { "status": "no-key", "mode": "browser-webrtc" },
    "starnet": { "status": "not-configured" },
    "pipeline": { "status": "not-configured" }
  }
}
```

Le commit vient de `GIT_SHA`, sinon de `RENDER_GIT_COMMIT` (Render le fournit
seul), sinon de `.git`, sinon `unknown`. Les services internes ne sont sondés
que si leur URL est déclarée (`HUB_URL`, `GEV_STARNET_URL`,
`GEV_PIPELINE_URL`). Aucun secret n’est affiché : la voix dit seulement si une
clé existe.

## Ce qui tourne dans un seul conteneur, et ce qui n’y tourne pas

| Service | Dans l’image ? | Pourquoi |
| --- | --- | --- |
| Le client + `/api/*` (ADS-B, AIS, radio, CCTV, marine, facturation, voix) | oui | une seule application Node |
| La voix et le temps réel | oui | le serveur ne frappe qu’un jeton court ; la parole est un WebRTC **du navigateur** vers OpenAI/Gemini |
| Récepteurs SDR, pont Revit | oui (côté client) | `webrtlsdr` et MCP stdio vivent dans la page ou en stdio ; ils n’écoutent pas |
| `services/hub` — l’API des registres | **non** | il lit un dossier de données hors dépôt (`HUB_DATA_DIR`) ; c’est un second processus |
| `services/starnet` — agents, entreprises, bureaux | **non** | écrit une base SQLite durable `.gev/` ; c’est un second processus |
| `services/pipeline` — La Source | **non** | orchestre des lectures longues ; c’est un second processus |

L’application reste utilisable sans ces trois services : chaque panneau nomme
ce qui manque, et `/health` le dit. Les routes d’agents répondent alors `503`
avec un corps JSON ; ce n’est pas une panne du serveur web.

Topologie minimale pour tout avoir : l’image publiée pour le client et l’API,
puis `services/hub` et `services/starnet` sur le même réseau privé, avec un
volume pour `.gev/`, et `HUB_URL` / `GEV_STARNET_URL` déclarés sur le service
web. Aucun de ces deux services n’a besoin d’être public.

## Le socle sans Render

`npm run base:up` construit le front puis démarre le superviseur existant
(`scripts/watchdog.mjs`) en mode `web` : le hub (4310), StarNet (4180), La
Source (4190) et le serveur publié (4173, `services/web/server.mjs`). Toutes
les données restent dans le checkout, sous `.gev/` (`.gev/hub` pour le hub).
Aucun compte, aucune URL Render, aucun nom de domaine n’est requis.

```bash
npm ci
npm run base:up
curl -sS http://127.0.0.1:4173/health | jq .
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4173/api/shipwrecks
```

La même commande suffit sur une machine à soi. `GEV_HOST=0.0.0.0` ouvre
l’écoute à une autre interface ; ajoutez alors ce nom à `GEV_ALLOWED_HOSTS`,
sinon l’en-tête `Host` reçoit `403`. Un arrêt par `Ctrl-C` arrête les quatre
processus.

Sans Render, tout ce qui ne dépend pas d’un hébergement extérieur marche :
le front construit, `/api/*`, `/health`, les quatre services, les clés locales
et les données `.gev/`. Un **domaine**, un **TLS public**, un **webhook public**
et un **bucket** ne sont pas fournis : Stripe Checkout reste inactif tant que
`GEV_PUBLIC_ORIGIN` n’est pas une origine https publique, et `RENDER_*` reste
inutile. Render est une option de déploiement, jamais une dépendance du socle.

Les variables lues au démarrage (`HUB_URL`, `GEV_STARNET_URL`,
`GEV_PIPELINE_URL`) sont posées par le superviseur. Les services internes sont
facultatifs pour `services/web` : sans eux, `/health` dit `not-configured` et
le front reste servi.

## Render (optionnel)

Render est choisi parce qu’il accepte ce `Dockerfile.prod` tel quel, offre un
palier gratuit sans carte (0,1 CPU, 512 Mo), un TLS et un nom `onrender.com`,
et redéploie à chaque poussée sur `main`. Rien dans le socle ne lit
`render.yaml` : le fichier ne sert qu’à ce déploiement.

`render.yaml` décrit le service. Une seule action manuelle :

1. Render → **New** → **Blueprint** → choisir ce dépôt.
2. Renseigner les variables marquées `sync: false` dans le tableau de bord
   (clés OpenAI/Gemini/Google, etc.). Elles ne sont jamais lues depuis le
   fichier, donc aucun secret n’entre dans le dépôt.
3. `GEV_ALLOWED_HOSTS` n’est pas nécessaire pour le nom `onrender.com` :
   `RENDER_EXTERNAL_HOSTNAME` est ajouté automatiquement et les autres en-têtes
   `Host` reçoivent `403`. Ajoutez-le seulement pour un domaine personnel.

Le redéploiement est intégré (`autoDeploy: true`, branche `main`) : il n’y a
pas de workflow de déploiement à maintenir. Pour forcer un déploiement sans
pousser de commit, utiliser le Deploy Hook du service :

```bash
curl -fsS -X POST "$RENDER_DEPLOY_HOOK"
```

`.github/workflows/deploy-image.yml` ne déploie pas : il construit la même
image, la démarre et refuse une image dont `/health` ne nomme pas le commit ou
dont `/api/shipwrecks` ne renvoie pas de données.

Le palier gratuit s’endort après 15 minutes sans trafic ; la première requête
attend environ une minute. Le disque n’est pas durable : `.gev/` est perdu à
chaque redéploiement. Pour un usage réel, prendre le palier à 7 $/mois (pas de
veille) et un disque persistant.
