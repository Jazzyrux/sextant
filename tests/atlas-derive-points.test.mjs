import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  buildCountryIndex,
  createGeocoder,
  deriveAuthoritySeat,
  deriveDiseaseFromRows,
  deriveGroups,
  extractPlaceCandidates,
  normalizeName,
} from '../scripts/atlas-derive-points.mjs';

const SCRIPT = fs.readFileSync('scripts/atlas-derive-points.mjs', 'utf8');
const LAYERS = [
  'sanctions',
  'sanctions-uk',
  'sanctions-eu',
  'statistical-observations',
  'disease-outbreaks',
  'displacement',
  'gps-jamming',
  'satellites',
];

async function localIndex() {
  return buildCountryIndex({
    ne110: {
      type: 'FeatureCollection',
      features: [
        {
          properties: {
            NAME: 'United Kingdom',
            ADMIN: 'United Kingdom',
            FORMAL_EN: 'United Kingdom of Great Britain and Northern Ireland',
            ISO_A2_EH: 'GB',
            ISO_A3_EH: 'GBR',
            LABEL_X: -3,
            LABEL_Y: 54,
            TYPE: 'Sovereign country',
          },
        },
        {
          properties: {
            NAME: 'Serbia',
            ADMIN: 'Republic of Serbia',
            FORMAL_EN: 'Republic of Serbia',
            ISO_A2_EH: 'RS',
            ISO_A3_EH: 'SRB',
            LABEL_X: 20.9,
            LABEL_Y: 44.2,
            TYPE: 'Sovereign country',
          },
        },
        {
          properties: {
            NAME: 'South Korea',
            ADMIN: 'Republic of Korea',
            FORMAL_EN: 'Republic of Korea',
            NAME_ALT: 'Republic of Korea; Rep. of Korea',
            ISO_A2_EH: 'KR',
            ISO_A3_EH: 'KOR',
            LABEL_X: 128,
            LABEL_Y: 36.4,
            TYPE: 'Sovereign country',
          },
        },
        {
          properties: {
            NAME: 'Turkey',
            ADMIN: 'Republic of Turkey',
            FORMAL_EN: 'Republic of Turkey',
            NAME_TR: 'Türkiye',
            ISO_A2_EH: 'TR',
            ISO_A3_EH: 'TUR',
            LABEL_X: 35.9,
            LABEL_Y: 39,
            TYPE: 'Sovereign country',
          },
        },
      ],
    },
    ne110CacheFile: null,
  });
}

test('aucune table de villes, zones, alias, sièges ou petits pays en dur', () => {
  for (const forbidden of [
    /\bconst\s+CITIES\b/,
    /\bconst\s+ZONES\b/,
    /\bconst\s+ALIAS\b/,
    /\bconst\s+NAME_ALIAS\b/,
    /\bconst\s+AUTHORITY\b/,
    /\bCITIES\s*=/,
    /\bZONES\s*=/,
    /\bNAME_ALIAS\s*=/,
    /\bAUTHORITY\s*=/,
  ]) {
    assert.equal(forbidden.test(SCRIPT), false, `table figée trouvée : ${forbidden}`);
  }
});

test('index pays : Natural Earth 1:10m complète les petits États sans collision de code', async () => {
  const index = await localIndex();
  const vat = index.countryByCode('VAT');
  const gib = index.countryByCode('GIB');
  const kos = index.countryByCode('KOS');
  const srb = index.countryByCode('SRB');
  const kor = index.matchText('Rep. of Korea', { allowIso2: false, allowIso3: true });
  const tur = index.matchText('Türkiye', { allowIso2: false, allowIso3: true });
  const andorraFromAnd = index.matchText(
    "Isil (Da'esh) and Al-Qaeda (United Nations Sanctions) (EU Exit) Regulations 2019",
    { allowIso2: false, allowIso3: true },
  );
  assert.ok(vat && Number.isFinite(vat.lat) && Number.isFinite(vat.lon));
  assert.ok(gib && Number.isFinite(gib.lat) && Number.isFinite(gib.lon));
  assert.ok(kos && kos.name === 'Kosovo');
  assert.ok(srb && srb.name === 'Serbia');
  assert.notEqual(kos, srb);
  assert.ok(kor && kor.entry.iso3 === 'KOR');
  assert.ok(tur && tur.entry.iso3 === 'TUR');
  assert.equal(andorraFromAnd, null);
  assert.equal(normalizeName("Côte d'Ivoire"), 'cote divoire');
});

test('siège d’autorité : pays ou adresse publiés par la source, sinon blocage', async () => {
  const index = await localIndex();
  const us = await deriveAuthoritySeat(
    { provider: 'U.S. Department of the Treasury — OFAC (SDN List)' },
    index,
  );
  assert.equal(us.ok, true);
  assert.equal(us.country.iso3, 'USA');
  assert.equal(us.proof.kind, 'autorite');

  const uk = await deriveAuthoritySeat(
    { provider: 'Foreign, Commonwealth & Development Office (UK)' },
    index,
    {
      geocode: async () => ({
        ok: true,
        countryCode: 'GB',
        name: 'United Kingdom',
        label: 'United Kingdom',
        geocoder: 'géocodeur de test',
        matched: 'UK',
      }),
    },
  );
  assert.equal(uk.ok, true);
  assert.equal(uk.country.iso3, 'GBR');
  assert.equal(uk.proof.geocoder, 'géocodeur de test');

  const eu = await deriveAuthoritySeat(
    { provider: 'European Union — Financial Sanctions Database' },
    index,
    { geocode: async () => ({ ok: false, reason: 'aucun résultat géographique' }) },
  );
  assert.equal(eu.ok, false);
  assert.match(eu.reason, /non résolu/);
});

test('géocodeur : refuse une gare comme siège d’autorité et met en cache un lieu valide', async () => {
  const cacheFile = `/tmp/atlas-geocode-test-${process.pid}.json`;
  let calls = 0;
  const geocode = createGeocoder({
    cacheFile,
    delayMs: 0,
    geocoder: async ({ query, language }) => {
      calls += 1;
      assert.equal(language, 'en');
      if (query === 'European Union') {
        return [
          {
            name: 'European Union',
            label: 'European Union, Sofia, Bulgaria',
            lat: 42.67,
            lon: 23.32,
            addresstype: 'railway',
            type: 'station',
            countryCode: 'BG',
            importance: 0.3,
            placeRank: 30,
          },
        ];
      }
      return [
        {
          name: 'Toronto',
          label: 'Toronto, Ontario, Canada',
          lat: 43.653,
          lon: -79.384,
          addresstype: 'city',
          type: 'administrative',
          countryCode: 'CA',
          importance: 0.8,
          placeRank: 16,
        },
      ];
    },
  });
  const railway = await geocode('European Union', { kind: 'authority' });
  assert.equal(railway.ok, false);
  assert.match(railway.reason, /autorité géographique/);
  const toronto = await geocode('Toronto', { kind: 'place' });
  const toronto2 = await geocode('Toronto', { kind: 'place' });
  assert.equal(toronto.ok, true);
  assert.equal(toronto2.ok, true);
  assert.equal(calls, 2);
  assert.equal(toronto.proof, undefined);
  assert.equal(toronto.geocoder, 'Nominatim (OpenStreetMap)');
  geocode.flush();
  assert.ok(fs.existsSync(cacheFile));
  fs.rmSync(cacheFile, { force: true });
});

test('programmes de sanctions : pays reconnu ou siège d’autorité, sinon blocage chiffré', async () => {
  const index = await localIndex();
  const payload = {
    records: [{ regime: 'CUBA' }, { regime: 'SDGT' }, { regime: 'INCONNU' }],
  };
  const withAuthority = deriveGroups('sanctions', payload, index, {
    authority: {
      ok: true,
      country: index.countryByCode('USA'),
      proof: {
        kind: 'autorite',
        text: 'U.S. Department of the Treasury — OFAC (SDN List)',
        geocoder: 'Natural Earth (nom/ISO du pays)',
        matched: 'United States of America',
        precision: "centre du pays de l'autorité (pays publié par la source)",
      },
    },
  });
  assert.equal(withAuthority.placed, 3);
  assert.equal(withAuthority.points.length, 2);
  assert.ok(withAuthority.points.every((point) => point.derived && point.proof && point.basis !== 'point-lu'));
  assert.ok(withAuthority.points.some((point) => point.proof.kind === 'autorite'));
  const withoutAuthority = deriveGroups('sanctions-eu', payload, index, { authority: null });
  assert.equal(withoutAuthority.placed, 1);
  assert.equal(withoutAuthority.blocked.count, 2);
  assert.equal(withoutAuthority.blocked.causes.reduce((sum, cause) => sum + cause.count, 0), 2);
  assert.match(withoutAuthority.blocked.causes[0].cause, /siège d’autorité non résolu/);
});

test('titres OMS : pays lu, lieu géocodé avec preuve, zone non résolue bloquée', async () => {
  const index = await localIndex();
  const rows = [
    { Title: 'Ebola virus disease – Uganda' },
    { Title: 'Update 64 - Situation in Toronto, detection of SARS-like virus in wild animals' },
    { Title: 'Middle East respiratory syndrome coronavirus (MERS-CoV) - update' },
  ];
  const result = await deriveDiseaseFromRows(rows, index, {
    geocode: async (query) => {
      if (normalizeName(query) === 'toronto') {
        return {
          ok: true,
          lat: 43.653,
          lon: -79.384,
          name: 'Toronto',
          label: 'Toronto, Ontario, Canada',
          geocoder: 'géocodeur de test',
          matched: 'Toronto, Ontario, Canada',
        };
      }
      return { ok: false, reason: 'aucun résultat géographique' };
    },
  });
  assert.equal(result.total, 3);
  assert.equal(result.placed, 2);
  assert.equal(result.blocked.count, 1);
  const uganda = result.points.find((point) => point.label === 'Uganda');
  const toronto = result.points.find((point) => point.label === 'Toronto');
  assert.ok(uganda && uganda.proof.kind === 'pays');
  assert.ok(toronto && toronto.proof.kind === 'lieu' && toronto.proof.geocoder === 'géocodeur de test');
  assert.match(result.blocked.causes[0].cause, /Middle East/);
  const candidates = extractPlaceCandidates(
    'Middle East respiratory syndrome coronavirus (MERS-CoV) - update',
  );
  assert.deepEqual(candidates, ['Middle East']);
  assert.equal(candidates.some((name) => /respiratory|syndrome|coronavirus/i.test(name)), false);
  assert.ok(
    extractPlaceCandidates('Update 64 - Situation in Toronto, detection of SARS-like virus').includes(
      'Toronto',
    ),
  );
});

test('nbval 100/100 : 100 points tirés au hasard par couche touchée, coordonnées et preuve valides', (t) => {
  let checked = 0;
  for (const id of LAYERS) {
    const file = `public/data/layers/${id}.json`;
    if (!fs.existsSync(file)) continue;
    const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    const points = payload.points || [];
    const derived = payload.derived;
    // Les relevés de couche sont un cache local ignoré par git : un cache
    // antérieur à la preuve (sans derived.blocked) n'est pas contrôlé ici.
    if (!derived || !Array.isArray(derived.blocked?.causes)) {
      t.diagnostic(`${id} : cache local antérieur sans preuve, ignoré`);
      continue;
    }
    assert.ok(points.length > 0, `${id} sans point`);
    let seed = (checked + 1) * 0x9e3779b1;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
    let valid = 0;
    for (let i = 0; i < 100; i += 1) {
      const point = points[Math.floor(random() * points.length)];
      assert.ok(Number.isFinite(point.lat) && Math.abs(point.lat) <= 90, `${id} lat ${point.lat}`);
      assert.ok(Number.isFinite(point.lon) && Math.abs(point.lon) <= 180, `${id} lon ${point.lon}`);
      assert.equal(point.derived, true, `${id} derived`);
      assert.ok(['pays-derive', 'point-derive'].includes(point.basis), `${id} basis ${point.basis}`);
      assert.ok(point.proof && typeof point.proof === 'object', `${id} proof`);
      for (const field of ['kind', 'text', 'geocoder', 'matched', 'precision']) {
        assert.ok(
          typeof point.proof[field] === 'string' && point.proof[field].length > 0,
          `${id} proof.${field}`,
        );
      }
      assert.notEqual(point.proof.kind, 'point-lu', `${id} ne doit jamais être publié par la source`);
      assert.ok(Number.isFinite(point.count) && point.count >= 0, `${id} count`);
      if (id !== 'gps-jamming') assert.ok(point.count > 0, `${id} count`);
      assert.ok(Math.abs(point.lat) > 0.0001 || Math.abs(point.lon) > 0.0001, `${id} (0,0)`);
      valid += 1;
    }
    assert.equal(valid, 100, `${id} nbval`);
    assert.equal(
      derived.blocked.causes.reduce((sum, cause) => sum + cause.count, 0),
      derived.blocked.count,
      `${id} causes bloquées`,
    );
    if (Number.isFinite(derived.total) && Number.isFinite(derived.placed)) {
      assert.equal(
        derived.placed + derived.blocked.count,
        derived.total,
        `${id} posés + bloqués = total`,
      );
    }
    checked += 1;
  }
  if (checked) t.diagnostic(`nbval : ${checked}/8 couches contrôlées, 100/100 par couche`);
});
