/**
 * Identity keys — what makes two rows the same company, across registers.
 *
 * A national register publishes its own identifier and nothing else knows it:
 * SIRENE counts in SIREN, the CNPJ in fourteen digits, ASIC in an ACN. Stacking
 * them side by side never joins them. This module derives the identifiers that
 * *do* travel — LEI, VAT, website host, phone, and the few national numbers the
 * rest of the world quotes — and writes them in the columns the search uses.
 *
 * Two rules keep the joins honest:
 *
 *  - a national number is only read inside its own country, so a nine-digit
 *    French SIREN can never be mistaken for a nine-digit ASIC ACN;
 *  - a length is never enough on its own: SIREN is nine digits *in France*, and
 *    the country column is what decides.
 */

const digitsOf = (value) => String(value ?? '').replace(/\D/g, '');

/** The host a website belongs to, without scheme, `www.` or path. */
export function websiteHost(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (!raw) return null;
  const cleaned = raw
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0];
  if (!cleaned || cleaned.length < 4 || !cleaned.includes('.')) return null;
  return cleaned;
}

/**
 * A phone comparison key: the national significant number.
 *
 * `03 20 00 00 00`, `+33 3 20 00 00 00` and `0033320000000` are the same line,
 * so the key is the last nine digits — the part a country code and a trunk
 * prefix never change.
 */
export function phoneKey(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length >= 9) return digits.slice(-9);
  return digits.length >= 8 ? digits : null;
}
const alnumOf = (value) =>
  String(value ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');

/** The identifier shapes a country actually uses. */
const NATIONAL = Object.freeze({
  FR: [
    { kind: 'siret', column: 'siret', length: 14 },
    { kind: 'siren', column: 'siren', length: 9 },
  ],
  BR: [{ kind: 'cnpj', column: 'registration', length: 14 }],
  AU: [{ kind: 'abn', column: 'registration', length: 11 }],
  NO: [{ kind: 'orgnr', column: 'registration', length: 9 }],
  DK: [{ kind: 'cvr', column: 'registration', length: 8 }],
  FI: [{ kind: 'ytunnus', column: 'registration', length: 7 }],
  SE: [{ kind: 'orgnr', column: 'registration', length: 10 }],
  EE: [{ kind: 'registrikood', column: 'registration', length: 8 }],
  IE: [{ kind: 'cro', column: 'registration', length: 6 }],
  CA: [{ kind: 'corp', column: 'registration', length: 8 }],
  JP: [{ kind: 'corporate', column: 'registration', length: 13 }],
  CL: [{ kind: 'rut', column: 'registration', length: 8 }],
  CO: [{ kind: 'nit', column: 'registration', length: 9 }],
  MX: [{ kind: 'rfc', column: 'registration', length: 12 }],
  SG: [{ kind: 'uen', column: 'registration', length: 9 }],
  GB: [{ kind: 'company', column: 'registration', length: 8 }],
  US: [{ kind: 'ein', column: 'registration', length: 9 }],
});

/** An LEI is 20 alphanumeric characters and always carries a digit. */
export function leiOfRow(row) {
  const candidates = [
    row?.lei,
    row?.evidence?.lei,
    row?.sourceId,
    row?.registration,
  ];
  for (const candidate of candidates) {
    const value = alnumOf(candidate);
    if (/^[0-9A-Z]{18,20}$/.test(value) && /\d/.test(value)) return value;
  }
  const fromUrl = /\/(?:lei-records|lei|entities)\/([0-9A-Z]{18,20})(?:\/|$)/i.exec(
    String(row?.registryUrl || row?.registry_url || ''),
  );
  return fromUrl ? fromUrl[1].toUpperCase() : null;
}

/**
 * The identity keys a row carries, strongest first.
 *
 * `country` is required for a national key: without it the same digits would
 * join a French company to an Australian one.
 */
export function identityKeys(row) {
  const country = String(row?.country || '')
    .toUpperCase()
    .slice(0, 2);
  const source = String(row?.source || 'unknown').toLowerCase();
  const keys = [];

  const lei = leiOfRow(row);
  if (lei) keys.push({ kind: 'lei', key: `lei:${lei}` });

  if (country) {
    const shapes = NATIONAL[country] || [];
    const candidates = [
      row?.sourceId,
      row?.registration,
      row?.siren,
      row?.siret,
    ]
      .map(digitsOf)
      .filter(Boolean);
    for (const shape of shapes) {
      const direct = digitsOf(row?.[shape.column]);
      const value =
        direct.length === shape.length
          ? direct
          : candidates.find((candidate) => candidate.length === shape.length);
      if (value) keys.push({ kind: shape.kind, key: `${shape.kind}:${country}:${value}` });
    }
    // Anything else stays namespaced to its country: a company number is only
    // comparable inside the register that issued it.
    const generic = alnumOf(row?.registration || row?.sourceId);
    if (generic.length >= 4 && !keys.some((entry) => entry.kind !== 'lei'))
      keys.push({ kind: 'registration', key: `reg:${country}:${generic}` });
  }

  const vat = alnumOf(row?.vat);
  if (vat.length >= 6) keys.push({ kind: 'vat', key: `vat:${vat}` });

  const host = websiteHost(row?.website);
  if (host) keys.push({ kind: 'domain', key: `dom:${host}` });

  const phone = phoneKey(row?.phone);
  if (phone) keys.push({ kind: 'phone', key: `tel:${country || 'xx'}:${phone}` });

  return keys;
}

/**
 * The name key, but only where a place or a contact point can confirm it later.
 *
 * `merge.js` refuses to merge two rows on a name alone: five French companies
 * are legitimately called "CONSEIL". Indexing a name key for a row that carries
 * neither an address nor a city+postal would only produce candidates that are
 * rejected one by one, so those rows get no name key at all.
 */
export function nameKeyOf(row, normalizeName) {
  const name = normalizeName(row?.name);
  const country = String(row?.country || '')
    .toUpperCase()
    .slice(0, 2);
  if (!name || name.length < 4 || !country) return null;
  const generic =
    /^(sans nom|sin nombre|sem nome|no name|unknown|inconnu|n a|snc|test|autre|otro)$/;
  if (generic.test(name)) return null;
  const address = String(row?.address || '').trim();
  const city = String(row?.city || '').trim();
  const postal = String(row?.postalCode || row?.postal_code || '').trim();
  if (!address && !(city && postal)) return null;
  return { kind: 'name', key: `nam:${country}:${name}` };
}

/**
 * The columns an import should fill from its own identifier, so the next
 * source can find the row instead of creating a twin.
 *
 * Only empty columns are proposed: an existing value was published by a
 * register and outranks anything derived from a string shape.
 */
export function identityColumns(row) {
  const country = String(row?.country || '')
    .toUpperCase()
    .slice(0, 2);
  const patch = {};
  for (const shape of NATIONAL[country] || []) {
    if (row?.[shape.column]) continue;
    const value = digitsOf(row?.sourceId);
    if (value.length === shape.length) {
      patch[shape.column] = value;
      if (shape.kind === 'cnpj' || shape.kind === 'abn' || shape.kind === 'uen')
        patch.registrationKind = shape.kind;
    }
  }
  return patch;
}
