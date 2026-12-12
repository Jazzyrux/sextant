/** Une couche Wikidata pose un point par objet avec `P625`, et dit le total. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readWikidataCounted } from './readers.mjs';
import { BASES_ENTRY } from './layers/bases.mjs';
import { SPACEPORTS_WIKIDATA_ENTRY } from './layers/spaceportsWikidata.mjs';
import { CENTRAL_BANKS_ENTRY } from './layers/centralBanks.mjs';
import { FINANCIAL_CENTERS_ENTRY } from './layers/financialCenters.mjs';
import { NUCLEAR_PLANTS_ENTRY } from './layers/nuclearPlants.mjs';
import { ACCELERATORS_ENTRY } from './layers/accelerators.mjs';
import { STARTUP_HUBS_ENTRY } from './layers/startupHubs.mjs';
import { TRADE_ROUTES_ENTRY } from './layers/tradeRoutes.mjs';
import { WATERWAYS_ENTRY } from './layers/waterways.mjs';

const place = (label, coord, note) => ({
  label: { value: label },
  coord: { value: `Point(${coord})` },
  ...(note ? { note: { value: note } } : {}),
});
const doc = (...rows) => ({ results: { bindings: rows } });
const count = (n, g) => ({
  results: { bindings: [{ n: { value: String(n) }, g: { value: String(g) } }] },
});

for (const entry of [
  BASES_ENTRY,
  SPACEPORTS_WIKIDATA_ENTRY,
  CENTRAL_BANKS_ENTRY,
  FINANCIAL_CENTERS_ENTRY,
  NUCLEAR_PLANTS_ENTRY,
  ACCELERATORS_ENTRY,
  STARTUP_HUBS_ENTRY,
  TRADE_ROUTES_ENTRY,
  WATERWAYS_ENTRY,
]) {
  test(`${entry.id}: un point par objet géolocalisé, et le compte publié`, () => {
    const result = readWikidataCounted(
      doc(
        place('Alpha', '2.35 48.85', 'France'),
        place('Beta', '34.9 31.5'),
        // Un objet à 0,0 n'a pas de coordonnée : il ne devient pas un point.
        place('Zero', '0 0'),
      ),
      count(10, 2),
    );
    assert.equal(result.count, 2);
    assert.equal(result.points.length, 2);
    assert.ok(result.points.every((p) => p.lat !== 0 || p.lon !== 0));
    assert.equal(result.meta.Objets, '10');
    assert.equal(result.meta['Avec coordonnées'], '2');
    assert.equal(result.meta['Sans coordonnée'], '8');
    assert.match(result.points[0].title, /Alpha/);
  });
}
