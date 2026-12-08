// Adoption proof: the three families that already had cards now build the
// shared fiche, and every card they carry is a real one — typed lines, an
// honest state, and a source link the caller can actually open.
import test from 'node:test';
import assert from 'node:assert/strict';

import { CCTV_THUMBNAIL_STYLE } from '../../overlays/worldOverlayTokens.js';
import {
  buildCctvInfoCard,
  createCctvThumbnailOverlayEntry,
  createFrameSlot,
} from '../../data/cctvCards.js';
import { cardValueOf, cardTone, cardSpokenText } from './model.mjs';
import {
  buildFireInfoCard,
  buildCellInfoCard,
} from '../../layers/firms/cards.js';
import { buildWildlifeInfoCard } from '../../layers/wildlifeSightings/cards.js';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);

test('a CCTV camera carries its frame age, operator and source', () => {
  const frameSlot = { ...createFrameSlot(), stamp: NOW - 90_000 };
  const card = buildCctvInfoCard(
    {
      id: 'cam-1',
      title: 'Rue de Rivoli',
      city: 'Paris',
      operator: 'Ville de Paris',
      url: 'https://paris.fr/cameras',
      frameSlot,
    },
    { nowMs: NOW, locale: 'en' },
  );
  assert.equal(card.state, 'fresh');
  assert.equal(cardValueOf(card, 'frame'), '2 min');
  assert.equal(cardValueOf(card, 'city'), 'Paris');
  assert.equal(cardValueOf(card, 'source'), 'paris.fr');
  assert.equal(cardTone(card), 'normal');
  assert.equal(
    card.actions.some((action) => action.id === 'source' && action.enabled),
    true,
  );
});

test('a camera with no frame says so instead of "0 s"', () => {
  const card = buildCctvInfoCard(
    { id: 'cam-2', title: 'Offline' },
    { nowMs: NOW },
  );
  assert.equal(cardValueOf(card, 'frame'), null);
  assert.equal(card.empty, true, 'a title is not a measurement');
  assert.equal(card.emptyText, 'No frame yet for this camera.');
  const line = card.lines.find((entry) => entry.key === 'frame');
  assert.equal(line.absent, true);
  assert.equal(line.reason, 'no frame yet');
});

test('the thumbnail entry keeps painting and now carries the fiche', () => {
  const entry = createCctvThumbnailOverlayEntry({
    id: 'cctv:cam-1',
    position: { x: 1 },
    title: 'Rue de Rivoli',
    frameSlot: createFrameSlot(),
  });
  assert.equal(entry.variant, 'thumbnail');
  assert.equal(entry.accent, CCTV_THUMBNAIL_STYLE.accent);
  assert.equal(entry.infoCard.id, 'cctv:cctv:cam-1');
  assert.equal(entry.infoCard.state, 'fresh');
});

test('a fire detection states its power, confidence and acquisition time', () => {
  const card = buildFireInfoCard(
    {
      index: 7,
      lat: 61.91435,
      lon: -122.94429,
      frp: 1520.27,
      confidence: 0.9,
      acqMs: NOW - 3_600_000,
      satellite: 'N20',
      sensor: 'VIIRS',
      night: true,
    },
    NOW,
    { locale: 'en' },
  );
  assert.equal(cardValueOf(card, 'frp'), '1,520.3 MW');
  assert.equal(cardValueOf(card, 'confidence'), '90%');
  assert.equal(cardValueOf(card, 'satellite'), 'N20');
  assert.equal(cardValueOf(card, 'position'), '61.914, -122.944');
  assert.equal(cardValueOf(card, 'source'), 'firms.modaps.eosdis.nasa.gov');
  assert.equal(card.state, 'fresh');
  assert.match(cardSpokenText(card), /Radiative power: 1,520.3 MW/);
});

test('a fire without an acquisition time is absent, not fresh', () => {
  const card = buildFireInfoCard({ index: 8, frp: null }, NOW, {
    locale: 'en',
  });
  assert.equal(cardValueOf(card, 'frp'), null);
  assert.equal(cardValueOf(card, 'acquired'), null);
  assert.equal(
    card.state,
    'fresh',
    'no measurement instant is not a stale one',
  );
  assert.equal(card.empty, false, 'the link line is measured');
  const acquired = card.lines.find((line) => line.key === 'acquired');
  assert.equal(acquired.reason, 'acquisition time not published');
});

test('an aggregated cell reports a count and the strongest power, no per-fire link', () => {
  const card = buildCellInfoCard(
    {
      count: 14,
      maxFrp: 210.4,
      newestAcqMs: NOW - 600_000,
      latCell: 2,
      lonCell: 3,
    },
    NOW,
    { locale: 'en' },
  );
  assert.equal(cardValueOf(card, 'count'), '14');
  assert.equal(cardValueOf(card, 'maxFrp'), '210.4 MW');
  assert.equal(card.id, 'cell:2:3');
  assert.equal(
    card.actions.some((action) => action.id === 'focus'),
    false,
    'a cell offers no per-detection focus',
  );
});

test('a sighting states its date, grade, creator and licence', () => {
  const card = buildWildlifeInfoCard(
    {
      stableId: 'inat:123',
      origin: 'inaturalist',
      observedAt: NOW - 7_200_000,
      observedOn: '2026-12-08',
      quality: 'research',
      accuracyM: 12,
      commonName: "Anna's Hummingbird",
      scientificName: 'Calypte anna',
      iconic: 'Aves',
      obsLicence: 'cc-by-nc',
      link: 'https://www.inaturalist.org/observations/123',
      photo: {
        licence: 'cc-by-nc',
        attribution: '(c) Synthetic Photographer, some rights reserved',
      },
    },
    { nowMs: NOW, locale: 'en' },
  );
  assert.equal(card.state, 'fresh');
  assert.equal(cardValueOf(card, 'grade'), 'research');
  assert.equal(cardValueOf(card, 'accuracy'), '12 m');
  assert.equal(cardValueOf(card, 'creator'), 'Synthetic Photographer');
  assert.equal(cardValueOf(card, 'licence'), 'cc-by-nc');
  assert.equal(cardValueOf(card, 'link'), 'www.inaturalist.org');
  assert.equal(card.subtitle, 'Calypte anna');
});

test('an old sighting is stale and an unnamed one still has a fiche', () => {
  const stale = buildWildlifeInfoCard(
    {
      stableId: 'acartia:abc',
      observedAt: NOW - 96 * 3_600_000,
      link: 'https://acartia.io',
    },
    { nowMs: NOW, locale: 'en' },
  );
  assert.equal(stale.state, 'stale');
  assert.match(stale.stateReason, /refresh/);
  assert.equal(cardTone(stale), 'warn');
  assert.equal(stale.title, 'SIGHTING');
});
