# Sextant on a Hetzner VPS (Docker + Caddy)

This is the production-shaped deployment for a single-operator Sextant instance:
the app runs in Docker on the host network, bound to `127.0.0.1:4173`, and a
Caddy container terminates HTTPS and proxies to it. Nothing except SSH, HTTP and
HTTPS is exposed.

Use a Hetzner Cloud server (CX22 or larger, Ubuntu 24.04) and a domain or
subdomain you control, for example `app.example.com`. The app's login page is
served at `https://app.example.com/login`; the owner console is available after
login.

## 1. DNS

Create an `A` record (and `AAAA` if you use IPv6) for the subdomain pointing to
the server's public IP. Wait until it resolves:

```bash
dig +short app.example.com
```

## 2. Server and firewall

```bash
ssh root@SERVER_IP
apt update
apt install -y docker.io docker-compose-v2 git ufw
systemctl enable --now docker
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```

Do not open `4173`: the app binds loopback and Caddy is its only public entry.

## 3. Checkout

```bash
useradd --create-home --shell /bin/bash sextant
usermod -aG docker sextant
su - sextant
docker ps   # must succeed without sudo
git clone https://github.com/bilawalsidhu/gods-eye-view.git sextant
cd sextant
```

If the repository is private, use a deploy key or copy the checkout with
`rsync`; never put a GitHub token in a tracked file.

## 4. Configure the owner login

Create the runtime environment from the template and keep it out of Git:

```bash
cp .env.example .env
chmod 600 .env
read -r -s PASSWORD
printf '%s' "$PASSWORD" | npm run public:hash-password
unset PASSWORD
```

Copy the printed `scrypt:...` line into `.env` as
`GEV_AUTH_PASSWORD_HASH=...`. Add these values:

```dotenv
GEV_PUBLIC_ACCESS=1
GEV_AUTH_USER=owner
GEV_AUTH_PASSWORD_HASH=scrypt:...
GEV_PUBLIC_ORIGIN=https://app.example.com
GEV_OWNER_ACCESS=1
GEV_BUSINESS_AGENTS=1
```

`GEV_PUBLIC_ORIGIN` and `GEV_ALLOWED_HOSTS` are also supplied by the Compose
file from `SEXTANT_DOMAIN`; keeping the origin here makes Stripe and other
absolute links correct.

## 5. Start the stack

From the repository root:

```bash
SEXTANT_DOMAIN=app.example.com \
ACME_EMAIL=you@example.com \
docker compose -f deploy/compose.hetzner.yaml up -d --build
```

If the `sextant` user's UID/GID are not `1000`, pass them explicitly so the
bind-mounted checkout stays writable:

```bash
SEXTANT_UID=$(id -u) SEXTANT_GID=$(id -g) \
SEXTANT_DOMAIN=app.example.com ACME_EMAIL=you@example.com \
docker compose -f deploy/compose.hetzner.yaml up -d --build
```

The Compose file runs:

- **sextant** with `network_mode: host`, `HOST=127.0.0.1`, `PORT=4173`, the
  public login gate enabled, and a restart policy;
- **caddy** with `network_mode: host`, automatic Let's Encrypt certificates, and
  a reverse proxy to `127.0.0.1:4173`.

Caddy needs ports 80 and 443 reachable for the ACME challenge. The app's
`.env` is mounted through the repository bind mount; it is never copied into an
image.

## 6. Verify

```bash
docker compose -f deploy/compose.hetzner.yaml ps
curl -fsS http://127.0.0.1:4173/healthz
curl -I https://app.example.com/
curl -H 'Accept: text/html' https://app.example.com/   # page /login, 200
curl -I https://app.example.com/api/billing/plans      # 401 without session
```

Open `https://app.example.com/login`, sign in with the owner password, then
check:

- the globe and the admin panel load;
- **ADMIN · CONNECTIONS** opens;
- `SCANNER 3 PAGES` is present and feeds the same global MCP registry;
- `AJOUTER UNE API` opens the HTTP/SQLite source form;
- a scan or a source declaration succeeds and appears in the ecosystem view.

## 7. Operate

```bash
docker compose -f deploy/compose.hetzner.yaml logs -f sextant
docker compose -f deploy/compose.hetzner.yaml restart sextant
docker compose -f deploy/compose.hetzner.yaml down
```

After a code update:

```bash
git pull
SEXTANT_DOMAIN=app.example.com ACME_EMAIL=you@example.com \
  docker compose -f deploy/compose.hetzner.yaml up -d --build
```

The application data lives in `.gev/` in the checkout (SQLite, army state,
provider snapshots) and in `.env`. Back both up before upgrades:

```bash
tar -czf "sextant-backup-$(date +%F).tgz" .env .gev
```

Caddy's certificates and account state live in the `caddy_data` Docker volume,
so renewals survive container recreation.

## 8. Security notes

- Keep `HOST=127.0.0.1` in the app container. The public gate trusts
  `X-Forwarded-Proto` only from loopback; changing this would make the proxy
  header spoofable.
- Do not publish port 4173 or put the app directly on the internet.
- The login is a single-operator gate, not multi-tenancy. Do not share the
  password; rotate it by regenerating `GEV_AUTH_PASSWORD_HASH` and restarting.
- Keep `.env`, `.gev/` and the Caddy volume out of Git and off public disks.
- Set `GEV_BILLING_ENFORCE=1` only after the Stripe flow has been tested.

## 9. If Caddy cannot issue a certificate

Check, in this order:

1. DNS resolves to the server;
2. ports 80 and 443 are open in the Hetzner firewall and `ufw`;
3. no other service is listening on 80/443 (`ss -ltnp`);
4. `docker compose ... logs caddy` shows the ACME error;
5. the domain is not behind a proxy that terminates TLS before Caddy.
