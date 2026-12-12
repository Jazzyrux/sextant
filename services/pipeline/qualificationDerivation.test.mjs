/* La fiche machine : ce que la source déclare, et rien de plus.
 *
 * Chaque cas vérifie deux choses à la fois : la fiche dérivée passe le schéma
 * du Pipeline, et ce que la source ne déclare pas reste « à arbitrer » au lieu
 * d'être rempli par une valeur plausible.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { ARBITRATE, normaliseFiche } from './domain/qualification.mjs';
import {
  ckanResourceEntries,
  deriveCkanFiche,
  deriveFiche,
  queueRank,
} from './domain/qualificationDerivation.mjs';
import { createQualificationStore } from './repositories/qualification.mjs';
import { createQualificationService } from './services/qualification.mjs';

const READ_AT = '2026-12-12T00:00:00Z';

const atlasSource = {
  id: 'trafford-hospitals',
  label: 'Hôpitaux de Trafford',
  kind: 'atlas-source',
  theme: 'sante',
  country: 'GB',
  countryLabel: 'Royaume-Uni',
  area: 'Trafford',
  licence: 'OGL v3.0',
  fields: ['name', 'address', 'postcode'],
  access: 'live',
  ttlHours: 24,
};

const indicator = {
  id: 'hospitals',
  label: 'Hospitals',
  kind: 'indicator',
  theme: 'sante',
  access: 'live',
};

const liveFeed = {
  id: 'flights',
  label: 'Live Flights',
  kind: 'feed',
  theme: 'transport',
  access: 'live',
  licence: 'OpenSky terms',
  unit: 'aéronefs',
};

const unavailable = {
  id: 'iran-attacks',
  label: 'Middle East Strikes',
  kind: 'feed',
  access: 'unavailable',
  reason: 'Aucun flux public : la source produit cet événement elle-même.',
};

function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qualification-derivation-'));
  return { dir, store: createQualificationStore({ dir }) };
}

test('une source de l’atlas reçoit une fiche qualifiée, en points', () => {
  const verdict = deriveFiche(atlasSource, { readAt: READ_AT });
  assert.equal(verdict.ok, true);
  const checked = normaliseFiche(verdict.fiche);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(checked.fiche.forme, 'point');
  assert.equal(checked.fiche.granularite.echelle, 'adresse');
  assert.equal(checked.fiche.statut, 'qualifie');
  assert.equal(checked.fiche.aArbitrer.length, 0);
  assert.ok(checked.fiche.rendus.length >= 2);
  assert.equal(
    new Set(checked.fiche.rendus.map((rendu) => rendu.mode)).size,
    checked.fiche.rendus.length,
  );
  assert.ok(checked.fiche.impossible.length >= 1);
  // La période n'est pas déclarée : elle est dite, pas inventée.
  assert.match(checked.fiche.periode, /à arbitrer/);
});

test('un indicateur agrégé reçoit une fiche qualifiée, et sa licence reste ouverte', () => {
  const verdict = deriveFiche(indicator, { readAt: READ_AT });
  assert.equal(verdict.ok, true);
  const checked = normaliseFiche(verdict.fiche);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(checked.fiche.forme, 'point');
  assert.equal(checked.fiche.granularite.echelle, 'pays');
  assert.match(checked.fiche.licence, /à arbitrer/);
});

test('un flux sans géométrie déclarée reste à revoir, avec ses champs ouverts nommés', () => {
  const verdict = deriveFiche(liveFeed, { readAt: READ_AT });
  assert.equal(verdict.ok, true);
  const checked = normaliseFiche(verdict.fiche);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(checked.fiche.forme, ARBITRATE);
  assert.equal(checked.fiche.granularite.echelle, ARBITRATE);
  assert.equal(checked.fiche.rendus.length, 0);
  assert.equal(checked.fiche.statut, 'a-revoir');
  assert.deepEqual(
    checked.fiche.aArbitrer.map((item) => item.champ),
    ['forme', 'granularite.echelle', 'rendus'],
  );
});

test('une fiche ouverte ne peut pas se dire qualifiée', () => {
  const verdict = deriveFiche(liveFeed, { readAt: READ_AT });
  const checked = normaliseFiche({ ...verdict.fiche, statut: 'qualifie' });
  assert.equal(checked.ok, false);
  assert.ok(checked.errors.some((error) => error.champ === 'statut'));
});

test('une source sans flux public est refusée avec le motif de sa couche', () => {
  const verdict = deriveFiche(unavailable, { readAt: READ_AT });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.motif, unavailable.reason);
});

test('le rang dit pourquoi une source passe avant une autre', () => {
  assert.equal(queueRank(atlasSource).ordre, 1);
  assert.equal(queueRank(indicator).ordre, 2);
  assert.equal(queueRank(liveFeed).ordre, 3);
  assert.equal(queueRank({ ...liveFeed, access: 'key' }).ordre, 4);
  assert.equal(queueRank(unavailable).ordre, 5);
  for (const entry of [atlasSource, indicator, liveFeed, unavailable])
    assert.ok(queueRank(entry).raison.length > 20, entry.id);
});

test('un jeu CKAN se découpe en une entrée par ressource, format et URL propres', () => {
  const pkg = {
    name: 'parkings',
    license_title: 'Licence Ouverte',
    resources: [
      { name: 'Parkings 2026', format: 'GeoJSON', url: 'https://exemple.test/parkings.geojson' },
      { name: 'Occupation', format: 'CSV', url: 'https://exemple.test/occupation.csv' },
      { name: 'Relief', format: 'GeoTIFF', url: 'https://exemple.test/relief.tif' },
      { name: 'Sans adresse', format: 'CSV', url: '' },
    ],
  };
  const entries = ckanResourceEntries(pkg, { portal: 'ckan-fr' });
  assert.equal(entries.length, 3);
  assert.ok(entries.every((entry) => entry.kind === 'ckan-resource'));
  assert.ok(entries.every((entry) => entry.id.startsWith('ckan-fr-parkings-')));
  assert.deepEqual(
    entries.map((entry) => entry.format),
    ['GEOJSON', 'CSV', 'GEOTIFF'],
  );
  assert.equal(entries[0].resourceUrl, 'https://exemple.test/parkings.geojson');
  assert.equal(entries[2].forme, 'grille');
});

test('une ressource raster est une grille, une ressource tabulaire reste ouverte', () => {
  const raster = ckanResourceEntries(
    { name: 'relief', resources: [{ name: 'Relief', format: 'GeoTIFF', url: 'https://x.test/r.tif' }] },
    { portal: 'ckan-fr' },
  )[0];
  const rasterFiche = deriveCkanFiche(raster, { readAt: READ_AT });
  assert.equal(normaliseFiche(rasterFiche.fiche).ok, true);
  assert.equal(rasterFiche.fiche.forme, 'grille');
  assert.equal(rasterFiche.fiche.granularite.echelle, 'maille');
  assert.equal(rasterFiche.fiche.statut, 'a-revoir');

  const table = ckanResourceEntries(
    { name: 'occupation', resources: [{ name: 'Occupation', format: 'CSV', url: 'https://x.test/o.csv' }] },
    { portal: 'ckan-fr' },
  )[0];
  const tableFiche = deriveCkanFiche(table, { readAt: READ_AT });
  assert.equal(normaliseFiche(tableFiche.fiche).ok, true);
  assert.equal(tableFiche.fiche.forme, ARBITRATE);
  assert.ok(tableFiche.fiche.aArbitrer.some((item) => item.champ === 'forme'));
});

test('la file se remplit seule, à son rang, et ne se remplit qu’une fois', async () => {
  const { store } = tempStore();
  const service = createQualificationService({
    store,
    catalogue: () => [atlasSource, indicator, liveFeed, unavailable],
    versioned: () => [],
  });

  const first = await service.fillQueue();
  assert.equal(first.qualifiees, 2);
  assert.equal(first.aRevoir, 1);
  assert.equal(first.refusees, 1);
  assert.equal(store.listEntries().length, 4);

  const entry = store.entryFor('trafford-hospitals');
  assert.equal(entry.statut, 'qualifie');
  assert.equal(entry.ordre, 1);
  assert.match(entry.raison, /géométrie/i);
  assert.ok(fs.existsSync(store.fichePath('trafford-hospitals')));

  const refused = store.entryFor('iran-attacks');
  assert.equal(refused.statut, 'refuse');
  assert.equal(refused.motif, unavailable.reason);

  const second = await service.fillQueue();
  assert.equal(second.dejaPresentes, 4);
  assert.equal(second.qualifiees, 0);
  assert.equal(store.listEntries().length, 4);
});

test('la file se sert dans l’ordre, et chaque entrée dit pourquoi', async () => {
  const { store } = tempStore();
  const service = createQualificationService({
    store,
    catalogue: () => [unavailable, liveFeed, indicator, atlasSource],
    versioned: () => [],
  });
  const { sources } = await service.queue();
  assert.deepEqual(
    sources.map((entry) => entry.source),
    ['trafford-hospitals', 'hospitals', 'flights', 'iran-attacks'],
  );
  assert.deepEqual(
    sources.map((entry) => entry.ordre),
    [1, 2, 3, 5],
  );
  assert.ok(sources.every((entry) => entry.raison));
});

test('le statut compte ce qui est sur le disque, pas ce qui est en mémoire', async () => {
  const { store } = tempStore();
  const service = createQualificationService({
    store,
    catalogue: () => [atlasSource, indicator, liveFeed, unavailable],
    versioned: () => [],
  });
  await service.fillQueue();

  const before = service.status();
  assert.equal(before.fiches, 3);
  assert.equal(before.qualifiees, 2);
  assert.equal(before.aRevoir, 1);
  assert.equal(before.refusees, 1);
  assert.equal(before.enFile, 1);
  assert.equal(before.aArbitrer, 1);
  assert.deepEqual(before.refus.map((refus) => refus.source), ['iran-attacks']);

  // Une fiche effacée du disque disparaît du compte, sans redémarrage.
  fs.rmSync(store.fichePath('hospitals'));
  const after = service.status();
  assert.equal(after.fiches, 2);
});

test('une fiche versionnée passe avant toute dérivation', async () => {
  const { store } = tempStore();
  const service = createQualificationService({
    store,
    catalogue: () => [atlasSource],
    versioned: () => [{ ...atlasSource, source: atlasSource.id, statut: 'qualifie' }],
  });
  const filled = await service.fillQueue();
  assert.equal(filled.qualifiees, 1);
  assert.equal(store.entryFor(atlasSource.id).ordre, 0);
  assert.match(store.entryFor(atlasSource.id).raison, /versionnée/);
  assert.equal(store.readFiche(atlasSource.id), null);
});
