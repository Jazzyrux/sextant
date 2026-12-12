/**
 * data.gouv.fr — le portail français, lu par son API, pas par CKAN.
 *
 * Le portail national n'est pas un CKAN : `/api/3/action/package_search`
 * répond 404. Son API propre est `/api/1/datasets/` (JSON paginé par `page`,
 * pas par `start`). Ce module ne recense rien : il traduit une page réelle en
 * la forme `package_search` que le balayage générique attend déjà, pour que le
 * recensement, le compactage et la file restent une seule version de code.
 *
 * Ce qu'il refuse de faire : compléter un champ absent. Une licence inconnue
 * reste le code brut du portail, une organisation absente reste `null`, une
 * couverture géographique non publiée reste `null`.
 */

/** Libellés des licences réellement rencontrées dans l'API. */
const LICENCE_LABELS = Object.freeze({
  lov2: 'Licence Ouverte 2.0',
  'fr-lo': 'Licence Ouverte 1.0 (fr-lo)',
  'cc-by': 'CC BY',
  'cc-by-sa': 'CC BY-SA',
  'cc-by-nc': 'CC BY-NC',
  odbl: 'ODbL',
  'odc-odbl': 'ODbL',
  pddl: 'PDDL',
  other: 'Autre licence',
});

/** Les clés d'extras qui décrivent un lieu, jamais le reste. */
const LOCATION_EXTRA_KEY =
  /spatial|geo|location|country|region|city|commune|municip|coverage|bbox|lat|lon|place|territ|departement|iris|code_insee/i;

/**
 * L'URL d'une page. `start` reste le curseur du recensement (un décalage en
 * lignes) ; data.gouv.fr attend un numéro de page, calculé depuis ce décalage.
 */
export function datagouvPageUrl(base, start = 0, rows = 1000) {
  const size = Math.max(1, Number(rows) || 1000);
  const page = Math.floor(Math.max(0, Number(start) || 0) / size) + 1;
  const clean = String(base || '').replace(/\/+$/, '');
  const url = new URL(`${clean}/api/1/datasets/`);
  url.searchParams.set('page_size', String(size));
  url.searchParams.set('page', String(page));
  return url.href;
}

function textOrNull(value, limit = 2000) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text.slice(0, limit) : null;
}

function extrasOf(dataset) {
  const rows = [];
  const extras = dataset?.extras;
  if (Array.isArray(extras)) {
    for (const entry of extras) {
      const key = textOrNull(entry?.key, 120);
      const value = textOrNull(entry?.value, 500);
      if (key && value && LOCATION_EXTRA_KEY.test(key)) rows.push({ key, value });
    }
  } else if (extras && typeof extras === 'object') {
    for (const [key, value] of Object.entries(extras)) {
      const text = textOrNull(value, 500);
      if (text && LOCATION_EXTRA_KEY.test(key)) rows.push({ key, value: text });
    }
  }
  for (const tag of Array.isArray(dataset?.tags) ? dataset.tags : []) {
    const name = textOrNull(tag?.name ?? tag, 80);
    if (name && LOCATION_EXTRA_KEY.test(name) && !rows.some((row) => row.value === name))
      rows.push({ key: 'tag', value: name });
  }
  return rows;
}

function spatialOf(dataset, extras) {
  const coverage = extras.find((row) => row.key === 'geographic_coverage');
  if (coverage) return coverage.value;
  const zones = dataset?.spatial?.zones;
  if (Array.isArray(zones) && zones.length)
    return zones.map((zone) => String(zone)).join(', ').slice(0, 1200);
  const level = textOrNull(dataset?.spatial?.granularity, 200);
  return level;
}

function resourcesOf(dataset) {
  return (Array.isArray(dataset?.resources) ? dataset.resources : []).map(
    (resource) => ({
      id: resource?.id || null,
      name: textOrNull(resource?.title || resource?.name, 300),
      title: textOrNull(resource?.title, 300),
      format: textOrNull(resource?.format, 60),
      url: resource?.url ? String(resource.url).slice(0, 2000) : null,
      last_modified: textOrNull(resource?.last_modified, 60),
      size: Number.isFinite(Number(resource?.filesize))
        ? Number(resource.filesize)
        : null,
      datastore_active: false,
    }),
  );
}

/** Un jeu data.gouv.fr, traduit au nom de champ CKAN. */
export function datagouvDataset(dataset) {
  const licence = textOrNull(dataset?.license, 120);
  const extras = extrasOf(dataset);
  const organization = dataset?.organization;
  return {
    id: textOrNull(dataset?.id, 200),
    name: textOrNull(dataset?.slug || dataset?.id, 200),
    title: textOrNull(dataset?.title, 300),
    organization: organization
      ? {
          title: textOrNull(organization.title || organization.name, 200),
          name: textOrNull(organization.name || organization.id, 200),
        }
      : null,
    license_id: licence,
    license_title: licence ? LICENCE_LABELS[licence] || licence : null,
    metadata_modified: textOrNull(
      dataset?.last_modified || dataset?.last_update,
      60,
    ),
    notes: textOrNull(dataset?.description, 2000),
    spatial: spatialOf(dataset, extras),
    extras,
    resources: resourcesOf(dataset),
  };
}

/**
 * Une page de l'API, traduite en réponse `package_search` : `result.count`
 * est le total annoncé par le portail, `result.results` les jeux de la page.
 */
export function datagouvPage(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  const total = Number(body?.total);
  return {
    success: true,
    result: {
      count: Number.isFinite(total) ? total : null,
      results: rows.map(datagouvDataset),
    },
  };
}
