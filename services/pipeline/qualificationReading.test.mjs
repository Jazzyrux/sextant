/* La lecture d'un flux : la forme vient de la charge, pas du lecteur.
 *
 * Chaque cas rejoue une charge réelle, tronquée comme le Pipeline la garde, et
 * vérifie deux choses : la forme que la lecture établit, et le fait qu'une
 * charge muette reste ouverte avec un motif précis.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ARBITRATE, normaliseFiche } from './domain/qualification.mjs';
import { cadenceFrom, detectShape, ficheFromReading } from './domain/qualificationReading.mjs';
import { createQualificationStore } from './repositories/qualification.mjs';
import { createQualificationService } from './services/qualification.mjs';

const READ_AT = '2026-12-12T00:00:00Z';

function lecture(echantillon, extra = {}) {
  return {
    url: 'https://exemple.test/flux',
    http: 200,
    octets: echantillon.length,
    tronque: false,
    contentType: 'application/json',
    echantillon,
    cadence: null,
    ...extra,
  };
}

const feed = { id: 'flights', label: 'Live Flights', kind: 'feed', access: 'live', licence: 'ODbL' };

test('un flux d’aéronefs est un point par objet, avec ses coordonnées', () => {
  const shape = detectShape(
    lecture('{"ac":[{"hex":"a1","lat":48.9,"lon":2.4},{"hex":"a2","lat":49.1,"lon":2.6}]}'),
  );
  assert.equal(shape.forme, 'point');
  assert.equal(shape.echelle, 'objet');
  assert.equal(shape.objets, 2);
  const verdict = ficheFromReading(feed, { readAt: READ_AT, lecture: lecture('{"ac":[{"hex":"a1","lat":48.9,"lon":2.4}]}') });
  const checked = normaliseFiche(verdict.fiche);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(checked.fiche.statut, 'qualifie');
  assert.ok(checked.fiche.lecture);
  assert.equal(checked.fiche.lecture.http, 200);
});

test('un GeoJSON de polygones est une surface, un GeoJSON de points reste un point', () => {
  const poly = detectShape(
    lecture('{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Polygon","coordinates":[]}}]}'),
  );
  assert.equal(poly.forme, 'surface');
  const point = detectShape(
    lecture('{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Point","coordinates":[1,2]}}]}'),
  );
  assert.equal(point.forme, 'point');
  assert.equal(point.echelle, 'objet');
});

test('un CSV avec latitude et longitude est un point, sans elles une série sans lieu', () => {
  const points = detectShape(lecture('name,latitude,longitude\nA,48.8,2.3\nB,49.0,2.5\n'));
  assert.equal(points.forme, 'point');
  assert.equal(points.coordonnees, 'colonnes latitude/longitude');
  const series = detectShape(lecture('date,suspect,num_bad,source\n2026-02-14,true,89,x\n'));
  assert.equal(series.forme, 'serie');
  assert.match(series.motif, /aucune coordonnée et aucun champ de lieu/);
});

test('des éléments orbitaux sont une série, avec la position dérivée et non lue', () => {
  const shape = detectShape(lecture('[{"OBJECT_NAME":"ISS","EPOCH":"2026-12-12T10:05:20"}]'));
  assert.equal(shape.forme, 'serie');
  assert.equal(shape.echelle, 'objet');
  assert.equal(shape.derivees, true);
  const verdict = ficheFromReading(
    { ...feed, id: 'satellites' },
    { readAt: READ_AT, lecture: lecture('[{"OBJECT_NAME":"ISS","EPOCH":"2026-12-12T10:05:20"}]') },
  );
  assert.equal(normaliseFiche(verdict.fiche).ok, true);
  assert.equal(verdict.fiche.statut, 'qualifie');
  assert.match(verdict.fiche.mesure, /calcul/);
});

test('des titres sans géographie restent ouverts, avec un motif précis', () => {
  const payload = '{"@odata.context":"x","@odata.count":3211,"value":[{"Title":"Avian influenza"}]}';
  const shape = detectShape(lecture(payload));
  assert.equal(shape.forme, 'texte');
  const verdict = ficheFromReading(feed, { readAt: READ_AT, lecture: lecture(payload) });
  assert.equal(normaliseFiche(verdict.fiche).ok, true);
  assert.equal(verdict.fiche.statut, 'a-revoir');
  assert.equal(verdict.fiche.rendus.length, 0);
  assert.match(verdict.fiche.aArbitrer[0].motif, /aucune coordonnée/);
});

test('une charge muette ne devient jamais un point', () => {
  const shape = detectShape(lecture('bonjour, ceci est une page'));
  assert.equal(shape.forme, null);
  assert.match(shape.motif, /ni géométrie ni colonnes/);
  const verdict = ficheFromReading(feed, { readAt: READ_AT, lecture: lecture('bonjour') });
  assert.equal(normaliseFiche(verdict.fiche).ok, true);
  assert.equal(verdict.fiche.forme, ARBITRATE);
  assert.equal(verdict.fiche.statut, 'a-revoir');
});

test('la cadence vient de l’en-tête quand la source en annonce une', () => {
  assert.match(cadenceFrom({ cacheControl: 'max-age=600' }), /600 s/);
  assert.match(cadenceFrom({ expires: '2026-12-12T01:00:00Z' }), /expiration/);
  assert.equal(cadenceFrom({}), null);
});

test('le service lit une fois, garde la preuve, et refuse un flux mort', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qualification-reading-'));
  const store = createQualificationStore({ dir });
  const catalogue = [
    { ...feed, id: 'flights', sourceUrl: 'https://exemple.test/flights' },
    { ...feed, id: 'weather', sourceUrl: 'https://exemple.test/weather' },
    { ...feed, id: 'gone', sourceUrl: 'https://exemple.test/gone' },
  ];
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (url.endsWith('flights'))
      return new Response('{"ac":[{"hex":"a1","lat":48.9,"lon":2.4}]}', {
        status: 200,
        headers: { 'content-type': 'application/json', 'cache-control': 'max-age=60' },
      });
    if (url.endsWith('weather'))
      return new Response('{"type":"FeatureCollection","features":[{"type":"Feature","geometry":{"type":"Polygon","coordinates":[]}}]}', {
        status: 200,
        headers: { 'content-type': 'application/geo+json' },
      });
    return new Response('gone', { status: 410 });
  };
  const service = createQualificationService({ store, catalogue: () => catalogue, versioned: () => [] });
  await service.fillQueue();

  const first = await service.readOpen({ fetchImpl });
  assert.equal(first.lues, 3);
  assert.equal(calls, 3);
  const flights = store.readFiche('flights');
  assert.equal(flights.forme, 'point');
  assert.equal(flights.lecture.http, 200);
  assert.ok(flights.lecture.echantillon.includes('"ac"'));
  assert.equal(store.entryFor('gone').statut, 'refuse');
  assert.match(store.entryFor('gone').motif, /410/);

  // Une seconde passe ne relit pas : la preuve est déjà là.
  const second = await service.readOpen({ fetchImpl });
  assert.equal(second.lues, 0);
  assert.equal(calls, 3);
});
