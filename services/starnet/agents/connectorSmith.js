/**
 * The agent that writes the connectors.
 *
 * Nobody types one connector per country here. The agent takes the audited
 * keyless catalogue, picks a real company of the country out of the book, calls
 * the candidate registers, and reads what came back: which JSON path holds the
 * legal name, the national number, the address, the officers. It keeps the
 * paths that survived a name check, tries the recipe on a second company of the
 * same country, and writes the recipe under `.gev/connectors/<CC>.json`.
 *
 * Two consequences that matter:
 *  - adding a country is a data question (does an open register exist?) and a
 *    machine question (can the agent reach it?), never a code question;
 *  - a recipe is evidence: it names the endpoint, the licence, the sample it
 *    was learned on and the paths it inferred, so a wrong connector is visible
 *    instead of silent.
 *
 * The inference is role-driven, not country-driven: `ROLE_RULES` says what a
 * legal name, a registration number or a VAT number looks like in several
 * languages, and the agent scores every leaf of the answer against those roles.
 * A register that names its field `organisasjonsnummer`, `company_number` or
 * `cnpj` is understood without a branch on the country.
 */

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nameKey, nameScore, nameTokens } from './nameMatch.js';
import { KEYLESS_SOURCES, nationalKeylessSources } from './keylessSources.js';
import { fetchPublicText } from './fetchPublic.js';
import { zipMembers } from './zipArchive.js';

export const CONNECTOR_AGENT = Object.freeze({
  id: 'connector-smith',
  label: 'Apprenti connecteurs',
  // Power is what the level ladder counts: this agent reaches the whole
  // audited catalogue and writes a persistent recipe, so it sits above the
  // read-only scouts.
  power: 3,
  role: 'apprend un registre par pays, vérifie la fiche sur deux entreprises, écrit la recette',
});

// --------------------------------------------------------------- JSON traversal

const MAX_DEPTH = 6;
const MAX_PATHS = 400;

/** Flatten a record into `dotted.path -> primitive`, arrays of scalars included. */
export function flattenRecord(record, prefix = '', out = new Map(), depth = 0) {
  if (depth > MAX_DEPTH || out.size >= MAX_PATHS) return out;
  if (record === null || record === undefined) return out;
  if (Array.isArray(record)) {
    const scalars = record.filter(
      (entry) =>
        entry === null ||
        ['string', 'number', 'boolean'].includes(typeof entry),
    );
    if (scalars.length && prefix && scalars.length === record.length) {
      out.set(prefix, scalars.join(', ').slice(0, 400));
    } else {
      // An array of objects is a list (officers, addresses, filings), not a
      // value: the record's own fields are the leaves we want here.
      record.slice(0, 5).forEach((entry, index) => {
        if (entry && typeof entry === 'object' && !Array.isArray(entry))
          flattenRecord(entry, `${prefix}.${index}`, out, depth + 1);
      });
    }
    return out;
  }
  if (typeof record !== 'object') {
    if (prefix) out.set(prefix, record);
    return out;
  }
  for (const [key, value] of Object.entries(record)) {
    if (out.size >= MAX_PATHS) break;
    if (value === null || value === undefined || value === '') continue;
    flattenRecord(value, prefix ? `${prefix}.${key}` : key, out, depth + 1);
  }
  return out;
}

/**
 * The record inside its envelope. A JSON:API answer (`{type, id, attributes}`)
 * carries the company under `attributes`, and both the inference and the name
 * check must read the same body or the paths would not resolve.
 */
export function recordBody(record) {
  if (
    record &&
    typeof record === 'object' &&
    record.attributes &&
    typeof record.attributes === 'object' &&
    !Array.isArray(record.attributes)
  )
    return record.attributes;
  return record;
}

/** Read a dotted path out of a record, following array indexes. */
export function valueAt(record, path) {
  if (!record || !path) return null;
  let current = record;
  for (const part of String(path).split('.')) {
    if (current === null || current === undefined) return null;
    if (Array.isArray(current)) {
      const index = Number(part);
      current = Number.isInteger(index) ? current[index] : null;
      continue;
    }
    if (typeof current !== 'object') return null;
    current = current[part];
  }
  if (current === null || current === undefined) return null;
  if (Array.isArray(current) || typeof current === 'object') return null;
  return current;
}

// ------------------------------------------------------------- role inference

const strip = (value) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const tokensOf = (segment) =>
  strip(segment)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const textValue = (value, min = 2, max = 400) =>
  typeof value === 'string' &&
  value.trim().length >= min &&
  value.trim().length <= max &&
  !/^https?:\/\//i.test(value.trim());

const idValue = (value) => {
  const raw = typeof value === 'number' ? String(value) : value;
  if (typeof raw !== 'string') return false;
  const clean = raw.trim();
  if (clean.length < 4 || clean.length > 34) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9 .\-\/]{2,}$/.test(clean)) return false;
  // An identifier is not a sentence: a legal name in the registration slot is
  // the classic false positive when a register puts both under `number`.
  return clean.split(/\s+/).length <= 3;
};

const intValue = (value) => {
  const numeric = Number(String(value).replace(/[^\d.-]/g, ''));
  return Number.isFinite(numeric) && numeric >= 0 && numeric <= 100_000_000;
};

const yearValue = (value) => {
  const match = /(1[5-9]\d\d|20\d\d|21\d\d)/.exec(String(value));
  if (!match) return false;
  const year = Number(match[1]);
  return year >= 1500 && year <= 2100;
};

const urlValue = (value) =>
  typeof value === 'string' &&
  (/^https?:\/\//i.test(value.trim()) ||
    /^[\w-]+(\.[\w-]+)+\/?/i.test(value.trim()));

const emailValue = (value) =>
  typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

const phoneValue = (value) =>
  typeof value === 'string' &&
  (value.match(/\d/g) || []).length >= 6 &&
  value.trim().length <= 40;

const countryValue = (value) =>
  typeof value === 'string' &&
  (/^[A-Za-z]{2}$/.test(value.trim()) ||
    (value.trim().length <= 40 && !/\d/.test(value) && !/^https?:/i.test(value)));

const postalValue = (value) =>
  typeof value === 'string' &&
  value.trim().length >= 2 &&
  value.trim().length <= 14 &&
  /\d/.test(value);

/**
 * What each role is called in the wild, strongest first. `strong` entries are
 * whole-field names (`legalname`, `organisasjonsnummer`); `weak` entries are the
 * short names that only count when nothing stronger exists (`name`, `form`).
 */
const ROLE_RULES = Object.freeze([
  {
    role: 'name',
    strong: [
      'legalname',
      'companyname',
      'businessname',
      'entityname',
      'organizationname',
      'organisationname',
      'registeredname',
      'fullname',
      'razaosocial',
      'razsocial',
      'razonsocial',
      'razonsocialcompleta',
      'nomcomplet',
      'nomraisonsociale',
      'raisonsociale',
      'nombrecompleto',
      'socialdenomination',
      'denominacionsocial',
      'denomination',
      'denominacion',
      'denominazione',
      'firmenname',
      'registereddesignation',
      'obchodnifirma',
      'nazwaspółki',
      'nazwaspolki',
      'virksomhetsnavn',
    ],
    weak: ['name', 'nom', 'navn', 'naam', 'nome', 'nombre', 'title', 'label', 'firma', 'completo'],
    accept: (value) => textValue(value, 2, 400),
  },
  {
    // The LEI is a global identifier, not the national one: a register that
    // publishes both must give the registration role to the national number
    // (CNPJ, RFC, company number), which is what a detail register needs.
    role: 'lei',
    strong: ['lei', 'leicode', 'legalentityidentifier'],
    weak: [],
    accept: (value) => idValue(value) && String(value).length === 20,
  },
  {
    role: 'registration',
    strong: [
      'companynumber',
      'registrationnumber',
      'registernumber',
      'companyregistrationnumber',
      'organisasjonsnummer',
      'orgnummer',
      'orgnr',
      'businessid',
      'companyid',
      'registercode',
      'regcode',
      'numeroregistro',
      'numeroderegistre',
      'numerodidentification',
      'cnpj',
      'registeredas',
      'lei',
      'siren',
      'siret',
      'ico',
      'icdph',
      'krs',
      'nip',
      'regon',
      'cik',
      'kvk',
      'chamberofcommerce',
      'handelsregisternummer',
      'unternehmensnummer',
      'vatnumber',
    ],
    weak: ['number', 'nr', 'no', 'id', 'code', 'identifiant', 'identifier', 'reference'],
    accept: (value) => idValue(value),
  },
  {
    role: 'vat',
    strong: ['vatnumber', 'vatid', 'vatcode', 'taxid', 'taxnumber', 'nif', 'ustid', 'dic', 'icdph'],
    weak: ['vat', 'tva'],
    accept: (value) => idValue(value) || idValue(`X${value}`),
  },
  {
    role: 'website',
    strong: ['website', 'weburl', 'homepage', 'homepageurl', 'hjemmeside', 'siteweb', 'sitio'],
    weak: ['url', 'site', 'web', 'www'],
    accept: (value) => urlValue(value) && !/^https?:\/\/(www\.)?(linkedin|facebook|twitter|x|instagram)\./i.test(String(value)),
  },
  {
    role: 'email',
    strong: ['email', 'emailaddress', 'courriel', 'correo', 'correoelec', 'epost', 'e_mail'],
    weak: ['mail'],
    accept: (value) => emailValue(value),
  },
  {
    role: 'phone',
    strong: ['phone', 'phonenumber', 'telephone', 'telephonenumber', 'telefono', 'telefon', 'tlf', 'mobil'],
    weak: ['tel'],
    accept: (value) => phoneValue(value),
  },
  {
    role: 'postalCode',
    strong: ['postalcode', 'postcode', 'postnummer', 'zipcode', 'zip', 'codpostal', 'codigopostal', 'cepostal', 'plz', 'psc'],
    weak: ['cp'],
    accept: (value) => postalValue(value),
  },
  {
    role: 'city',
    strong: ['city', 'town', 'municipality', 'kommune', 'commune', 'ville', 'ciudad', 'municipio', 'localidad', 'by', 'miasto', 'obec'],
    weak: [],
    // An INSEE, postal or municipality code sits next to the town name in more
    // registers than not (`siege.commune` is 92040, `siege.libelle_commune` is
    // ISSY-LES-MOULINEAUX): a number is not a city.
    accept: (value) =>
      textValue(value, 2, 160) && !/^\d{2,5}$/.test(String(value).trim()),
  },
  {
    role: 'region',
    strong: ['region', 'county', 'fylke', 'state', 'province', 'provincia', 'estado', 'wojewodztwo', 'kraj'],
    weak: [],
    accept: (value) => textValue(value, 2, 160),
  },
  {
    role: 'country',
    strong: ['country', 'countrycode', 'countryiso', 'iso2', 'pays', 'land', 'pais', 'paisiso'],
    weak: [],
    accept: (value) => countryValue(value),
  },
  {
    role: 'address',
    strong: [
      'address',
      'fulladdress',
      'streetaddress',
      'addressline',
      'addressline1',
      'postaladdress',
      'registeredaddress',
      'businessaddress',
      'adresse',
      'adres',
      'direccion',
      'endereco',
      'anschrift',
      'forretningsadresse',
      'street',
      'strasse',
      'gate',
      'vei',
      'logradouro',
      'endereco',
    ],
    weak: ['adr'],
    accept: (value) => textValue(value, 4, 500),
  },
  {
    role: 'legalForm',
    strong: [
      'legalform',
      'legalformcode',
      'companytype',
      'organisationform',
      'organisasjonsform',
      'orgform',
      'rechtsform',
      'formejuridique',
      'naturerechtelijk',
      'naturejuridique',
      'formapjuridica',
      'typ',
    ],
    weak: ['form', 'type', 'kind'],
    accept: (value) => textValue(value, 2, 160),
  },
  {
    role: 'activity',
    strong: [
      'industry',
      'industrycode',
      'activity',
      'activitycode',
      'mainactivity',
      'nace',
      'nacecode',
      'naf',
      'nafcode',
      'cnae',
      'cnaecode',
      'cnaefiscal',
      'cnaefiscaldescricao',
      'atividadeprincipal',
      'siccode',
      'sic',
      'sector',
      'branche',
      'virksomhet',
      'obchodnicinnost',
      'pkd',
    ],
    weak: ['sector'],
    accept: (value) => textValue(value, 2, 200) || intValue(value),
  },
  {
    role: 'employees',
    strong: ['employees', 'employeecount', 'employeescount', 'numberofemployees', 'antallansatte', 'headcount', 'staffcount', 'effectif', 'salaries'],
    weak: ['staff', 'effectif'],
    // A staff band is not a headcount: `tranche_effectif_salarie` = 53 reads as
    // "53 salariés" and means 1 000 to 1 999. The dossier stays silent instead.
    reject: /tranche|bande?|gruppe|kategorie|categoria|category|klasse|code/i,
    accept: (value) => intValue(value) && String(value).length <= 8,
  },
  {
    role: 'founded',
    strong: [
      'founded',
      'foundeddate',
      'foundingdate',
      'foundationdate',
      'dateofcreation',
      'creationdate',
      'registrationdate',
      'registeredon',
      'incorporationdate',
      'stiftelsesdato',
      'datecreation',
      'fecha constitucion',
      'dataregistro',
    ],
    weak: ['founded', 'creation'],
    accept: (value) => yearValue(value),
  },
  {
    role: 'status',
    strong: ['status', 'companystatus', 'registrationstatus', 'legalstatus', 'situacaocadastral', 'situacao', 'descricaosituacaocadastral', 'etatadministratif', 'state'],
    weak: ['state', 'etat'],
    accept: (value) => textValue(value, 2, 120),
  },
  {
    role: 'capital',
    strong: ['capital', 'sharecapital', 'registeredcapital', 'aksjekapital', 'kapitalspoleczny', 'socialcapital', 'capitalstock', 'capitalsocial'],
    weak: [],
    accept: (value) => Number.isFinite(Number(value)),
  },
]);

function scoreForRole(rule, tokens, path = '') {
  const joined = tokens.join('');
  if (!joined) return 0;
  // A register often nests the readable form under the field it belongs to
  // (`organisasjonsform.beskrivelse`): the parent says what the value is.
  if (
    rule.role === 'legalForm' &&
    /form/i.test(String(path).split('.').slice(0, -1).join('.')) &&
    /(beskrivelse|description|label|libelle|name|code)$/i.test(joined)
  )
    return 88;
  if (rule.strong.includes(joined)) return 95;
  if (rule.strong.some((strong) => joined.endsWith(strong) && joined.length - strong.length <= 12))
    return 84;
  if (rule.weak.includes(joined)) return 62;
  if (rule.weak.some((weak) => tokens.includes(weak))) return 48;
  return 0;
}

/**
 * Infer `role -> path` from records of one register. Values are checked before
 * a path is kept, and one path can only hold one role.
 */
export function inferFields(records, { limit = 3 } = {}) {
  const rows = (Array.isArray(records) ? records : []).filter(
    (row) => row && typeof row === 'object' && !Array.isArray(row),
  );
  if (!rows.length) return {};
  const scores = new Map();
  for (const row of rows.slice(0, limit)) {
    // JSON:API wraps the record (`{type, id, attributes: {entity}}`), and the
    // envelope's own `type` ("lei-records") is not the company's legal form.
    const flat = flattenRecord(recordBody(row));
    for (const [path, value] of flat) {
      const segment = path.split('.').pop();
      const tokens = tokensOf(segment);
      for (const rule of ROLE_RULES) {
        if (rule.reject && rule.reject.test(path)) continue;
        const base = scoreForRole(rule, tokens, path);
        if (!base) continue;
        if (!rule.accept(value)) continue;
        const key = `${rule.role}\u0000${path}`;
        const previous = scores.get(key);
        if (!previous || previous < base) scores.set(key, base);
      }
    }
  }
  // A path that carries the legal name is not the city; and a short path
  // (`name`) beats a deep one when both fit, because deep paths are usually
  // nested duplicates of the same field.
  const best = new Map();
  const ordered = [...scores.entries()]
    .map(([key, score]) => {
      const [role, path] = key.split('\u0000');
      return { role, path, score: score - path.split('.').length };
    })
    .sort((left, right) => right.score - left.score);
  const takenPaths = new Set();
  for (const entry of ordered) {
    if (best.has(entry.role)) continue;
    if (takenPaths.has(entry.path)) continue;
    best.set(entry.role, entry.path);
    takenPaths.add(entry.path);
  }
  // A name is mandatory: without it the register cannot be verified, so the
  // whole inference is refused rather than a recipe that cannot match.
  if (!best.has('name')) return {};
  return Object.fromEntries(best);
}

const NAME_HINT = /(name|nom|navn|naam|nome|nombre|raz|denomin|title|label|firma)/i;

/** The record list of an arbitrary register answer, whatever wraps it. */
export function readRecords(payload, depth = 0) {
  if (depth > MAX_DEPTH || payload === null || payload === undefined) return [];
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return [];
    try {
      return readRecords(JSON.parse(trimmed), depth + 1);
    } catch {
      return [];
    }
  }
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
  if (typeof payload !== 'object') return [];
  // A register that answers one company ("GET /cnpj/{number}") returns the
  // record itself, not a list: its own fields are the record, and the first
  // array inside it is usually the partners or the activity list.
  if (Object.keys(payload).some((key) => NAME_HINT.test(key))) return [payload];
  const found = [];
  for (const value of Object.values(payload)) {
    if (Array.isArray(value)) {
      const rows = readRecords(value, depth + 1);
      if (rows.length) found.push(rows);
    } else if (value && typeof value === 'object') {
      const rows = readRecords(value, depth + 1);
      if (rows.length) found.push(rows);
    }
  }
  if (!found.length) return [];
  found.sort((left, right) => {
    const leftNamed = left.some((row) =>
      Object.keys(row).some((key) => /^(name|nom|navn|naam|legalName|companyName)$/i.test(key)),
    );
    const rightNamed = right.some((row) =>
      Object.keys(row).some((key) => /^(name|nom|navn|naam|legalName|companyName)$/i.test(key)),
    );
    if (leftNamed !== rightNamed) return leftNamed ? -1 : 1;
    return right.length - left.length;
  });
  return found[0];
}

/**
 * A company name as a register would store it. The book appends the town to a
 * trade name ("ORANGE (ISSY-LES-MOULINEAUX)") because two shops of one chain
 * must stay two rows; no register writes it that way, and comparing the display
 * form would reject the right record.
 */
export function registerNameOf(company) {
  return String(company?.legalName || company?.name || '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Best record for a company, by name resemblance and then by city. */
export function matchRecord(company, records, fields = {}) {
  const wanted = registerNameOf(company);
  const cityKey = nameKey(company?.city || '');
  let best = null;
  for (const record of Array.isArray(records) ? records : []) {
    const body = recordBody(record);
    const namePath =
      fields.name ||
      ['name', 'legalName', 'companyName', 'navn', 'nom', 'razao_social'].find(
        (key) => valueAt(body, key),
      );
    const candidate = namePath ? valueAt(body, namePath) : null;
    let score = nameScore(wanted, candidate);
    if (cityKey && fields.city) {
      const candidateCity = nameKey(valueAt(body, fields.city) || '');
      if (candidateCity && candidateCity === cityKey) score += 6;
      else if (candidateCity) score -= 2;
    }
    if (!best || score > best.score) best = { record, score, name: candidate };
  }
  return best;
}

/**
 * Terms to try, broadest last. A register may index the full legal name, a
 * prefix of it, or only accept free text with the town appended; asking once
 * with the exact string and giving up would report "no register" for a company
 * the register knows. Every attempt is still name-verified, so a broad term
 * cannot produce a false identity.
 */
export function queryLadder(sample) {
  const raw = String(sample?.legalName || sample?.name || '').trim();
  // The book appends the town to a trade name ("ORANGE (ISSY-LES-MOULINEAUX)");
  // no register stores it that way, and a register that does would be found by
  // the raw term first.
  const clean = raw.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const key = nameKey(clean || raw);
  const tokens = key.split(' ').filter(Boolean);
  const place = nameKey(sample?.city || '');
  const terms = [
    raw,
    clean && clean !== raw ? clean : null,
    key && key !== clean.toLowerCase() ? key : null,
    tokens.length > 2 ? tokens.slice(0, 2).join(' ') : null,
    tokens.length > 1 ? tokens[0] : null,
    place ? `${tokens.slice(0, 2).join(' ') || key} ${place}` : null,
  ];
  return [...new Set(terms.filter(Boolean))].slice(0, 5);
}

// -------------------------------------------------------------- officers list

const PERSON_NAME = /^(name|fullname|personname|navn|nom|nome|nombre)$/i;
const PERSON_ROLE = /^(role|title|position|qualite|rolle|verv|office|jobtitle|description|type)$/i;

function personNameOf(record) {
  for (const [key, value] of Object.entries(record)) {
    if (PERSON_NAME.test(key) && typeof value === 'string' && value.trim())
      return value.trim().slice(0, 160);
  }
  const flat = flattenRecord(record);
  const first = [...flat.entries()].find(([path]) =>
    /(fornavn|firstname|givenname|prenom)$/i.test(path),
  )?.[1];
  const last = [...flat.entries()].find(([path]) =>
    /(etternavn|lastname|surname|familyname|nomdefamille)$/i.test(path),
  )?.[1];
  const joined = [first, last].filter(Boolean).join(' ').trim();
  return joined ? joined.slice(0, 160) : null;
}

function roleOf(record) {
  for (const [key, value] of Object.entries(record)) {
    if (PERSON_ROLE.test(key)) {
      if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120);
      if (value && typeof value === 'object') {
        const label = value.beskrivelse || value.description || value.label || value.code;
        if (typeof label === 'string' && label.trim()) return label.trim().slice(0, 120);
      }
    }
  }
  const flat = flattenRecord(record);
  const path = [...flat.entries()].find(([key]) =>
    /(^|\.)(role|title|position|qualite|verv|beskrivelse)$/i.test(key),
  );
  return path && typeof path[1] === 'string' ? path[1].trim().slice(0, 120) : null;
}

/** People a register answer lists, in any of the shapes seen in the wild. */
export function officerListOf(record, depth = 0) {
  if (!record || typeof record !== 'object' || depth > 4) return [];
  const lists = [];
  const visit = (node, level) => {
    if (!node || typeof node !== 'object' || level > 4) return;
    if (Array.isArray(node)) {
      const people = node
        .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => ({
          name: personNameOf(entry),
          role: roleOf(entry),
        }))
        .filter((person) => person.name);
      if (people.length >= 1) lists.push(people);
      node.forEach((entry) => visit(entry, level + 1));
      return;
    }
    for (const value of Object.values(node)) visit(value, level + 1);
  };
  visit(record, depth);
  if (!lists.length) return [];
  lists.sort((left, right) => right.length - left.length);
  return lists[0].slice(0, 20);
}

// ------------------------------------------------------------------ endpoints

const ID_PLACEHOLDER = /^\{(id|cnpj|cik|krs|orgnr|siren|siret|vat|registration)\}$/;

/** Fill an endpoint template with a company, refusing when a slot stays empty. */
export function fillEndpoint(endpoint, { name = null, id = null, country = null } = {}) {
  let missing = null;
  const url = String(endpoint).replace(/\{([a-zA-Z_]+)\}/g, (_match, token) => {
    const key = token.toLowerCase();
    if (key === 'limit' || key === 'size' || key === 'rows' || key === 'per_page')
      return '5';
    if (key === 'country' && country) return encodeURIComponent(country);
    if (['name', 'query', 'q', 'term', 'company'].includes(key) && name)
      return encodeURIComponent(name);
    if (id) return encodeURIComponent(id);
    missing = token;
    return '';
  });
  return missing ? null : url;
}

/** Whether an endpoint needs a national identifier rather than a name. */
export const needsIdentifier = (endpoint) => /\{[a-zA-Z_]+\}/.test(String(endpoint)) &&
  !/\{(name|query|q|term|company|limit|size|rows|per_page|country)\}/i.test(String(endpoint));

/** The national identifier's kind, from its shape, for display and chaining. */
export function registrationKindOf(value, country = null) {
  const clean = String(value || '').replace(/[\s.\-\/]/g, '').toUpperCase();
  if (!clean) return null;
  if (/^[A-Z0-9]{18}[0-9]{2}$/.test(clean)) return 'LEI';
  if (/^\d{14}$/.test(clean)) return 'CNPJ';
  if (/^\d{9}$/.test(clean))
    return String(country || '').toUpperCase() === 'NO'
      ? 'organisasjonsnummer'
      : 'SIREN';
  if (/^\d{10}$/.test(clean)) return 'KRS / NIP';
  if (/^\d{8}$/.test(clean)) return 'company number';
  if (/^[A-Z]{2}\d{8,12}$/.test(clean)) return 'numéro de TVA';
  if (/^[A-Z]{2}[A-Z0-9]{6,10}$/.test(clean)) return 'company number';
  if (/^\d{4,7}$/.test(clean)) return 'registre national';
  return 'identifiant national';
}

/**
 * Candidate registers for a country: national first (the authority that can
 * confirm identity), then the world register. Bulk and web sources are listed
 * as attempts but cannot be learned into a JSON recipe.
 */
export function connectorCandidates(country) {
  const code = String(country || '').toUpperCase();
  const national = nationalKeylessSources(code);
  const world = KEYLESS_SOURCES.filter((entry) => entry.scope === 'world');
  const ordered = [
    ...national.filter((entry) => entry.kind === 'api' && !needsIdentifier(entry.endpoint)),
    ...world.filter((entry) => entry.kind === 'api' && !needsIdentifier(entry.endpoint)),
    ...national.filter((entry) => entry.kind === 'api' && needsIdentifier(entry.endpoint)),
    ...world.filter((entry) => entry.kind === 'api' && needsIdentifier(entry.endpoint)),
  ];
  const unusable = [...national, ...world].filter(
    (entry) => entry.kind !== 'api' || (entry.scope === 'world' && entry.id === 'wikidata'),
  );
  return { usable: ordered, unusable };
}

// -------------------------------------------------------------------- network

async function readJson(url, { fetchImpl = fetch, timeoutMs = 12_000 } = {}) {
  let text;
  let finalUrl = url;
  if (fetchImpl === fetch) {
    const page = await fetchPublicText(url, { timeoutMs });
    text = page.text;
    finalUrl = page.url;
  } else {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    text = typeof response === 'string' ? response : await response.text();
  }
  try {
    return { payload: JSON.parse(text), url: finalUrl };
  } catch {
    throw Object.assign(new Error('Réponse non JSON'), { code: 'NOT_JSON' });
  }
}

function extractFields(record, fields) {
  const output = {};
  const body = recordBody(record);
  for (const [role, path] of Object.entries(fields || {})) {
    if (role === 'name') continue;
    const value = valueAt(body, path);
    if (value === null || value === undefined || value === '') continue;
    if (role === 'employees') {
      const numeric = Number(String(value).replace(/[^\d]/g, ''));
      if (Number.isFinite(numeric) && numeric > 0) output.employees = numeric;
      continue;
    }
    if (role === 'founded') {
      const year = /(1[5-9]\d\d|20\d\d|21\d\d)/.exec(String(value));
      if (year) output.founded = Number(year[1]);
      continue;
    }
    if (role === 'capital') {
      const numeric = Number(String(value).replace(',', '.'));
      if (Number.isFinite(numeric)) output.capital = numeric;
      continue;
    }
    output[role] =
      typeof value === 'string' ? value.trim().slice(0, 600) : String(value).slice(0, 200);
  }
  const officers = officerListOf(body);
  if (officers.length) output.officers = officers;
  return output;
}

// ------------------------------------------------------------- recipe runtime

/**
 * Run a learned recipe against one company. Pure network + read: it never
 * writes, so a wrong recipe costs a request instead of a bad row.
 */
export async function runConnector(
  recipe,
  company,
  { fetchImpl = fetch, timeoutMs = 20_000 } = {},
) {
  const steps = [];
  const fields = {};
  const sources = [];
  let registration = String(company?.registration || '').trim() || null;
  if (!Array.isArray(recipe?.steps) || !recipe.steps.length)
    return { fields, steps, sources, registration, error: 'Recette vide' };
  // Older recipes predate the flag: their verification is the evidence.
  const crossChecked = recipe.crossChecked ?? Boolean(recipe.verifiedOn);
  if (!crossChecked)
    return {
      fields,
      steps,
      sources,
      registration,
      crossChecked: false,
      error:
        'recette apprise sur un seul spécimen — non recoupée sur une autre entreprise du pays',
    };

  for (const step of recipe.steps) {
    const url = fillEndpoint(step.url, {
      name: company?.legalName || company?.name,
      id: registration || company?.sourceId || company?.siret || company?.siren,
      country: company?.country || recipe.country,
    });
    if (!url) {
      steps.push({ source: step.source, url: null, error: 'Gabarit incomplet' });
      continue;
    }
    // The local machine also runs the 24/7 agents, so a register that answers
    // in two seconds can miss a short deadline. One retry keeps a busy minute
    // from reading as "this register knows nothing", which is what an empty
    // identity would mean in the dossier.
    let payload = null;
    let lastError = null;
    for (let attempt = 0; attempt < 2 && !payload; attempt += 1) {
      try {
        const answer = await readJson(url, { fetchImpl, timeoutMs });
        payload = answer.payload;
      } catch (error) {
        lastError = error;
        // A refusal (4xx) is an answer: retrying it only doubles the wait.
        if (error.status && error.status < 500) break;
      }
    }
    if (!payload) {
      steps.push({
        source: step.source,
        url,
        error: String(
          lastError?.code || lastError?.message || lastError || 'aucune réponse',
        ).slice(0, 160),
      });
      continue;
    }
    const records = readRecords(payload);
    if (!records.length) {
      steps.push({ source: step.source, url, error: 'Aucun enregistrement' });
      continue;
    }
    const match = matchRecord(company, records, step.fields || {});
    // A detail register is queried with an identifier, so a name is not always
    // in the answer: the identifier coming back is the verification.
    const echoed = registration && JSON.stringify(records[0]).includes(registration);
    const accepted = match && match.score >= 55;
    if (!accepted && !echoed) {
      steps.push({
        source: step.source,
        url,
        score: match?.score ?? 0,
        error: 'Nom non confirmé',
      });
      continue;
    }
    const found = extractFields(match?.record || records[0], step.fields || {});
    for (const [key, value] of Object.entries(found)) fields[key] = value;
    if (found.registration) registration = found.registration;
    sources.push({
      label: step.label || step.source,
      url,
      licence: step.licence || null,
    });
    steps.push({
      source: step.source,
      url,
      score: match?.score ?? null,
      matched: match?.name || null,
      fields: Object.keys(found),
    });
  }
  return {
    fields,
    steps,
    sources,
    registration,
    registrationKind: registrationKindOf(registration, company?.country || recipe.country),
  };
}

/** A connector result as the store speaks it: never overwrites a filled field. */
export function applyFields(result, company = {}) {
  const patch = {};
  const fill = (key, value) => {
    if (value === null || value === undefined || value === '') return;
    const current = company[key];
    if (current !== null && current !== undefined && current !== '') return;
    patch[key] = value;
  };
  const fields = result?.fields || {};
  fill('legalName', fields.name && fields.name !== company.name ? fields.name : null);
  fill('registration', fields.registration || result?.registration || null);
  fill(
    'registrationKind',
    result?.registrationKind ||
      registrationKindOf(fields.registration || result?.registration, company.country),
  );
  fill('address', fields.address);
  fill('city', fields.city);
  fill('postalCode', fields.postalCode);
  fill('region', fields.region);
  fill('website', fields.website);
  fill('phone', fields.phone);
  fill('email', fields.email);
  fill('legalForm', fields.legalForm);
  fill('vat', fields.vat || fields.registration);
  fill('industry', fields.activity);
  fill('employees', fields.employees);
  fill('founded', fields.founded);
  fill('status', fields.status);
  fill('legalCapital', fields.capital);
  if (fields.officers?.length && !company.director)
    patch.director = fields.officers
      .slice(0, 4)
      .map((person) => [person.name, person.role].filter(Boolean).join(' — '))
      .join(' · ')
      .slice(0, 300);
  if (fields.officers?.length) patch.people = fields.officers;
  if (result?.sources?.length) {
    patch.registry = result.sources[0].label;
    patch.registryUrl = result.sources[0].url;
  }
  return patch;
}

// ------------------------------------------------------------------ the agent

const RECIPE_VERSION = 1;

/**
 * @param {{
 *   root?: string,
 *   fetchImpl?: typeof fetch,
 *   store?: any,
 *   now?: () => number,
 *   ttlMs?: number,
 *   timeoutMs?: number,
 *   countries?: string[],
 * }} [options]
 */
/**
 * Read a ZIP of `<CC>.json` recipes back into the connector directory.
 *
 * The download is how months of learning leave the machine; this is how they
 * come back. A member is written only when its file name is a two-letter
 * country, its JSON parses, it carries steps and its own `country` agrees with
 * that name. Anything else is reported, never silently repaired — a recipe
 * filed under the wrong country would poison every dossier of that country.
 *
 * @param {Buffer} archive
 * @returns {{imported: Array<{country: string, crossChecked: boolean}>, rejected: Array<{file: string, reason: string}>}}
 */
export function importRecipes(archive, { root = '.gev/connectors' } = {}) {
  const imported = [];
  const rejected = [];
  mkdirSync(root, { recursive: true });
  for (const member of zipMembers(archive)) {
    const name = String(member?.name || '');
    const code = /^([A-Z]{2})\.json$/.exec(name.split('/').pop() || '')?.[1];
    if (!code || !member.data) continue;
    let recipe = null;
    try {
      recipe = JSON.parse(member.data.toString('utf8'));
    } catch {
      rejected.push({ file: name, reason: 'JSON illisible' });
      continue;
    }
    if (
      !recipe ||
      !Array.isArray(recipe.steps) ||
      !recipe.steps.length ||
      String(recipe.country || '').toUpperCase() !== code
    ) {
      rejected.push({ file: name, reason: 'recette incomplète ou pays incohérent' });
      continue;
    }
    writeFileSync(join(root, `${code}.json`), `${JSON.stringify(recipe, null, 2)}\n`, 'utf8');
    imported.push({
      country: code,
      crossChecked: recipe.crossChecked ?? Boolean(recipe.verifiedOn),
    });
  }
  return { imported, rejected };
}

export function createConnectorSmith({
  root = '.gev/connectors',
  fetchImpl = fetch,
  store = null,
  now = () => Date.now(),
  ttlMs = 7 * 24 * 60 * 60 * 1000,
  timeoutMs = 12_000,
  countries = null,
} = {}) {
  const cache = new Map();
  // A country with no reachable register is retried, but not on every fiche:
  // opening twenty rows of a country would otherwise fire twenty learnings.
  const failures = new Map();
  const FAILURE_TTL = 10 * 60 * 1000;
  const stats = {
    learned: 0,
    failed: 0,
    lastAt: null,
    lastCountry: null,
    attempts: [],
  };

  const fileOf = (country) => join(root, `${String(country).toUpperCase()}.json`);

  function read(country) {
    const code = String(country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return null;
    if (cache.has(code)) return cache.get(code);
    try {
      const recipe = JSON.parse(readFileSync(fileOf(code), 'utf8'));
      if (recipe && Array.isArray(recipe.steps) && recipe.steps.length) {
        cache.set(code, recipe);
        return recipe;
      }
    } catch {
      // No recipe yet for that country: that is the normal first state.
    }
    return null;
  }

  function write(recipe) {
    mkdirSync(root, { recursive: true });
    writeFileSync(fileOf(recipe.country), `${JSON.stringify(recipe, null, 2)}\n`, 'utf8');
    cache.set(recipe.country, recipe);
  }

  function samplesFor(country, limit = 3) {
    if (!store) return [];
    try {
      // The book keeps its demonstrations and its imported rows in one table,
      // and the demonstrations come first: reading a dozen rows found only
      // seeds for France, which read as "this country has no company".
      const rows = store.search({ country, limit: Math.max(limit * 60, 180) }) || [];
      const clean = rows
        // Seeds and hand-made demonstrations are not a register sample: a
        // recipe learned on "Grossiste DÉMO Aquitaine" would prove nothing.
        .filter(
          (row) =>
            row.name &&
            !row.demo &&
            !/d[ée]mo\b/i.test(row.name) &&
            !/^demo/i.test(String(row.source || '')),
        );
      // Spread the specimens across the country instead of taking the first
      // rows of an alphabetical import: a register indexes some companies and
      // not others, and five neighbours of one street prove nothing about the
      // rest of the book.
      const stride = Math.max(1, Math.floor(clean.length / Math.max(1, limit)));
      const picked = [];
      for (let index = 0; index < clean.length && picked.length < limit; index += stride)
        picked.push(clean[index]);
      return picked
        .map((row) => ({
          id: row.id,
          name: row.name,
          legalName: row.legalName || row.name,
          city: row.city,
          postalCode: row.postalCode,
          country: row.country || country,
          registration: row.registration || row.siren || row.siret || row.vat || null,
        }));
    } catch {
      return [];
    }
  }

  async function tryStep(source, sample, { terms = null, id = null } = {}) {
    const tried = [];
    for (const term of terms || queryLadder(sample)) {
      const url = fillEndpoint(source.endpoint, {
        name: term,
        id: id || sample.registration,
        country: sample.country,
      });
      if (!url) {
        tried.push('gabarit incomplet');
        break;
      }
      let payload;
      try {
        const answer = await readJson(url, { fetchImpl, timeoutMs });
        payload = answer.payload;
      } catch (error) {
        tried.push(String(error.code || error.message || error).slice(0, 80));
        continue;
      }
      const records = readRecords(payload);
      if (!records.length) {
        tried.push(`${term}: aucun enregistrement`);
        continue;
      }
      const fields = inferFields(records);
      if (!fields.name) {
        tried.push(`${term}: nom introuvable dans la réponse`);
        continue;
      }
      const match = matchRecord(sample, records, fields);
      if (!match || match.score < 60) {
        tried.push(`${term}: nom non confirmé (${match?.score ?? 0}/100)`);
        continue;
      }
      return { ok: true, url, term, fields, record: match.record, score: match.score, records };
    }
    return { ok: false, reason: tried.join(' | ').slice(0, 240) };
  }

  /**
   * Learn one country. The sample comes from the book: a real company, so a
   * recipe that only works on a hand-picked identifier cannot be born here.
   */
  async function learn(country, { sample = null, validate = true } = {}) {
    const code = String(country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) throw new Error('A country code is required');
    const samples = sample ? [sample, ...samplesFor(code, 8)] : samplesFor(code, 8);
    const usable = samples.filter((row) => row?.name);
    if (!usable.length) {
      const error = `Aucune entreprise ${code} dans le livre pour apprendre un connecteur.`;
      stats.failed += 1;
      stats.attempts.push({ country: code, at: now(), error });
      return null;
    }
    const attempts = [];
    const { usable: candidates, unusable } = connectorCandidates(code);
    for (const entry of unusable.slice(0, 4))
      attempts.push({ source: entry.id, skipped: `${entry.kind} — non interrogeable en JSON` });

    for (const source of candidates) {
      // Up to three specimens: a register indexes some of a country's companies
      // and not others (a trade name it stores as an acronym, a company that
      // has no LEI). One missing specimen is not a missing register.
      let first = null;
      let sampleUsed = null;
      for (const candidate of usable.slice(0, 5)) {
        const attempt = await tryStep(source, candidate);
        attempts.push({
          source: source.id,
          query: candidate.name,
          ok: attempt.ok,
          term: attempt.term,
          url: attempt.url,
          reason: attempt.reason,
          score: attempt.score,
        });
        if (attempt.ok) {
          first = attempt;
          sampleUsed = candidate;
          break;
        }
      }
      if (!first) continue;
      const usable0 = sampleUsed;

      // Another company of the same country, same recipe: this is the check
      // that separates a field path from a lucky guess on one answer.
      let verifiedScore = null;
      let validator = null;
      const others = usable.filter((candidate) => candidate !== sampleUsed);
      for (const candidate of others.slice(0, 4)) {
        const second = await tryStep(source, candidate);
        attempts.push({
          source: source.id,
          query: candidate.name,
          ok: second.ok,
          term: second.term,
          url: second.url,
          reason: second.reason,
          score: second.score,
        });
        if (!second.ok) continue;
        verifiedScore = second.score;
        validator = candidate;
        break;
      }
      if (validate && others.length && !validator) continue;

      const steps = [
        {
          source: source.id,
          label: source.label,
          url: source.endpoint,
          licence: source.licence,
          docs: source.docs,
          fields: first.fields,
        },
      ];

      // Chaining: a name register gives the national number, an identifier
      // register turns it into the full record. The identifier is the one just
      // learned, never a guess from the country.
      const found = extractFields(first.record, first.fields);
      const registration = found.registration || null;
      if (registration && !needsIdentifier(source.endpoint)) {
        const detailSources = candidates.filter(
          (entry) => entry.id !== source.id && needsIdentifier(entry.endpoint),
        );
        for (const detail of detailSources) {
          const step = await tryStep(detail, { ...usable0, registration }, {
            terms: [registration],
            id: registration,
          });
          attempts.push({
            source: detail.id,
            query: registration,
            ...step,
            records: undefined,
          });
          if (!step.ok) continue;
          steps.push({
            source: detail.id,
            label: detail.label,
            url: detail.endpoint,
            licence: detail.licence,
            docs: detail.docs,
            fields: step.fields,
            detail: true,
          });
          break;
        }
      }

      const verifiedOn =
        verifiedScore === null || !validator
          ? null
          : { id: validator.id || null, name: validator.name, score: verifiedScore };
      const recipe = {
        version: RECIPE_VERSION,
        country: code,
        learnedAt: now(),
        learnedFrom: { id: usable0.id || null, name: usable0.name },
        // A recipe read on a single company is a hypothesis, not a register
        // reader: another company of the same country must have been read
        // through it before it can fill a level 0. The flag is written, so the
        // fiche and the panel say the same thing as this function.
        crossChecked: Boolean(verifiedOn),
        verifiedOn,
        steps,
        attempts,
      };
      write(recipe);
      stats.learned += 1;
      stats.lastAt = now();
      stats.lastCountry = code;
      return recipe;
    }

    stats.failed += 1;
    stats.lastAt = now();
    stats.lastCountry = code;
    stats.attempts.push({ country: code, at: now(), error: 'Aucun registre exploitable', attempts });
    // A failure is not persisted as a recipe: the next cycle must retry, since
    // a register can be down for an hour and fine tomorrow.
    return null;
  }

  /** The recipe for a country, learned on demand and refreshed when stale. */
  async function ensure(country, { force = false } = {}) {
    const code = String(country || '').toUpperCase();
    const recipe = read(code);
    if (recipe && !force && now() - (recipe.learnedAt || 0) < ttlMs) return recipe;
    const failedAt = failures.get(code);
    if (!force && failedAt && now() - failedAt < FAILURE_TTL)
      return recipe || null;
    if (recipe && !force) {
      // Stale: keep serving the known recipe while the refresh is attempted, so
      // a register outage never removes a working connector.
      const refreshed = await learn(code).catch(() => null);
      if (!refreshed) failures.set(code, now());
      return refreshed || recipe;
    }
    const learned = await learn(code).catch(() => null);
    if (!learned) failures.set(code, now());
    else failures.delete(code);
    return learned;
  }

  async function cycle({ countries: requested = null, maxLearn = 2 } = {}) {
    const list = requested || countries;
    if (!Array.isArray(list) || !list.length)
      return { learned: [], skipped: 'aucun pays fourni' };
    const pending = list
      .map((entry) =>
        typeof entry === 'string'
          ? { country: entry.toUpperCase(), count: 0 }
          : { country: String(entry.country || '').toUpperCase(), count: entry.count || 0 },
      )
      .filter((entry) => /^[A-Z]{2}$/.test(entry.country))
      .filter((entry) => {
        const recipe = read(entry.country);
        return !recipe || now() - (recipe.learnedAt || 0) >= ttlMs;
      })
      .sort((left, right) => right.count - left.count)
      .slice(0, Math.max(1, maxLearn));
    const learned = [];
    for (const entry of pending) {
      const recipe = await learn(entry.country).catch(() => null);
      learned.push({ country: entry.country, ok: Boolean(recipe), steps: recipe?.steps.length || 0 });
    }
    return { learned };
  }

  /**
   * Confirm, after the fact, a recipe learned on a single specimen.
   *
   * The first step carries the URL template and the inferred fields; replaying
   * it on a company the recipe was **not** learned on is what turns a
   * hypothesis into a register reader. Until this runs, `crossChecked` stays
   * false and no level 0 is filled — the demand "not from one specimen" has to
   * be able to resolve itself, or it is only a warning forever.
   */
  async function crossCheck(country, { limit = 4 } = {}) {
    const code = String(country || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return { country: code, status: 'pays invalide' };
    const recipe = read(code);
    if (!recipe) return { country: code, status: 'aucune recette' };
    if (recipe.crossChecked ?? Boolean(recipe.verifiedOn))
      return {
        country: code,
        status: 'déjà recoupée',
        verifiedOn: recipe.verifiedOn || null,
      };
    const step = recipe.steps?.[0];
    if (!step?.url) return { country: code, status: 'recette sans étape lisible' };
    const learnedOn = recipe.learnedFrom?.name || null;
    const others = samplesFor(code, Math.max(limit, 2)).filter(
      (company) => company.name && company.name !== learnedOn,
    );
    if (!others.length)
      return { country: code, status: 'aucun second spécimen dans le carnet' };
    const tried = [];
    for (const company of others.slice(0, limit)) {
      const attempt = await tryStep(
        {
          id: step.source,
          endpoint: step.url,
          label: step.label,
          licence: step.licence,
        },
        company,
      );
      tried.push({
        name: company.name,
        ok: Boolean(attempt.ok),
        score: attempt.score ?? 0,
        reason: attempt.reason || null,
      });
      if (!attempt.ok) continue;
      const verifiedOn = {
        id: company.id || null,
        name: company.name,
        score: attempt.score,
        at: now(),
      };
      write({ ...recipe, crossChecked: true, verifiedOn });
      return { country: code, status: 'recoupée', verifiedOn, tried };
    }
    return { country: code, status: 'non recoupée', tried };
  }

  function status() {
    let files = [];
    try {
      files = readdirSync(root)
        .filter((name) => /^[A-Z]{2}\.json$/.test(name))
        .map((name) => name.slice(0, 2));
    } catch {
      files = [];
    }
    const recipes = files.map((code) => {
      const recipe = read(code);
      return {
        country: code,
        learnedAt: recipe?.learnedAt || null,
        steps: recipe?.steps?.map((step) => ({
          source: step.source,
          label: step.label,
          url: step.url,
          detail: Boolean(step.detail),
          fields: Object.keys(step.fields || {}),
        })) || [],
        crossChecked: recipe?.crossChecked ?? Boolean(recipe?.verifiedOn),
        verifiedOn: recipe?.verifiedOn || null,
        attempts: (recipe?.attempts || []).length,
      };
    });
    return {
      dir: root,
      agent: CONNECTOR_AGENT,
      ttlMs,
      learned: recipes.length,
      countries: recipes.sort((left, right) => left.country.localeCompare(right.country)),
      stats: {
        learned: stats.learned,
        failed: stats.failed,
        lastAt: stats.lastAt,
        lastCountry: stats.lastCountry,
        attempts: stats.attempts.slice(-10),
      },
    };
  }

  return { read, learn, ensure, cycle, crossCheck, status, samplesFor };
}
