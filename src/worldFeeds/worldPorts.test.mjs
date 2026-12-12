/**
 * Ports mondiaux : le World Port Index (NGA) pose un point par port publié.
 *
 * La source répond en Web Mercator ; la requête demande `outSR=4326`, donc
 * latitude et longitude arrivent déjà écrites, et rien n'est reprojeté. Un port
 * que la source publie sans géométrie ne pose aucun point, et la fiche le
 * compte. Un relevé qui ne couvre pas le total publié est une erreur.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorldPorts } from './readers.mjs';
import { worldEntry } from './registry.mjs';
import {
  WORLD_PORTS_ENTRY,
  PORTS_PAGE_SIZE,
  portCountUrl,
  portPageUrl,
} from './layers/worldPorts.mjs';

const port = (x, y, main, region, alternate) => ({
  geometry: x === null ? null : { x, y },
  attributes: {
    World_Port_Index_Number: 1,
    Region_Name: region,
    Main_Port_Name: main,
    Alternate_Port_Name: alternate,
  },
});

const page = (...features) => ({ features });

test('the layer is live, and its label is translated for the page', async () => {
  // Dynamic import: the boundary check bundles static graph only.
  const { default: overrides } = await import('../i18n/overrides.json', {
    with: { type: 'json' },
  });
  const entry = worldEntry(WORLD_PORTS_ENTRY.id);
  assert.equal(entry.access, 'live');
  assert.equal(entry.reader, 'arcgis-ports');
  assert.equal(entry.license, 'U.S. Public Domain (NGA)');
  assert.match(entry.sourceUrl, /^https:\/\/services2\.arcgis\.com\//);
  for (const locale of Object.keys(overrides))
    assert.ok(overrides[locale]['World ports'], `${locale}: libellé`);
});

test('a page asks for WGS 84 coordinates, 2 000 objects at most', () => {
  const first = new URL(portPageUrl(WORLD_PORTS_ENTRY, 0));
  assert.equal(first.searchParams.get('outSR'), '4326');
  assert.equal(first.searchParams.get('returnGeometry'), 'true');
  assert.equal(first.searchParams.get('resultOffset'), '0');
  assert.ok(
    Number(first.searchParams.get('resultRecordCount')) <= PORTS_PAGE_SIZE,
  );
  assert.match(first.searchParams.get('outFields'), /Main_Port_Name/);
  const next = new URL(portPageUrl(WORLD_PORTS_ENTRY, 2000));
  assert.equal(next.searchParams.get('resultOffset'), '2000');
  // Le total vient de la source, pas d'un nombre écrit ici.
  assert.equal(
    new URL(portCountUrl(WORLD_PORTS_ENTRY)).searchParams.get(
      'returnCountOnly',
    ),
    'true',
  );
});

test('a port published with coordinates is a point, at the source position', () => {
  const result = readWorldPorts(
    [
      page(port(-74.25, 40.53, 'Maurer', 'United States E Coast -- 6585')),
      page(port(50, -13.35, 'Iharana', 'Madagascar -- 47350', 'Vohémar')),
    ],
    { total: 2, readAt: '2026-12-12T10:00:00.000Z' },
  );
  assert.equal(result.count, 2);
  assert.equal(result.points.length, 2);
  assert.deepEqual(
    { lon: result.points[0].lon, lat: result.points[0].lat },
    { lon: -74.25, lat: 40.53 },
  );
  assert.equal(result.points[0].title, 'Maurer');
  assert.match(
    result.points[0].meta,
    /point de la source|position : World Port Index/,
  );
  assert.equal(result.meta['Ports publiés'], '2');
  assert.equal(result.meta['Ports posés'], '2');
  assert.equal(result.meta['Ports sans coordonnée'], '0');
  assert.equal(result.meta['Date de lecture'], '2026-12-12T10:00:00.000Z');
  assert.equal(result.meta.Licence, 'U.S. Public Domain (NGA)');
  assert.match(result.meta.Position, /non dérivé/);
});

test('a port without a coordinate poses no point, and is counted', () => {
  const result = readWorldPorts(
    [
      page(port(2.35, 48.85, 'Rouen', 'France')),
      page(port(null, null, 'Port sans position', 'Inconnu')),
    ],
    { total: 2 },
  );
  assert.equal(result.count, 1);
  assert.equal(result.points.length, 1);
  // As many points as ports placed: the placed ones only.
  assert.equal(result.meta['Ports posés'], '1');
  assert.equal(result.meta['Ports sans coordonnée'], '1');
  assert.ok(result.points.every((row) => row.title !== 'Port sans position'));
});

test('a read that does not cover the published total is a named error', () => {
  assert.throws(
    () =>
      readWorldPorts([page(port(2.35, 48.85, 'Rouen', 'France'))], {
        total: 3807,
      }),
    /1 ports lus sur 3807 publies/,
  );
  assert.throws(
    () => readWorldPorts([{ features: undefined }], { total: 1 }),
    /features/,
  );
  assert.throws(() => readWorldPorts([page()], {}), /compte publie absent/);
});
