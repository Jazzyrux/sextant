/**
 * Rows to companies — the last step every non-file source needs.
 *
 * An MCP tool, a database query or a downloaded table all answer with records
 * that name an organisation in their own vocabulary. This module finds the name,
 * the place, the identifier and the coordinates in those records, so the same
 * ingest serves every connector instead of a bespoke parser per server.
 */

const NAME_KEYS = [
  'name',
  'company',
  'company_name',
  'companyname',
  'legal_name',
  'legalname',
  'legalName',
  'companyName',
  'organizationName',
  'businessName',
  'entityName',
  'organization',
  'organization_name',
  'organisation',
  'business_name',
  'entity_name',
  'entityname',
  'title',
  'label',
  'nom',
  'nom_estab',
  'raz_social',
  'raison_sociale',
  'denomination',
  'denominazione',
  'nombre',
  'naam',
  'namn',
  'navn',
];

const ID_KEYS = [
  'id',
  'lei',
  'siret',
  'siren',
  'vat',
  'tax_id',
  'registration_number',
  'company_number',
  'companynumber',
  'org_number',
  'organisasjonsnummer',
  'ico',
  'cnpj',
  'clee',
];

// The register's own number, kept apart from a generic row id so it can match
// an existing company instead of only labelling the source row.
const REGISTRATION_KEYS = [
  'company_number',
  'companynumber',
  'registration_number',
  'registration',
  'org_number',
  'organisasjonsnummer',
  'siret',
  'siren',
  'vat',
  'tax_id',
  'ico',
  'cnpj',
  'clee',
  'lei',
];

const CITY_KEYS = [
  'city',
  'town',
  'municipality',
  'commune',
  'locality',
  'ville',
  'ciudad',
  'stadt',
  'place',
  'posttown',
  'regaddress.posttown',
  'address_city',
  'municipio',
  'localidad',
  'nomb_asent',
];

const REGION_KEYS = [
  'region',
  'state',
  'province',
  'county',
  'regaddress.county',
  'department',
  'entidad',
  'estado',
];

const COUNTRY_KEYS = [
  'country',
  'country_code',
  'countrycode',
  'country_iso',
  'iso2',
  'pays',
  'land',
  'regaddress.country',
];

const ADDRESS_KEYS = [
  'address',
  'street',
  'adresse',
  'address_line',
  'address_lines',
  'addressline1',
  'regaddress.addressline1',
  'full_address',
  'nom_vial',
  'nom_v_e_1',
  'calle',
  'direccion',
];

const WEBSITE_KEYS = ['website', 'url', 'homepage', 'site', 'web', 'www'];
const LAT_KEYS = ['lat', 'latitude', 'latitud', 'y', 'geo_lat'];
const LON_KEYS = ['lon', 'lng', 'longitude', 'longitud', 'x', 'geo_lon'];
const SECTOR_KEYS = [
  'sector',
  'industry',
  'category',
  'activity',
  'naf',
  'nace',
  'nombre_act',
  'siccode.sictext_1',
];
const PHONE_KEYS = ['phone', 'telephone', 'telefono', 'tel', 'phone_number'];
const EMAIL_KEYS = ['email', 'correoelec', 'correo', 'mail', 'e_mail'];
const POSTAL_KEYS = [
  'postal_code',
  'cod_postal',
  'postcode',
  'regaddress.postcode',
  'cp',
  'zip',
];
const COUNTRY_CODE = /^[A-Z]{2}$/;

function text(value, max = 400) {
  if (value === null || value === undefined) return null;
  const flat = Array.isArray(value) ? value.join(' ') : String(value);
  const clean = flat.replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, max) : null;
}

function number(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(String(value).replace(',', '.'));
  return Number.isFinite(numeric) ? numeric : null;
}

const lowerRows = new WeakMap();

/** Header case is the producer's choice: CompanyName, COMPANY_NAME and
 * companyname all name the same field. Normalise once per row. */
function lowerRow(row) {
  if (!row || typeof row !== 'object') return {};
  let lower = lowerRows.get(row);
  if (lower) return lower;
  lower = {};
  for (const [key, value] of Object.entries(row))
    lower[String(key).toLowerCase()] = value;
  lowerRows.set(row, lower);
  return lower;
}

function pick(row, keys) {
  const lower = lowerRow(row);
  for (const key of keys) {
    const value = lower[String(key).toLowerCase()];
    if (value !== undefined && value !== null && String(value).trim() !== '')
      return value;
  }
  return null;
}

function coordinate(row, keys, limit) {
  const value = number(pick(row, keys));
  if (value === null || Math.abs(value) > limit) return null;
  return value;
}

/** Rows of a connector answer, as companies the book can store. */
export function companiesFromRows(
  rows,
  {
    country = null,
    source = 'mcp',
    sector = null,
    limit = 500,
    requireEvidence = false,
  } = {},
) {
  const companies = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const name = text(pick(row, NAME_KEYS), 400);
    if (!name) continue;
    const lat = coordinate(row, LAT_KEYS, 90);
    const lon = coordinate(row, LON_KEYS, 180);
    // A tool answer full of documentation titles is not a company register:
    // without an address, a place, a site or an identifier, the row is skipped.
    if (
      requireEvidence &&
      lat === null &&
      lon === null &&
      !text(pick(row, CITY_KEYS), 160) &&
      !text(pick(row, COUNTRY_KEYS), 3) &&
      !text(pick(row, ADDRESS_KEYS), 400) &&
      !text(pick(row, WEBSITE_KEYS), 600) &&
      !      text(pick(row, ID_KEYS), 120)
    )
      continue;
    const identifier = text(pick(row, ID_KEYS), 120);
    const registration = text(pick(row, REGISTRATION_KEYS), 40);
    const rawCountry = text(pick(row, COUNTRY_KEYS), 40)?.toUpperCase() || null;
    const companyCountry =
      (rawCountry && COUNTRY_CODE.test(rawCountry) ? rawCountry : null) ||
      (country && COUNTRY_CODE.test(country) ? country : null);
    companies.push({
      source,
      sourceId: identifier || `${name}:${companies.length}`,
      registration: registration || null,
      registrationKind: registration ? 'national' : null,
      name,
      legalName: name,
      country: companyCountry,
      city: text(pick(row, CITY_KEYS), 160),
      region: text(pick(row, REGION_KEYS), 160),
      postalCode: text(pick(row, POSTAL_KEYS), 24),
      address: text(pick(row, ADDRESS_KEYS), 400),
      website: text(pick(row, WEBSITE_KEYS), 600),
      phone: text(pick(row, PHONE_KEYS), 80),
      email: text(pick(row, EMAIL_KEYS), 200),
      // The raw activity label can be a sentence; the importer maps it to a
      // sector id and keeps the full text as the industry.
      sector: text(pick(row, SECTOR_KEYS), 160) || sector || 'other',
      lat,
      lon,
      description: text(row.description ?? row.notes ?? row.summary, 800),
      enrichment: source,
    });
    if (companies.length >= limit) break;
  }
  return companies;
}

const NAME_HINT =
  /^(name|title|label|company|company_name|legal_name|organization|organisation|nom|navn|naam|denomination|nombre)$/i;

/**
 * Find the record list inside an arbitrary connector answer: a bare array, a
 * `content` text block holding JSON, `structuredContent`, or a nested object.
 */
export function findRows(payload, depth = 0) {
  if (depth > 5 || payload === null || payload === undefined) return [];
  if (Array.isArray(payload)) {
    const objects = payload.filter(
      (entry) => entry && typeof entry === 'object' && !Array.isArray(entry),
    );
    if (!objects.length) return [];
    const named = objects.filter((entry) =>
      Object.keys(entry).some((key) => NAME_HINT.test(key)),
    );
    return named.length ? named : objects;
  }
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return [];
    try {
      return findRows(JSON.parse(trimmed), depth + 1);
    } catch {
      return [];
    }
  }
  if (typeof payload !== 'object') return [];
  if (Array.isArray(payload.content)) {
    for (const item of payload.content) {
      if (item?.type === 'text' && typeof item.text === 'string') {
        const rows = findRows(item.text, depth + 1);
        if (rows.length) return rows;
      }
    }
  }
  for (const key of ['structuredContent', 'data', 'results', 'items', 'records', 'rows']) {
    if (payload[key]) {
      const rows = findRows(payload[key], depth + 1);
      if (rows.length) return rows;
    }
  }
  return [];
}
