# Accès public, authentification et TLS

Le checkout Stripe ne doit pas être exposé directement. Ce garde d’accès public
protège toute l’application par une **page de connexion propriétaire sur TLS** :
l’opérateur saisit son identifiant et son mot de passe, le serveur vérifie le
hash scrypt et pose un cookie de session signé, `HttpOnly`, `Secure` et
`SameSite=Strict`. Les scripts peuvent continuer à utiliser **HTTP Basic**. Une
exception unique existe pour le webhook Stripe, authentifié par sa signature. Le
mode public est **désactivé par défaut** ; s’il est activé sans identifiant, sans
origine HTTPS ou sans TLS, le serveur refuse de démarrer.

Ce n’est pas un système multi-utilisateur : c’est un accès opérateur unique,
adapté à une instance Sextant auto-hébergée. Les comptes clients, les rôles et
les mots de passe oubliés ne sont pas gérés ici. Une session expire après douze
heures ; `POST /api/auth/logout` la supprime.

## Ce qui est protégé

Avec `GEV_PUBLIC_ACCESS=1` :

- toutes les pages, assets, API, `/mcp` et `/api/billing/*` demandent une session
  ou Basic auth ; un navigateur reçoit la page `/login`, pas une popup native ;
- `GET /healthz` reste public et ne renvoie que `{"ok":true}` ;
- `POST /api/billing/webhook` est le seul autre passage public, car Stripe ne
  peut pas envoyer de Basic auth ; la route vérifie `STRIPE_WEBHOOK_SECRET` sur
  le corps brut et refuse toute signature absente ou invalide ;
- une requête HTTP non TLS reçoit `426 TLS_REQUIRED` ; une requête API sans
  identifiants reçoit `401` avec `WWW-Authenticate` ;
- vingt échecs d’authentification par pair et par cinq minutes donnent `429`.

Le webhook doit tout de même arriver en HTTPS : Stripe ne doit jamais appeler
une origine HTTP publique.

## Configuration

### 1. Mot de passe

Générer un hash scrypt sans mettre le mot de passe dans l’historique ni dans
`argv` :

```bash
read -r -s PASSWORD
printf '%s' "$PASSWORD" | npm run public:hash-password
unset PASSWORD
```

Copier la ligne `scrypt:…` produite dans `.env` sous
`GEV_AUTH_PASSWORD_HASH` (les deux-points évitent l’expansion `$` de Vite). Ne jamais coller le mot de passe en clair dans le
chat, un ticket ou un fichier suivi par Git.

```dotenv
GEV_PUBLIC_ACCESS=1
GEV_AUTH_USER=owner
GEV_AUTH_PASSWORD_HASH=scrypt:16384:8:1:...
GEV_PUBLIC_ORIGIN=https://app.example
GEV_ALLOWED_HOSTS=app.example
```

`GEV_PUBLIC_ORIGIN` doit être une origine **https**, sans chemin, identifiants,
query ni fragment. Elle sert aussi aux URLs de retour Stripe Checkout.

### 2. TLS avec Caddy (recommandé)

Caddy gère le certificat public et le renouvellement automatique. Garder Vite
sur la loopback, puis laisser Caddy écouter sur 80/443 :

```dotenv
HOST=127.0.0.1
PORT=4173
GEV_TRUST_PROXY_TLS=1
GEV_PUBLIC_ORIGIN=https://app.example
GEV_PUBLIC_ACCESS=1
GEV_AUTH_USER=owner
GEV_AUTH_PASSWORD_HASH=scrypt:...
GEV_ALLOWED_HOSTS=app.example
```

```bash
npm run dev
# dans un autre terminal :
SEXTANT_DOMAIN=app.example ACME_EMAIL=you@example.com \
  caddy run --config deploy/Caddyfile --adapter caddyfile
```

Le domaine doit résoudre vers la machine et les ports 80/443 doivent être
accessibles pour l’émission ACME. Caddy envoie `X-Forwarded-Proto: https` ; le
garde ne fait confiance à cet en-tête que depuis une adresse loopback
(`GEV_TRUST_PROXY_TLS=1`). **Ne pas** publier le port Vite, et ne pas activer
cet en-tête de confiance si le serveur est joignable directement : avec ce mode,
`HOST` doit rester loopback, sinon le démarrage est refusé.

Vérifier l’en-tête de proxy dans Caddy si vous adaptez la configuration :

```caddyfile
reverse_proxy 127.0.0.1:4173
```

Caddy le pose par défaut. Un autre proxy doit conserver `Host` et envoyer
`X-Forwarded-Proto: https`.

### 3. TLS direct, sans proxy

Si un certificat et sa clé sont déjà disponibles :

```dotenv
HOST=0.0.0.0
PORT=4173
GEV_PUBLIC_ORIGIN=https://app.example
GEV_PUBLIC_ACCESS=1
GEV_AUTH_USER=owner
GEV_AUTH_PASSWORD_HASH=scrypt:...
GEV_ALLOWED_HOSTS=app.example
GEV_TLS_CERT_FILE=/etc/letsencrypt/live/app.example/fullchain.pem
GEV_TLS_KEY_FILE=/etc/letsencrypt/live/app.example/privkey.pem
```

Les deux fichiers sont obligatoires ensemble. Le serveur Vite et `vite preview`
lisent la paire et servent directement HTTPS. `HOST=0.0.0.0` est nécessaire ici
pour accepter le trafic public ; n’utilisez ce mode que si le port 4173 est
protégé par le pare-feu et que le certificat est de confiance. Aucun certificat
n’est généré par le projet : un certificat auto-signé ne doit pas être utilisé
pour un checkout public.

## Changer le mot de passe

Le gate reste un opérateur unique. La commande opérateur lit les deux mots de
passe sur **stdin** (jamais dans `argv`), vérifie l’ancien contre
`GEV_AUTH_PASSWORD_HASH`, écrit le nouveau hash de façon atomique, puis vérifie
le fichier dans un **processus Node neuf** avant d’envoyer la notification :

```bash
read -r -s -p 'Mot de passe actuel : ' CURRENT; echo
read -r -s -p 'Nouveau mot de passe : ' NEW; echo
printf '%s\n%s\n' "$CURRENT" "$NEW" | npm run public:change-password -- --env-file .env
unset CURRENT NEW
```

La commande exige une seule ligne `GEV_AUTH_PASSWORD_HASH`, un fichier
`GEV_PUBLIC_ACCESS=1` valide et un nouveau mot de passe d’au moins 12
caractères. Elle refuse un mot de passe actuel incorrect **avant** toute
écriture. Si l’écriture réussit mais que la relecture ou la vérification dans un
processus neuf échoue, elle restaure le contenu d’origine. Si la notification
échoue après une vérification réussie, le mot de passe reste changé et la
commande sort en erreur : le reçu indique alors `passwordChanged: true` et
`notificationSent: false`.

Le serveur qui tourne déjà garde l’ancien hash en mémoire : redémarrez-le après
la commande pour appliquer le nouveau. Les sessions signées existantes sont
alors invalidées, car leur signature dépend du hash.

### Notification

La notification réutilise le client SMTP et le générateur MIME du sidecar
existant (`starnet-harness/sidecar/mcp`). Le client utilise **TLS implicite**,
comme le connecteur Gmail :

```dotenv
GEV_PASSWORD_NOTIFY_TO=owner@example.com
GEV_PASSWORD_NOTIFY_FROM=sextant@example.com
GEV_SMTP_HOST=smtp.example.com
GEV_SMTP_PORT=465
GEV_SMTP_USER=sextant@example.com
GEV_SMTP_PASS=...
```

`GEV_PASSWORD_NOTIFY_FROM` peut être omis si `GEV_SMTP_USER` est l’adresse
d’expédition. Le message contient l’expéditeur, le destinataire, la date, le
sujet et l’identifiant concerné ; il ne contient jamais le mot de passe ni le
hash.

Pour une preuve locale **sans aucun réseau**, utiliser une copie temporaire du
fichier d’environnement et un répertoire de capture :

```bash
node scripts/change-public-password.mjs \
  --env-file /tmp/sextant-test.env \
  --capture-dir /tmp/sextant-mail
```

Ce mode écrit le message MIME réel (`.eml`) et ses métadonnées (`.json`) dans le
répertoire, et n’ouvre aucune connexion SMTP. Il sert à vérifier le contenu
(expéditeur, destinataire de test, sujet, corps, horodatage) sans modifier un
vrai `.env` ni envoyer de courriel de production.

## Vérification

```bash
# Caddy redirige HTTP vers HTTPS
curl -I http://app.example/

# Un navigateur reçoit la page de connexion (200), pas une popup Basic
curl -H 'Accept: text/html' https://app.example/

# Sans identifiants : l’API répond 401, pas de checkout
curl -I https://app.example/api/billing/plans

# Avec les identifiants de l’opérateur : 200
curl -u owner https://app.example/api/billing/plans

# Le webhook ne répond pas 401 : il vérifie la signature (400 ici)
curl -i -X POST https://app.example/api/billing/webhook \
  -H 'Content-Type: application/json' \
  -d '{"id":"evt_unsigned","type":"customer.created"}'

# TLS public
openssl s_client -connect app.example:443 -servername app.example </dev/null
```

Quand les clés Stripe et les prix sont configurés, le checkout doit être testé
en mode test :

```bash
curl -u owner -X POST https://app.example/api/billing/checkout \
  -H 'Content-Type: application/json' \
  -d '{"plan":"solo"}'
```

La réponse doit contenir une URL `https://checkout.stripe.com/...`. Ne pas
payer une session de test et ne pas basculer en clé live avant d’avoir vérifié
le webhook signé.

## Limites honnêtes

- La connexion protège l’accès, pas les données au repos ; le chiffrement local
  est traité séparément dans [VECTORS.md](VECTORS.md).
- Un seul opérateur. Le changement passe par `npm run public:change-password` :
  il vérifie l’ancien mot de passe, écrit le nouveau hash et envoie une
  notification. Le serveur en cours doit être redémarré pour appliquer le
  nouveau hash ; les sessions signées existantes sont alors invalidées.
- Le client SMTP du sidecar `starnet-harness` est réutilisé pour la notification.
  Le connecteur Gmail reste un outil de collecte séparé.
- Le webhook est volontairement public ; sa sécurité repose sur la signature
  Stripe et sur `STRIPE_WEBHOOK_SECRET`, pas sur l’authentification Basic.
- Un certificat auto-signé ou un proxy mal configuré ne rend pas le checkout
  public sûr. Utiliser un certificat de confiance et vérifier que le port Vite
  n’est pas exposé.
- Le websocket HMR du serveur de développement exige les mêmes identifiants
  Basic ; s’il est refusé, rechargez la page manuellement. `vite preview` n’a
  pas de websocket HMR.
- Le site marketing statique est distinct de ce serveur ; cette protection
  concerne le serveur qui porte le checkout et les API.
