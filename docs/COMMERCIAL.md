# Commercialisation

Two separate things ship together:

- the **commercial site** — static, public, generated from the plan table;
- the **product's billing** — plans, quotas, usage, Stripe, and a metered model
  endpoint, all inside the app.

They share one source of truth: [`server/billing/plans.js`](../server/billing/plans.js).
The page cannot advertise a price or a quota the API does not enforce.

## What is online

| Environment | URL                                                         |
| ----------- | ----------------------------------------------------------- |
| Production  | https://site-a477900da3c4497cb149ac8bdbe1cdd6.freebuff.page |
| Preview     | https://site-f5b4583a274a446798cd05948a981ffc.freebuff.page |

Rebuild and redeploy after any plan change:

```bash
SITE_CONTACT=vous@votredomaine.fr npm run site:build
# then deploy repo/site/deploy.json with the Sites tooling
```

`SITE_CONTACT` is the only value you must set: it fills every `mailto:` on the
page. The default is a placeholder — replace it before sharing the link.

## Plans

| Plan       | Price      | Companies | Questions | Studies  | AI calls | Sources  | Seats    |
| ---------- | ---------- | --------- | --------- | -------- | -------- | -------- | -------- |
| Démo       | 0 €        | 150       | 50        | 3        | 0        | 1        | 1        |
| Solo       | 39 €/mois  | 5 000     | 2 000     | 200      | 300      | 3        | 1        |
| Business   | 149 €/mois | 50 000    | 20 000    | 2 000    | 3 000    | 20       | 10       |
| Scale      | 490 €/mois | 250 000   | 100 000   | 20 000   | 15 000   | 100      | 50       |
| Entreprise | devis      | fair use  | fair use  | fair use | fair use | fair use | fair use |

`null` limits are **fair use**, never "unlimited": the page says `fair use`, the
API reports `fairUse: true`.

Two kinds of quota:

- **consumption** (`queries`, `studies`, `aiCalls`): summed per billing period,
  reset at the first of the month (UTC);
- **stock** (`companies`, `sources`, `seats`): the current size, measured live
  from the book and the declared sources.

## Le produit données

L'abonnement et la licence de données sont deux offres distinctes. La base
norvégienne est exportable avec sa licence et sa provenance : voir
[`DATA-PRODUCT.md`](DATA-PRODUCT.md). Elle ne passe pas par Stripe tant que le
prix dépend du périmètre ; le site public ouvre un devis, pas un faux bouton
d'achat.

```bash
npm run ingest:register
npm run export:dataset
```

Le manifeste livré avec l'export contient les comptages, les licences, la règle
de score et la version du modèle. Un acheteur peut donc vérifier la base avant
de signer.

## API

| Route                        | Purpose                                                  |
| ---------------------------- | -------------------------------------------------------- |
| `GET /api/billing/plans`     | public catalogue (no env names, no secrets)              |
| `GET /api/billing/account`   | plan, quotas, usage, storage counters, enforcement mode  |
| `GET /api/billing/usage`     | the same plus the last 20 metered events                 |
| `POST /api/billing/checkout` | `{plan, email?}` → Stripe Checkout URL                   |
| `POST /api/billing/portal`   | Stripe customer portal URL                               |
| `POST /api/billing/plan`     | local plan switch (demo / self-host only)                |
| `POST /api/billing/webhook`  | Stripe events, signature-verified over the raw body      |
| `GET /api/ai/status`         | whether a model key is configured, and the plan's models |
| `POST /api/ai/insight`       | `{prompt, context?, model?}` → metered answer            |

Refusals are explicit: `402` with `code: "QUOTA_EXCEEDED"`, the quota, and the
plan that would lift it; `402` with `code: "MODEL_NOT_IN_PLAN"` and an `upgrade`;
`409` with `code: "NEEDS_CONFIG"` and the missing environment variable names.

## Environment

The Stripe credentials, price ids and return origin can be saved in the
encrypted **ADMIN · CONNECTIONS** vault; `stripeConfig()` reads them before the
environment. The variables below remain the headless fallback and the names
that the admin screen stores. See [ADMIN-CONNECTIONS.md](ADMIN-CONNECTIONS.md).

| Variable                                     | Default                        | Effect                                       |
| -------------------------------------------- | ------------------------------ | -------------------------------------------- |
| `STRIPE_SECRET_KEY`                          | —                              | enables Checkout and the portal              |
| `STRIPE_WEBHOOK_SECRET`                      | —                              | required to accept webhooks                  |
| `STRIPE_PRICE_SOLO` / `_BUSINESS` / `_SCALE` | —                              | maps a Stripe price to a plan                |
| `GEV_PUBLIC_ORIGIN`                          | —                              | origin used for checkout return URLs         |
| `GEV_PLAN`                                   | `demo`                         | plan of the local account before any payment |
| `GEV_ACCOUNT_ID` / `_EMAIL` / `_NAME`        | `default`                      | the local account                            |
| `GEV_BILLING_DB`                             | `.gev/billing.sqlite`          | accounts, usage, provider events             |
| `GEV_BILLING_ENFORCE`                        | off                            | `1` turns quotas into 402s                   |
| `GEV_BILLING_ALLOW_LOCAL_PLAN`               | off                            | `1` lets `/plan` switch without Stripe       |
| `GEV_AI_API_KEY`                             | falls back to `OPENAI_API_KEY` | model provider key                           |
| `GEV_AI_BASE_URL`                            | `https://api.openai.com/v1`    | OpenAI-compatible endpoint                   |
| `GEV_AI_TIMEOUT_MS`                          | `45000`                        | upstream timeout                             |

## Stripe setup

1. Create a product per paid plan, monthly EUR price, and copy the three price
   ids into `STRIPE_PRICE_*`. With a test key in `.env`
   (`STRIPE_SECRET_KEY=sk_test_…`; never paste it into chat), run
   `npm run stripe:test-prices`. The script refuses a live key, reuses prices by
   `lookup_key`, verifies their amount/currency/interval, and writes the three
   ids into `.env` without printing the file's existing values.
2. Add the webhook endpoint `https://<votre-domaine>/api/billing/webhook` with
   `checkout.session.completed`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.payment_failed`; copy the signing
   secret into `STRIPE_WEBHOOK_SECRET`.
3. Set `GEV_PUBLIC_ORIGIN` to the public origin, because Checkout redirects back
   to it.
4. Test with the Stripe CLI: `stripe listen --forward-to localhost:3001/api/billing/webhook`,
   then `stripe trigger checkout.session.completed`.
5. Set `GEV_BILLING_ENFORCE=1` only once the flow has been verified end to end —
   before that, usage is recorded but nothing is blocked.

Events are idempotent: a retried webhook is stored once and does not replay the
plan change.

## The model endpoint

`POST /api/ai/insight` never calls the provider on a refused request: the plan's
model list, the call quota and the token budget are checked first, then the call
is made, then it is charged. The system prompt pins the model to the supplied
JSON context and forbids inventing a figure, so the answer can only recombine
what the app computed.

The key stays server-side; the browser receives text and a usage line.

## What is live, what is not

**Live**: the commercial site in production, the plans and quotas enforced by
the API, metering, Stripe Checkout + webhook (once keys are set), the metered
model endpoint.

**Not done, deliberately**: no in-app billing screen yet (the API is complete and
testable with `curl`), no invoice history, no proration, no multi-tenant
accounts — this build has **one account per deployment**, identified by
`GEV_ACCOUNT_ID`. Multi-tenancy is the next step before selling self-serve at
scale.

## Hosting the product itself

The app is a Node server (Vite dev server as the runtime, with SQLite beside it);
it is not deployable to the static Sites hosting used for the marketing site.

```bash
docker compose up        # http://127.0.0.1:4173
```

Before exposing it publicly, enable the app-level access gate: it puts the
whole server behind HTTP Basic over TLS and exempts only the signature-verified
Stripe webhook. Set `GEV_PUBLIC_ACCESS=1`, `GEV_AUTH_USER`,
`GEV_AUTH_PASSWORD_HASH` and `GEV_PUBLIC_ORIGIN=https://…`, then use Caddy
(automatic TLS) or direct certificate files; [PUBLIC-ACCESS.md](PUBLIC-ACCESS.md)
has the exact commands and verification. The app still brokers your provider
keys and has no multi-user accounts of its own; per-tenant auth is part of the
multi-tenancy work above.

Invoices, VAT and receipts are handled by Stripe (Stripe Tax is enabled on
checkout). If you would rather not register for VAT at all, a merchant of record
such as Paddle can replace Stripe; the plan table and the quota layer stay
unchanged, only `server/billing/stripe.js` is provider-specific.

## The free model is part of every plan

The self-hosted model is included from Démo upward (25 calls / 25 000 tokens on
Démo), because it costs the operator nothing. Hosted models remain the paid
differentiator. `docs/AI-MODELS.md` documents the provider resolution and why
Freebuff's free inference is not used.

## The owner's seat

`GEV_OWNER_ACCESS=1` selects an internal `owner` plan: every feature, every
model, and six fair-use quotas (`null`). It is deliberately absent from
`PLAN_ORDER`, so it never appears in the catalogue, in an upgrade path or on the
site. A self-hosted checkout turns it on in `.env`; a hosted deployment keeps
`GEV_BILLING_ENFORCE=1` and resolves normal accounts to their real plan.
