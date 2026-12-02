/**
 * Enterprise data-system connectors, prepared as a catalogue rather than
 * pretending every vendor is already synchronised.
 *
 * `probe` is available only where a read-only health check can be done. The
 * PostgreSQL, MySQL, S3 and NetSuite probes live in `./adapters/`; the remaining
 * entries without a probe are prepared descriptors (`adapter: 'driver'` or
 * `'oauth'`) and report their missing adapter/config in the inventory.
 *
 * No secret is ever returned by these helpers. A probe reports connectivity and
 * latency, never a DSN, token, signed URL or response body.
 */

import { probePostgres } from './adapters/postgres.js';
import { probeMysql } from './adapters/mysql.js';
import { probeB2, probeR2, probeS3 } from './adapters/s3.js';
import { probeNetSuite } from './adapters/netsuite.js';
import { allConnectionValues } from '../../../server/security/connectionVault.js';

export {
  probePostgres,
  probeMysql,
  probeB2,
  probeR2,
  probeS3,
  probeNetSuite,
};

const TIMEOUT = 10_000;

const value = (candidate, env) =>
  typeof candidate === 'function' ? candidate(env) : candidate;

export function missingEnv(entry, env = process.env) {
  return (entry.requires || []).filter((name) => !env[name]);
}

/**
 * A bounded read-only HTTP probe. It never follows a redirect that could hide
 * an authentication failure and never includes a response body in the result.
 */
export function httpProbe({ url, headers = {}, method = 'GET', body = null }) {
  return async (env = process.env) => {
    const target = value(url, env);
    if (!target) return { ok: false, status: 0, ms: 0, detail: 'URL absente' };
    const started = Date.now();
    try {
      const response = await fetch(target, {
        method,
        body: value(body, env),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT),
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Sextant enterprise connector probe',
          ...value(headers, env),
        },
      });
      await response.body?.cancel().catch(() => {});
      return {
        ok: response.ok,
        status: response.status,
        ms: Date.now() - started,
        detail: response.ok ? 'répond' : `HTTP ${response.status}`,
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        ms: Date.now() - started,
        detail: String(error?.message || error).slice(0, 180),
      };
    }
  };
}

const notImplemented = (detail) =>
  Object.assign(
    async () => ({
      ok: false,
      status: 0,
      ms: 0,
      detail,
    }),
    { cataloguedOnly: true },
  );

const connector = (entry) =>
  Object.freeze({
    direction: 'read',
    ...entry,
    requires: Object.freeze(entry.requires || []),
    data: Object.freeze(entry.data || []),
  });

/**
 * The first wave covers the systems a B2B company usually already owns:
 * CRM, ERP/finance, commerce, warehouses/databases, spreadsheets, support,
 * marketing, project tools, communication, CDP/ELT and object storage.
 */
export const ENTERPRISE_CONNECTORS = Object.freeze([
  // ------------------------------------------------------------------- CRM
  connector({
    id: 'salesforce',
    label: 'Salesforce',
    vendor: 'Salesforce',
    category: 'crm',
    description: 'Comptes, contacts, opportunités, activités et propriétaires.',
    data: ['accounts', 'contacts', 'opportunities', 'activities'],
    requires: ['SALESFORCE_INSTANCE_URL', 'SALESFORCE_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/',
    probe: httpProbe({
      url: (env) =>
        `${String(env.SALESFORCE_INSTANCE_URL || '').replace(/\/$/, '')}/services/data/v62.0/sobjects`,
      headers: (env) => ({
        Authorization: `Bearer ${env.SALESFORCE_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'hubspot',
    label: 'HubSpot',
    vendor: 'HubSpot',
    category: 'crm',
    description: 'Contacts, sociétés, deals, tickets et activités.',
    data: ['contacts', 'companies', 'deals', 'tickets'],
    requires: ['HUBSPOT_PRIVATE_APP_TOKEN'],
    auth: 'private-app-token',
    docs: 'https://developers.hubspot.com/docs/api/crm/understanding-the-crm',
    probe: httpProbe({
      url: 'https://api.hubapi.com/crm/v3/objects/contacts?limit=1',
      headers: (env) => ({
        Authorization: `Bearer ${env.HUBSPOT_PRIVATE_APP_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'pipedrive',
    label: 'Pipedrive',
    vendor: 'Pipedrive',
    category: 'crm',
    description: 'Organisations, personnes, deals et pipelines.',
    data: ['organizations', 'persons', 'deals', 'pipelines'],
    requires: ['PIPEDRIVE_API_TOKEN'],
    auth: 'api-token',
    docs: 'https://developers.pipedrive.com/docs/api/v1',
    probe: httpProbe({
      url: (env) =>
        `https://api.pipedrive.com/v1/organizations?limit=1&api_token=${encodeURIComponent(env.PIPEDRIVE_API_TOKEN || '')}`,
    }),
  }),
  connector({
    id: 'zoho-crm',
    label: 'Zoho CRM',
    vendor: 'Zoho',
    category: 'crm',
    description: 'Comptes, contacts, deals et modules personnalisés.',
    data: ['accounts', 'contacts', 'deals'],
    requires: ['ZOHO_API_DOMAIN', 'ZOHO_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://www.zoho.com/crm/developer/docs/api/v8/',
    probe: httpProbe({
      url: (env) =>
        `${String(env.ZOHO_API_DOMAIN || 'https://www.zohoapis.com').replace(/\/$/, '')}/crm/v8/org`,
      headers: (env) => ({
        Authorization: `Zoho-oauthtoken ${env.ZOHO_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'dynamics-365',
    label: 'Microsoft Dynamics 365',
    vendor: 'Microsoft',
    category: 'crm',
    description: 'Comptes, contacts, opportunités et activités Dataverse.',
    data: ['accounts', 'contacts', 'opportunities', 'activities'],
    requires: ['DYNAMICS_RESOURCE_URL', 'DYNAMICS_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://learn.microsoft.com/en-us/power-apps/developer/data-platform/webapi/overview',
    probe: httpProbe({
      url: (env) =>
        `${String(env.DYNAMICS_RESOURCE_URL || '').replace(/\/$/, '')}/api/data/v9.2/WhoAmI`,
      headers: (env) => ({
        Authorization: `Bearer ${env.DYNAMICS_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'freshsales',
    label: 'Freshsales',
    vendor: 'Freshworks',
    category: 'crm',
    description: 'Contacts, comptes, deals et activités.',
    data: ['contacts', 'accounts', 'deals'],
    requires: ['FRESHSALES_DOMAIN', 'FRESHSALES_API_KEY'],
    auth: 'api-key',
    docs: 'https://developers.freshworks.com/crm/api/',
    probe: httpProbe({
      url: (env) =>
        `https://${env.FRESHSALES_DOMAIN || ''}/crm/sales/api/contacts?per_page=1`,
      headers: (env) => ({
        Authorization: `Token token=${env.FRESHSALES_API_KEY || ''}`,
      }),
    }),
  }),
  connector({
    id: 'copper',
    label: 'Copper CRM',
    vendor: 'Copper',
    category: 'crm',
    description: 'Personnes, entreprises, opportunités et tâches.',
    data: ['people', 'companies', 'opportunities', 'tasks'],
    requires: ['COPPER_API_KEY', 'COPPER_EMAIL'],
    auth: 'api-key',
    docs: 'https://developer.copper.com/',
    probe: httpProbe({
      url: 'https://api.copper.com/developer_api/v1/account',
      headers: (env) => ({
        'X-PW-AccessToken': env.COPPER_API_KEY || '',
        'X-PW-UserEmail': env.COPPER_EMAIL || '',
        'X-PW-Application': 'developer_api',
      }),
    }),
  }),
  connector({
    id: 'close-crm',
    label: 'Close',
    vendor: 'Close',
    category: 'crm',
    description: 'Contacts, entreprises, opportunités et appels.',
    data: ['contacts', 'companies', 'opportunities', 'activities'],
    requires: ['CLOSE_API_KEY'],
    auth: 'api-key',
    docs: 'https://developer.close.com/',
    probe: httpProbe({
      url: 'https://api.close.com/api/v1/me/',
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.CLOSE_API_KEY || ''}:`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'attio',
    label: 'Attio',
    vendor: 'Attio',
    category: 'crm',
    description: 'Objets, personnes, entreprises et listes.',
    data: ['objects', 'people', 'companies', 'lists'],
    requires: ['ATTIO_API_KEY'],
    auth: 'api-key',
    docs: 'https://docs.attio.com/docs/overview',
    probe: httpProbe({
      url: 'https://api.attio.com/v2/objects',
      headers: (env) => ({
        Authorization: `Bearer ${env.ATTIO_API_KEY || ''}`,
      }),
    }),
  }),

  // --------------------------------------------------------- ERP and finance
  connector({
    id: 'sap-s4hana',
    label: 'SAP S/4HANA',
    vendor: 'SAP',
    category: 'erp',
    description: 'Business partners, clients, fournisseurs et commandes.',
    data: ['business-partners', 'customers', 'suppliers', 'orders'],
    requires: ['SAP_BASE_URL', 'SAP_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE',
    probe: httpProbe({
      url: (env) =>
        `${String(env.SAP_BASE_URL || '').replace(/\/$/, '')}/sap/opu/odata/sap/API_BUSINESS_PARTNER/A_BusinessPartner?$top=1`,
      headers: (env) => ({
        Authorization: `Bearer ${env.SAP_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'netsuite',
    label: 'Oracle NetSuite',
    vendor: 'Oracle',
    category: 'erp',
    description: 'Clients, fournisseurs, factures et commandes.',
    data: ['customers', 'vendors', 'invoices', 'sales-orders'],
    requires: [
      'NETSUITE_ACCOUNT_ID',
      'NETSUITE_CONSUMER_KEY',
      'NETSUITE_CONSUMER_SECRET',
      'NETSUITE_TOKEN_ID',
      'NETSUITE_TOKEN_SECRET',
    ],
    auth: 'oauth1-token',
    adapter: 'oauth',
    docs: 'https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/',
    probe: probeNetSuite,
  }),
  connector({
    id: 'odoo',
    label: 'Odoo',
    vendor: 'Odoo',
    category: 'erp',
    description: 'Partenaires, produits, commandes et factures.',
    data: ['partners', 'products', 'sales', 'invoices'],
    requires: ['ODOO_URL', 'ODOO_DB', 'ODOO_LOGIN', 'ODOO_API_KEY'],
    auth: 'api-key',
    adapter: 'json-rpc',
    docs: 'https://www.odoo.com/documentation/18.0/developer/reference/external_api.html',
    probe: notImplemented(
      'Odoo utilise JSON-RPC/XML-RPC : adaptateur de session à installer.',
    ),
  }),
  connector({
    id: 'business-central',
    label: 'Microsoft Dynamics 365 Business Central',
    vendor: 'Microsoft',
    category: 'erp',
    description: 'Clients, articles, commandes et écritures.',
    data: ['customers', 'items', 'sales-orders', 'ledger'],
    requires: [
      'BC_TENANT_ID',
      'BC_CLIENT_ID',
      'BC_CLIENT_SECRET',
      'BC_ENVIRONMENT',
      'BC_COMPANY_ID',
    ],
    auth: 'oauth2-client-credentials',
    adapter: 'oauth',
    docs: 'https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/api-reference/v2.0/',
    probe: notImplemented(
      'Business Central : échange OAuth client credentials à installer.',
    ),
  }),
  connector({
    id: 'sage-intacct',
    label: 'Sage Intacct',
    vendor: 'Sage',
    category: 'finance',
    description: 'Clients, fournisseurs, factures et dimensions.',
    data: ['customers', 'vendors', 'invoices', 'dimensions'],
    requires: [
      'SAGE_INTACCT_SENDER_ID',
      'SAGE_INTACCT_SENDER_PASSWORD',
      'SAGE_INTACCT_COMPANY_ID',
      'SAGE_INTACCT_USER_ID',
      'SAGE_INTACCT_USER_PASSWORD',
    ],
    auth: 'xml-gateway',
    adapter: 'xml',
    docs: 'https://developer.intacct.com/',
    probe: notImplemented('Sage Intacct : passerelle XML à installer.'),
  }),
  connector({
    id: 'quickbooks',
    label: 'QuickBooks Online',
    vendor: 'Intuit',
    category: 'finance',
    description: 'Clients, factures, paiements et comptes.',
    data: ['customers', 'invoices', 'payments', 'accounts'],
    requires: ['QUICKBOOKS_ACCESS_TOKEN', 'QUICKBOOKS_REALM_ID'],
    auth: 'oauth2-access-token',
    docs: 'https://developer.intuit.com/app/developer/qbo/docs/api/accounting/all-entities/account',
    probe: httpProbe({
      url: (env) =>
        `https://quickbooks.api.intuit.com/v3/company/${env.QUICKBOOKS_REALM_ID || ''}/companyinfo/${env.QUICKBOOKS_REALM_ID || ''}`,
      headers: (env) => ({
        Authorization: `Bearer ${env.QUICKBOOKS_ACCESS_TOKEN || ''}`,
        Accept: 'application/json',
      }),
    }),
  }),
  connector({
    id: 'xero',
    label: 'Xero',
    vendor: 'Xero',
    category: 'finance',
    description: 'Contacts, factures, paiements et comptes.',
    data: ['contacts', 'invoices', 'payments', 'accounts'],
    requires: ['XERO_ACCESS_TOKEN', 'XERO_TENANT_ID'],
    auth: 'oauth2-access-token',
    docs: 'https://developer.xero.com/documentation/api/accounting/overview',
    probe: httpProbe({
      url: 'https://api.xero.com/api.xro/2.0/Organisation',
      headers: (env) => ({
        Authorization: `Bearer ${env.XERO_ACCESS_TOKEN || ''}`,
        'Xero-tenant-id': env.XERO_TENANT_ID || '',
        Accept: 'application/json',
      }),
    }),
  }),
  connector({
    id: 'stripe',
    label: 'Stripe',
    vendor: 'Stripe',
    category: 'finance',
    description: 'Clients, abonnements, factures et paiements.',
    data: ['customers', 'subscriptions', 'invoices', 'payments'],
    requires: ['STRIPE_SECRET_KEY'],
    auth: 'secret-key',
    docs: 'https://docs.stripe.com/api',
    probe: httpProbe({
      url: 'https://api.stripe.com/v1/customers?limit=1',
      headers: (env) => ({
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY || ''}`,
      }),
    }),
  }),
  connector({
    id: 'chargebee',
    label: 'Chargebee',
    vendor: 'Chargebee',
    category: 'finance',
    description: 'Clients, abonnements, factures et revenus récurrents.',
    data: ['customers', 'subscriptions', 'invoices'],
    requires: ['CHARGEBEE_SITE', 'CHARGEBEE_API_KEY'],
    auth: 'basic-api-key',
    docs: 'https://apidocs.chargebee.com/docs/api',
    probe: httpProbe({
      url: (env) =>
        `https://${env.CHARGEBEE_SITE || ''}.chargebee.com/api/v2/customers?limit=1`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.CHARGEBEE_API_KEY || ''}:`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'zuora',
    label: 'Zuora',
    vendor: 'Zuora',
    category: 'finance',
    description: 'Comptes, abonnements, factures et paiements.',
    data: ['accounts', 'subscriptions', 'invoices', 'payments'],
    requires: ['ZUORA_BASE_URL', 'ZUORA_CLIENT_ID', 'ZUORA_CLIENT_SECRET'],
    auth: 'oauth2-client-credentials',
    adapter: 'oauth',
    docs: 'https://developer.zuora.com/',
    probe: notImplemented(
      'Zuora : échange OAuth client credentials à installer.',
    ),
  }),
  connector({
    id: 'pennylane',
    label: 'Pennylane',
    vendor: 'Pennylane',
    category: 'finance',
    description: 'Clients, fournisseurs, factures et écritures (France).',
    data: ['customers', 'suppliers', 'invoices', 'ledger'],
    requires: ['PENNYLANE_API_TOKEN', 'PENNYLANE_COMPANY_ID'],
    auth: 'api-token',
    docs: 'https://pennylane.readme.io/',
    probe: httpProbe({
      url: (env) =>
        `https://app.pennylane.com/api/external/v1/companies/${env.PENNYLANE_COMPANY_ID || ''}`,
      headers: (env) => ({
        Authorization: `Bearer ${env.PENNYLANE_API_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'tiime',
    label: 'Tiime',
    vendor: 'Tiime',
    category: 'finance',
    description: 'Comptabilité, clients, fournisseurs et factures (France).',
    data: ['customers', 'suppliers', 'invoices'],
    requires: ['TIIME_API_TOKEN'],
    auth: 'api-token',
    docs: 'https://developers.tiime.fr/',
    probe: notImplemented(
      'Tiime : endpoint de lecture à confirmer avec le compte.',
    ),
  }),

  // --------------------------------------------------------------- Commerce
  connector({
    id: 'shopify',
    label: 'Shopify',
    vendor: 'Shopify',
    category: 'commerce',
    description: 'Commandes, clients, produits, variantes et inventaire.',
    data: ['orders', 'customers', 'products', 'inventory'],
    requires: ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_TOKEN'],
    auth: 'admin-api-token',
    docs: 'https://shopify.dev/docs/api/admin-rest',
    probe: httpProbe({
      url: (env) =>
        `https://${String(env.SHOPIFY_STORE_DOMAIN || '')
          .replace(/^https?:\/\//, '')
          .replace(/\/$/, '')}/admin/api/2025-01/shop.json`,
      headers: (env) => ({
        'X-Shopify-Access-Token': env.SHOPIFY_ADMIN_TOKEN || '',
      }),
    }),
  }),
  connector({
    id: 'woocommerce',
    label: 'WooCommerce',
    vendor: 'Automattic',
    category: 'commerce',
    description: 'Commandes, clients, produits et coupons.',
    data: ['orders', 'customers', 'products', 'coupons'],
    requires: [
      'WOOCOMMERCE_URL',
      'WOOCOMMERCE_CONSUMER_KEY',
      'WOOCOMMERCE_CONSUMER_SECRET',
    ],
    auth: 'consumer-key-secret',
    docs: 'https://woocommerce.github.io/woocommerce-rest-api-docs/',
    probe: httpProbe({
      url: (env) =>
        `${String(env.WOOCOMMERCE_URL || '').replace(/\/$/, '')}/wp-json/wc/v3/products?per_page=1&consumer_key=${encodeURIComponent(env.WOOCOMMERCE_CONSUMER_KEY || '')}&consumer_secret=${encodeURIComponent(env.WOOCOMMERCE_CONSUMER_SECRET || '')}`,
    }),
  }),
  connector({
    id: 'bigcommerce',
    label: 'BigCommerce',
    vendor: 'BigCommerce',
    category: 'commerce',
    description: 'Commandes, clients, produits et inventaire.',
    data: ['orders', 'customers', 'products', 'inventory'],
    requires: ['BIGCOMMERCE_STORE_HASH', 'BIGCOMMERCE_ACCESS_TOKEN'],
    auth: 'access-token',
    docs: 'https://developer.bigcommerce.com/docs/rest-management',
    probe: httpProbe({
      url: (env) =>
        `https://api.bigcommerce.com/stores/${env.BIGCOMMERCE_STORE_HASH || ''}/v3/catalog/products?limit=1`,
      headers: (env) => ({
        'X-Auth-Token': env.BIGCOMMERCE_ACCESS_TOKEN || '',
      }),
    }),
  }),
  connector({
    id: 'magento',
    label: 'Adobe Commerce / Magento',
    vendor: 'Adobe',
    category: 'commerce',
    description: 'Clients, commandes, produits et stocks.',
    data: ['customers', 'orders', 'products', 'stock'],
    requires: ['MAGENTO_BASE_URL', 'MAGENTO_ACCESS_TOKEN'],
    auth: 'bearer-token',
    docs: 'https://developer.adobe.com/commerce/webapi/rest/',
    probe: httpProbe({
      url: (env) =>
        `${String(env.MAGENTO_BASE_URL || '').replace(/\/$/, '')}/rest/V1/store/storeConfigs`,
      headers: (env) => ({
        Authorization: `Bearer ${env.MAGENTO_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'prestashop',
    label: 'PrestaShop',
    vendor: 'PrestaShop',
    category: 'commerce',
    description: 'Clients, commandes, produits et catégories.',
    data: ['customers', 'orders', 'products', 'categories'],
    requires: ['PRESTASHOP_URL', 'PRESTASHOP_API_KEY'],
    auth: 'api-key',
    docs: 'https://devdocs.prestashop-project.org/8/webservice/',
    probe: httpProbe({
      url: (env) =>
        `${String(env.PRESTASHOP_URL || '').replace(/\/$/, '')}/api?output_format=JSON`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.PRESTASHOP_API_KEY || ''}:`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'squarespace',
    label: 'Squarespace Commerce',
    vendor: 'Squarespace',
    category: 'commerce',
    description: 'Commandes, produits, clients et transactions.',
    data: ['orders', 'products', 'customers', 'transactions'],
    requires: ['SQUARESPACE_API_KEY'],
    auth: 'api-key',
    docs: 'https://developers.squarespace.com/commerce-apis/',
    probe: notImplemented(
      'Squarespace : endpoint de commandes à confirmer avec la clé.',
    ),
  }),

  // ---------------------------------------------------- Warehouses and SQL
  connector({
    id: 'postgresql',
    label: 'PostgreSQL',
    vendor: 'PostgreSQL',
    category: 'database',
    description: 'Tables et vues d’un entrepôt ou d’une base applicative.',
    data: ['tables', 'views', 'schemas'],
    requires: ['POSTGRES_URL'],
    auth: 'dsn',
    adapter: 'driver',
    docs: 'https://www.postgresql.org/docs/current/',
    probe: probePostgres,
  }),
  connector({
    id: 'mysql',
    label: 'MySQL / MariaDB',
    vendor: 'Oracle / MariaDB',
    category: 'database',
    description: 'Tables et vues d’une base applicative.',
    data: ['tables', 'views', 'schemas'],
    requires: ['MYSQL_URL'],
    auth: 'dsn',
    adapter: 'driver',
    docs: 'https://dev.mysql.com/doc/',
    probe: probeMysql,
  }),
  connector({
    id: 'sql-server',
    label: 'Microsoft SQL Server',
    vendor: 'Microsoft',
    category: 'database',
    description: 'Tables, vues et schémas SQL Server.',
    data: ['tables', 'views', 'schemas'],
    requires: ['MSSQL_URL'],
    auth: 'dsn',
    adapter: 'driver',
    docs: 'https://learn.microsoft.com/en-us/sql/',
    probe: notImplemented(
      'SQL Server : driver non installé ; descriptor prêt, lecture non active.',
    ),
  }),
  connector({
    id: 'oracle-database',
    label: 'Oracle Database',
    vendor: 'Oracle',
    category: 'database',
    description: 'Tables, vues et schémas Oracle.',
    data: ['tables', 'views', 'schemas'],
    requires: ['ORACLE_CONNECT_STRING', 'ORACLE_USER', 'ORACLE_PASSWORD'],
    auth: 'dsn',
    adapter: 'driver',
    docs: 'https://docs.oracle.com/en/database/',
    probe: notImplemented(
      'Oracle : driver non installé ; descriptor prêt, lecture non active.',
    ),
  }),
  connector({
    id: 'mongodb',
    label: 'MongoDB',
    vendor: 'MongoDB',
    category: 'database',
    description: 'Collections et documents d’une base opérationnelle.',
    data: ['collections', 'documents'],
    requires: ['MONGODB_URI'],
    auth: 'dsn',
    adapter: 'driver',
    docs: 'https://www.mongodb.com/docs/',
    probe: notImplemented(
      'MongoDB : driver non installé ; descriptor prêt, lecture non active.',
    ),
  }),
  connector({
    id: 'snowflake',
    label: 'Snowflake',
    vendor: 'Snowflake',
    category: 'warehouse',
    description: 'Schémas, tables et vues d’un entrepôt analytique.',
    data: ['databases', 'schemas', 'tables', 'views'],
    requires: ['SNOWFLAKE_ACCOUNT', 'SNOWFLAKE_TOKEN'],
    auth: 'bearer-token',
    docs: 'https://docs.snowflake.com/en/developer-guide/sql-api/',
    probe: notImplemented(
      'Snowflake : SQL API à brancher avec l’URL de compte et un jeton.',
    ),
  }),
  connector({
    id: 'bigquery',
    label: 'Google BigQuery',
    vendor: 'Google Cloud',
    category: 'warehouse',
    description: 'Datasets, tables et vues BigQuery.',
    data: ['datasets', 'tables', 'views'],
    requires: ['BIGQUERY_PROJECT_ID', 'GOOGLE_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://cloud.google.com/bigquery/docs/reference/rest',
    probe: httpProbe({
      url: (env) =>
        `https://bigquery.googleapis.com/bigquery/v2/projects/${env.BIGQUERY_PROJECT_ID || ''}/datasets`,
      headers: (env) => ({
        Authorization: `Bearer ${env.GOOGLE_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'redshift',
    label: 'Amazon Redshift',
    vendor: 'Amazon Web Services',
    category: 'warehouse',
    description: 'Schémas, tables et vues Redshift.',
    data: ['schemas', 'tables', 'views'],
    requires: ['REDSHIFT_URL'],
    auth: 'dsn',
    adapter: 'driver',
    docs: 'https://docs.aws.amazon.com/redshift/',
    probe: notImplemented(
      'Redshift : driver PostgreSQL à installer ; descriptor prêt.',
    ),
  }),
  connector({
    id: 'databricks',
    label: 'Databricks',
    vendor: 'Databricks',
    category: 'warehouse',
    description: 'Catalogues Unity, schémas et tables Delta.',
    data: ['catalogs', 'schemas', 'tables'],
    requires: ['DATABRICKS_HOST', 'DATABRICKS_TOKEN'],
    auth: 'personal-access-token',
    docs: 'https://docs.databricks.com/api/workspace/introduction',
    probe: httpProbe({
      url: (env) =>
        `${String(env.DATABRICKS_HOST || '').replace(/\/$/, '')}/api/2.1/unity-catalog/catalogs`,
      headers: (env) => ({
        Authorization: `Bearer ${env.DATABRICKS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'supabase',
    label: 'Supabase',
    vendor: 'Supabase',
    category: 'database',
    description: 'Tables Postgres exposées par l’API REST Supabase.',
    data: ['tables', 'views'],
    requires: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    auth: 'service-role-key',
    docs: 'https://supabase.com/docs/guides/api',
    probe: notImplemented(
      'Supabase : connecteur en lecture seule à construire par table.',
    ),
  }),
  connector({
    id: 'firebase',
    label: 'Firebase / Firestore',
    vendor: 'Google',
    category: 'database',
    description: 'Collections et documents Firestore.',
    data: ['collections', 'documents'],
    requires: ['FIREBASE_PROJECT_ID', 'GOOGLE_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://firebase.google.com/docs/firestore',
    probe: notImplemented('Firestore : lecture par collection à construire.'),
  }),
  connector({
    id: 'clickhouse',
    label: 'ClickHouse',
    vendor: 'ClickHouse',
    category: 'warehouse',
    description: 'Tables et vues analytiques ClickHouse.',
    data: ['databases', 'tables', 'views'],
    requires: ['CLICKHOUSE_URL', 'CLICKHOUSE_USER', 'CLICKHOUSE_PASSWORD'],
    auth: 'basic',
    docs: 'https://clickhouse.com/docs/interfaces/http',
    probe: httpProbe({
      url: (env) =>
        `${String(env.CLICKHOUSE_URL || '').replace(/\/$/, '')}/?query=SELECT%201%20FORMAT%20JSON`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.CLICKHOUSE_USER || ''}:${env.CLICKHOUSE_PASSWORD || ''}`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'duckdb',
    label: 'DuckDB',
    vendor: 'DuckDB Foundation',
    category: 'database',
    description: 'Fichier analytique local, sans service à interroger.',
    data: ['tables', 'views'],
    requires: ['DUCKDB_PATH'],
    auth: 'file-path',
    adapter: 'driver',
    docs: 'https://duckdb.org/docs/',
    probe: notImplemented(
      'DuckDB : lecture du fichier à brancher via un adaptateur local.',
    ),
  }),

  // ------------------------------------------------------- Spreadsheets etc.
  connector({
    id: 'google-sheets',
    label: 'Google Sheets',
    vendor: 'Google',
    category: 'spreadsheet',
    description: 'Classeurs, feuilles et valeurs tabulaires.',
    data: ['spreadsheets', 'sheets', 'values'],
    requires: ['GOOGLE_SHEETS_ID', 'GOOGLE_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://developers.google.com/sheets/api',
    probe: httpProbe({
      url: (env) =>
        `https://sheets.googleapis.com/v4/spreadsheets/${env.GOOGLE_SHEETS_ID || ''}?fields=properties.title`,
      headers: (env) => ({
        Authorization: `Bearer ${env.GOOGLE_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'airtable',
    label: 'Airtable',
    vendor: 'Airtable',
    category: 'spreadsheet',
    description: 'Bases, tables, champs et enregistrements.',
    data: ['bases', 'tables', 'records'],
    requires: ['AIRTABLE_TOKEN'],
    auth: 'personal-access-token',
    docs: 'https://airtable.com/developers/web/api/introduction',
    probe: httpProbe({
      url: 'https://api.airtable.com/v0/meta/whoami',
      headers: (env) => ({
        Authorization: `Bearer ${env.AIRTABLE_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'notion',
    label: 'Notion',
    vendor: 'Notion',
    category: 'spreadsheet',
    description: 'Pages, bases de données et propriétés.',
    data: ['pages', 'databases', 'properties'],
    requires: ['NOTION_TOKEN'],
    auth: 'integration-token',
    docs: 'https://developers.notion.com/reference/intro',
    probe: httpProbe({
      url: 'https://api.notion.com/v1/search',
      method: 'POST',
      headers: (env) => ({
        Authorization: `Bearer ${env.NOTION_TOKEN || ''}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ page_size: 1 }),
    }),
  }),
  connector({
    id: 'smartsheet',
    label: 'Smartsheet',
    vendor: 'Smartsheet',
    category: 'spreadsheet',
    description: 'Feuilles, lignes, colonnes et rapports.',
    data: ['sheets', 'rows', 'columns'],
    requires: ['SMARTSHEET_TOKEN'],
    auth: 'access-token',
    docs: 'https://smartsheet.redoc.ly/',
    probe: httpProbe({
      url: 'https://api.smartsheet.com/2.0/users/me',
      headers: (env) => ({
        Authorization: `Bearer ${env.SMARTSHEET_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'microsoft-excel',
    label: 'Microsoft Excel / OneDrive',
    vendor: 'Microsoft',
    category: 'spreadsheet',
    description: 'Classeurs Excel hébergés dans OneDrive ou SharePoint.',
    data: ['workbooks', 'worksheets', 'tables'],
    requires: ['MICROSOFT_ACCESS_TOKEN', 'EXCEL_DRIVE_ITEM_ID'],
    auth: 'oauth2-access-token',
    docs: 'https://learn.microsoft.com/en-us/graph/api/resources/excel',
    probe: httpProbe({
      url: (env) =>
        `https://graph.microsoft.com/v1.0/me/drive/items/${env.EXCEL_DRIVE_ITEM_ID || ''}/workbook/worksheets`,
      headers: (env) => ({
        Authorization: `Bearer ${env.MICROSOFT_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'sharepoint',
    label: 'SharePoint',
    vendor: 'Microsoft',
    category: 'productivity',
    description: 'Sites, listes, bibliothèques et fichiers.',
    data: ['sites', 'lists', 'libraries', 'files'],
    requires: ['MICROSOFT_ACCESS_TOKEN', 'SHAREPOINT_SITE_ID'],
    auth: 'oauth2-access-token',
    docs: 'https://learn.microsoft.com/en-us/graph/api/resources/sharepoint',
    probe: httpProbe({
      url: (env) =>
        `https://graph.microsoft.com/v1.0/sites/${env.SHAREPOINT_SITE_ID || ''}`,
      headers: (env) => ({
        Authorization: `Bearer ${env.MICROSOFT_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'google-drive',
    label: 'Google Drive',
    vendor: 'Google',
    category: 'storage',
    description: 'Fichiers, dossiers et métadonnées de drive.',
    data: ['files', 'folders', 'permissions'],
    requires: ['GOOGLE_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://developers.google.com/drive/api',
    probe: httpProbe({
      url: 'https://www.googleapis.com/drive/v3/about?fields=user',
      headers: (env) => ({
        Authorization: `Bearer ${env.GOOGLE_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),

  // ---------------------------------------------------------- Support / PM
  connector({
    id: 'zendesk',
    label: 'Zendesk',
    vendor: 'Zendesk',
    category: 'support',
    description: 'Tickets, utilisateurs, organisations et satisfaction.',
    data: ['tickets', 'users', 'organizations', 'satisfaction'],
    requires: ['ZENDESK_SUBDOMAIN', 'ZENDESK_EMAIL', 'ZENDESK_API_TOKEN'],
    auth: 'basic-api-token',
    docs: 'https://developer.zendesk.com/api-reference/',
    probe: httpProbe({
      url: (env) =>
        `https://${env.ZENDESK_SUBDOMAIN || ''}.zendesk.com/api/v2/users/me.json`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.ZENDESK_EMAIL || ''}/token:${env.ZENDESK_API_TOKEN || ''}`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'intercom',
    label: 'Intercom',
    vendor: 'Intercom',
    category: 'support',
    description: 'Contacts, conversations, tickets et entreprises.',
    data: ['contacts', 'conversations', 'tickets', 'companies'],
    requires: ['INTERCOM_ACCESS_TOKEN'],
    auth: 'access-token',
    docs: 'https://developers.intercom.com/docs/',
    probe: httpProbe({
      url: 'https://api.intercom.io/me',
      headers: (env) => ({
        Authorization: `Bearer ${env.INTERCOM_ACCESS_TOKEN || ''}`,
        'Intercom-Version': '2.11',
      }),
    }),
  }),
  connector({
    id: 'freshdesk',
    label: 'Freshdesk',
    vendor: 'Freshworks',
    category: 'support',
    description: 'Tickets, contacts, entreprises et agents.',
    data: ['tickets', 'contacts', 'companies', 'agents'],
    requires: ['FRESHDESK_DOMAIN', 'FRESHDESK_API_KEY'],
    auth: 'basic-api-key',
    docs: 'https://developers.freshdesk.com/api/',
    probe: httpProbe({
      url: (env) =>
        `https://${env.FRESHDESK_DOMAIN || ''}.freshdesk.com/api/v2/contacts?per_page=1`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.FRESHDESK_API_KEY || ''}:X`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'front',
    label: 'Front',
    vendor: 'Front',
    category: 'support',
    description: 'Conversations, contacts, inboxes et messages.',
    data: ['conversations', 'contacts', 'inboxes', 'messages'],
    requires: ['FRONT_API_TOKEN'],
    auth: 'api-token',
    docs: 'https://dev.frontapp.com/',
    probe: httpProbe({
      url: 'https://api2.frontapp.com/me',
      headers: (env) => ({
        Authorization: `Bearer ${env.FRONT_API_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'help-scout',
    label: 'Help Scout',
    vendor: 'Help Scout',
    category: 'support',
    description: 'Conversations, clients, boîtes et tags.',
    data: ['conversations', 'customers', 'mailboxes'],
    requires: ['HELPSCOUT_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://developer.helpscout.com/',
    probe: httpProbe({
      url: 'https://api.helpscout.net/v2/users/me',
      headers: (env) => ({
        Authorization: `Bearer ${env.HELPSCOUT_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'jira',
    label: 'Jira',
    vendor: 'Atlassian',
    category: 'project',
    description: 'Projets, issues, utilisateurs et composants.',
    data: ['projects', 'issues', 'users'],
    requires: ['JIRA_SITE', 'JIRA_EMAIL', 'JIRA_API_TOKEN'],
    auth: 'basic-api-token',
    docs: 'https://developer.atlassian.com/cloud/jira/platform/rest/v3/',
    probe: httpProbe({
      url: (env) =>
        `https://${env.JIRA_SITE || ''}.atlassian.net/rest/api/3/myself`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.JIRA_EMAIL || ''}:${env.JIRA_API_TOKEN || ''}`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'asana',
    label: 'Asana',
    vendor: 'Asana',
    category: 'project',
    description: 'Projets, tâches, équipes et utilisateurs.',
    data: ['projects', 'tasks', 'teams', 'users'],
    requires: ['ASANA_ACCESS_TOKEN'],
    auth: 'pat',
    docs: 'https://developers.asana.com/docs',
    probe: httpProbe({
      url: 'https://app.asana.com/api/1.0/users/me',
      headers: (env) => ({
        Authorization: `Bearer ${env.ASANA_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'monday',
    label: 'monday.com',
    vendor: 'monday.com',
    category: 'project',
    description: 'Boards, items, groupes et colonnes.',
    data: ['boards', 'items', 'groups'],
    requires: ['MONDAY_API_TOKEN'],
    auth: 'api-token',
    docs: 'https://developer.monday.com/api-reference/',
    probe: httpProbe({
      url: 'https://api.monday.com/v2',
      method: 'POST',
      headers: (env) => ({
        Authorization: env.MONDAY_API_TOKEN || '',
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ query: 'query { me { id name } }' }),
    }),
  }),
  connector({
    id: 'trello',
    label: 'Trello',
    vendor: 'Atlassian',
    category: 'project',
    description: 'Boards, listes, cartes et membres.',
    data: ['boards', 'lists', 'cards', 'members'],
    requires: ['TRELLO_KEY', 'TRELLO_TOKEN'],
    auth: 'key-token',
    docs: 'https://developer.atlassian.com/cloud/trello/rest/',
    probe: httpProbe({
      url: (env) =>
        `https://api.trello.com/1/members/me?key=${encodeURIComponent(env.TRELLO_KEY || '')}&token=${encodeURIComponent(env.TRELLO_TOKEN || '')}`,
    }),
  }),
  connector({
    id: 'linear',
    label: 'Linear',
    vendor: 'Linear',
    category: 'project',
    description: 'Équipes, issues, projets et cycles.',
    data: ['teams', 'issues', 'projects', 'cycles'],
    requires: ['LINEAR_API_KEY'],
    auth: 'api-key',
    docs: 'https://developers.linear.app/docs',
    probe: httpProbe({
      url: 'https://api.linear.app/graphql',
      method: 'POST',
      headers: (env) => ({
        Authorization: env.LINEAR_API_KEY || '',
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ query: '{ viewer { id name } }' }),
    }),
  }),

  // ------------------------------------------------ Marketing / communication
  connector({
    id: 'klaviyo',
    label: 'Klaviyo',
    vendor: 'Klaviyo',
    category: 'marketing',
    description: 'Profils, listes, campagnes et événements.',
    data: ['profiles', 'lists', 'campaigns', 'events'],
    requires: ['KLAVIYO_API_KEY'],
    auth: 'private-api-key',
    docs: 'https://developers.klaviyo.com/en/reference/api_overview',
    probe: httpProbe({
      url: 'https://a.klaviyo.com/api/accounts/',
      headers: (env) => ({
        Authorization: `Klaviyo-API-Key ${env.KLAVIYO_API_KEY || ''}`,
        revision: '2024-10-15',
      }),
    }),
  }),
  connector({
    id: 'mailchimp',
    label: 'Mailchimp',
    vendor: 'Intuit',
    category: 'marketing',
    description: 'Audiences, membres, campagnes et segments.',
    data: ['audiences', 'members', 'campaigns', 'segments'],
    requires: ['MAILCHIMP_API_KEY', 'MAILCHIMP_SERVER_PREFIX'],
    auth: 'api-key',
    docs: 'https://mailchimp.com/developer/marketing/api/',
    probe: httpProbe({
      url: (env) =>
        `https://${env.MAILCHIMP_SERVER_PREFIX || ''}.api.mailchimp.com/3.0/`,
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`sextant:${env.MAILCHIMP_API_KEY || ''}`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'braze',
    label: 'Braze',
    vendor: 'Braze',
    category: 'marketing',
    description: 'Utilisateurs, segments, campagnes et événements.',
    data: ['users', 'segments', 'campaigns', 'events'],
    requires: ['BRAZE_API_KEY', 'BRAZE_REST_ENDPOINT'],
    auth: 'api-key',
    docs: 'https://www.braze.com/docs/api/basics/',
    probe: notImplemented(
      'Braze : endpoint REST propre au cluster à confirmer.',
    ),
  }),
  connector({
    id: 'customerio',
    label: 'Customer.io',
    vendor: 'Customer.io',
    category: 'marketing',
    description: 'Clients, segments, campagnes et événements.',
    data: ['customers', 'segments', 'campaigns', 'events'],
    requires: ['CUSTOMERIO_API_KEY'],
    auth: 'app-api-key',
    docs: 'https://customer.io/docs/api/',
    probe: notImplemented('Customer.io : lecture App API à construire.'),
  }),
  connector({
    id: 'slack',
    label: 'Slack',
    vendor: 'Salesforce',
    category: 'communication',
    description: 'Canaux, utilisateurs et messages publiés.',
    data: ['channels', 'users', 'messages'],
    requires: ['SLACK_BOT_TOKEN'],
    auth: 'bot-token',
    docs: 'https://api.slack.com/methods',
    probe: httpProbe({
      url: 'https://slack.com/api/auth.test',
      method: 'POST',
      headers: (env) => ({
        Authorization: `Bearer ${env.SLACK_BOT_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'microsoft-teams',
    label: 'Microsoft Teams',
    vendor: 'Microsoft',
    category: 'communication',
    description: 'Équipes, canaux et membres via Microsoft Graph.',
    data: ['teams', 'channels', 'members'],
    requires: ['MICROSOFT_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://learn.microsoft.com/en-us/graph/api/resources/teams-api-overview',
    probe: httpProbe({
      url: 'https://graph.microsoft.com/v1.0/me',
      headers: (env) => ({
        Authorization: `Bearer ${env.MICROSOFT_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),

  // --------------------------------------------------------- CDP / ELT / files
  connector({
    id: 'segment',
    label: 'Segment',
    vendor: 'Twilio',
    category: 'cdp',
    description: 'Sources, destinations, espaces et événements.',
    data: ['sources', 'destinations', 'workspaces'],
    requires: ['SEGMENT_PUBLIC_API_TOKEN'],
    auth: 'api-token',
    docs: 'https://segment.com/docs/api/public-api/',
    probe: notImplemented(
      'Segment : Public API à brancher avec un jeton de workspace.',
    ),
  }),
  connector({
    id: 'fivetran',
    label: 'Fivetran',
    vendor: 'Fivetran',
    category: 'elt',
    description: 'Connecteurs, destinations et statuts de synchronisation.',
    data: ['connectors', 'destinations', 'sync-status'],
    requires: ['FIVETRAN_API_KEY', 'FIVETRAN_API_SECRET'],
    auth: 'basic',
    docs: 'https://fivetran.com/docs/rest-api',
    probe: httpProbe({
      url: 'https://api.fivetran.com/v1/account/info',
      headers: (env) => ({
        Authorization: `Basic ${Buffer.from(`${env.FIVETRAN_API_KEY || ''}:${env.FIVETRAN_API_SECRET || ''}`).toString('base64')}`,
      }),
    }),
  }),
  connector({
    id: 'airbyte',
    label: 'Airbyte',
    vendor: 'Airbyte',
    category: 'elt',
    description: 'Sources, destinations, connexions et jobs.',
    data: ['sources', 'destinations', 'connections', 'jobs'],
    requires: ['AIRBYTE_URL', 'AIRBYTE_API_TOKEN'],
    auth: 'api-token',
    docs: 'https://docs.airbyte.com/api-documentation',
    probe: httpProbe({
      url: (env) =>
        `${String(env.AIRBYTE_URL || '').replace(/\/$/, '')}/api/v1/workspaces`,
      headers: (env) => ({
        Authorization: `Bearer ${env.AIRBYTE_API_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'dbt-cloud',
    label: 'dbt Cloud',
    vendor: 'dbt Labs',
    category: 'elt',
    description: 'Projets, environnements, runs et modèles.',
    data: ['projects', 'environments', 'runs'],
    requires: ['DBT_CLOUD_API_TOKEN', 'DBT_CLOUD_ACCOUNT_ID'],
    auth: 'api-token',
    docs: 'https://docs.getdbt.com/dbt-cloud/api-v2',
    probe: httpProbe({
      url: (env) =>
        `https://cloud.getdbt.com/api/v2/accounts/${env.DBT_CLOUD_ACCOUNT_ID || ''}/projects/`,
      headers: (env) => ({
        Authorization: `Bearer ${env.DBT_CLOUD_API_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'amazon-s3',
    label: 'Amazon S3',
    vendor: 'Amazon Web Services',
    category: 'storage',
    description: 'Objets, préfixes et manifestes d’exports.',
    data: ['objects', 'prefixes', 'manifests'],
    requires: [
      'AWS_ACCESS_KEY_ID',
      'AWS_SECRET_ACCESS_KEY',
      'AWS_REGION',
      'S3_BUCKET',
    ],
    auth: 'aws-signature-v4',
    adapter: 'aws',
    docs: 'https://docs.aws.amazon.com/s3/',
    probe: probeS3,
  }),
  connector({
    id: 'backblaze-b2',
    label: 'Backblaze B2',
    vendor: 'Backblaze',
    category: 'storage',
    description:
      'Stockage objet S3-compatible : sauvegardes de bases, exports et archives.',
    data: ['objects', 'prefixes', 'manifests'],
    requires: [
      'B2_APPLICATION_KEY_ID',
      'B2_APPLICATION_KEY',
      'B2_BUCKET',
      'B2_REGION',
    ],
    auth: 'aws-signature-v4',
    adapter: 'aws',
    docs: 'https://www.backblaze.com/apidocs/introduction-to-the-s3-compatible-api',
    probe: probeB2,
    fields: [
      {
        name: 'B2_APPLICATION_KEY_ID',
        required: true,
        secret: true,
        hint: 'Application Key ID B2 — pas la Master Application Key.',
      },
      {
        name: 'B2_APPLICATION_KEY',
        required: true,
        secret: true,
        hint: 'applicationKey B2 — affichée une seule fois à la création.',
      },
      {
        name: 'B2_BUCKET',
        required: true,
        secret: false,
        hint: 'Bucket privé, par exemple sextant-archives.',
      },
      {
        name: 'B2_REGION',
        required: true,
        secret: false,
        hint: 'Région du bucket, par exemple eu-central-003.',
      },
      {
        name: 'B2_ENDPOINT',
        required: false,
        secret: false,
        hint: 'Facultatif : https://s3.<région>.backblazeb2.com est déduit de B2_REGION.',
      },
    ],
  }),
  connector({
    id: 'cloudflare-r2',
    label: 'Cloudflare R2',
    vendor: 'Cloudflare',
    category: 'storage',
    description:
      'Stockage objet S3-compatible sans frais d’egress : archive des registres téléchargés et tampons du hub.',
    data: ['objects', 'prefixes', 'manifests'],
    requires: [
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET',
    ],
    auth: 'aws-signature-v4',
    adapter: 'aws',
    docs: 'https://developers.cloudflare.com/r2/api/s3/api/',
    probe: probeR2,
    fields: [
      {
        name: 'R2_ACCOUNT_ID',
        required: true,
        secret: false,
        hint: 'Identifiant de compte Cloudflare (32 caractères), pas l’e-mail.',
      },
      {
        name: 'R2_ACCESS_KEY_ID',
        required: true,
        secret: true,
        hint: 'Access Key ID du jeton API R2 (R2 > Manage API tokens).',
      },
      {
        name: 'R2_SECRET_ACCESS_KEY',
        required: true,
        secret: true,
        hint: 'Secret Access Key du même jeton R2, affiché une seule fois.',
      },
      {
        name: 'R2_BUCKET',
        required: true,
        secret: false,
        hint: 'Bucket privé, par exemple sextant-archives.',
      },
    ],
  }),
  connector({
    id: 'google-cloud-storage',
    label: 'Google Cloud Storage',
    vendor: 'Google Cloud',
    category: 'storage',
    description: 'Objets, buckets et préfixes.',
    data: ['objects', 'buckets'],
    requires: ['GOOGLE_ACCESS_TOKEN', 'GCS_BUCKET'],
    auth: 'oauth2-access-token',
    docs: 'https://cloud.google.com/storage/docs/json_api',
    probe: httpProbe({
      url: (env) =>
        `https://storage.googleapis.com/storage/v1/b/${env.GCS_BUCKET || ''}/o?maxResults=1`,
      headers: (env) => ({
        Authorization: `Bearer ${env.GOOGLE_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
  connector({
    id: 'azure-blob',
    label: 'Azure Blob Storage',
    vendor: 'Microsoft',
    category: 'storage',
    description: 'Conteneurs, blobs et préfixes.',
    data: ['containers', 'blobs'],
    requires: [
      'AZURE_STORAGE_ACCOUNT',
      'AZURE_STORAGE_SAS_TOKEN',
      'AZURE_BLOB_CONTAINER',
    ],
    auth: 'sas-token',
    docs: 'https://learn.microsoft.com/en-us/rest/api/storageservices/blob-service-rest-api',
    probe: httpProbe({
      url: (env) =>
        `https://${env.AZURE_STORAGE_ACCOUNT || ''}.blob.core.windows.net/${env.AZURE_BLOB_CONTAINER || ''}?restype=container&comp=list&maxresults=1&${String(env.AZURE_STORAGE_SAS_TOKEN || '').replace(/^\?/, '')}`,
    }),
  }),
  connector({
    id: 'dropbox',
    label: 'Dropbox',
    vendor: 'Dropbox',
    category: 'storage',
    description: 'Fichiers, dossiers et liens partagés.',
    data: ['files', 'folders', 'shared-links'],
    requires: ['DROPBOX_ACCESS_TOKEN'],
    auth: 'oauth2-access-token',
    docs: 'https://www.dropbox.com/developers/documentation/http/documentation',
    probe: httpProbe({
      url: 'https://api.dropboxapi.com/2/users/get_current_account',
      method: 'POST',
      headers: (env) => ({
        Authorization: `Bearer ${env.DROPBOX_ACCESS_TOKEN || ''}`,
      }),
    }),
  }),
]);

/** A ready-to-consume view: no secret values, only readiness and missing names. */
export function enterpriseConnectorCatalog(
  env = process.env,
  { stored = null } = {},
) {
  const storedById =
    stored || (env === process.env ? allConnectionValues() : {});
  return ENTERPRISE_CONNECTORS.map((entry) => {
    const effective = { ...env, ...(storedById[entry.id] || {}) };
    const missing = missingEnv(entry, effective);
    const adapter = entry.adapter || (entry.probe ? 'http' : 'custom');
    const operational = Boolean(entry.probe) && !entry.probe.cataloguedOnly;
    return {
      ...entry,
      missing,
      adapter,
      operational,
      status:
        missing.length > 0
          ? 'needs-config'
          : operational
            ? 'ready'
            : 'needs-adapter',
    };
  });
}
