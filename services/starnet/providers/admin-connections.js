import { readRequestBodyCapped } from '../../../server/providers/common/request.js';
import { admitSameSite } from '../../../server/providers/common/same-site.js';
import { hasProxySignals } from '../../../src/localRequestGate.mjs';
import {
  isLoopbackAddress,
  isSecurePublicRequest,
  PUBLIC_ACCESS_AUTHENTICATED,
  resolvePublicAccessConfig,
} from '../../../server/security/publicAccess.js';
import {
  createConnectionVault,
  validateConnectionValues,
} from '../../../server/security/connectionVault.js';
import { ENTERPRISE_CONNECTORS } from '../agents/enterpriseConnectors.js';
import { testStripeConnection } from '../../../server/billing/stripe.js';

/**
 * `/api/admin/connections` — the owner's encrypted connection console.
 *
 * The browser can save, test and revoke, but never read a credential back:
 * GET only returns field names, configured state, dates and the last test.
 * Writes require the same-origin gate and are refused outside loopback unless
 * the public Basic/TLS gate is enabled (publicAccessPlugin runs first).
 */

const MAX_BODY_BYTES = 48 * 1024;
const TEST_COOLDOWN_MS = 2_000;
const TEST_TIMEOUT_MS = 15_000;

const CATEGORY_LABELS = Object.freeze({
  cdp: 'CDP',
  commerce: 'Commerce',
  communication: 'Communication',
  crm: 'CRM',
  database: 'Bases de données',
  elt: 'ELT',
  erp: 'ERP',
  finance: 'Finance',
  marketing: 'Marketing',
  productivity: 'Productivité',
  project: 'Projets',
  spreadsheet: 'Tableurs',
  storage: 'Stockage',
  support: 'Support',
  warehouse: 'Entrepôts',
  other: 'Autres',
});

const PAYMENT_FIELDS = Object.freeze([
  {
    name: 'STRIPE_SECRET_KEY',
    required: true,
    secret: true,
    hint: 'Clé secrète Stripe (sk_live_… ou sk_test_…).',
  },
  {
    name: 'STRIPE_WEBHOOK_SECRET',
    required: false,
    secret: true,
    hint: 'Secret de signature du webhook (whsec_…).',
  },
  {
    name: 'STRIPE_PRICE_SOLO',
    required: false,
    secret: false,
    hint: 'Identifiant de prix Stripe du plan Solo (price_…).',
  },
  {
    name: 'STRIPE_PRICE_BUSINESS',
    required: false,
    secret: false,
    hint: 'Identifiant de prix Stripe du plan Business.',
  },
  {
    name: 'STRIPE_PRICE_SCALE',
    required: false,
    secret: false,
    hint: 'Identifiant de prix Stripe du plan Scale.',
  },
  {
    name: 'GEV_PUBLIC_ORIGIN',
    required: false,
    secret: false,
    hint: 'Origine HTTPS de retour après paiement, sans chemin.',
  },
]);

const PAYMENT_DESCRIPTOR = Object.freeze({
  id: 'stripe',
  label: 'Stripe',
  vendor: 'Stripe',
  category: 'payment',
  categoryLabel: 'Encaissement',
  description:
    'Paiements, abonnements, portail client et webhook. Les clés sont lues côté serveur dans le coffre, jamais dans le navigateur.',
  auth: 'clé API secrète + secret webhook',
  docs: 'https://dashboard.stripe.com/apikeys',
  kind: 'payment',
});

const PROVIDERS = new Map(
  ENTERPRISE_CONNECTORS.map((entry) => [
    entry.id,
    {
      ...entry,
      categoryLabel:
        CATEGORY_LABELS[entry.category] || entry.category || 'Autres',
      kind: 'connector',
    },
  ]),
);
PROVIDERS.set(PAYMENT_DESCRIPTOR.id, {
  ...PAYMENT_DESCRIPTOR,
  fields: PAYMENT_FIELDS,
});

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(JSON.stringify(body));
}

function pleaseConfigure(res, body) {
  return sendJson(res, 400, body);
}

function fieldIsSecret(name) {
  // A database DSN embeds its password even though its name ends in URL/URI.
  const dsn =
    /(?:^|_)(?:DATABASE|DB|POSTGRES|POSTGRESQL|MYSQL|MARIADB|MSSQL|ORACLE|MONGODB|REDIS|REDSHIFT|SNOWFLAKE)(?:_|$)/.test(
      name,
    ) && /(?:URL|URI|DSN|CONNECTION_STRING)$/.test(name);
  if (dsn) return true;
  // Account ids, host names and regions are not secrets. They are still
  // encrypted at rest, but a password input would only make them harder to
  // check.
  return !/(?:ACCOUNT|HOST|REGION|BUCKET|DOMAIN|ORIGIN|URL|USER|EMAIL|SITE|PREFIX|ENVIRONMENT|CLIENT_ID)/.test(
    name,
  );
}

function providerFields(provider) {
  if (provider.kind === 'payment') return PAYMENT_FIELDS;
  if (Array.isArray(provider.fields) && provider.fields.length)
    return provider.fields;
  return (provider.requires || []).map((name) => ({
    name,
    required: true,
    secret: fieldIsSecret(name),
    hint: null,
  }));
}

function requiredNames(provider) {
  return providerFields(provider)
    .filter((field) => field.required)
    .map((field) => field.name);
}

function recommendedNames(provider) {
  if (provider.kind !== 'payment') return [];
  return providerFields(provider)
    .filter((field) => !field.required)
    .map((field) => field.name);
}

function publicTest(result, values) {
  // Any stored value could appear in an upstream error. Mask on every value,
  // not only the fields whose names look secret, so a DSN or a URL-embedded
  // token is never returned by the test endpoint.
  const secrets = Object.values(values).filter(Boolean);
  let detail = String(result?.detail || '').slice(0, 220);
  for (const secret of secrets) {
    if (detail.includes(secret)) {
      detail = 'Détail masqué (il contenait une valeur secrète).';
      break;
    }
  }
  detail = detail
    .replace(/(?:postgres|postgresql|mysql|mongodb|rediss?):\/\/\S+/gi, '[DSN]')
    .replace(/\b(?:Bearer|Basic)\s+\S+/gi, '[authentification]')
    .replace(
      /([?&](?:token|key|secret|password|signature)=)[^&\s]+/gi,
      '$1[masqué]',
    );
  return {
    ok: Boolean(result?.ok),
    status: Number(result?.status) || 0,
    ms: Number(result?.ms) || 0,
    detail,
  };
}

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise(
        (resolve) =>
          (timer = setTimeout(
            () =>
              resolve({
                ok: false,
                status: 0,
                ms,
                detail: 'Délai de test dépassé.',
              }),
            ms,
          )),
      ),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function connectionPayload(provider, row) {
  const fields = providerFields(provider);
  const configuredFields = new Set(row?.fields || []);
  const missing = requiredNames(provider).filter(
    (name) => !configuredFields.has(name),
  );
  const missingRecommended = recommendedNames(provider).filter(
    (name) => !configuredFields.has(name),
  );
  return {
    id: provider.id,
    label: provider.label,
    vendor: provider.vendor,
    category: provider.category,
    categoryLabel: provider.categoryLabel || provider.category,
    description: provider.description || '',
    auth: provider.auth || null,
    kind: provider.kind,
    docs: provider.docs || null,
    fields: fields.map((field) => ({
      name: field.name,
      required: Boolean(field.required),
      secret: Boolean(field.secret),
      hint: field.hint || null,
      configured: configuredFields.has(field.name),
    })),
    configured: Boolean(row),
    complete:
      Boolean(row) &&
      missing.length === 0 &&
      (provider.kind !== 'payment' || missingRecommended.length === 0),
    missing,
    missingRecommended,
    testable:
      provider.kind === 'payment'
        ? Boolean(row)
        : Boolean(provider.probe) && !provider.probe.cataloguedOnly,
    revision: row?.revision || null,
    updatedAt: row?.updatedAt || null,
    testedAt: row?.testedAt || null,
    testOk: row?.testOk ?? null,
    testDetail: row?.testDetail || null,
  };
}

async function jsonBody(req) {
  const text = (await readRequestBodyCapped(req, MAX_BODY_BYTES)).toString();
  const body = JSON.parse(text || '{}');
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw Object.assign(new Error('Corps JSON invalide.'), {
      code: 'INVALID_BODY',
      status: 400,
    });
  return body;
}

function fail(res, error) {
  const status = Number(error?.status) || 400;
  return sendJson(res, status, {
    error: String(error?.message || error).slice(0, 300),
    code: error?.code || null,
    missing: Array.isArray(error?.missing) ? error.missing : null,
  });
}

function writeRefused(res, error, code = 'SAME_ORIGIN_REQUIRED') {
  sendJson(res, 403, { error, code });
  return true;
}

/**
 * Writes from the owner's browser are same-origin. In local mode the shared
 * gate can be strict about proxy headers; behind the documented public TLS
 * reverse proxy those headers are expected, so validate the secure transport
 * and the configured public Origin instead. A foreign Origin or a cross-site
 * fetch is still refused before a credential is read.
 */
function admitAdminWrite(publicAccess, req, res) {
  if (!publicAccess.enabled) return admitSameSite(req, res);
  if (!isSecurePublicRequest(req, publicAccess))
    return writeRefused(
      res,
      'Connexion TLS requise pour écrire dans le coffre.',
      'TLS_REQUIRED',
    );
  const site = String(req.headers?.['sec-fetch-site'] || '')
    .trim()
    .toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none')
    return writeRefused(res, 'Requête cross-site refusée.');
  const origin = req.headers?.origin;
  if (origin && origin !== publicAccess.origin)
    return writeRefused(res, 'Origine de la requête refusée.');
  return false;
}

function adminUnavailable(req, res) {
  if (process.env.GEV_ADMIN_CONNECTIONS === '0') {
    sendJson(res, 404, { error: 'Administration des connexions désactivée.' });
    return true;
  }
  // In public mode the publicAccessPlugin has already authenticated this
  // request before it reaches us. Without public mode, only a direct loopback
  // request may manage credentials.
  let publicAccess;
  try {
    publicAccess = resolvePublicAccessConfig();
  } catch {
    sendJson(res, 503, {
      error: 'La configuration d’accès public est invalide ; coffre refusé.',
      code: 'PUBLIC_ACCESS_INVALID',
    });
    return true;
  }
  if (publicAccess.enabled) {
    if (req[PUBLIC_ACCESS_AUTHENTICATED]?.enabled === true) return false;
    sendJson(res, 401, {
      error: 'Authentification propriétaire requise.',
      code: 'AUTH_REQUIRED',
    });
    return true;
  }
  if (
    isLoopbackAddress(req.socket?.remoteAddress) &&
    !hasProxySignals(req.headers || {})
  )
    return false;
  sendJson(res, 403, {
    error:
      'Le coffre de connexions est réservé au propriétaire. Utilisez une session loopback ou activez GEV_PUBLIC_ACCESS avec TLS et authentification.',
    code: 'OWNER_ACCESS_REQUIRED',
  });
  return true;
}

/** @returns {import('vite').Plugin} */
export function adminConnectionsPlugin() {
  const lastTestAt = new Map();

  const install = (server) => {
    server.middlewares.use('/api/admin/connections', async (req, res, next) => {
      // The console shell asks this one route before it can render anything: it
      // says whether the screen may open here and whether the vault itself will
      // answer, as booleans only — never a provider, never a value. The vault
      // routes below keep their owner gate untouched.
      if (req.method === 'GET') {
        let probePath = null;
        try {
          probePath = decodeURIComponent(
            new URL(req.url || '/', 'http://localhost').pathname,
          ).replace(/\/+$/, '');
        } catch {
          probePath = null;
        }
        if (probePath === '/availability') {
          let publicAccess = null;
          try {
            publicAccess = resolvePublicAccessConfig();
          } catch {
            publicAccess = null;
          }
          const enabled = process.env.GEV_ADMIN_CONNECTIONS !== '0';
          const loopback = isLoopbackAddress(req.socket?.remoteAddress);
          const proxied = hasProxySignals(req.headers || {});
          const authenticated =
            req[PUBLIC_ACCESS_AUTHENTICATED]?.enabled === true;
          const canManage =
            enabled &&
            Boolean(publicAccess) &&
            (publicAccess.enabled
              ? authenticated
              : loopback && !proxied);
          return sendJson(res, 200, {
            available: enabled,
            canManage,
            loopback,
            proxied,
            authenticated,
            publicAccess: Boolean(publicAccess?.enabled),
          });
        }
      }
      if (adminUnavailable(req, res)) return undefined;
      let route;
      try {
        route = decodeURIComponent(
          new URL(req.url || '/', 'http://localhost').pathname,
        ).replace(/\/+$/, '');
      } catch {
        return pleaseConfigure(res, {
          error: 'Identifiant de connexion invalide.',
          code: 'INVALID_PROVIDER',
        });
      }
      const segments = route.split('/').filter(Boolean);
      const providerId = segments[0] || null;
      const action = segments[1] || null;
      if (segments.length > 2)
        return sendJson(res, 404, { error: 'Route inconnue.' });

      let vault;
      try {
        const publicAccess = resolvePublicAccessConfig();
        vault = createConnectionVault();
        if (req.method === 'GET' && !providerId) {
          const rows = new Map(vault.list().map((row) => [row.provider, row]));
          // Stripe has a payment descriptor with price/webhook/origin fields;
          // the enterprise catalogue also lists it as a finance connector.
          // Render the richer payment entry once rather than a duplicate.
          const connections = [
            connectionPayload(PROVIDERS.get('stripe'), rows.get('stripe')),
            ...ENTERPRISE_CONNECTORS.filter(
              (entry) => entry.id !== 'stripe',
            ).map((entry) =>
              connectionPayload(PROVIDERS.get(entry.id), rows.get(entry.id)),
            ),
          ];
          const key = vault.keyStatus();
          return sendJson(res, 200, {
            connections,
            vault: {
              encrypted: 'aes-256-gcm',
              keyConfigured: Boolean(key.configured),
              keySource: key.source || null,
              storage: 'local',
            },
            limits: {
              maxBodyBytes: MAX_BODY_BYTES,
              testCooldownMs: TEST_COOLDOWN_MS,
            },
          });
        }

        if (!providerId || !PROVIDERS.has(providerId))
          return sendJson(res, 404, { error: 'Connecteur inconnu.' });
        const provider = PROVIDERS.get(providerId);

        if (req.method === 'GET' && !action) {
          return sendJson(res, 200, {
            connection: connectionPayload(provider, vault.metadata(providerId)),
          });
        }

        if (req.method === 'POST' && !action) {
          if (admitAdminWrite(publicAccess, req, res)) return undefined;
          let body;
          try {
            body = await jsonBody(req);
          } catch (error) {
            return fail(res, error);
          }
          if (!body.values || typeof body.values !== 'object')
            return pleaseConfigure(res, {
              error: 'Le champ values est requis.',
              code: 'INVALID_VALUES',
            });
          let incoming;
          try {
            incoming = validateConnectionValues(body.values);
          } catch (error) {
            return fail(res, error);
          }
          const allowed = new Set(providerFields(provider).map((f) => f.name));
          const unknown = Object.keys(incoming).filter(
            (name) => !allowed.has(name),
          );
          if (unknown.length)
            return pleaseConfigure(res, {
              error: 'Un ou plusieurs champs ne concernent pas ce connecteur.',
              code: 'UNKNOWN_FIELD',
            });
          let existing = {};
          try {
            existing = vault.read(providerId)?.values || {};
          } catch (error) {
            return sendJson(res, 500, {
              error: 'Le coffre est illisible. La clé locale a-t-elle changé ?',
              code: error.code || 'VAULT_DECRYPT_FAILED',
            });
          }
          const merged = { ...existing, ...incoming };
          const missing = requiredNames(provider).filter(
            (name) => !merged[name],
          );
          if (missing.length)
            return pleaseConfigure(res, {
              error: 'Des champs obligatoires manquent.',
              code: 'MISSING_FIELDS',
              missing,
            });
          const metadata = vault.write(providerId, provider.kind, merged);
          return sendJson(res, 200, {
            connection: connectionPayload(provider, metadata),
          });
        }

        if (req.method === 'POST' && action === 'test') {
          if (admitAdminWrite(publicAccess, req, res)) return undefined;
          const now = Date.now();
          if (now - (lastTestAt.get(providerId) || 0) < TEST_COOLDOWN_MS)
            return sendJson(res, 429, {
              error: 'Patientez deux secondes avant de relancer ce test.',
              code: 'TEST_COOLDOWN',
            });
          lastTestAt.set(providerId, now);
          let row;
          try {
            row = vault.read(providerId);
          } catch {
            return sendJson(res, 500, {
              error: 'Impossible de lire cette connexion dans le coffre.',
              code: 'VAULT_DECRYPT_FAILED',
            });
          }
          if (!row)
            return sendJson(res, 404, {
              error: 'Enregistrez cette connexion avant de la tester.',
              code: 'NOT_CONFIGURED',
            });
          const missing = requiredNames(provider).filter(
            (name) => !row.values[name],
          );
          if (missing.length)
            return sendJson(res, 409, {
              error: 'Complétez les champs obligatoires avant le test.',
              code: 'MISSING_FIELDS',
              missing,
            });
          let result;
          try {
            if (provider.kind === 'payment') {
              result = await testStripeConnection({
                secretKey: row.values.STRIPE_SECRET_KEY,
              });
            } else if (provider.probe && !provider.probe.cataloguedOnly) {
              result = await withTimeout(
                provider.probe(row.values),
                TEST_TIMEOUT_MS,
              );
            } else {
              return sendJson(res, 409, {
                error:
                  'Ce connecteur est catalogué mais son adaptateur de test n’est pas encore disponible.',
                code: 'NO_PROBE',
              });
            }
          } catch {
            // A driver can throw before its adapter sanitizes the message.
            // Never pass that message through: it may contain a DSN or token.
            result = {
              ok: false,
              status: 0,
              ms: 0,
              detail: 'Le test a échoué sans détail exploitable.',
            };
          }
          const safe = publicTest(result, row.values);
          const metadata = vault.recordTest(providerId, {
            ...safe,
            detail: safe.detail,
            checkedAt: Date.now(),
          });
          return sendJson(res, 200, {
            connection: connectionPayload(provider, metadata),
            test: safe,
          });
        }

        if (req.method === 'DELETE' && !action) {
          if (admitAdminWrite(publicAccess, req, res)) return undefined;
          const removed = vault.remove(providerId);
          if (!removed)
            return sendJson(res, 404, {
              error: 'Aucune connexion enregistrée pour ce connecteur.',
              code: 'NOT_CONFIGURED',
            });
          lastTestAt.delete(providerId);
          return sendJson(res, 200, { removed: true, provider: providerId });
        }

        return next();
      } catch (error) {
        return fail(res, error);
      } finally {
        vault?.close();
      }
    });
  };

  return {
    name: 'admin-connections',
    configureServer: install,
    configurePreviewServer: install,
  };
}
