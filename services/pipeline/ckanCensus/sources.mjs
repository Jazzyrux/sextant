/**
 * Les ressources d'un jeu CKAN.
 *
 * Compactage d'un jeu, resolution d'une page de destination, datastore, WFS,
 * ArcGIS, GeoJSON, tableur et CSV : une seule lecture par format.
 *
 * Decoupe de `services/pipeline/ckanCensus.mjs` ; les exports gardent leur nom.
 */
import { classifyResource } from '../ckan.mjs';
import { extractRecords } from '../../shared/records.js';
import { parseCsv, sniffDelimiter } from '../../starnet/agents/countryMacroIntegration.js';
import { CKAN_PORTAL_COUNTRY, FETCH_TIMEOUT_MS, actionBaseFor, finite, packageUrl, textOf, titleOf } from './schema.mjs';
import { fetchJson, fetchText } from './fetchers.mjs';
import { collectGeojsonFeatures, geojsonRecords, gmlRecords, officialPlacePoints, recordPoints } from './geography.mjs';

const LOCATION_WORDS =
  /\b(popul|habit|population|census|recensement|recensement|municip|commune|city|town|county|district|region|province|state|postcode|zip|code postal|local|territ|geo|spatial|address|adresse|locality|localite|suburb|ward|borough|arrondissement|department|departement|oblast|raion|hromada|municipio|municipal|prefeitura|estado|provincia|kanton|canton|gemeinde|commune|quartier|cartograph|map)\b/i;
function isArcgis(format, url) {
  return (
    /arcgis|esri/i.test(format || '') ||
    /\/(?:map|feature|image)server(?:\/|$|\?)/i.test(url || '')
  );
}

function resourceKind(resource) {
  const classified = classifyResource(resource);
  if (isArcgis(classified.format, resource?.url)) {
    return { ...classified, kind: 'arcgis', geo: true, service: true };
  }
  return classified;
}

function isHtmlBody(buffer) {
  const head = Buffer.from(buffer || []).subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<head>');
}

function isCkanLanding(url) {
  try {
    const parsed = new URL(String(url || ''));
    return /\/dataset\//i.test(parsed.pathname) &&
      !/\.(?:csv|tsv|xlsx?|ods|json|geojson|kml|kmz|zip|gz)(?:$|[?#])/i.test(parsed.pathname + parsed.search);
  } catch {
    return false;
  }
}

const RESOLVED_RESOURCE_CACHE = new Map();

/**
 * A CKAN `/dataset/.../resource/...` URL is a landing page, not a file. Ask
 * the portal's own package_show for the download URL of the same resource
 * before giving up on it. The result is cached for the process: two resources
 * of one package share one API call.
 */
async function resolveCkanResource(dataset, portal, resource, { fetchImpl, timeoutMs }) {
  if (!resource?.url || !isCkanLanding(resource.url)) return resource;
  const base = portal?.base || dataset.portalBase || dataset.base;
  const packageId = dataset.packageId || dataset.package_id;
  if (!base || !packageId) return resource;
  const key = `${String(base).replace(/\/+$/, '')}|${packageId}`;
  let entries = RESOLVED_RESOURCE_CACHE.get(key);
  if (!entries) {
    try {
      const payload = await fetchJson(
        `${actionBaseFor(base)}/package_show?id=${encodeURIComponent(packageId)}`,
        { fetchImpl, timeoutMs, attempts: 1 },
      );
      entries = Array.isArray(payload?.result?.resources) ? payload.result.resources : [];
      RESOLVED_RESOURCE_CACHE.set(key, entries);
    } catch {
      entries = [];
    }
  }
  const matched =
    entries.find((entry) => resource.id && String(entry?.id) === String(resource.id)) ||
    entries.find((entry) => entry?.url && String(entry.url) === String(resource.url)) ||
    null;
  if (!matched?.url) return resource;
  return {
    ...resource,
    ...resourceKind(matched),
    id: resource.id || matched.id || null,
    name: resource.name || matched.name || resource.name,
    format: matched.format || resource.format,
    datastore: Boolean(matched.datastore_active),
    url: String(matched.url),
  };
}

function compactResource(resource) {
  const classification = resourceKind(resource);
  return {
    id: resource?.id || null,
    name: textOf(resource?.name || resource?.id, 160) || null,
    format: classification.format || null,
    kind: classification.kind,
    datastore: Boolean(classification.datastore),
    geo: Boolean(classification.geo),
    service: Boolean(classification.service),
    url: resource?.url ? String(resource.url).slice(0, 2000) : null,
    size: finite(resource?.size),
  };
}

function priorityOf({ resources, spatial, text }) {
  const kinds = new Set(resources.map((resource) => resource.kind));
  let priority = 0;
  if (kinds.has('geojson')) priority = 100;
  else if (kinds.has('kml')) priority = 95;
  else if (kinds.has('arcgis') || kinds.has('wfs')) priority = 90;
  else if (resources.some((resource) => resource.datastore)) priority = 85;
  else if (kinds.has('tabular')) priority = 75;
  else if (kinds.has('json') || kinds.has('api')) priority = 70;
  else if (kinds.has('archive')) priority = 45;
  else if (kinds.has('raster')) priority = 35;
  if (spatial) priority += 25;
  if (LOCATION_WORDS.test(text)) priority += 15;
  if (resources.some((resource) => resource.geo)) priority += 5;
  return priority;
}

/** A package, reduced to what the census can actually use and audit. */
export function compactDataset(portal, dataset) {
  const resources = (Array.isArray(dataset?.resources) ? dataset.resources : [])
    .slice(0, 40)
    .map(compactResource);
  const title = titleOf(dataset);
  const notes = textOf(dataset?.notes, 1200);
  const spatial = textOf(dataset?.spatial, 1200);
  const locationExtras = {};
  for (const extra of Array.isArray(dataset?.extras) ? dataset.extras : []) {
    const key = String(extra?.key || '');
    if (!/spatial|geo|location|country|region|city|commune|municip|coverage|bbox|lat|lon|place|territ|iso/i.test(key))
      continue;
    locationExtras[key] = textOf(extra?.value, 500);
  }
  const formats = [
    ...new Set(resources.map((resource) => resource.format).filter(Boolean)),
  ];
  return {
    id: `${portal.id}:${dataset?.id || dataset?.name || title}`,
    portal: portal.id,
    packageId: dataset?.id || dataset?.name || null,
    name: dataset?.name || null,
    title,
    organization:
      textOf(dataset?.organization?.title || dataset?.organization?.name, 200) ||
      null,
    licence: textOf(dataset?.license_title || dataset?.license_id, 200) || null,
    modified: dataset?.metadata_modified || null,
    url: packageUrl(portal.base, dataset),
    notes,
    spatial,
    extras: locationExtras,
    resources,
    formats,
    priority: priorityOf({ resources, spatial, text: `${title} ${notes}` }),
    country: CKAN_PORTAL_COUNTRY[portal.id] || null,
  };
}

async function readDatastore(portal, resourceId, fetchImpl, timeoutMs = FETCH_TIMEOUT_MS) {
  const url = new URL(`${actionBaseFor(portal.base)}/datastore_search`);
  url.searchParams.set('resource_id', resourceId);
  url.searchParams.set('limit', '2000');
  // Une ressource qui ne répond pas ne mérite pas trois essais : le jeu a
  // d'autres ressources, et chaque attente coûte le tour entier.
  const body = await fetchJson(url.href, { fetchImpl, timeoutMs, attempts: 1 });
  const result = body?.result;
  const records = Array.isArray(result?.records) ? result.records : [];
  return {
    records,
    fields: Array.isArray(result?.fields) ? result.fields.map((field) => field.id) : [],
  };
}

function arcgisQueryUrl(url) {
  const value = String(url || '');
  let base = value.replace(/\/+$/, '');
  if (/\/query\?/i.test(value)) {
    base = value;
  } else if (/\/\d+\/?$/.test(base)) {
    base = `${base}/query`;
  } else if (/\/(?:FeatureServer|MapServer)\/?$/i.test(base)) {
    // A service root still exposes its first layer at /0.
    base = `${base}/0/query`;
  } else {
    return null;
  }
  let urlObject;
  try {
    urlObject = new URL(base);
  } catch {
    return null;
  }
  urlObject.searchParams.set('where', '1=1');
  urlObject.searchParams.set('outFields', '*');
  urlObject.searchParams.set('f', 'geojson');
  urlObject.searchParams.set('resultRecordCount', '1000');
  return urlObject.href;
}

export async function readResource(
  dataset,
  resource,
  { portal, country, gazetteer, fetchImpl, timeoutMs = 45_000 },
) {
  try {
    resource = await resolveCkanResource(dataset, portal, resource, { fetchImpl, timeoutMs });
  } catch {
    // Keep the original URL: package_show can be forbidden while the file works.
  }
  if (resource.datastore && resource.id) {
    try {
      const store = await readDatastore(portal, resource.id, fetchImpl, timeoutMs);
      if (store.records.length) {
        const parsed = recordPoints(
          store.records,
          {
            id: dataset.id,
            country,
            title: dataset.title,
            source: resource.format || 'datastore',
            licence: dataset.licence,
            granularity: 'row',
          },
          gazetteer,
        );
        if (parsed.points.length)
          return { ...parsed, resourceId: resource.id, basis: 'datastore' };
      }
    } catch {
      // A datastore flag can be stale, or the resource can belong to another
      // portal (HTTP 302). The file URL below is still worth one read.
    }
  }
  let kind = resource.kind;
  let format = String(resource.format || '');
  const isWfs =
    kind === 'wfs' ||
    /wfs/i.test(format) ||
    /wfs/i.test(resource.name || '') ||
    /wfs/i.test(resource.url || '');
  if (isWfs) {
    let base;
    try {
      base = new URL(resource.url);
    } catch {
      return { points: [], reason: 'URL WFS illisible', resourceId: resource.id };
    }
    let typeName =
      base.searchParams.get('typeName') || base.searchParams.get('typename') || null;
    if (!typeName) {
      try {
        const caps = new URL(base.href);
        caps.search = '';
        caps.searchParams.set('service', 'WFS');
        caps.searchParams.set('version', '2.0.0');
        caps.searchParams.set('request', 'GetCapabilities');
        const text = (await fetchText(caps.href, { fetchImpl, timeoutMs })).toString('utf8');
        typeName = [...text.matchAll(/<(?:\w+:)?Name>([^<]+)<\/(?:\w+:)?Name>/gi)]
          .map((match) => match[1].trim())
          .find((name) => name && !/^(WFS|GetCapabilities|GetFeature)$/i.test(name));
      } catch (error) {
        return {
          points: [],
          reason: `WFS capacités illisibles : ${String(error?.message || error).slice(0, 120)}`,
          resourceId: resource.id,
        };
      }
    }
    if (!typeName)
      return { points: [], reason: 'WFS sans type de couche annoncé', resourceId: resource.id };
    const featureUrl = new URL(base.href);
    featureUrl.searchParams.set('service', 'WFS');
    featureUrl.searchParams.set('version', '2.0.0');
    featureUrl.searchParams.set('request', 'GetFeature');
    featureUrl.searchParams.set('typeName', typeName);
    featureUrl.searchParams.set('srsName', 'EPSG:4326');
    featureUrl.searchParams.set('count', '500');
    let records = [];
    let lastError = null;
    for (const outputFormat of ['application/json', 'GML3']) {
      try {
        featureUrl.searchParams.set('outputFormat', outputFormat);
        const text = (await fetchText(featureUrl.href, { fetchImpl, timeoutMs })).toString('utf8');
        if (outputFormat === 'application/json') {
          const payload = JSON.parse(text);
          records = geojsonRecords(payload);
        } else {
          records = gmlRecords(text);
        }
        if (records.length) break;
      } catch (error) {
        lastError = error;
      }
    }
    if (records.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || format || 'WFS',
          licence: dataset.licence,
          granularity: 'row',
        },
        null,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'wfs', field: typeName };
    }
    return {
      points: [],
      reason: `WFS ${typeName} sans géométrie exploitable${lastError ? ` : ${String(lastError?.message || lastError).slice(0, 100)}` : ''}`,
      resourceId: resource.id,
    };
  }
  let url = resource.url;
  if (kind === 'arcgis') url = arcgisQueryUrl(url);
  if (!url) return { points: [], reason: 'aucun endpoint lisible', resourceId: resource.id };
  const readable =
    kind === 'geojson' ||
    kind === 'arcgis' ||
    kind === 'kml' ||
    kind === 'tabular' ||
    kind === 'json' ||
    kind === 'api' ||
    /xlsx?|ods|csv|tsv|json|geojson|kml/i.test(format);
  if (!readable)
    return {
      points: [],
      reason: `format ${format || kind} non lu sans extraction dédiée`,
      resourceId: resource.id,
    };
  let body = await fetchText(url, { fetchImpl, timeoutMs });
  if (isHtmlBody(body)) {
    // A file URL can redirect to a landing page. Resolve the package once more
    // from that final page, then retry the real download.
    try {
      const resolved = await resolveCkanResource(
        dataset,
        portal,
        { ...resource, url: String(url) },
        { fetchImpl, timeoutMs },
      );
      if (resolved?.url && resolved.url !== url) {
        resource = resolved;
        kind = resource.kind;
        format = String(resource.format || '');
        url = resolved.url;
        body = await fetchText(url, { fetchImpl, timeoutMs });
      }
    } catch {
      // The HTML page is still reported below as a non-tabular resource.
    }
  }
  if (isHtmlBody(body))
    return { points: [], reason: 'page HTML sans fichier lisible', resourceId: resource.id };
  if (kind === 'geojson' || kind === 'arcgis' || /geojson/i.test(format)) {
    let payload;
    try {
      payload = JSON.parse(body.toString('utf8'));
    } catch {
      return { points: [], reason: 'GeoJSON illisible', resourceId: resource.id };
    }
    const records = geojsonRecords(payload);
    if (!records.length) {
      const properties = [];
      collectGeojsonFeatures(payload, properties);
      const official = await officialPlacePoints(
        properties.map((feature) => feature?.properties || {}),
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'GeoJSON',
          licence: dataset.licence,
        },
        fetchImpl,
      );
      if (official?.points?.length)
        return {
          points: official.points,
          fields: official.fields,
          resourceId: resource.id,
          basis: 'geojson-commune-index',
        };
    }
    if (records.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'GeoJSON',
          licence: dataset.licence,
          granularity: 'row',
        },
        null,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'geojson' };
    }
    return { points: [], reason: 'GeoJSON sans géométrie exploitable', resourceId: resource.id };
  }
  if (kind === 'kml') {
    const text = body.toString('utf8');
    const records = [];
    for (const match of text.matchAll(/<coordinates>\s*([^<]+)<\/coordinates>/gi)) {
      const values = match[1].trim().split(/[,\s]+/).map(Number);
      if (values.length >= 2 && Number.isFinite(values[0]) && Number.isFinite(values[1]))
        records.push({ longitude: values[0], latitude: values[1] });
    }
    if (records.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || 'KML',
          licence: dataset.licence,
          granularity: 'row',
        },
        null,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'kml' };
    }
    return { points: [], reason: 'KML sans coordonnée', resourceId: resource.id };
  }
  if (
    kind === 'xlsx' ||
    kind === 'xls' ||
    /xlsx?|ods|parquet/i.test(resource.format || '') ||
    /\.(?:xlsx?|ods)(?:\.gz)?(?:[?#]|$)/i.test(url)
  ) {
    try {
      // Un tableur de 10 Mo déplie des centaines de Mo en mémoire : la passe
      // entière est tombée en OOM sur un seul fichier (sao-paulo, 13/12).
      if (body.length > 4 * 1024 * 1024)
        return {
          points: [],
          reason: `tableur de ${Math.round(body.length / 1024 / 1024)} Mo au-delà du plafond mémoire`,
          resourceId: resource.id,
        };
      const xlsx = await import('xlsx');
      const workbook = xlsx.read(body, { type: 'buffer', cellDates: false });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const records = xlsx.utils.sheet_to_json(sheet, { defval: null, raw: true });
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || 'tableur',
          licence: dataset.licence,
          granularity: 'row',
        },
        gazetteer,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: 'xlsx' };
      const official = await officialPlacePoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || 'tableur',
          licence: dataset.licence,
        },
        fetchImpl,
      );
      if (official?.points?.length)
        return {
          points: official.points,
          fields: official.fields,
          reason: null,
          resourceId: resource.id,
          basis: 'commune-index',
        };
      return {
        points: [],
        reason:
          [parsed.reason, official?.reason].filter(Boolean).join(' · ') ||
          'tableur sans position',
        resourceId: resource.id,
      };
    } catch (error) {
      return {
        points: [],
        reason: `tableur illisible : ${String(error?.message || error).slice(0, 120)}`,
        resourceId: resource.id,
      };
    }
  }
  if (kind === 'tabular' || kind === 'json' || kind === 'api' || /csv|tsv|json/i.test(resource.format || '')) {
    const text = body.toString('utf8').replace(/^\uFEFF/, '');
    // Une page HTML n'est pas une table : la lire comme un CSV fabriquait des
    // millions de colonnes sur une seule ligne, et bloquait le processus.
    if (/^\s*<(!doctype|html|head|body|div|table)/i.test(text))
      return { points: [], reason: 'page HTML sans fichier lisible', resourceId: resource.id };
    let records = null;
    if (text.trim().startsWith('[') || text.trim().startsWith('{')) {
      try {
        const payload = JSON.parse(text);
        if (payload?.type === 'FeatureCollection' || payload?.type === 'Feature') {
          const geo = geojsonRecords(payload);
          if (geo.length) records = geo;
        } else records = extractRecords(payload);
      } catch {
        return { points: [], reason: 'JSON illisible', resourceId: resource.id };
      }
    } else {
      const rows = parseCsv(text, sniffDelimiter(text));
      if (rows.length >= 2) {
        const [header, ...bodyRows] = rows;
        // Une table de plusieurs millions de colonnes n'est pas une table.
        if (header.length > 512) return { points: [], reason: 'table de forme illisible', resourceId: resource.id };
        records = bodyRows.slice(0, 20_000).map((line) => {
          const record = {};
          header.forEach((column, index) => {
            record[String(column || '').trim() || `col_${index}`] = line[index];
          });
          return record;
        });
      }
    }
    if (records?.length) {
      const parsed = recordPoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'table',
          licence: dataset.licence,
          granularity: 'row',
        },
        gazetteer,
      );
      if (parsed.points.length)
        return { ...parsed, resourceId: resource.id, basis: kind };
      const official = await officialPlacePoints(
        records,
        {
          id: dataset.id,
          country,
          title: dataset.title,
          source: resource.name || resource.format || 'table',
          licence: dataset.licence,
        },
        fetchImpl,
      );
      if (official?.points?.length)
        return {
          points: official.points,
          fields: official.fields,
          reason: null,
          resourceId: resource.id,
          basis: 'commune-index',
        };
      return {
        points: [],
        reason:
          [parsed.reason, official?.reason].filter(Boolean).join(' · ') ||
          'table sans position',
        resourceId: resource.id,
      };
    }
    return { points: [], reason: 'table vide ou non reconnue', resourceId: resource.id };
  }
  return { points: [], reason: `format ${resource.format || resource.kind} non lu`, resourceId: resource.id };
}

export function resourceOrder(resource) {
  if (resource.datastore) return 0;
  if (resource.kind === 'arcgis') return 1;
  if (resource.kind === 'wfs') return 2;
  if (resource.kind === 'geojson') return 3;
  if (resource.kind === 'kml') return 4;
  if (resource.kind === 'tabular' || resource.kind === 'json') return 5;
  if (resource.kind === 'api') return 6;
  return 9;
}
