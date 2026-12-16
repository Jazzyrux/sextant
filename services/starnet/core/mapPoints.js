/**
 * StarNet's map layer: every office, army carrier and entity the service holds,
 * as one point with a basis and a place-sheet payload.
 *
 * The service never invents a position. A coordinate is either read from a
 * repository source or derived from a documented ensemble (register centres,
 * reference cities, or a Natural Earth country polygon), and the derivation is
 * written into the point (`positionEstimated`, `positionBasis`, `positionNote`).
 */

import { join } from 'node:path';
import { readJson } from '../../shared/readers.js';
import { CITIES } from '../agents/sectors.js';
import { CITY_REFERENCE } from '../intel/reference.js';
import { OFFICES, officeStatuses } from './offices.js';
import { armyRoster, registerDirectory } from './registry.js';

export const STARNET_MAP_VERSION = 1;

function round5(value) {
  return Number(Number(value).toFixed(5));
}

function average(items) {
  const located = (items || []).filter(
    (item) => Number.isFinite(item?.lat) && Number.isFinite(item?.lon),
  );
  if (!located.length) return null;
  return {
    lat: round5(located.reduce((sum, item) => sum + item.lat, 0) / located.length),
    lon: round5(located.reduce((sum, item) => sum + item.lon, 0) / located.length),
  };
}

function normalizeName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Centroid of the largest outer ring of a Polygon or MultiPolygon.
 * Coordinates in the Natural Earth file are [lon, lat].
 */
export function polygonCentroid(geometry) {
  const polygons =
    geometry?.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry?.type === 'MultiPolygon'
        ? geometry.coordinates
        : [];
  let best = null;
  for (const polygon of polygons) {
    const outer = polygon?.[0];
    if (!Array.isArray(outer) || outer.length < 3) continue;
    let sum = 0;
    let cx = 0;
    let cy = 0;
    for (let index = 0; index < outer.length; index += 1) {
      const [x1, y1] = outer[index];
      const [x2, y2] = outer[(index + 1) % outer.length];
      if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
      const cross = x1 * y2 - x2 * y1;
      sum += cross;
      cx += (x1 + x2) * cross;
      cy += (y1 + y2) * cross;
    }
    if (Math.abs(sum) < 1e-12) continue;
    const candidate = {
      lat: cy / (3 * sum),
      lon: cx / (3 * sum),
      area: Math.abs(sum / 2),
    };
    if (
      Number.isFinite(candidate.lat) &&
      Number.isFinite(candidate.lon) &&
      (!best || candidate.area > best.area)
    )
      best = candidate;
  }
  return best
    ? { lat: round5(Math.max(-90, Math.min(90, best.lat))), lon: round5(best.lon) }
    : null;
}

let countriesCache = null;

function loadCountries(root) {
  const file = join(root, 'public', 'data', 'natural-earth', 'countries-10m.json');
  if (countriesCache?.file === file && Date.now() - countriesCache.at < 60_000)
    return countriesCache.countries;
  const data = readJson(file, null);
  const countries = Array.isArray(data?.countries) ? data.countries : [];
  countriesCache = { file, at: Date.now(), countries };
  return countries;
}

function regionName(iso2) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(
      String(iso2 || '').toUpperCase(),
    );
  } catch {
    return null;
  }
}

function officePosition(office, context) {
  if (office.id === 'acquisition')
    return {
      coords: context.registers,
      basis: 'register-directory-centroid',
      note: `Aucune implantation dans le dépôt : point dérivé au centroïde des ${context.directory.located} centres pays de WORLD_REGISTERS (services/starnet/agents/worldRegisters.js).`,
      source: 'services/starnet/agents/worldRegisters.js',
    };
  if (office.id === 'source')
    return {
      coords: context.coverage || context.registers,
      basis: context.coverage
        ? 'coverage-registers-centroid'
        : 'register-directory-centroid',
      note: context.coverage
        ? `Aucune implantation dans le dépôt : point dérivé au centroïde des ${context.matchedSources.length} sources de docs/dataset-coverage.json appariées à un registre national.`
        : 'Aucune implantation ni source appariée : point dérivé au centroïde des registres du dépôt.',
      source: 'docs/dataset-coverage.json',
    };
  if (office.id === 'nuit')
    return {
      coords: context.referenceCities || context.cities,
      basis: context.referenceCities
        ? 'reference-cities-centroid'
        : 'city-gazetteer-centroid',
      note: `Aucune implantation dans le dépôt : point dérivé au centroïde des ${context.referenceCityCount} villes de référence (services/starnet/intel/reference.js).`,
      source: 'services/starnet/intel/reference.js',
    };
  return {
    coords: context.cities,
    basis: 'city-gazetteer-centroid',
    note: `Bureau déclaré sans implantation dans le dépôt : point dérivé au centroïde des ${CITIES.length} villes du référentiel CITIES (services/starnet/agents/sectors.js).`,
    source: 'services/starnet/agents/sectors.js',
  };
}

/**
 * @param {{root?: string, env?: Record<string, string | undefined>}} [options]
 */
export function mapPoints({ root = process.cwd(), env = process.env } = {}) {
  const directory = registerDirectory();
  const offices = officeStatuses({ root });
  const army = armyRoster({ root });
  const coverage = readJson(join(root, 'docs', 'dataset-coverage.json'), null);
  const coverageSources = Array.isArray(coverage?.sources) ? coverage.sources : [];
  const registerByCountry = new Map(
    directory.items.map((row) => [row.country, row]),
  );
  const matchedSources = coverageSources.filter((source) =>
    registerByCountry.has(String(source?.country || '').toUpperCase()),
  );
  const unmatchedSources = coverageSources.length - matchedSources.length;

  // Reference cities: every key of CITY_REFERENCE must exist in the gazetteer.
  const cityByName = new Map(CITIES.map((city) => [city.name, city]));
  const referenceCities = Object.keys(CITY_REFERENCE)
    .map((name) => cityByName.get(name))
    .filter(Boolean);

  const context = {
    directory,
    registers: average(directory.items),
    coverage: average(
      matchedSources.map((source) =>
        registerByCountry.get(String(source.country).toUpperCase()),
      ),
    ),
    matchedSources,
    referenceCities: average(referenceCities),
    referenceCityCount: referenceCities.length,
    cities: average(CITIES),
  };

  const blockers = [];
  const points = [];

  // 1. Offices — one point each, derived from the repository ensemble they read.
  const officeById = new Map(offices.map((office) => [office.id, office]));
  const officePoints = [];
  for (const office of OFFICES) {
    const status = officeById.get(office.id);
    const position = officePosition(office, context);
    if (!position.coords) {
      blockers.push({
        count: 1,
        source: position.source,
        reason: `Bureau ${office.id} : aucune coordonnée source ni centroïde calculable.`,
      });
      continue;
    }
    officePoints.push({
      category: 'office',
      entityKind: 'office',
      entityId: `office:${office.id}`,
      officeId: office.id,
      name: office.label,
      glyph: office.glyph,
      description: `${office.mission} Statut ${status?.status || 'inconnu'} · ${status?.modulesPresent ?? 0}/${status?.modulesDeclared ?? 0} modules présents · ${status?.blockers?.length ?? 0} blocage(s) d’état.`,
      lat: position.coords.lat,
      lon: position.coords.lon,
      positionEstimated: true,
      positionBasis: position.basis,
      positionNote: position.note,
      derived: true,
      source: position.source,
      sourceName: 'StarNet — bureaux',
      provider: 'StarNet — bureaux',
      officeStatus: status?.status || null,
      modulesPresent: status?.modulesPresent ?? 0,
      modulesDeclared: status?.modulesDeclared ?? 0,
      stateBlockers: status?.blockers?.length ?? 0,
    });
  }
  for (const office of offices)
    for (const blocker of office.blockers || [])
      blockers.push({ ...blocker, category: 'office', officeId: office.id });
  points.push(...officePoints);

  // 2. Entities — real transcribed entities, located by their own coordinates,
  //    the country polygon, or the register directory; never guessed.
  const entitiesData = readJson(
    join(root, 'services', 'registers', 'data', 'entities.json'),
    null,
  );
  const entityRows = Array.isArray(entitiesData?.entities)
    ? entitiesData.entities
    : [];
  const entityBlockers = [];
  const entityPoints = [];
  if (!entitiesData)
    blockers.push({
      count: 0,
      source: 'services/registers/data/entities.json',
      reason: '0 entité lue : fichier absent ou illisible.',
    });
  for (const entity of entityRows) {
    const sourceIds = Array.isArray(entity?.provenance?.source_ids)
      ? entity.provenance.source_ids.join(', ')
      : null;
    let lat = null;
    let lon = null;
    let basis = null;
    let note = null;
    let positionSource = 'services/registers/data/entities.json';
    if (
      entity?.lat != null &&
      entity?.lon != null &&
      Number.isFinite(Number(entity.lat)) &&
      Number.isFinite(Number(entity.lon))
    ) {
      lat = Number(entity.lat);
      lon = Number(entity.lon);
      basis = 'entity-coordinate';
      note = 'Coordonnées portées par la fiche d’entité elle-même.';
    } else {
      const iso2 = String(entity?.iso2 || '').toUpperCase();
      const name = regionName(iso2);
      const country = name
        ? loadCountries(root).find(
            (row) => normalizeName(row?.name) === normalizeName(name),
          )
        : null;
      const centroid = country ? polygonCentroid(country.geometry) : null;
      if (centroid) {
        lat = centroid.lat;
        lon = centroid.lon;
        basis = 'polygon-centroid';
        note = `Aucune coordonnée propre dans la fiche : centroïde du polygone principal ${country.name} (iso ${country.iso || 'inconnu'}) dans Natural Earth 1:10m (public/data/natural-earth/countries-10m.json). Point représentatif du pays, pas du siège de l’entité.`;
        positionSource =
          'services/registers/data/entities.json + public/data/natural-earth/countries-10m.json';
      } else {
        const register = registerByCountry.get(iso2);
        if (register) {
          lat = register.lat;
          lon = register.lon;
          basis = 'register-directory';
          note = `Aucune coordonnée propre ni polygone pays : point dérivé au centre pays de WORLD_REGISTERS pour ${iso2}. Point de couverture, pas le siège de l'entité.`;
          positionSource = 'services/starnet/agents/worldRegisters.js';
        }
      }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      entityBlockers.push({
        count: 1,
        source: 'services/registers/data/entities.json',
        reason: `Entité ${entity?.id || 'inconnue'} sans coordonnées, sans polygone pays mappable (iso2 ${entity?.iso2 || 'absent'}) et sans registre de repli : aucun point.`,
      });
      continue;
    }
    entityPoints.push({
      category: 'entity',
      entityKind: 'entity',
      entityId: entity.id,
      name: entity.name,
      description: `Entité réelle transcrite (${entity.state || 'état inconnu'}) · source ${sourceIds || '—'} · affirmation ${entity.provenance?.claim_id || '—'}.${Array.isArray(entity.limits) && entity.limits[0] ? ` ${entity.limits[0]}` : ''}`,
      country: entity.iso2 || null,
      registerNumber: entity.register_number || null,
      taxId: entity.tax_id || null,
      state: entity.state || null,
      provenanceChain: entity.provenance?.chain || null,
      provenanceDossier: entity.provenance?.dossier || null,
      claimId: entity.provenance?.claim_id || null,
      provenanceSourceIds: sourceIds,
      testedAt: entity.provenance?.tested_at || null,
      lat,
      lon,
      positionEstimated: basis !== 'entity-coordinate',
      positionBasis: basis,
      positionNote: note,
      derived: basis !== 'entity-coordinate',
      source: 'services/registers/data/entities.json',
      positionSource,
      sourceName: 'StarNet — entités réelles',
      provider: 'StarNet — entités réelles',
      sourceUrl:
        typeof entity.provenance?.source_url === 'string' &&
        /^https?:\/\//i.test(entity.provenance.source_url)
          ? entity.provenance.source_url
          : null,
    });
  }
  blockers.push(...entityBlockers);
  points.push(...entityPoints);

  // 3. Armies — the register directory from the repository: one coverage
  //    point per jurisdiction. Persisted army state is reported as a blocker.
  const armyPoints = directory.items.map((row) => ({
    category: 'army',
    entityKind: 'register',
    entityId: row.id,
    country: row.country,
    name: row.name,
    description: `Registre national ${row.register || '—'} · ${row.operator || 'opérateur inconnu'} · accès ${row.access || 'non classé'}. Point de couverture du registre, pas une entreprise.`,
    register: row.register,
    operator: row.operator,
    access: row.access,
    lat: row.lat,
    lon: row.lon,
    positionEstimated: true,
    positionBasis: 'register-directory',
    positionNote: row.positionNote,
    derived: true,
    source: 'services/starnet/agents/worldRegisters.js',
    sourceName: 'StarNet — registre des pays',
    provider: 'StarNet — registres',
    sourceUrl: row.url,
  }));
  for (const blocker of army.blockers || [])
    blockers.push({ ...blocker, category: 'army' });
  points.push(...armyPoints);

  // 4. Intel — the 33 reference cities are StarNet's comparison entities.
  const intelPoints = [];
  for (const [name, city] of cityByName) {
    if (!Object.hasOwn(CITY_REFERENCE, name)) continue;
    intelPoints.push({
      category: 'intel',
      entityKind: 'intel-city',
      entityId: `intel:city:${name}`,
      name,
      country: city.country,
      description:
        'Ville de comparaison StarNet issue des séries de référence du dépôt ; aucune observation réelle n’est portée par ce point sans fiche du carnet.',
      referenceCity: name,
      lat: city.lat,
      lon: city.lon,
      positionEstimated: false,
      positionBasis: 'city-gazetteer',
      positionNote:
        'Coordonnées de la ville dans le référentiel CITIES (services/starnet/agents/sectors.js) ; point de comparaison, pas une observation du carnet.',
      derived: false,
      source: 'services/starnet/intel/reference.js',
      sourceName: 'StarNet — intel (villes de référence)',
      provider: 'StarNet — intel',
    });
  }
  if (unmatchedSources > 0)
    blockers.push({
      count: unmatchedSources,
      source: 'docs/dataset-coverage.json',
      reason: `${unmatchedSources} sources sans pays mappable dans WORLD_REGISTERS (country null ou world) : aucun point dérivé, aucun point inventé.`,
      category: 'coverage',
    });
  if (!coverage)
    blockers.push({
      count: 0,
      source: 'docs/dataset-coverage.json',
      reason: '0 source de couverture lue : fichier absent ou illisible.',
      category: 'coverage',
    });
  blockers.push({
    count: 0,
    source: env.GEV_BUSINESS_DB || '.gev/business.sqlite',
    reason:
      '0 fiche réelle observée dans le carnet : les 33 villes servies sont les séries de référence du dépôt, pas des observations.',
    category: 'intel',
  });
  points.push(...intelPoints);

  const count = (rows) => ({
    total: rows.length,
    located: rows.filter(
      (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
    ).length,
  });
  const categories = {
    offices: {
      ...count(officePoints),
      source: 'services/starnet/core/offices.js',
      positionBasis: 'centroïde d’un ensemble réel du dépôt',
    },
    armies: {
      ...count(armyPoints),
      source: 'services/starnet/agents/worldRegisters.js',
      positionBasis: 'register-directory',
    },
    entities: {
      ...count(entityPoints),
      source: 'services/registers/data/entities.json',
      unlocated: entityBlockers.reduce((sum, row) => sum + (row.count || 0), 0),
    },
    intel: {
      ...count(intelPoints),
      source: 'services/starnet/intel/reference.js',
      positionBasis: 'city-gazetteer',
    },
  };
  const located = points.filter(
    (row) => Number.isFinite(row.lat) && Number.isFinite(row.lon),
  ).length;
  return {
    version: STARNET_MAP_VERSION,
    asOf: new Date().toISOString(),
    source: 'services/starnet/core/mapPoints.js',
    rule: 'Chaque point porte lat, lon, positionEstimated et positionBasis ; aucune coordonnée n’est saisie à la main, chaque point dérivé nomme son ensemble source.',
    totals: {
      points: points.length,
      located,
      unlocated: points.length - located,
      categories: Object.keys(categories).length,
    },
    categories,
    layer: { id: 'starnet', label: 'StarNet', color: '#8ff0d0', alpha: 0.95 },
    blockers,
    points,
  };
}
