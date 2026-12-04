// src/ui/radioStationSearch.test.mjs — the Radio panel's station search,
// without Vue, the store or the globe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampRadioStationCursor,
  filterRadioStations,
  moveRadioStationCursor,
  normalizeRadioSearch,
  radioStationMatches,
  radioStationHaystack,
} from './radioStationSearch.js';

const STATIONS = [
  {
    id: 's1',
    name: 'KJAZ',
    place: 'Texas · US',
    protocol: 'MP3 · 128 kbps',
    tags: ['jazz', 'blues'],
  },
  {
    id: 's2',
    name: 'Radio São Paulo',
    place: 'São Paulo · BR',
    protocol: 'AAC · 96 kbps',
    tags: ['bossa'],
  },
  { id: 's3', name: 'Ö3', place: 'Wien · AT', protocol: 'MP3' },
];

test('normalizeRadioSearch folds case, accents and punctuation', () => {
  assert.equal(normalizeRadioSearch('  São   Paulo '), 'sao paulo');
  assert.equal(normalizeRadioSearch('Ö3 — FM'), 'o3 fm');
  assert.equal(normalizeRadioSearch(null), '');
});

test('radioStationHaystack carries name, place, protocol, country and tags', () => {
  const haystack = radioStationHaystack({
    name: 'KJAZ',
    place: 'Texas · US',
    protocol: 'MP3 · 128 kbps',
    countryCode: 'US',
    tags: ['jazz'],
  });
  assert.equal(haystack, 'kjaz texas us mp3 128 kbps us jazz');
});

test('radioStationMatches requires every query word, accents ignored', () => {
  assert.equal(radioStationMatches(STATIONS[1], 'sao paulo'), true);
  assert.equal(radioStationMatches(STATIONS[1], 'SÃO'), true);
  assert.equal(radioStationMatches(STATIONS[1], 'aac'), true);
  assert.equal(radioStationMatches(STATIONS[1], 'bossa'), true);
  assert.equal(radioStationMatches(STATIONS[1], 'jazz'), false);
  assert.equal(radioStationMatches(STATIONS[1], ''), true);
});

test('filterRadioStations keeps catalog order and honors its limit', () => {
  assert.deepEqual(
    filterRadioStations(STATIONS, '').map((station) => station.id),
    ['s1', 's2', 's3'],
  );
  assert.deepEqual(
    filterRadioStations(STATIONS, 'mp3').map((station) => station.id),
    ['s1', 's3'],
  );
  assert.deepEqual(
    filterRadioStations(STATIONS, 'mp3', 1).map((station) => station.id),
    ['s1'],
  );
  assert.deepEqual(filterRadioStations(STATIONS, 'nomatch'), []);
  assert.deepEqual(filterRadioStations(null, 'jazz'), []);
});

test('moveRadioStationCursor wraps and starts from nothing', () => {
  assert.equal(moveRadioStationCursor(0, 1, 3), 1);
  assert.equal(moveRadioStationCursor(2, 1, 3), 0);
  assert.equal(moveRadioStationCursor(0, -1, 3), 2);
  assert.equal(moveRadioStationCursor(-1, 1, 3), 0);
  assert.equal(moveRadioStationCursor(1, 1, 0), -1);
});

test('clampRadioStationCursor keeps a shrunken list valid', () => {
  assert.equal(clampRadioStationCursor(5, 3), 2);
  assert.equal(clampRadioStationCursor(-4, 3), 0);
  assert.equal(clampRadioStationCursor(0, 0), -1);
});
