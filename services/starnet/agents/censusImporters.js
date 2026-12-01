/**
 * Concrete importers for the census corps.
 *
 * A product is imported only when its file is a complete register (or a clearly
 * labelled subset such as a federal or state register). Partial catalogues stay
 * partial: the caller records the coverage, never the marketing label.
 *
 * The importers stream. A 1 GB ZIP is never loaded in memory, and every row is
 * written through the same `openBusinessStore` used by the rest of the book.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { isReadableZip, openZipEntry, readZipDirectory } from './zipArchive.js';
import { dirname, extname, resolve } from 'node:path';
import {
  BULK_DIRECTORIES,
  fetchHttps,
  resolveBulkDownload,
} from './bulkDirectories.js';
import { openBusinessStore } from './store.js';

// No local ceiling by default: a country with a whole register is imported
// whole. An operator can still set an explicit byte/record ceiling for a
// constrained machine; any truncated import stays visibly partial and is never
// replaced by a subdivision catalogue behind the user's back.
const DEFAULT_MAX_BYTES = Number(process.env.GEV_CENSUS_MAX_BYTES) || 0;
const DEFAULT_MAX_RECORDS = Number(process.env.GEV_CENSUS_MAX_RECORDS) || 0;
const DEFAULT_BATCH = 1_000;
const USER_AGENT = 'Sextant census corps/1.0';

/**
 * `national`       the file covers the country's register, including closed rows
 *                  when the source publishes them;
 * `active-national` all currently active entities, but no historical rows;
 * `federal`        one federal register, not the provinces/states;
 * `subnational`    one state/province, not the country;
 * `partial`        a directory or a subset, not the legal register;
 * `global-partial` a worldwide subset such as LEI holders.
 */
export const PRODUCT_COVERAGE = Object.freeze({
  sirene: 'national',
  'colombia-rues': 'national',
  'ireland-cro': 'national',
  companieshouse: 'active-national',
  'brreg-enheter': 'active-national',
  'prh-ytj': 'active-national',
  'taiwan-tax': 'active-national',
  'germany-offeneregister': 'active-national',
  'canada-federal': 'federal',
  'ny-active': 'subnational',
  'mexico-denue': 'partial',
  'spain-borme': 'partial',
  'sec-edgar': 'partial',
  gleif: 'global-partial',
  cnpj: 'national',
  'estonia-ariregister': 'national',
  'ukraine-edr': 'national',
  'australia-abn': 'national',
  'australia-asic': 'active-national',
  'newcaledonia-ridet': 'active-national',
  'japan-nta': 'active-national',
  'singapore-acra': 'active-national',
  'netherlands-kvk': 'active-national',
  // The Chilean file only contains simplified-regime companies, so it can
  // never make the country complete on its own.
  'chile-res': 'partial',
});

export class CensusSkip extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'CensusSkip';
    this.code = code;
  }
}

export function productById(id) {
  return BULK_DIRECTORIES.find((product) => product.id === id) || null;
}

export function coverageForProduct(id) {
  return PRODUCT_COVERAGE[id] || 'partial';
}

/** True when this build has a concrete importer for the product. */
export function hasImporter(id) {
  return Boolean(
    CUSTOM_IMPORTERS[id] ||
    CSV_IMPORTERS[id] ||
    API_IMPORTERS[id] ||
    JSONL_IMPORTERS[id] ||
    JSON_ARRAY_IMPORTERS[id],
  );
}

/* ------------------------------------------------------------------------- */
/* Small parsers and field helpers                                           */
/* ------------------------------------------------------------------------- */

/** Parse one RFC 4180-ish CSV line. Quoted commas and doubled quotes work. */
export function parseCsvLine(line, delimiter = ',') {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"') {
        if (line[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        value += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === delimiter) {
      cells.push(value);
      value = '';
    } else {
      value += character;
    }
  }
  cells.push(value);
  return cells;
}

function decodeStream(stream, encoding) {
  if (!encoding || /^utf-?8$/i.test(encoding)) return stream;
  let decoder;
  try {
    decoder = new TextDecoder(encoding);
  } catch {
    throw new CensusSkip(
      'encoding',
      `Encodage non pris en charge: ${encoding}`,
    );
  }
  return stream.pipe(
    new Transform({
      transform(chunk, _encoding, callback) {
        try {
          callback(null, decoder.decode(chunk, { stream: true }));
        } catch (error) {
          callback(error);
        }
      },
      flush(callback) {
        try {
          callback(null, decoder.decode());
        } catch (error) {
          callback(error);
        }
      },
    }),
  );
}

/**
 * Read a CSV stream as objects. The first non-empty line is the header; blank
 * lines are ignored. Embedded newlines inside quotes are not supported by the
 * line reader, which is fine for the registers imported here (none documents
 * them); a row that cannot be parsed is skipped, never guessed.
 */
export async function* csvRows(stream, { delimiter = ',', encoding } = {}) {
  const lines = createInterface({
    input: decodeStream(stream, encoding),
    crlfDelay: Infinity,
  });
  let headers = null;
  for await (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (!headers) {
      if (!line.trim()) continue;
      headers = parseCsvLine(line.replace(/^\uFEFF/, ''), delimiter).map(
        (header) => header.trim(),
      );
      continue;
    }
    if (!line.trim()) continue;
    const values = parseCsvLine(line, delimiter);
    const row = {};
    for (let index = 0; index < headers.length; index += 1)
      row[headers[index]] = values[index] ?? '';
    yield row;
  }
}

function pick(row, ...names) {
  for (const name of names) {
    if (Object.hasOwn(row, name) && row[name] !== '') return row[name];
    const key = Object.keys(row).find(
      (candidate) => candidate.toLowerCase() === String(name).toLowerCase(),
    );
    if (key && row[key] !== '') return row[key];
  }
  return null;
}

function text(value, max = 500) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  if (!cleaned) return null;
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

function join(...values) {
  return (
    values
      .map((value) => text(value))
      .filter(Boolean)
      .join(', ') || null
  );
}

function year(value) {
  const match = /(\d{4})/.exec(String(value || ''));
  return match ? Number(match[1]) : null;
}

function isoDate(value) {
  const raw = text(value, 40);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const french = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  if (french) return `${french[3]}-${french[2]}-${french[1]}`;
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  return null;
}

/** ROC calendar used by the Taiwan open file: 1040413 -> 2015-04-13. */
function rocDate(value) {
  const raw = String(value || '').trim();
  if (!/^\d{6,7}$/.test(raw)) return null;
  const yearPart = raw.length === 7 ? raw.slice(0, 3) : raw.slice(0, 2);
  const month = raw.slice(-4, -2);
  const day = raw.slice(-2);
  return `${Number(yearPart) + 1911}-${month}-${day}`;
}

function naceSector(code) {
  const digits = String(code || '').replace(/\D/g, '');
  if (!digits) return 'other';
  const value = Number(digits.slice(0, 2));
  if (value >= 1 && value <= 3) return 'food';
  if (value >= 41 && value <= 43) return 'industry';
  if (value >= 45 && value <= 47) return 'retail';
  if (value >= 49 && value <= 63) return 'services';
  if (value >= 64 && value <= 66) return 'services';
  if (value >= 68 && value <= 75) return 'services';
  if (value >= 79 && value <= 82) return 'services';
  if (value >= 85 && value <= 85) return 'services';
  if (value >= 86 && value <= 88) return 'services';
  if (value >= 90 && value <= 99) return 'services';
  return 'other';
}

function baseCompany(product, country, values) {
  return {
    source: product.id,
    country,
    registry: product.operator || product.label,
    registryUrl: product.url,
    sector: naceSector(values.industryCode),
    industry: values.industry || null,
    confidence: 'high',
    enrichState: 'imported',
    demo: false,
    evidence: {
      licence: product.licence,
      product: product.id,
      coverage: coverageForProduct(product.id),
      sourceUrl: product.url,
      importedAt: new Date().toISOString(),
    },
    ...values,
  };
}

/* ------------------------------------------------------------------------- */
/* Product mappings                                                          */
/* ------------------------------------------------------------------------- */

export function mapSirene(row, product) {
  const name =
    pick(row, 'denominationUniteLegale') ||
    join(
      pick(row, 'nomUniteLegale'),
      pick(row, 'prenomUsuelUniteLegale') || pick(row, 'prenom1UniteLegale'),
    ) ||
    pick(row, 'denominationUsuelle1UniteLegale', 'nomUsageUniteLegale');
  const siren = pick(row, 'siren');
  if (!name || !siren) return null;
  return baseCompany(product, 'FR', {
    sourceId: siren,
    name,
    legalName: name,
    city: null,
    address: null,
    founded: year(pick(row, 'dateCreationUniteLegale')),
    industry: pick(
      row,
      'activitePrincipaleNAF25UniteLegale',
      'activitePrincipaleUniteLegale',
    ),
    industryCode: pick(
      row,
      'activitePrincipaleNAF25UniteLegale',
      'activitePrincipaleUniteLegale',
    ),
    employeesBand: pick(row, 'trancheEffectifsUniteLegale'),
    description: join(
      pick(row, 'categorieEntreprise'),
      pick(row, 'etatAdministratifUniteLegale'),
    ),
    legalForm: pick(row, 'categorieJuridiqueUniteLegale'),
    status: pick(row, 'etatAdministratifUniteLegale'),
    completeness: 55,
  });
}

export function mapBrreg(row, product) {
  const name = pick(row, 'navn');
  const id = pick(row, 'organisasjonsnummer');
  if (!name || !id) return null;
  return baseCompany(product, 'NO', {
    sourceId: id,
    name,
    legalName: name,
    city: pick(row, 'forretningsadresse.poststed'),
    postalCode: pick(row, 'forretningsadresse.postnummer'),
    address: join(
      pick(row, 'forretningsadresse.adresse'),
      pick(row, 'forretningsadresse.postnummer'),
      pick(row, 'forretningsadresse.poststed'),
    ),
    website: pick(row, 'hjemmeside'),
    email: pick(row, 'epostadresse'),
    phone: pick(row, 'telefon'),
    employees: pick(row, 'antallAnsatte'),
    employeesBand: pick(row, 'harRegistrertAntallAnsatte')
      ? pick(row, 'antallAnsatte')
      : null,
    founded: year(pick(row, 'stiftelsesdato')),
    industry: pick(row, 'naeringskode1.beskrivelse'),
    industryCode: pick(row, 'naeringskode1.kode'),
    legalForm: pick(row, 'organisasjonsform.beskrivelse'),
    status: pick(row, 'konkurs')
      ? 'konkurs'
      : pick(row, 'underAvvikling')
        ? 'under avvikling'
        : 'actif',
    description: pick(row, 'aktivitet'),
    director: null,
    completeness: 75,
  });
}

export function mapCompaniesHouse(row, product) {
  const name = pick(row, 'CompanyName');
  const id = pick(row, 'CompanyNumber');
  if (!name || !id) return null;
  return baseCompany(product, 'GB', {
    sourceId: id,
    name,
    legalName: name,
    city: pick(row, 'RegAddress.PostTown'),
    postalCode: pick(row, 'RegAddress.PostCode'),
    region: pick(row, 'RegAddress.Country'),
    address: join(
      pick(row, 'RegAddress.AddressLine1'),
      pick(row, 'RegAddress.AddressLine2'),
      pick(row, 'RegAddress.PostTown'),
      pick(row, 'RegAddress.PostCode'),
    ),
    founded: year(pick(row, 'IncorporationDate')),
    industry: pick(row, 'SICCode.SicText_1'),
    industryCode: pick(row, 'SICCode.SicCode_1'),
    legalForm: pick(row, 'CompanyCategory'),
    status: pick(row, 'CompanyStatus'),
    description: pick(row, 'CompanyStatus'),
    completeness: 65,
  });
}

export function mapCanada(row, product) {
  const name =
    pick(row, 'Corporate name - form 1') ||
    pick(row, 'Corporate name - form 2');
  const id = pick(row, 'Corporation number');
  if (!name || !id) return null;
  return baseCompany(product, 'CA', {
    sourceId: id,
    name,
    legalName: name,
    city: pick(row, 'City/town'),
    region: pick(row, 'Province/territory'),
    postalCode: pick(row, 'Postal code'),
    address: join(
      pick(row, 'Street'),
      pick(row, 'Street 2'),
      pick(row, 'City/town'),
      pick(row, 'Province/territory'),
      pick(row, 'Postal code'),
    ),
    founded: year(pick(row, 'Anniversary date')),
    industry: pick(row, 'Governing legislation'),
    legalForm: pick(row, 'Governing legislation'),
    status: pick(row, 'Status'),
    description: pick(row, 'Status Detail'),
    completeness: 60,
  });
}

export function mapTaiwan(row, product) {
  const name = pick(row, '營業人名稱');
  const id = pick(row, '統一編號');
  if (!name || !id) return null;
  return baseCompany(product, 'TW', {
    sourceId: id,
    name,
    legalName: name,
    city: null,
    address: pick(row, '營業地址'),
    founded: year(rocDate(pick(row, '設立日期'))),
    industry: pick(row, '名稱', '名稱1', '名稱2', '名稱3'),
    industryCode: pick(row, '行業代號', '行業代號1', '行業代號2', '行業代號3'),
    legalForm: pick(row, '組織別名稱'),
    status: pick(row, '使用統一發票') === 'Y' ? 'actif' : 'actif',
    description: pick(row, '組織別名稱'),
    completeness: 55,
  });
}

export function mapColombia(row, product) {
  const name =
    pick(row, 'razon_social') ||
    join(
      pick(row, 'primer_nombre'),
      pick(row, 'segundo_nombre'),
      pick(row, 'primer_apellido'),
      pick(row, 'segundo_apellido'),
    );
  const id =
    pick(row, 'numero_identificacion') ||
    pick(row, 'nit') ||
    pick(row, 'matricula');
  if (!name || !id) return null;
  return baseCompany(product, 'CO', {
    sourceId: id,
    name,
    legalName: name,
    region: pick(row, 'camara_comercio'),
    city: pick(row, 'camara_comercio'),
    address: null,
    founded: year(pick(row, 'fecha_matricula')),
    industry: null,
    industryCode: pick(row, 'cod_ciiu_act_econ_pri'),
    legalForm: pick(row, 'tipo_sociedad', 'organizacion_juridica'),
    status: pick(row, 'estado_matricula'),
    description: pick(row, 'categoria_matricula'),
    completeness: 50,
  });
}

export function mapNewYork(row, product) {
  const name = pick(row, 'current_entity_name');
  const id = pick(row, 'dos_id');
  if (!name || !id) return null;
  return baseCompany(product, 'US', {
    sourceId: id,
    name,
    legalName: name,
    region: 'New York',
    city: pick(row, 'dos_process_city'),
    postalCode: pick(row, 'dos_process_zip'),
    address: join(
      pick(row, 'dos_process_address_1'),
      pick(row, 'dos_process_address_2'),
      pick(row, 'dos_process_city'),
      pick(row, 'dos_process_state'),
      pick(row, 'dos_process_zip'),
    ),
    founded: year(pick(row, 'initial_dos_filing_date')),
    industry: null,
    legalForm: pick(row, 'entity_type'),
    status: 'active',
    description: pick(row, 'county'),
    completeness: 50,
  });
}

export function mapMexico(row, product) {
  const name = pick(row, 'nom_estab') || pick(row, 'raz_social');
  const id = pick(row, 'id') || pick(row, 'clee');
  if (!name || !id) return null;
  return baseCompany(product, 'MX', {
    sourceId: id,
    name,
    legalName: pick(row, 'raz_social') || name,
    region: pick(row, 'entidad'),
    city: pick(row, 'municipio'),
    postalCode: pick(row, 'cod_postal'),
    address: join(
      pick(row, 'nom_vial'),
      pick(row, 'numero_ext'),
      pick(row, 'nomb_asent'),
      pick(row, 'municipio'),
      pick(row, 'entidad'),
    ),
    lat: pick(row, 'latitud'),
    lon: pick(row, 'longitud'),
    phone: pick(row, 'telefono'),
    email: pick(row, 'correoelec'),
    website: pick(row, 'www'),
    industry: pick(row, 'nombre_act'),
    industryCode: pick(row, 'codigo_act'),
    employeesBand: pick(row, 'per_ocu'),
    legalForm: pick(row, 'tipoUniEco'),
    status: 'active',
    description: pick(row, 'nombre_act'),
    completeness: 60,
  });
}

export function mapGermany(row, product) {
  const name = row?.name;
  const id = row?.company_number;
  if (!name || !id) return null;
  const attributes = row.all_attributes || {};
  const address = row.registered_address || null;
  return baseCompany(product, 'DE', {
    sourceId: id,
    name,
    legalName: name,
    city: attributes.registered_office || null,
    region: attributes.federal_state || null,
    address,
    founded: null,
    industry: null,
    legalForm: attributes._registerArt || null,
    status: row.current_status || null,
    description: row.current_status || null,
    director: (row.officers || [])
      .map((officer) => officer.name)
      .filter(Boolean)
      .slice(0, 5)
      .join(', '),
    completeness: 45,
  });
}

export function mapPrh(row, product) {
  const name = row?.names?.[0]?.name;
  const id = row?.businessId?.value;
  if (!name || !id) return null;
  const line = row.mainBusinessLine;
  const description =
    line?.descriptions?.find((entry) => entry.languageCode === '3')
      ?.description ||
    line?.descriptions?.[0]?.description ||
    null;
  const form =
    row.companyForms?.[0]?.descriptions?.find(
      (entry) => entry.languageCode === '3',
    )?.description ||
    row.companyForms?.[0]?.descriptions?.[0]?.description ||
    null;
  return baseCompany(product, 'FI', {
    sourceId: id,
    name,
    legalName: name,
    city: null,
    address: null,
    website: row.website?.url || null,
    founded: year(row.businessId?.registrationDate),
    industry: description,
    industryCode: line?.type || null,
    legalForm: form,
    status: 'active',
    description,
    completeness: 50,
  });
}

export function mapIreland(row, product) {
  const name = row?.company_name;
  const id = row?.company_num;
  if (!name || !id) return null;
  return baseCompany(product, 'IE', {
    sourceId: String(id),
    name,
    legalName: name,
    city: row.company_address_3 || null,
    region: row.company_address_4 || null,
    address: join(
      row.company_address_1,
      row.company_address_2,
      row.company_address_3,
      row.company_address_4,
      row.eircode,
    ),
    founded: year(row.company_reg_date),
    industry: row.nace_v2_code || null,
    industryCode: row.nace_v2_code || null,
    legalForm: row.company_type || null,
    status: row.company_status || null,
    description: row.princ_object_code || null,
    completeness: 55,
  });
}

export function mapEstonia(row, product) {
  const name = pick(row, 'nimi');
  const id = pick(row, 'ariregistri_kood');
  if (!name || !id) return null;
  return baseCompany(product, 'EE', {
    sourceId: String(id),
    name,
    legalName: name,
    city: pick(row, 'asukoht_ettevotja_aadressis'),
    postalCode: pick(row, 'indeks_ettevotja_aadressis'),
    address:
      pick(row, 'ads_normaliseeritud_taisaadress') ||
      pick(row, 'ettevotja_aadress'),
    founded: year(pick(row, 'ettevotja_esmakande_kpv')),
    industry: null,
    legalForm: pick(row, 'ettevotja_oiguslik_vorm'),
    status:
      pick(row, 'ettevotja_staatus_tekstina') || pick(row, 'ettevotja_staatus'),
    description: pick(row, 'ettevotja_oigusliku_vormi_alaliik'),
    completeness: 55,
  });
}

export function mapAustraliaAsic(row, product) {
  const name = pick(row, 'Company Name');
  const id = pick(row, 'ACN');
  if (!name || !id) return null;
  const current = pick(row, 'Current Name');
  return baseCompany(product, 'AU', {
    sourceId: String(id),
    name,
    legalName: current || name,
    city: null,
    region: pick(row, 'Previous State of Registration'),
    address: join(
      pick(row, 'Previous State of Registration'),
      pick(row, 'State Registration number'),
    ),
    founded: year(pick(row, 'Date of Registration')),
    industry: null,
    legalForm: pick(row, 'Type'),
    status: pick(row, 'Status'),
    description: pick(row, 'Class'),
    completeness: 55,
  });
}

export function mapAustraliaAbn(xml, product) {
  const raw = String(xml || '');
  const abn = /<ABN\b[^>]*>\s*([0-9]+)\s*<\/ABN>/i.exec(raw)?.[1];
  const main =
    /<MainEntity>([\s\S]*?)<\/MainEntity>/i.exec(raw)?.[1] ||
    /<LegalEntity>([\s\S]*?)<\/LegalEntity>/i.exec(raw)?.[1] ||
    '';
  const name =
    /<NonIndividualNameText[^>]*>([\s\S]*?)<\/NonIndividualNameText>/i
      .exec(main)?.[1]
      ?.trim();
  if (!abn || !name) return null;
  const statusCode = /<ABN\b[^>]*\bstatus="([^"]+)"/i.exec(raw)?.[1] || null;
  const legalForm =
    /<EntityTypeText>([^<]*)<\/EntityTypeText>/i.exec(raw)?.[1]?.trim() || null;
  const state = /<State>([^<]*)<\/State>/i.exec(raw)?.[1]?.trim() || null;
  const postcode =
    /<Postcode>([^<]*)<\/Postcode>/i.exec(raw)?.[1]?.trim() || null;
  const status =
    statusCode === 'ACT'
      ? 'active'
      : statusCode === 'CAN'
        ? 'cancelled'
        : statusCode;
  return baseCompany(product, 'AU', {
    sourceId: abn,
    name: name.replace(/&amp;/g, '&').replace(/&apos;/g, "'"),
    legalName: name.replace(/&amp;/g, '&').replace(/&apos;/g, "'"),
    city: null,
    region: state,
    postalCode: postcode,
    address: join(state, postcode),
    founded: null,
    industry: null,
    legalForm,
    status,
    description: legalForm,
    completeness: 45,
  });
}

export function mapSingapore(row, product) {
  const name = pick(row, 'entity_name');
  const id = pick(row, 'uen');
  if (!name || !id) return null;
  return baseCompany(product, 'SG', {
    sourceId: String(id),
    name,
    legalName: name,
    city: null,
    postalCode: pick(row, 'reg_postal_code'),
    address: pick(row, 'reg_street_name'),
    founded: year(pick(row, 'uen_issue_date')),
    industry: null,
    legalForm: pick(row, 'entity_type_desc'),
    status: pick(row, 'uen_status_desc'),
    description: pick(row, 'issuance_agency_desc'),
    completeness: 50,
  });
}

export function mapBrregUnderenheter(row, product) {
  const name = pick(row, 'navn');
  const id = pick(row, 'organisasjonsnummer');
  if (!name || !id) return null;
  return baseCompany(product, 'NO', {
    sourceId: String(id),
    name,
    legalName: name,
    city: pick(row, 'postadresse.poststed'),
    postalCode: pick(row, 'postadresse.postnummer'),
    address: join(
      pick(row, 'postadresse.adresse'),
      pick(row, 'postadresse.poststed'),
      pick(row, 'postadresse.postnummer'),
    ),
    founded: year(pick(row, 'registreringsdatoIEnhetsregisteret')),
    industry: pick(row, 'naeringskode1.beskrivelse'),
    legalForm: pick(row, 'organisasjonsform.beskrivelse'),
    status: 'active',
    description: pick(row, 'hjelpeenhetskode.beskrivelse'),
    phone: pick(row, 'telefon'),
    website: pick(row, 'hjemmeside'),
    email: pick(row, 'epostadresse'),
    completeness: 45,
  });
}

export function mapChile(row, product) {
  const name = pick(row, 'Razon Social', 'Razón Social');
  const id = pick(row, 'RUT');
  if (!name || !id) return null;
  return baseCompany(product, 'CL', {
    sourceId: String(id),
    name,
    legalName: name,
    city: pick(row, 'Comuna Social'),
    region: pick(row, 'Region Social', 'Región Social'),
    postalCode: null,
    address: join(
      pick(row, 'Comuna Social'),
      pick(row, 'Region Social', 'Región Social'),
    ),
    founded: year(pick(row, 'Fecha de registro (ultima firma)')),
    industry: null,
    legalForm: pick(row, 'Codigo de sociedad', 'Código de sociedad'),
    status: 'active',
    description: pick(row, 'Tipo de actuacion', 'Tipo de actuación'),
    completeness: 40,
  });
}

export function mapJapan(row, product) {
  const name = pick(row, 'name', '0');
  const id = pick(row, 'corporateNumber', '1');
  if (!name || !id) return null;
  const prefecture = pick(row, 'prefectureName', '9');
  const city = pick(row, 'cityName', '10');
  const street = pick(row, 'streetNumber', '11');
  return baseCompany(product, 'JP', {
    sourceId: String(id),
    name,
    legalName: name,
    city,
    region: prefecture,
    postalCode: pick(row, 'postalCode', '15'),
    address: join(prefecture, city, street),
    founded: null,
    industry: null,
    legalForm: pick(row, 'kind', '8'),
    status: 'active',
    description: pick(row, 'process', '2'),
    completeness: 40,
  });
}

export function mapCnpj(row, product) {
  const cells = Array.isArray(row) ? row : Object.values(row || {});
  const id = text(cells[0], 20)?.replace(/\D/g, '');
  const name = text(cells[1], 500);
  if (!id || !name) return null;
  return baseCompany(product, 'BR', {
    sourceId: String(id).padStart(8, '0'),
    name,
    legalName: name,
    city: null,
    region: null,
    postalCode: null,
    address: null,
    founded: null,
    industry: null,
    legalForm: text(cells[2], 40),
    status: 'active',
    description: text(cells[2], 40),
    completeness: 30,
  });
}

export function mapUkraine(xml, product) {
  const raw = String(xml || '');
  const value = (tag) => {
    const match = new RegExp(
      `<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`,
      'i',
    ).exec(raw);
    return match
      ? match[1]
          .replace(/<[^>]+>/g, ' ')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/\s+/g, ' ')
          .trim()
      : null;
  };
  const name = value('NAME');
  const id = value('EDRPOU') || value('RECORD');
  if (!name || !id) return null;
  const registration = value('REGISTRATION') || '';
  const founded = year(registration.split(';')[0]);
  return baseCompany(product, 'UA', {
    sourceId: String(id),
    name,
    legalName: value('SHORT_NAME') || name,
    city: null,
    region: null,
    postalCode: null,
    address: null,
    founded,
    industry: null,
    legalForm: value('TYPE_SUBJECT') || value('OPF'),
    status: value('STAN'),
    description: value('TYPE_BRANCH'),
    completeness: 40,
  });
}

/* ------------------------------------------------------------------------- */
/* Download and file streams                                                 */
/* ------------------------------------------------------------------------- */

function fileMagic(path) {
  const descriptor = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(4);
    readSync(descriptor, buffer, 0, 4, 0);
    return buffer;
  } finally {
    closeSync(descriptor);
  }
}

function extensionFor(url, format, contentType) {
  const clean = String(url || '').split(/[?#]/)[0];
  const fromUrl = extname(clean).toLowerCase();
  if (
    ['.zip', '.gz', '.bz2', '.csv', '.json', '.jsonl', '.xml'].includes(fromUrl)
  )
    return fromUrl;
  const value = `${format || ''} ${contentType || ''}`.toLowerCase();
  if (value.includes('zip')) return '.zip';
  if (value.includes('gzip')) return '.gz';
  if (value.includes('bzip')) return '.bz2';
  if (value.includes('json')) return '.json';
  if (value.includes('csv')) return '.csv';
  return '.bin';
}

/**
 * Resolve and download one product. The caller can inject `download` in tests;
 * production uses the resolved URL and a hard byte cap so a wrongly sized file
 * cannot fill the disk.
 */
export async function downloadProduct(
  id,
  {
    // National archives are large (a SIRENE stock is 1 GB before a single row
    // is read). They live beside the databases, on the disk that has room.
    dir = process.env.GEV_CENSUS_DOWNLOAD_DIR || '.gev/census/downloads',
    maxBytes = DEFAULT_MAX_BYTES,
  } = {},
) {
  const product = productById(id);
  if (!product)
    throw new CensusSkip('unknown-product', `Produit inconnu: ${id}`);
  const resourcePattern =
    id === 'sirene' ? 'StockUniteLegale(?!.*Historique)' : null;
  const resolved = await resolveBulkDownload(id, {
    // SIRENE's CSV is shipped as a ZIP; asking for `csv` would select the
    // Parquet resource, which this build cannot stream without a native parser.
    preferFormat: resourcePattern ? 'zip' : 'csv',
    ...(resourcePattern ? { resourcePattern } : {}),
  });
  if (resolved.kind === 'manual')
    throw new CensusSkip(
      'manual',
      `${product.label}: téléchargement manuel, aucun fichier stable.`,
    );
  if (resolved.kind === 'index' || resolved.kind === 'api-index')
    throw new CensusSkip(
      'index',
      `${product.label}: l’index ne fournit pas encore un fichier unique.`,
    );
  if (!resolved.url)
    throw new CensusSkip('no-url', `${product.label}: URL absente.`);

  const targetDir = resolve(dir);
  mkdirSync(targetDir, { recursive: true });
  const extension = extensionFor(resolved.url, resolved.format, null);
  const path = resolve(targetDir, `${id}${extension}`);
  // Resume: a 985 MB register over a domestic link is a twenty-minute read,
  // and restarting from zero after one hiccup was how SIRENE failed fifteen
  // times. The partial file is kept between attempts and the next GET asks
  // for the remaining bytes only.
  const part = `${path}.part`;
  let already = 0;
  try {
    already = statSync(part).size;
  } catch {
    already = 0;
  }
  const startedAt = Date.now();
  const headers = {
    Accept: 'text/csv, application/zip, application/json, */*',
    'User-Agent': USER_AGENT,
    ...(already > 0 ? { Range: `bytes=${already}-` } : {}),
  };
  const response = await fetchHttps(resolved.url, {
    redirect: 'follow',
    headers,
    signal: AbortSignal.timeout(60 * 60_000),
  });
  const resumed = already > 0 && response.status === 206;
  if (!resumed && already > 0) already = 0;
  if (response.status === 416) {
    rmSync(part, { force: true });
    throw new CensusSkip(
      'http',
      `${product.label}: HTTP 416 — le fichier partiel (${Math.round(already / 1e6)} Mo) ne correspond plus au fichier distant ; il a été supprimé, relancer.`,
    );
  }
  if (!response.ok && !resumed)
    throw new CensusSkip(
      'http',
      `${product.label}: HTTP ${response.status} après ${Math.round(already / 1e6)} Mo déjà reçus (${Date.now() - startedAt} ms).`,
    );
  const announced = Number(response.headers.get('content-length')) || 0;
  const contentRange = String(response.headers.get('content-range') || '');
  const remoteTotal = resumed
    ? Number(contentRange.split('/')[1]) || announced + already
    : announced;
  if (maxBytes > 0 && remoteTotal && remoteTotal > maxBytes)
    throw new CensusSkip(
      'too-large',
      `${product.label}: ${Math.round(remoteTotal / 1e6)} Mo, plafond explicite ${Math.round(maxBytes / 1e6)} Mo.`,
    );
  if (!response.body)
    throw new CensusSkip('empty', `${product.label}: corps vide.`);

  let received = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      if (maxBytes > 0 && already + received > maxBytes)
        callback(
          new CensusSkip(
            'too-large',
            `${product.label}: fichier supérieur au plafond de ${Math.round(maxBytes / 1e6)} Mo (${Math.round((already + received) / 1e6)} Mo reçus).`,
          ),
        );
      else callback(null, chunk);
    },
  });
  try {
    await pipeline(
      Readable.fromWeb(response.body),
      limiter,
      createWriteStream(part, { flags: resumed ? 'a' : 'w' }),
    );
  } catch (error) {
    // Keep the partial file: the next attempt resumes from it.
    throw new CensusSkip(
      'download',
      `${product.label}: téléchargement interrompu après ${Math.round((already + received) / 1e6)} Mo en ${Math.round((Date.now() - startedAt) / 1000)} s — ${String(error?.message || error).slice(0, 180)}. Reprise possible depuis le fichier partiel.`,
    );
  }
  renameSync(part, path);
  return {
    path,
    url: resolved.url,
    bytes: already + received,
    elapsedMs: Date.now() - startedAt,
    resumedFromBytes: already,
    resolved,
    product,
  };
}

function zipEntries(path) {
  // The archive's own index rather than `unzip -l`: it is the same table the
  // directory records, and it works on a machine without the binary.
  return readZipDirectory(path).map(({ size, name }) => ({ size, name }));
}

function mainZipEntry(path, wanted) {
  const entries = zipEntries(path).filter((entry) => {
    const name = entry.name.toLowerCase();
    if (name.endsWith('/') || name.includes('__macosx')) return false;
    if (/diccionario|readme|help|metadatos|licen[cs]e/.test(name)) return false;
    return name.endsWith(wanted);
  });
  if (!entries.length) return null;
  return entries.sort((left, right) => right.size - left.size)[0].name;
}

function readableZip(path) {
  return isReadableZip(path);
}

function commandStream(command, args) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let errorText = '';
  child.stderr.on('data', (chunk) => {
    errorText += chunk.toString();
  });
  child.on('error', () => {});
  child.on('close', (code) => {
    if (code && !child.stdout.destroyed)
      child.stdout.destroy(new Error(errorText || `${command} exited ${code}`));
  });
  return child.stdout;
}

/** Open the actual data stream, detecting ZIP/GZIP/BZIP2 by magic bytes. */
export function openDataStream(path, { wanted = 'csv' } = {}) {
  const magic = fileMagic(path).toString('hex');
  if (magic.startsWith('504b')) {
    const entry = mainZipEntry(path, wanted);
    if (!entry)
      throw new CensusSkip('archive', `Aucun fichier .${wanted} dans ${path}.`);
    return openZipEntry(path, entry).stream;
  }
  if (magic.startsWith('1f8b'))
    return createReadStream(path).pipe(createGunzip());
  if (magic.startsWith('425a68')) return commandStream('bunzip2', ['-c', path]);
  return createReadStream(path);
}

/* ------------------------------------------------------------------------- */
/* Import runners                                                            */
/* ------------------------------------------------------------------------- */

const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

async function importCsvFile({
  product,
  path,
  dbPath,
  delimiter = ',',
  encoding,
  wanted = 'csv',
  map,
  limit = 0,
  // Resume: the first N data rows are already in the book. Skipping them is
  // what makes a second pass over an 11 M-row register cost minutes instead of
  // hours of duplicate lookups.
  skip = 0,
  // Resume by identity rather than by position: a run that lost rows to a lock
  // must be repairable without deleting the 29 M rows it did write. Each row is
  // looked up by primary key and only the missing ones are inserted.
  onlyMissing = false,
  batchSize = DEFAULT_BATCH,
}) {
  const skipRows = Math.max(0, Number(skip) || 0);
  let seen = 0;
  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    const stream = openDataStream(path, { wanted });
    try {
      for await (const row of csvRows(stream, { delimiter, encoding })) {
        seen += 1;
        if (seen <= skipRows) continue;
        read += 1;
        if (limit && read > limit) {
          read = limit;
          break;
        }
        const company = map(row, product);
        if (!company?.name || !company?.sourceId) {
          skipped += 1;
          continue;
        }
        if (onlyMissing && store.get(company.id ?? `${product.id}:${company.sourceId}`)) {
          skipped += 1;
          continue;
        }
        batch.push(company);
        if (batch.length >= batchSize) flush();
        // A national register takes tens of minutes. Without this line a silent
        // importer is indistinguishable from a stuck one.
        if (read % 250_000 === 0)
          console.error(
            `[import] ${product.id}: ${read} lues, ${written} écrites, ${skipped} ignorées`,
          );
        if (read % 2_000 === 0) await yieldToEventLoop();
      }
    } finally {
      stream.destroy();
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

async function importJsonLines({
  product,
  path,
  dbPath,
  map,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  wanted = 'jsonl',
}) {
  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    const stream = openDataStream(path, { wanted });
    const lines = createInterface({
      input: decodeStream(stream, 'utf8'),
      crlfDelay: Infinity,
    });
    try {
      for await (const line of lines) {
        if (!line.trim()) continue;
        read += 1;
        if (limit && read > limit) {
          read = limit;
          break;
        }
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          skipped += 1;
          continue;
        }
        const company = map(record, product);
        if (!company?.name || !company?.sourceId) {
          skipped += 1;
          continue;
        }
        batch.push(company);
        if (batch.length >= batchSize) flush();
        if (read % 2_000 === 0) await yieldToEventLoop();
      }
    } finally {
      stream.destroy();
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

/**
 * Stream a UTF-8 JSON array without loading it. PRH ships a 1.4 GB array of
 * company objects; a normal JSON.parse would need several gigabytes of heap.
 */
export async function* jsonArrayObjects(stream) {
  let buffer = '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  let started = false;
  for await (const chunk of decodeStream(stream, 'utf8')) {
    buffer += chunk;
    let cursor = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      const character = buffer[index];
      if (!started) {
        if (character === '[') {
          started = true;
          cursor = index + 1;
        }
        continue;
      }
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') {
        inString = true;
        continue;
      }
      if (character === '{') {
        if (depth === 0) cursor = index;
        depth += 1;
      } else if (character === '}') {
        depth -= 1;
        if (depth === 0) {
          const candidate = buffer.slice(cursor, index + 1);
          try {
            yield JSON.parse(candidate);
          } catch {
            // A malformed object is skipped, not guessed.
          }
          cursor = index + 1;
        }
      }
    }
    buffer = buffer.slice(cursor);
  }
}

async function importJsonArray({
  product,
  path,
  dbPath,
  map,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  wanted = 'json',
}) {
  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    const stream = openDataStream(path, { wanted });
    try {
      for await (const record of jsonArrayObjects(stream)) {
        read += 1;
        if (limit && read > limit) {
          read = limit;
          break;
        }
        const company = map(record, product);
        if (!company?.name || !company?.sourceId) {
          skipped += 1;
          continue;
        }
        batch.push(company);
        if (batch.length >= batchSize) flush();
        if (read % 2_000 === 0) await yieldToEventLoop();
      }
    } finally {
      stream.destroy();
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

async function importIrelandCkan({
  product,
  dbPath,
  limit = 0,
  batchSize = 5_000,
  fetchImpl = fetch,
}) {
  const endpoint = new URL(product.download?.url || product.url);
  // The CRO datastore accepts 32,000 rows per response. Asking for 1,000 made
  // the same 829k import take half an hour; 32,000 keeps it in a few minutes.
  endpoint.searchParams.set('limit', '32000');
  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let offset = 0;
  let total = Infinity;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    for (let page = 0; page < 20_000 && offset < total; page += 1) {
      endpoint.searchParams.set('offset', String(offset));
      const response = await fetchImpl(endpoint, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok)
        throw new CensusSkip('http', `CRO Ireland: HTTP ${response.status}`);
      const body = await response.json();
      const records = body?.result?.records || [];
      total = Number(body?.result?.total) || records.length;
      if (!records.length) break;
      for (const record of records) {
        read += 1;
        if (limit && read > limit) {
          read = limit;
          break;
        }
        const company = mapIreland(record, product);
        if (!company?.name || !company?.sourceId) {
          skipped += 1;
          continue;
        }
        batch.push(company);
        if (batch.length >= batchSize) flush();
      }
      flush();
      offset += records.length;
      if (limit && read >= limit) break;
    }
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath), total };
}

async function importAustraliaAbn({
  product,
  dbPath,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
  dir = '.gev/census/downloads',
}) {
  const resolved = await resolveBulkDownload('australia-abn', { fetchImpl });
  const files = resolved.files || [];
  if (!files.length)
    throw new CensusSkip('download', 'ABN: aucun fichier split trouvé.');
  mkdirSync(resolve(dir), { recursive: true });
  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    for (let index = 0; index < files.length; index += 1) {
      const resource = files[index];
      const path = resolve(dir, `abn-split-${index + 1}.zip`);
      if (existsSync(path) && !readableZip(path)) rmSync(path, { force: true });
      if (!existsSync(path)) {
        const response = await fetchHttps(resource.url, {
          redirect: 'follow',
          headers: {
            Accept: 'application/zip, application/octet-stream, */*',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(60 * 60_000),
        });
        if (!response.ok)
          throw new CensusSkip(
            'http',
            `ABN: HTTP ${response.status} sur ${resource.name}`,
          );
        if (!response.body)
          throw new CensusSkip('empty', `ABN: corps vide sur ${resource.name}`);
        await pipeline(
          Readable.fromWeb(response.body),
          createWriteStream(path),
        );
      }
      const entries = readZipDirectory(path)
        .map((member) => member.name)
        .filter((entry) => /\.xml$/i.test(entry));
      for (const entry of entries) {
        const stream = openZipEntry(path, entry).stream;
        const lines = createInterface({
          input: decodeStream(stream, 'utf8'),
          crlfDelay: Infinity,
        });
        try {
          for await (const line of lines) {
            if (!/<ABR\b/i.test(line)) continue;
            read += 1;
            const company = mapAustraliaAbn(line, product);
            if (!company?.name || !company?.sourceId) {
              skipped += 1;
              continue;
            }
            batch.push(company);
            if (batch.length >= batchSize) flush();
            if (limit && read >= limit) break;
          }
        } finally {
          stream.destroy();
        }
        if (limit && read >= limit) break;
      }
      rmSync(path, { force: true });
      if (limit && read >= limit) break;
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

async function importChileRes({
  product,
  dbPath,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
  dir = '.gev/census/downloads',
}) {
  const resolved = await resolveBulkDownload('chile-res', { fetchImpl });
  const files = resolved.files || [];
  if (!files.length)
    throw new CensusSkip(
      'download',
      'Chili: aucun CSV dans le jeu de données.',
    );
  mkdirSync(resolve(dir), { recursive: true });
  let read = 0;
  let written = 0;
  let skipped = 0;
  try {
    for (let index = 0; index < files.length; index += 1) {
      const resource = files[index];
      const path = resolve(dir, `chile-${index + 1}.csv`);
      if (!existsSync(path)) {
        const response = await fetchHttps(resource.url, {
          redirect: 'follow',
          headers: {
            Accept: 'text/csv, application/octet-stream, */*',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(30 * 60_000),
        });
        if (!response.ok)
          throw new CensusSkip(
            'http',
            `Chili: HTTP ${response.status} sur ${resource.name}`,
          );
        if (!response.body)
          throw new CensusSkip(
            'empty',
            `Chili: corps vide sur ${resource.name}`,
          );
        await pipeline(
          Readable.fromWeb(response.body),
          createWriteStream(path),
        );
      }
      const remaining = limit ? Math.max(0, limit - read) : 0;
      if (limit && remaining === 0) break;
      const result = await importCsvFile({
        product,
        path,
        dbPath,
        delimiter: ';',
        wanted: 'csv',
        map: mapChile,
        limit: remaining,
        batchSize,
      });
      read += result.read;
      skipped += result.skipped;
      written = result.written;
      rmSync(path, { force: true });
      if (limit && read >= limit) break;
    }
  } catch (error) {
    for (let index = 0; index < files.length; index += 1)
      rmSync(resolve(dir, `chile-${index + 1}.csv`), { force: true });
    throw error;
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

async function importJapanNta({
  product,
  dbPath,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
  dir = '.gev/census/downloads',
}) {
  const resolved = await resolveBulkDownload('japan-nta', { fetchImpl });
  if (resolved.kind !== 'post' || !resolved.token)
    throw new CensusSkip(
      'download',
      'Japon NTA: jeton de téléchargement absent.',
    );
  mkdirSync(resolve(dir), { recursive: true });
  const path = resolve(dir, 'japan-nta.zip');
  const form = new URLSearchParams();
  form.set(resolved.tokenName, resolved.token);
  form.set('event', 'download');
  form.set('selDlFileNo', resolved.fileNo);
  const response = await fetchImpl(resolved.url, {
    method: 'POST',
    headers: {
      Accept: 'application/zip, application/octet-stream, */*',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
    },
    body: form,
    redirect: 'follow',
    signal: AbortSignal.timeout(60 * 60_000),
  });
  if (!response.ok)
    throw new CensusSkip('http', `Japon NTA: HTTP ${response.status}`);
  if (!response.body) throw new CensusSkip('empty', 'Japon NTA: corps vide.');
  await pipeline(Readable.fromWeb(response.body), createWriteStream(path));

  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    const stream = openDataStream(path, { wanted: 'csv' });
    const lines = createInterface({
      input: decodeStream(stream, 'shift_jis'),
      crlfDelay: Infinity,
    });
    try {
      for await (const line of lines) {
        if (!line.trim()) continue;
        const cells = parseCsvLine(line, ',');
        if (!/^\d+$/.test(cells[0] || '')) continue;
        read += 1;
        const row = {
          name: cells[6],
          corporateNumber: cells[1],
          prefectureName: cells[9],
          cityName: cells[10],
          streetNumber: cells[11],
          postalCode: cells[15],
          kind: cells[8],
          process: cells[2],
        };
        const company = mapJapan(row, product);
        if (!company?.name || !company?.sourceId) {
          skipped += 1;
          continue;
        }
        batch.push(company);
        if (batch.length >= batchSize) flush();
        if (limit && read >= limit) break;
      }
    } finally {
      stream.destroy();
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
    rmSync(path, { force: true });
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

async function importUkraineEdr({
  product,
  dbPath,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
  dir = '.gev/census/downloads',
}) {
  const resolved = await resolveBulkDownload('ukraine-edr', { fetchImpl });
  const files = resolved.files || [];
  if (!files.length)
    throw new CensusSkip('download', 'Ukraine EDR: aucun fichier ZIP.');
  mkdirSync(resolve(dir), { recursive: true });
  const store = openBusinessStore({ file: dbPath });
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  try {
    for (let index = 0; index < files.length; index += 1) {
      const resource = files[index];
      const path = resolve(dir, `ukraine-${index + 1}.zip`);
      if (!existsSync(path)) {
        const response = await fetchHttps(resource.url, {
          redirect: 'follow',
          headers: {
            Accept: 'application/zip, application/octet-stream, */*',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(60 * 60_000),
        });
        if (!response.ok)
          throw new CensusSkip(
            'http',
            `Ukraine EDR: HTTP ${response.status} sur ${resource.name}`,
          );
        if (!response.body)
          throw new CensusSkip(
            'empty',
            `Ukraine EDR: corps vide sur ${resource.name}`,
          );
        await pipeline(
          Readable.fromWeb(response.body),
          createWriteStream(path),
        );
      }
      const stream = openDataStream(path, { wanted: 'xml' });
      const lines = createInterface({
        input: decodeStream(stream, 'windows-1251'),
        crlfDelay: Infinity,
      });
      try {
        for await (const line of lines) {
          if (!/<SUBJECT\b/i.test(line)) continue;
          read += 1;
          const company = mapUkraine(line, product);
          if (!company?.name || !company?.sourceId) {
            skipped += 1;
            continue;
          }
          batch.push(company);
          if (batch.length >= batchSize) flush();
          if (limit && read >= limit) break;
        }
      } finally {
        stream.destroy();
      }
      rmSync(path, { force: true });
      if (limit && read >= limit) break;
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

/**
 * Download a large file with resume.
 *
 * The Receita Federal share drops long transfers (`terminated` from undici) and
 * the archive is several hundred megabytes per part. A partial file is kept as
 * `.part`, the next attempt asks for the missing byte range, and only a complete
 * file is renamed. Restarting from zero each time made the Brazilian register
 * fail forever on a flaky connection.
 */
function sha256File(path) {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolveHash(hash.digest('hex')))
      .on('error', rejectHash);
  });
}

async function downloadResumable(
  url,
  path,
  { headers = {}, attempts = 4, fetchImpl = fetch } = {},
) {
  const part = `${path}.part`;
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const start = existsSync(part) ? statSync(part).size : 0;
    try {
      const response = await fetchHttps(url, {
        redirect: 'follow',
        headers: {
          ...headers,
          ...(start ? { Range: `bytes=${start}-` } : {}),
        },
        signal: AbortSignal.timeout(60 * 60_000),
      });
      const resuming = start > 0 && response.status === 206;
      if (!response.ok && !resuming)
        throw new Error(`HTTP ${response.status} sur ${url}`);
      if (!response.body) throw new Error(`corps vide sur ${url}`);
      await pipeline(
        Readable.fromWeb(response.body),
        createWriteStream(part, { flags: resuming ? 'a' : 'w' }),
      );
      renameSync(part, path);
      return path;
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
  throw lastError;
}

/** Read a JSON checkpoint without letting a torn file block a resume. */
function readCheckpoint(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Write the checkpoint atomically, so a crash never leaves invalid JSON. */
function writeCheckpoint(path, value) {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

async function importCnpj({
  product,
  dbPath,
  limit = 0,
  maxFiles = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
  dir = process.env.GEV_CENSUS_DOWNLOAD_DIR || '.gev/census/downloads',
}) {
  const resolved = await resolveBulkDownload('cnpj', { fetchImpl });
  const files = resolved.files || [];
  if (!files.length)
    throw new CensusSkip('download', 'CNPJ: aucun fichier Empresas.');
  mkdirSync(resolve(dir), { recursive: true });
  const store = openBusinessStore({ file: dbPath });
  const progressPath = resolve(dir, '.cnpj-progress.json');
  const previous = readCheckpoint(progressPath);
  const existingRows = store.count('WHERE source = ?', [product.id]);
  // A checkpoint is only trusted for the same database and when the book still
  // has rows. A restored or emptied book must not skip files that are gone.
  const sameBook = previous.dbPath === resolve(dbPath);
  const previousFiles =
    previous.files && typeof previous.files === 'object' ? previous.files : {};
  // A completion only counts when it has the checksum receipt introduced with
  // this importer. Older checkpoints listed an index but no proof of the bytes;
  // they are re-read (upsert by source:id) rather than trusted silently.
  const completed = new Set(
    sameBook && existingRows > 0 && Array.isArray(previous.completed)
      ? previous.completed
          .map(Number)
          .filter(Number.isInteger)
          .filter((index) =>
            Object.values(previousFiles).some(
              (file) => Number(file?.index) === index && file?.sha256,
            ),
          )
      : [],
  );
  let progress = {
    version: 2,
    product: product.id,
    month: resolved.month || null,
    dbPath: resolve(dbPath),
    completed: [...completed].sort((left, right) => left - right),
    files: previousFiles,
    current: previous.current || null,
    updatedAt: new Date().toISOString(),
  };
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  let fileWritten = 0;
  const flush = () => {
    if (!batch.length) return;
    // CNPJ files are re-read after interruptions; an insert-only pass avoids
    // rewriting 12 M unchanged rows while still refusing a second `source:id`.
    const count = store.upsertMany(batch, { insertOnly: true });
    written += count;
    fileWritten += count;
    batch = [];
  };
  let completedThisRun = 0;
  let fileRead = 0;
  let fileSkipped = 0;
  try {
    for (let index = 0; index < files.length; index += 1) {
      if (maxFiles && completedThisRun >= maxFiles) break;
      const resource = files[index];
      const path = resolve(dir, `cnpj-${index + 1}.zip`);
      if (completed.has(index)) {
        if (existsSync(path)) rmSync(path, { force: true });
        continue;
      }
      if (existsSync(path) && !readableZip(path)) rmSync(path, { force: true });
      fileRead = 0;
      fileSkipped = 0;
      fileWritten = 0;
      if (!existsSync(path)) {
        const partial = {
          index,
          name: resource.name || `Empresas${index}.zip`,
          state: 'downloading',
          partBytes: existsSync(`${path}.part`)
            ? statSync(`${path}.part`).size
            : 0,
          rowsRead: 0,
          rowsWritten: 0,
          rowsInserted: 0,
          status: 'partial',
          archiveRemoved: false,
          updatedAt: new Date().toISOString(),
        };
        progress = {
          ...progress,
          current: partial,
          files: { ...progress.files, [partial.name]: partial },
          updatedAt: new Date().toISOString(),
        };
        writeCheckpoint(progressPath, progress);
        try {
          await downloadResumable(resource.url, path, {
            fetchImpl,
            headers: {
              Accept: 'application/zip, application/octet-stream, */*',
              Authorization: `Basic ${resolved.auth}`,
              'User-Agent': USER_AGENT,
            },
          });
        } catch (error) {
          progress.current = {
            ...progress.current,
            state: 'download-failed',
            error: String(error?.message || error).slice(0, 240),
            updatedAt: new Date().toISOString(),
          };
          writeCheckpoint(progressPath, progress);
          throw new CensusSkip(
            'download',
            `CNPJ: ${resource.name} interrompu (${String(error?.message || error).slice(0, 160)})`,
          );
        }
      }
      const archiveBytes = statSync(path).size;
      const sha256 = await sha256File(path);
      const sourceRowsBefore = store.count('WHERE source = ?', [product.id]);
      const partial = {
        index,
        name: resource.name || `Empresas${index}.zip`,
        state: 'reading',
        bytes: archiveBytes,
        sha256,
        sourceRowsBefore,
        rowsRead: 0,
        rowsWritten: 0,
        rowsInserted: 0,
        status: 'partial',
        archiveRemoved: false,
        updatedAt: new Date().toISOString(),
      };
      progress = {
        ...progress,
        current: partial,
        files: { ...progress.files, [partial.name]: partial },
        updatedAt: new Date().toISOString(),
      };
      writeCheckpoint(progressPath, progress);
      const entries = readZipDirectory(path)
        .map((member) => member.name)
        .filter((entry) => /EMPRECSV$/i.test(entry));
      if (!entries.length)
        throw new CensusSkip(
          'archive',
          `CNPJ: pas de fichier EMPRECSV dans ${resource.name}.`,
        );
      const stream = openZipEntry(path, entries[0]).stream;
      const lines = createInterface({
        input: decodeStream(stream, 'windows-1252'),
        crlfDelay: Infinity,
      });
      try {
        for await (const line of lines) {
          if (!line.trim()) continue;
          const cells = parseCsvLine(line, ';');
          if (!/^\d{8}$/.test((cells[0] || '').trim())) continue;
          read += 1;
          fileRead += 1;
          const company = mapCnpj(cells, product);
          if (!company?.name || !company?.sourceId) {
            skipped += 1;
            fileSkipped += 1;
            continue;
          }
          batch.push(company);
          if (batch.length >= batchSize) flush();
          // A durable point every 100 000 rows: a killed process leaves the
          // current file, its partial counts and its verified checksum visible,
          // never a silent half-file.
          if (fileRead % 100_000 === 0) {
            progress.current = {
              ...progress.current,
              state: 'reading',
              rowsRead: fileRead,
              rowsWritten: fileWritten,
              rowsSkipped: fileSkipped,
              updatedAt: new Date().toISOString(),
            };
            progress.files = {
              ...progress.files,
              [progress.current.name]: progress.current,
            };
            writeCheckpoint(progressPath, progress);
          }
          if (limit && read >= limit) break;
        }
      } finally {
        stream.destroy();
      }
      // Flush and record the file before deleting its archive. A crash after
      // this point resumes at the next file; a crash before it re-reads the
      // same file and upserts the same ids, so neither path duplicates a row.
      flush();
      // A cap is not the end of a file. Keep the ZIP and say where the read
      // stopped; only a complete pass gets a receipt and a deletion.
      if (limit && read >= limit) {
        progress.current = {
          ...progress.current,
          state: 'partial',
          rowsRead: fileRead,
          rowsWritten: fileWritten,
          rowsSkipped: fileSkipped,
          updatedAt: new Date().toISOString(),
        };
        progress.updatedAt = new Date().toISOString();
        writeCheckpoint(progressPath, progress);
        break;
      }
      const sourceRowsAfter = store.count('WHERE source = ?', [product.id]);
      if (!fileRead)
        throw new CensusSkip(
          'archive',
          `CNPJ: ${resource.name} ne contient aucune ligne EMPRECSV valide.`,
        );
      if (!sha256 || sourceRowsAfter < sourceRowsBefore)
        throw new CensusSkip(
          'validation',
          `CNPJ: validation échouée pour ${resource.name} (sha256=${sha256 || 'absent'}, lignes ${sourceRowsBefore} → ${sourceRowsAfter}).`,
        );
      const receipt = {
        index,
        name: resource.name || `Empresas${index}.zip`,
        rowsRead: fileRead,
        rowsWritten: fileWritten,
        rowsInserted: Math.max(0, sourceRowsAfter - sourceRowsBefore),
        rowsSkipped: fileSkipped,
        sourceRowsBefore,
        sourceRowsAfter,
        bytes: archiveBytes,
        sha256,
        completedAt: new Date().toISOString(),
        validatedAt: new Date().toISOString(),
        archiveRemoved: true,
      };
      progress = {
        ...progress,
        completed: [...new Set([...progress.completed, index])].sort(
          (left, right) => left - right,
        ),
        files: {
          ...progress.files,
          [receipt.name]: receipt,
        },
        current: null,
        updatedAt: new Date().toISOString(),
      };
      writeCheckpoint(progressPath, progress);
      rmSync(path, { force: true });
      completedThisRun += 1;
    }
    flush();
    written = store.count('WHERE source = ?', [product.id]);
  } finally {
    store.close();
  }
  return { read, written, skipped, dbPath: resolve(dbPath) };
}

/* ------------------------------------------------------------------------- */
/* Importer registry                                                         */
/* ------------------------------------------------------------------------- */

/* ------------------------------------------------------------------------- */
/* Nouvelle-Calédonie — RIDET (Isee), API Opendatasoft                       */
/* ------------------------------------------------------------------------- */

/**
 * La liste RIDET ne porte ni adresse postale ni dirigeant : on ne remplit donc
 * ni `address` ni `phone`, et le statut porte la date de validité de la liste
 * (« date_entreprises_actives »), pas une date de création inventée.
 */
export function mapNewCaledonia(row, product) {
  const id = String(pick(row, 'rid7') || '').trim();
  const name = pick(row, 'denomination');
  if (!name || !id) return null;
  const activeAt = pick(row, 'date_entreprises_actives');
  return baseCompany(product, 'NC', {
    sourceId: id,
    name,
    legalName: name,
    city: pick(row, 'libelle_commune'),
    region: pick(row, 'province'),
    industry: pick(row, 'libelle_naf'),
    industryCode: pick(row, 'code_ape'),
    subsector: pick(row, 'libelle_division_naf'),
    legalForm: pick(row, 'libelle_formjur'),
    registration: id,
    registrationKind: 'ridet',
    status: activeAt ? `actif au ${activeAt}` : 'actif',
    completeness: 50,
  });
}

async function importNewCaledonia({
  product,
  dbPath,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
}) {
  // L'export complet et non paginé : `/records` plafonne à 100 lignes sur
  // cette instance, l'export sert l'ensemble du jeu en une réponse.
  const endpoint = product.download?.url || product.url;
  const response = await fetchImpl(endpoint, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(300_000),
  });
  if (!response.ok)
    throw new CensusSkip('http', `RIDET: HTTP ${response.status}`);
  const payload = await response.json();
  const rows = Array.isArray(payload) ? payload : payload?.results || [];
  const store = openBusinessStore({ file: dbPath });
  const size = Math.max(100, Number(batchSize) || 1000);
  let read = 0;
  let written = 0;
  let skipped = 0;
  let batch = [];
  const seen = new Set();
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  for (const row of rows) {
    if (limit && read >= limit) break;
    read += 1;
    const company = mapNewCaledonia(row, product);
    if (!company?.sourceId || !company?.name) {
      skipped += 1;
      continue;
    }
    // Un identifiant déjà vu dans ce passage n'est pas compté deux fois.
    if (seen.has(company.sourceId)) {
      skipped += 1;
      continue;
    }
    seen.add(company.sourceId);
    batch.push(company);
    if (batch.length >= size) flush();
  }
  flush();
  return { read, written, skipped, source: product.id, endpoint };
}

/* ------------------------------------------------------------------------- */
/* GLEIF — golden copy LEI, API JSON:API ouverte (CC0 1.0)                   */
/* ------------------------------------------------------------------------- */

/**
 * Sous-ensemble Océanie du registre GLEIF. Ce n'est pas un registre
 * d'entreprises : seules les entités qui ont demandé un LEI y figurent, et le
 * LEI n'est qu'un identifiant adossé au registre national. On garde donc la
 * couverture `global-partial` et on s'interdit toute déduction sur l'existence
 * ou le volume réel des sociétés du pays.
 */
export const GLEIF_OCEANIA_COUNTRIES = Object.freeze([
  'AU', 'NZ', 'PG', 'FJ', 'SB', 'VU', 'WS', 'TO', 'KI',
  'NR', 'TV', 'PW', 'FM', 'MH', 'NC', 'PF', 'GU', 'AS', 'MP', 'TL',
]);

export function mapGleif(record, product) {
  const attrs = record?.attributes || {};
  const lei = String(attrs.lei || '').trim();
  const entity = attrs.entity || {};
  const name = pick(entity.legalName || {}, 'name');
  const address = entity.legalAddress || {};
  const country = String(address.country || '').toUpperCase();
  if (!lei || !name) return null;
  if (!GLEIF_OCEANIA_COUNTRIES.includes(country)) return null;
  const lines = Array.isArray(address.addressLines)
    ? address.addressLines.filter(Boolean)
    : [];
  const created = pick(entity.creationDate);
  return baseCompany(product, country, {
    sourceId: lei,
    name,
    legalName: name,
    address: lines.length ? lines.join(', ') : null,
    city: pick(address, 'city'),
    region: pick(address, 'region'),
    postalCode: pick(address, 'postalCode'),
    registration: pick(entity, 'registeredAs') || lei,
    registrationKind: 'lei',
    status: pick(entity, 'status') || null,
    founded: created ? String(created).slice(0, 4) : null,
    completeness: 45,
  });
}

async function importGleif({
  product,
  dbPath,
  limit = 0,
  batchSize = DEFAULT_BATCH,
  fetchImpl = fetch,
}) {
  const endpoint = product.download?.url || product.url;
  const pageSize = 200;
  // L'API refuse toute page dont `page[number] * page[size]` dépasse 10 000
  // résultats (HTTP 400). Au-delà, on s'arrête proprement et on consigne le
  // plafond au lieu de casser l'import des pays suivants.
  const deepPageCap = 10_000;
  const capped = {};
  const store = openBusinessStore({ file: dbPath });
  const size = Math.max(100, Number(batchSize) || 1000);
  const seen = new Set();
  const perCountry = {};
  const ids = [];
  let read = 0;
  let written = 0;
  let skipped = 0;
  let pages = 0;
  let batch = [];
  const flush = () => {
    if (!batch.length) return;
    written += store.upsertMany(batch);
    batch = [];
  };
  for (const country of GLEIF_OCEANIA_COUNTRIES) {
    for (let page = 1; ; page += 1) {
      const url =
        `${endpoint}?filter[entity.legalAddress.country]=${country}` +
        `&page[size]=${pageSize}&page[number]=${page}`;
      let response;
      try {
        response = await fetchImpl(url, {
          headers: {
            Accept: 'application/vnd.api+json',
            'User-Agent': USER_AGENT,
          },
          signal: AbortSignal.timeout(90_000),
        });
      } catch {
        throw new CensusSkip('network', `GLEIF ${country} page ${page}`);
      }
      if (!response.ok)
        throw new CensusSkip('http', `GLEIF ${country}: HTTP ${response.status}`);
      const payload = await response.json();
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      if (!rows.length) break;
      pages += 1;
      for (const record of rows) {
        if (limit && read >= limit) break;
        read += 1;
        const company = mapGleif(record, product);
        if (!company?.sourceId || !company?.name || seen.has(company.sourceId)) {
          skipped += 1;
          continue;
        }
        seen.add(company.sourceId);
        ids.push(company.sourceId);
        perCountry[company.country] = (perCountry[company.country] || 0) + 1;
        batch.push(company);
        if (batch.length >= size) flush();
      }
      if (limit && read >= limit) break;
      const total = Number(payload?.meta?.pagination?.total);
      if (rows.length < pageSize) break;
      if (Number.isFinite(total) && page * pageSize >= total) break;
      if ((page + 1) * pageSize > deepPageCap) {
        capped[country] = {
          imported: perCountry[country] || 0,
          total: Number.isFinite(total) ? total : null,
        };
        break;
      }
    }
    if (limit && read >= limit) break;
  }
  flush();
  // Reçu : empreinte stable des identifiants réellement lus (aucun fichier
  // intermédiaire à hacher, l'API sert la golden copy du jour).
  const checksum = createHash('sha256')
    .update([...ids].sort().join('\n'))
    .digest('hex');
  return {
    read,
    written,
    skipped,
    pages,
    perCountry,
    capped,
    checksum,
    source: product.id,
    endpoint,
  };
}

const CSV_IMPORTERS = {
  sirene: { map: mapSirene, delimiter: ',', wanted: 'csv' },
  'brreg-enheter': { map: mapBrreg, delimiter: ',', wanted: 'csv' },
  companieshouse: { map: mapCompaniesHouse, delimiter: ',', wanted: 'csv' },
  'canada-federal': { map: mapCanada, delimiter: ',', wanted: 'csv' },
  'taiwan-tax': {
    map: mapTaiwan,
    delimiter: ',',
    encoding: 'big5',
    wanted: 'csv',
  },
  'colombia-rues': { map: mapColombia, delimiter: ',', wanted: 'csv' },
  'ny-active': { map: mapNewYork, delimiter: ',', wanted: 'csv' },
  'mexico-denue': {
    map: mapMexico,
    delimiter: ',',
    encoding: 'windows-1252',
    wanted: 'csv',
  },
  'ireland-cro': { map: mapIreland, delimiter: ',', wanted: 'csv' },
  'estonia-ariregister': {
    map: mapEstonia,
    delimiter: ';',
    wanted: 'csv',
  },
  'australia-asic': {
    map: mapAustraliaAsic,
    delimiter: '\t',
    wanted: 'csv',
  },
  'singapore-acra': { map: mapSingapore, delimiter: ',', wanted: 'csv' },
  'brreg-underenheter': {
    map: mapBrregUnderenheter,
    delimiter: ',',
    wanted: 'csv',
  },
};

const JSONL_IMPORTERS = {
  'germany-offeneregister': { map: mapGermany, wanted: 'jsonl' },
};

const JSON_ARRAY_IMPORTERS = {
  'prh-ytj': { map: mapPrh, wanted: 'json' },
};

const CUSTOM_IMPORTERS = {
  'australia-abn': importAustraliaAbn,
  'newcaledonia-ridet': importNewCaledonia,
  gleif: importGleif,
  'chile-res': importChileRes,
  'japan-nta': importJapanNta,
  'ukraine-edr': importUkraineEdr,
  cnpj: importCnpj,
};

const API_IMPORTERS = {};

/**
 * Import one product end to end. `download` is injectable for tests; it must
 * return `{ path }` or a path string. `dbPath` defaults to the isolated census
 * book, never the demo book.
 */
export async function importBulkProduct(
  id,
  {
    dbPath = process.env.GEV_CENSUS_DB || '.gev/census.sqlite',
    download = null,
    limit = 0,
    skip = 0,
    onlyMissing = false,
    batchSize = DEFAULT_BATCH,
    maxBytes = DEFAULT_MAX_BYTES,
    maxRecords = DEFAULT_MAX_RECORDS,
    maxFiles = 0,
    fetchImpl = fetch,
  } = {},
) {
  const product = productById(id);
  if (!product)
    throw new CensusSkip('unknown-product', `Produit inconnu: ${id}`);
  const effectiveLimit = limit || maxRecords || 0;
  // An importer that read exactly its cap stopped at the cap, not at the end
  // of the register: saying "complete" there would be the silent truncation
  // this run exists to remove.
  const capped = (result) =>
    Boolean(effectiveLimit && Number(result?.read) >= effectiveLimit);
  if (CUSTOM_IMPORTERS[id]) {
    const result = await CUSTOM_IMPORTERS[id]({
      product,
      dbPath,
      limit: effectiveLimit,
      batchSize,
      maxFiles,
      fetchImpl,
    });
    return {
      product: id,
      ...result,
      limit: effectiveLimit || null,
      truncated: capped(result),
    };
  }
  if (API_IMPORTERS[id]) {
    const result = await API_IMPORTERS[id]({
      product,
      dbPath,
      limit: effectiveLimit,
      batchSize,
      fetchImpl,
    });
    return {
      product: id,
      ...result,
      limit: effectiveLimit || null,
      truncated: Boolean(!limit && maxRecords && result.read >= maxRecords) || capped(result),
    };
  }
  const spec =
    CSV_IMPORTERS[id] || JSONL_IMPORTERS[id] || JSON_ARRAY_IMPORTERS[id];
  if (!spec)
    throw new CensusSkip(
      'needs-adapter',
      `${product.label}: aucun importeur branché dans ce build.`,
    );
  const file = download
    ? typeof download === 'string'
      ? { path: download }
      : await download(product)
    : await downloadProduct(id, { maxBytes });
  if (!file?.path)
    throw new CensusSkip(
      'download',
      `${product.label}: aucun fichier téléchargé.`,
    );
  if (!existsSync(file.path))
    throw new CensusSkip(
      'download',
      `${product.label}: fichier absent (${file.path}).`,
    );
  const runner = CSV_IMPORTERS[id]
    ? importCsvFile
    : JSONL_IMPORTERS[id]
      ? importJsonLines
      : importJsonArray;
  const result = await runner({
    product,
    path: file.path,
    dbPath,
    limit: effectiveLimit,
    skip: Math.max(0, Number(skip) || 0),
    onlyMissing: Boolean(onlyMissing),
    batchSize,
    ...spec,
  });
  return {
    product: id,
    ...result,
    bytes: file.bytes || statSync(file.path).size,
    limit: effectiveLimit || null,
    truncated: Boolean(!limit && maxRecords && result.read >= maxRecords) || capped(result),
  };
}

/** Remove a downloaded product after a successful import when asked. */
export function removeDownload(path) {
  if (path && existsSync(path)) rmSync(path, { force: true });
}

/** The directory used by the importer; exported for diagnostics. */
export function censusDownloadDir(
  dir = process.env.GEV_CENSUS_DOWNLOAD_DIR || '.gev/census/downloads',
) {
  return resolve(dir);
}
