import { readRequestBodyCapped } from './common/request.js';
import { sameSiteGated } from './common/same-site.js';
import { hasProxySignals } from '../../src/localRequestGate.mjs';
import {
  isLoopbackAddress,
  resolvePublicAccessConfig,
} from '../security/publicAccess.js';
import { businessBilling } from '../billing/instance.js';
import { planCatalog, planFor } from '../billing/plans.js';
import {
  applyStripeEvent,
  createCheckoutSession,
  createPortalSession,
  stripeConfig,
  verifyWebhookSignature,
} from '../billing/stripe.js';

/**
 * `/api/billing/*` — plans, the subscriber's account, its usage, and the
 * checkout / portal / webhook trio.
 *
 * The webhook is the only route without the same-site gate: Stripe calls it
 * from outside. It is authenticated by its signature over the exact bytes
 * received, and refuses anything unsigned.
 */

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function jsonBody(req, res) {
  try {
    const text = (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString();
    return JSON.parse(text || '{}');
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return null;
  }
}

function publicOrigin(req) {
  const configured = stripeConfig().appOrigin;
  if (configured) return configured;
  const host = req.headers?.host;
  if (!host) return null;
  return `${req.socket?.encrypted ? 'https' : 'http'}://${host}`;
}

function fail(res, error) {
  return sendJson(res, error.status || 400, {
    error: String(error?.message || error).slice(0, 300),
    code: error.code || null,
    missing: error.missing || null,
    quota: error.quota || null,
  });
}

/**
 * Checkout and account routes are safe on loopback without a login, but a
 * non-loopback or proxied request must have gone through the public-access
 * gate. This is a second lock: forgetting GEV_PUBLIC_ACCESS in a public
 * deployment returns 403 instead of exposing checkout.
 */
function requirePrivateBillingAccess(req, res) {
  if (resolvePublicAccessConfig().enabled) return false;
  if (
    isLoopbackAddress(req.socket?.remoteAddress) &&
    !hasProxySignals(req.headers || {})
  )
    return false;
  sendJson(res, 403, {
    error:
      'Accès public non configuré : activez GEV_PUBLIC_ACCESS avec authentification et TLS.',
    code: 'PUBLIC_ACCESS_REQUIRED',
    missing: ['GEV_PUBLIC_ACCESS'],
  });
  return true;
}

/** @returns {import('vite').Plugin} */
export function billingProxy() {
  const install = (server) => {
    server.middlewares.use('/api/billing', async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      try {
        if (req.method === 'GET' && route === '/plans')
          return sendJson(res, 200, {
            plans: planCatalog(),
            currency: 'EUR',
            configured: stripeConfig().configured,
          });

        if (req.method === 'GET' && route === '/account') {
          if (requirePrivateBillingAccess(req, res)) return undefined;
          return sendJson(res, 200, businessBilling().status());
        }

        if (req.method === 'GET' && route === '/usage') {
          if (requirePrivateBillingAccess(req, res)) return undefined;
          const billing = businessBilling();
          return sendJson(res, 200, {
            status: billing.status(),
            recent: billing.store.recentUsage(undefined, 20),
          });
        }

        if (req.method === 'POST' && route === '/checkout') {
          if (requirePrivateBillingAccess(req, res)) return undefined;
          return sameSiteGated(async (_req, response) => {
            const body = await jsonBody(req, response);
            if (!body) return undefined;
            const origin = publicOrigin(req);
            if (!origin)
              return sendJson(response, 409, {
                error:
                  'GEV_PUBLIC_ORIGIN doit être défini pour construire l’URL de retour.',
                code: 'NEEDS_CONFIG',
                missing: ['GEV_PUBLIC_ORIGIN'],
              });
            try {
              const plan = planFor(body.plan);
              if (plan.priceCents === null || plan.priceCents === 0)
                return sendJson(response, 400, {
                  error: 'Ce plan ne passe pas par un paiement en ligne.',
                  code: 'NOT_BILLABLE',
                });
              const priceId = stripeConfig().prices[plan.id];
              const session = await createCheckoutSession({
                planId: plan.id,
                priceId,
                accountId: businessBilling().account()?.id || 'default',
                email: body.email || businessBilling().account()?.email || null,
                successUrl: `${origin}/?checkout=success&plan=${plan.id}`,
                cancelUrl: `${origin}/?checkout=cancel`,
              });
              return sendJson(response, 200, { checkout: session });
            } catch (error) {
              return fail(response, error);
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/portal') {
          if (requirePrivateBillingAccess(req, res)) return undefined;
          return sameSiteGated(async (_req, response) => {
            const origin = publicOrigin(req) || 'http://localhost';
            const customerId = businessBilling().account()?.stripeCustomerId;
            if (!customerId)
              return sendJson(response, 409, {
                error: 'Aucun abonnement Stripe rattaché à ce compte.',
                code: 'NO_CUSTOMER',
              });
            try {
              const session = await createPortalSession({
                customerId,
                returnUrl: `${origin}/`,
              });
              return sendJson(response, 200, { portal: session });
            } catch (error) {
              return fail(response, error);
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/plan') {
          if (requirePrivateBillingAccess(req, res)) return undefined;
          return sameSiteGated(async (_req, response) => {
            const body = await jsonBody(req, response);
            if (!body) return undefined;
            const billing = businessBilling();
            const localSwitchAllowed =
              stripeConfig().configured === false ||
              process.env.GEV_BILLING_ALLOW_LOCAL_PLAN === '1';
            if (!localSwitchAllowed)
              return sendJson(response, 403, {
                error: 'Le plan est piloté par le fournisseur de paiement.',
                code: 'PLAN_MANAGED',
              });
            try {
              const plan = planFor(body.plan);
              const updated = billing.store.setPlan(billing.account().id, {
                plan: plan.id,
                status: 'active',
              });
              return sendJson(response, 200, {
                account: updated,
                plan: plan.id,
              });
            } catch (error) {
              return fail(response, error);
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/webhook') {
          const config = stripeConfig();
          if (!config.webhookConfigured)
            return sendJson(res, 409, {
              error: 'STRIPE_WEBHOOK_SECRET absent : webhook refusé.',
              code: 'NEEDS_CONFIG',
              missing: ['STRIPE_WEBHOOK_SECRET'],
            });
          let raw;
          try {
            raw = await readRequestBodyCapped(req, MAX_BODY_BYTES);
          } catch {
            return sendJson(res, 400, {
              error: 'Body too large or unreadable',
            });
          }
          const verdict = verifyWebhookSignature({
            payload: raw,
            header: req.headers['stripe-signature'],
            secret: config.webhookSecret,
          });
          if (!verdict.ok)
            return sendJson(res, 400, {
              error: `Signature refusée: ${verdict.reason}`,
            });
          let event;
          try {
            event = JSON.parse(raw.toString('utf8'));
          } catch {
            return sendJson(res, 400, { error: 'Invalid JSON' });
          }
          const billing = businessBilling();
          const fresh = billing.store.recordEvent({
            provider: 'stripe',
            eventId: event.id,
            type: event.type,
            payload: { id: event.id, type: event.type },
          });
          if (!fresh)
            return sendJson(res, 200, { received: true, duplicate: true });
          try {
            const applied = applyStripeEvent(billing.store, event);
            return sendJson(res, 200, { received: true, applied });
          } catch (error) {
            return fail(res, error);
          }
        }

        return next();
      } catch (error) {
        return fail(res, error);
      }
    });
  };
  return {
    name: 'billing-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}
