import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  buildCountryIndex,
  buildZoneCatalogue,
  countryMentions,
  createGeocoder,
  createResearchClient,
  deriveAuthoritySeat,
  deriveDiseaseFromRows,
  deriveDisplacement,
  deriveGroups,
  extractPlaceCandidates,
  normalizeName,
  parseEuOfficialList,
  researchSanctionsBlocked,
  resolvePlaceFromEvidence,
  targetCountryFromOfficialTitle,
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

function fakeResearch({ search = async () => ({ ok: true, results: [], provider: 'Parallel MCP (web_search)' }), decide = async () => ({ ok: false, reason: 'pas de décision' }), fetchOfficialText = null } = {}) {
  const resolutions = new Map();
  return {
    search,
    decide,
    ...(fetchOfficialText ? { fetchOfficialText } : {}),
    getResolution: (key) => resolutions.get(key) || null,
    setResolution: (key, value) => {
      const stored = { ...value, at: '2026-12-16T00:00:00.000Z' };
      resolutions.set(key, stored);
      return stored;
    },
  };
}

test('recherche OMS : pays lu dans le résumé officiel, preuve et source URL', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Cholera outbreak',
    PublicationDate: '2020-01-01T00:00:00Z',
    UrlName: '2020_01_01-en',
    Summary: 'The Ministry of Health of Kenya reported a cholera outbreak.',
    Overview: '<p>More details in Kenya.</p>',
  };
  const research = fakeResearch();
  const result = await deriveDiseaseFromRows([row], index, { geocode: async () => ({ ok: false }), research, now: '2026-12-16T00:00:00.000Z' });
  assert.equal(result.placed, 1);
  assert.equal(result.points[0].label, 'Kenya');
  assert.equal(result.points[0].derived, true);
  assert.equal(result.points[0].proof.kind, 'web-search');
  assert.equal(result.points[0].proof.text, 'Cholera outbreak');
  assert.match(result.points[0].proof.url, /2020_01_01-en$/);
  assert.match(result.points[0].proof.source, /who\.int/);
  assert.match(result.points[0].proof.precision, /résumé/);
});

test('recherche OMS : résultat web avec titre de page, sinon blocage nommé', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Mystery disease update',
    PublicationDate: '2020-05-01T00:00:00Z',
    UrlName: '2020_05_01-en',
    Summary: '',
    Overview: 'An outbreak was reported without a country name.',
  };
  const research = fakeResearch({
    search: async () => ({
      ok: true,
      provider: 'Parallel MCP (web_search)',
      results: [
        {
          url: 'https://www.who.int/emergencies/disease-outbreak-news/item/2020_05_01-en',
          title: 'Mystery disease update',
          date: '2020-05-01',
          text: '# 2020 - Peru\nAn outbreak was reported in Peru.',
        },
      ],
    }),
  });
  const result = await deriveDiseaseFromRows([row], index, { geocode: async () => ({ ok: false }), research });
  assert.equal(result.placed, 1);
  assert.equal(result.points[0].label, 'Peru');
  assert.equal(result.points[0].proof.kind, 'web-search');
  assert.equal(result.points[0].proof.url, 'https://www.who.int/emergencies/disease-outbreak-news/item/2020_05_01-en');
  assert.match(result.points[0].proof.query, /site:who\.int/);

  const empty = fakeResearch({ search: async () => ({ ok: true, results: [] }) });
  const fail = await deriveDiseaseFromRows([{ ...row, Title: 'Pathogen X', UrlName: 'x-en' }], index, {
    geocode: async () => ({ ok: false }),
    research: empty,
  });
  assert.equal(fail.placed, 0);
  assert.equal(fail.blocked.count, 1);
  assert.match(fail.blocked.causes[0].cause, /recherche Internet sans lieu fiable/);
});

test('analyse IA : départage plusieurs pays, sinon blocage sans point inventé', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Hemorrhagic fever update',
    PublicationDate: '2020-06-01T00:00:00Z',
    UrlName: '2020_06_01-en',
    Summary: 'Cases were reported from Kenya and Uganda.',
    Overview: '',
  };
  const chosen = fakeResearch({
    search: async () => ({ ok: true, results: [] }),
    decide: async () => ({
      ok: true,
      choice: 'Kenya',
      confidence: 0.91,
      citations: [{ url: 'https://example.test/evidence', title: 'Evidence' }],
      provider: 'Parallel MCP (web_decisions, analyse IA)',
    }),
  });
  const ok = await deriveDiseaseFromRows([row], index, { geocode: async () => ({ ok: false }), research: chosen });
  assert.equal(ok.placed, 1);
  assert.equal(ok.points[0].label, 'Kenya');
  assert.equal(ok.points[0].proof.kind, 'ai-analysis');
  assert.equal(ok.points[0].proof.url, 'https://example.test/evidence');
  assert.match(ok.points[0].proof.matched, /91 %/);

  const refused = fakeResearch({
    search: async () => ({ ok: true, results: [] }),
    decide: async () => ({ ok: true, choice: 'No single country', confidence: 0.99, citations: [] }),
  });
  const blocked = await deriveDiseaseFromRows([row], index, { geocode: async () => ({ ok: false }), research: refused });
  assert.equal(blocked.placed, 0);
  assert.equal(blocked.blocked.count, 1);
  assert.match(blocked.blocked.causes[0].cause, /recherche Internet sans lieu fiable/);
  assert.deepEqual(blocked.points, []);
});

test('sanctions UE : programme officiel ou entité résolus par recherche, sinon blocage nommé', async () => {
  const index = await localIndex();
  const payload = {
    records: [
      { id: 'EU.1', name: 'Example Entity', subjectType: 'enterprise', regime: 'RUSDA · 2024/1 (OJ L1)' },
      { id: 'EU.2', name: 'Global Entity', subjectType: 'enterprise', regime: 'TAQA · 34/2012 (OJ L15)' },
      { id: 'EU.3', name: 'Unknown Entity', subjectType: 'person', regime: 'TAQA · 34/2012 (OJ L15)' },
    ],
  };
  const research = fakeResearch({
    search: async (key) => {
      if (key.includes('eu:programme:rusda')) {
        return {
          ok: true,
          provider: 'Parallel MCP (web_search)',
          query: 'RUSDA 2024/1 EU sanctions regulation',
          results: [
            {
              url: 'https://eur-lex.europa.eu/eli/reg/2024/1/oj/eng',
              title: 'Council Regulation (EU) 2024/1',
              text: "Council Regulation (EU) 2024/1 concerning restrictive measures in view of Russia's destabilizing activities",
            },
          ],
        };
      }
      if (key.includes('eu:programme:taqa')) {
        return {
          ok: true,
          provider: 'Parallel MCP (web_search)',
          query: 'TAQA 34/2012 EU sanctions regulation',
          results: [
            {
              url: 'https://eur-lex.europa.eu/eli/reg_impl/2012/34/oj/eng',
              title: 'Commission Implementing Regulation (EU) No 34/2012',
              text: 'amending Council Regulation (EC) No 881/2002 imposing restrictive measures against persons and entities associated with the Al-Qaida network',
            },
          ],
        };
      }
      if (key === 'eu:entity:EU.2') {
        return {
          ok: true,
          provider: 'Parallel MCP (web_search)',
          query: '"Global Entity" TAQA sanctions',
          results: [
            {
              url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32012R0034',
              title: 'Global Entity — EU sanctions list',
              text: 'Country of the addresses: Philippines. First listed in 2012.',
            },
          ],
        };
      }
      return { ok: true, provider: 'Parallel MCP (web_search)', query: 'unknown', results: [] };
    },
  });
  const authority = { ok: false, reason: 'European Union non résolue' };
  const investigated = await researchSanctionsBlocked('sanctions-eu', payload, index, { authority, research, geocode: null });
  const resolutions = new Map([...investigated.resolved, ...investigated.failures]);
  const result = deriveGroups('sanctions-eu', payload, index, { authority, resolutions });
  assert.equal(result.placed, 2);
  assert.equal(result.points.length, 2);
  assert.ok(result.points.some((point) => point.label === 'Russia' && point.proof.kind === 'web-search'));
  assert.ok(result.points.some((point) => point.label === 'Philippines' && point.proof.kind === 'web-search'));
  assert.equal(result.blocked.count, 1);
  assert.match(result.blocked.entries[0].key, /TAQA/);
  assert.match(result.blocked.entries[0].cause, /recherche Internet : entité « Unknown Entity »/);
  assert.equal(countryMentions("Russia's destabilizing activities", index)[0].entry.iso3, 'RUS');
});

test('registre officiel UE : plusieurs adresses ou nationalités -> un point par pays publié, preuve complète, sans pays bloqué', async () => {
  const index = await localIndex();
  const listing = `<export>
    <sanctionEntity euReferenceNumber="EU.1"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="enterprise"/><address city="Belgrade" countryIso2Code="RS" countryDescription="SERBIA"/></sanctionEntity>
    <sanctionEntity euReferenceNumber="EU.2"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="enterprise"/><address countryIso2Code="RS" countryDescription="SERBIA"/><address countryIso2Code="TR" countryDescription="TURKEY"/></sanctionEntity>
    <sanctionEntity euReferenceNumber="EU.3"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="person"/><citizenship countryIso2Code="RS" countryDescription="SERBIA"/><citizenship countryIso2Code="TR" countryDescription="TURKEY"/></sanctionEntity>
    <sanctionEntity euReferenceNumber="EU.4"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="enterprise"/></sanctionEntity>
  </export>`;
  const parsed = parseEuOfficialList(listing);
  assert.equal(parsed.entities.size, 4);
  assert.equal(parsed.docs.get('TAQA · 34/2012 (OJ L15)'), 'https://example.test/oj');
  const res = (text) => targetCountryFromOfficialTitle(text, index);
  assert.equal(res('restrictive measures in view of the situation in South Korea').entry.iso3, 'KOR');
  assert.equal(res('restrictive measures in view of activities undermining the political transition of Turkey').entry.iso3, 'TUR');
  assert.equal(res('prohibiting the export of goods and services to South Korea').ok, false);

  const payload = {
    sourceUrl: 'https://example.test/list.xml',
    records: [
      { id: 'EU.1', name: 'Registry Entity', subjectType: 'enterprise', regime: 'TAQA · 34/2012 (OJ L15)' },
      { id: 'EU.2', name: 'Ambiguous Entity', subjectType: 'enterprise', regime: 'TAQA · 34/2012 (OJ L15)' },
      { id: 'EU.3', name: 'Dual National', subjectType: 'person', regime: 'TAQA · 34/2012 (OJ L15)' },
      { id: 'EU.4', name: 'No Place Entity', subjectType: 'enterprise', regime: 'TAQA · 34/2012 (OJ L15)' },
    ],
  };
  const research = fakeResearch({
    fetchOfficialText: async (url) => {
      if (url === payload.sourceUrl) return listing;
      const error = new Error('HTTP 404');
      error.status = 404;
      throw error;
    },
  });
  const investigated = await researchSanctionsBlocked('sanctions-eu', payload, index, {
    authority: { ok: false, reason: 'European Union non résolue' },
    research,
    geocode: null,
  });
  const resolutions = new Map([...investigated.resolved, ...investigated.failures]);
  const result = deriveGroups('sanctions-eu', payload, index, { authority: { ok: false }, resolutions });
  assert.equal(result.placed, 3);
  assert.equal(result.blocked.count, 1);
  assert.equal(result.points.length, 2);
  const serbia = result.points.find((point) => point.label === 'Serbia');
  const turkey = result.points.find((point) => point.label === 'Turkey');
  assert.ok(serbia && turkey);
  assert.equal(serbia.count, 3);
  assert.equal(turkey.count, 2);
  for (const point of [serbia, turkey]) {
    assert.equal(point.proof.kind, 'web-search');
    assert.equal(point.proof.url, payload.sourceUrl);
    assert.equal(point.basis, 'pays-derive');
    assert.equal(point.proofs.length, point.count);
    for (const proof of point.proofs) {
      for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision']) {
        assert.ok(typeof proof[field] === 'string' && proof[field].length > 0, `${point.label} proof.${field}`);
      }
      assert.equal(proof.kind, 'web-search');
      assert.equal(proof.url, payload.sourceUrl);
      assert.ok(proof.entityRef);
      assert.equal(proof.noticeRef, 'TAQA · 34/2012 (OJ L15)');
      assert.equal(proof.noticeUrl, 'https://example.test/oj');
      assert.ok(['adresse', 'nationalité', 'adresse et nationalité'].includes(proof.sourceField));
      assert.equal(proof.country, point.label);
    }
  }
  assert.deepEqual(
    serbia.proofs.map((proof) => [proof.entityRef, proof.sourceField]),
    [['EU.1', 'adresse'], ['EU.2', 'adresse'], ['EU.3', 'nationalité']],
  );
  assert.deepEqual(
    turkey.proofs.map((proof) => [proof.entityRef, proof.sourceField]),
    [['EU.2', 'adresse'], ['EU.3', 'nationalité']],
  );
  assert.match(result.blocked.entries[0].cause, /No Place Entity/);
  assert.match(result.blocked.entries[0].cause, /aucun pays publié \(adresse ou nationalité\)/);
});

test('page OMS directe : h1 numérique décodé, titre régional bloqué avec cause nommée', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Avian influenza – update',
    PublicationDate: '2005-10-13T00:00:00Z',
    UrlName: '2005_10_13-en',
    Summary: '',
    Overview: '<p>An outbreak was reported.</p>',
  };
  const research = fakeResearch({
    fetchOfficialText: async () => '<html><h1>2005 - T&#252;rkiye</h1></html>',
  });
  const ok = await deriveDiseaseFromRows([row], index, { geocode: async () => ({ ok: false }), research });
  assert.equal(ok.placed, 1);
  assert.equal(ok.points[0].label, 'Turkey');
  assert.equal(ok.points[0].proof.kind, 'web-search');
  assert.equal(ok.points[0].proof.matched, '2005 - Türkiye');

  let searched = false;
  const blockedResearch = fakeResearch({
    fetchOfficialText: async () => '<html><h1>Global situation</h1></html>',
    search: async () => {
      searched = true;
      return { ok: true, results: [] };
    },
  });
  const blocked = await deriveDiseaseFromRows(
    [{ ...row, Title: 'Pathogen X – global', UrlName: '2020_01_01-en' }],
    index,
    { geocode: async () => ({ ok: false }), research: blockedResearch },
  );
  assert.equal(blocked.placed, 0);
  assert.equal(searched, false);
  assert.equal(blocked.blocked.count, 1);
  assert.match(blocked.blocked.causes[0].cause, /région sans pays nommé \(Global situation\)/);
});

test('page OMS multi-pays : un point par pays réellement cité, avec titre, URL, extrait et pays', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Hemorrhagic fever – multi-country',
    PublicationDate: '2020-07-01T00:00:00Z',
    UrlName: '2020_07_01-en',
    Summary: '',
    Overview: '<p>Several countries reported cases.</p>',
  };
  const research = fakeResearch({
    fetchOfficialText: async () =>
      '<html><h1>2020</h1><div class="don-content"><p>The outbreak affected Serbia, South Korea and Turkey.</p></div><div class="don-content"><p>No other place.</p></div></html>',
  });
  const result = await deriveDiseaseFromRows([row], index, {
    geocode: async () => ({ ok: false }),
    research,
  });
  assert.equal(result.placed, 1);
  assert.equal(result.blocked.count, 0);
  assert.equal(result.points.length, 3);
  assert.equal(result.points.reduce((sum, point) => sum + point.count, 0), 3);
  const byLabel = new Map(result.points.map((point) => [point.label, point]));
  for (const label of ['Serbia', 'South Korea', 'Turkey']) {
    const point = byLabel.get(label);
    assert.ok(point, label);
    assert.equal(point.derived, true);
    assert.equal(point.basis, 'pays-derive');
    assert.equal(point.count, 1);
    assert.equal(point.proof.kind, 'web-search');
    assert.equal(point.proof.title, row.Title);
    assert.equal(point.proof.text, row.Title);
    assert.equal(point.proof.url, 'https://www.who.int/emergencies/disease-outbreak-news/item/2020_07_01-en');
    assert.equal(point.proof.source, point.proof.url);
    assert.equal(point.proof.country, label);
    assert.match(point.proof.excerpt, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(point.proof.precision, /page OMS lue directement/);
    for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt', 'country', 'title']) {
      assert.ok(typeof point.proof[field] === 'string' && point.proof[field].length > 0, `${label} proof.${field}`);
    }
  }
});

test('page OMS même titre et même date : cache distinct par URL, preuve de la bonne page', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Multi-country update',
    PublicationDate: '2020-09-01T00:00:00Z',
    Summary: '',
    Overview: '',
  };
  const research = fakeResearch({
    fetchOfficialText: async (url) =>
      url.endsWith('/page-a')
        ? '<html><div class="don-content"><p>Cases were reported in Serbia.</p></div></html>'
        : '<html><div class="don-content"><p>Cases were reported in Turkey.</p></div></html>',
  });
  const result = await deriveDiseaseFromRows(
    [
      { ...row, UrlName: 'page-a' },
      { ...row, UrlName: 'page-b' },
    ],
    index,
    { geocode: async () => ({ ok: false }), research, now: '2026-12-16T00:00:00.000Z' },
  );
  assert.equal(result.placed, 2);
  assert.deepEqual(result.points.map((point) => point.label).sort(), ['Serbia', 'Turkey']);
  const serbia = result.points.find((point) => point.label === 'Serbia');
  const turkey = result.points.find((point) => point.label === 'Turkey');
  assert.match(serbia.proof.url, /page-a$/);
  assert.match(turkey.proof.url, /page-b$/);
  assert.equal(serbia.proof.country, 'Serbia');
  assert.equal(turkey.proof.country, 'Turkey');
});

test('page OMS régionale : pays nommés dans la région posés, région seule bloquée', async () => {
  const index = await localIndex();
  const row = {
    Title: 'Measles – European Region',
    PublicationDate: '2020-08-01T00:00:00Z',
    UrlName: '2020_08_01-en',
    Summary: '',
    Overview: '',
  };
  const withCountries = fakeResearch({
    fetchOfficialText: async () =>
      '<html><h1>Measles – European Region</h1><div class="don-content"><p>Cases were reported in Serbia and Turkey.</p></div></html>',
  });
  const ok = await deriveDiseaseFromRows([row], index, {
    geocode: async () => ({ ok: false }),
    research: withCountries,
  });
  assert.equal(ok.placed, 1);
  assert.deepEqual(ok.points.map((point) => point.label).sort(), ['Serbia', 'Turkey']);
  assert.ok(ok.points.every((point) => point.proof.kind === 'web-search'));

  const regionOnly = fakeResearch({
    fetchOfficialText: async () =>
      '<html><h1>Measles – European Region</h1><div class="don-content"><p>Cases were reported in the European Region.</p></div></html>',
  });
  const blocked = await deriveDiseaseFromRows([{ ...row, UrlName: '2020_08_02-en' }], index, {
    geocode: async () => ({ ok: false }),
    research: regionOnly,
  });
  assert.equal(blocked.placed, 0);
  assert.equal(blocked.points.length, 0);
  assert.match(blocked.blocked.causes[0].cause, /région sans pays nommé \(Measles – European Region\)/);
});

test('client de recherche : cache persistant, 429 réessayé, aucun appel réseau au second passage', async () => {
  const cacheFile = `/tmp/atlas-research-test-${process.pid}.json`;
  fs.rmSync(cacheFile, { force: true });
  let calls = 0;
  let failOnce = true;
  const fetchImpl = async (_url, options) => {
    calls += 1;
    const body = JSON.parse(options.body);
    if (body.method === 'initialize') {
      return new Response('', { status: 200, headers: { 'mcp-session-id': 's1' } });
    }
    if (failOnce) {
      failOnce = false;
      return new Response('fin du quota', { status: 429 });
    }
    return new Response(
      'event: message\ndata: ' +
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            structuredContent: {
              results: [{ url: 'https://example.test/a', title: 'A', excerpts: ['text'] }],
            },
          },
        }) +
        '\n\n',
      { status: 200 },
    );
  };
  const client = createResearchClient({
    cacheFile,
    fetchImpl,
    minIntervalMs: 0,
    maxRetries: 2,
    sleep: async () => {},
  });
  const first = await client.search('k', { query: 'query test' });
  assert.equal(first.ok, true);
  assert.equal(first.fromCache, false);
  assert.equal(first.results[0].url, 'https://example.test/a');
  assert.equal(calls, 4);
  const second = await client.search('k', { query: 'query test' });
  assert.equal(second.fromCache, true);
  assert.equal(calls, 4);
  const reopened = createResearchClient({
    cacheFile,
    fetchImpl: async () => {
      throw new Error('réseau interdit');
    },
  });
  const third = await reopened.search('k', { query: 'query test' });
  assert.equal(third.ok, true);
  assert.equal(third.fromCache, true);
  fs.rmSync(cacheFile, { force: true });
});

test('zones OMS étape 4 : région, AFRO et échelle mondiale depuis géométries officielles, multi-pays bloqué', async () => {
  const index = await localIndex();
  const ne110 = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          NAME: 'Senegal',
          CONTINENT: 'Africa',
          SUBREGION: 'Western Africa',
          REGION_UN: 'Africa',
          REGION_WB: 'Sub-Saharan Africa',
        },
        geometry: {
          type: 'Polygon',
          coordinates: [[[0, 10], [10, 10], [10, 20], [0, 20], [0, 10]]],
        },
      },
      {
        type: 'Feature',
        properties: {
          NAME: 'Laos',
          CONTINENT: 'Asia',
          SUBREGION: 'South-Eastern Asia',
          REGION_UN: 'Asia',
          REGION_WB: 'East Asia & Pacific',
        },
        geometry: {
          type: 'Polygon',
          coordinates: [[[100, 10], [110, 10], [110, 20], [100, 20], [100, 10]]],
        },
      },
    ],
  };
  const localPack = {
    meta: { decimals: 3, url: 'https://example.test/ne10m' },
    features: [
      {
        name: 'Kenya',
        iso: 'KEN',
        polygons: [[[0, 0, 10000, 0, 0, 10000, -10000, 0]]],
      },
    ],
  };
  const zones = buildZoneCatalogue({ ne110, localPack, afroSlugs: ['kenya'] });
  assert.ok(zones.zones.some((zone) => zone.kind === 'world'));
  assert.ok(zones.zones.some((zone) => zone.kind === 'who-region'));

  const rows = [
    {
      Title: '1998 - Cholera in West Africa',
      PublicationDate: '1998-10-14T00:00:00Z',
      UrlName: '1998_10_14-en',
      Summary: '',
      Overview: '',
    },
    {
      Title: 'Monkeypox - African Region (AFRO)',
      PublicationDate: '1997-04-24T00:00:00Z',
      UrlName: '1997_04_24b-en',
      Summary: '',
      Overview: '',
    },
    {
      Title: 'Influenza update',
      PublicationDate: '2010-09-10T00:00:00Z',
      UrlName: '2010_09_10-en',
      Summary: '',
      Overview: '',
    },
    {
      Title: 'Severe acute respiratory syndrome - Multi-country',
      PublicationDate: '2003-05-01T00:00:00Z',
      UrlName: '2003DON156-en',
      Summary: '',
      Overview: '',
    },
  ];
  const pages = {
    'https://www.who.int/emergencies/disease-outbreak-news/item/1998_10_14-en':
      '<html><h1>1998 - Cholera in West Africa</h1><div class="don-content"><p>The outbreak spread across the West Africa region.</p></div></html>',
    'https://www.who.int/emergencies/disease-outbreak-news/item/1997_04_24b-en':
      '<html><h1>Monkeypox - African Region (AFRO)</h1><div class="don-content"><p>Cases were reported in the AFRO region.</p></div></html>',
    'https://www.who.int/emergencies/disease-outbreak-news/item/2010_09_10-en':
      '<html><h1>Influenza update</h1><div class="don-content"><p>The global influenza programme reported worldwide activity.</p></div></html>',
    'https://www.who.int/emergencies/disease-outbreak-news/item/2003DON156-en':
      '<html><h1>Severe acute respiratory syndrome - Multi-country</h1><div class="don-content"><p>Several countries reported cases.</p></div></html>',
  };
  const research = fakeResearch({
    fetchOfficialText: async (url) => {
      if (pages[url]) return pages[url];
      throw new Error('HTTP 404');
    },
    search: async () => ({ ok: true, results: [], provider: 'test' }),
  });
  const result = await deriveDiseaseFromRows(rows, index, {
    geocode: async () => ({ ok: false, reason: 'stub' }),
    research,
    zones,
    now: '2026-12-16T00:00:00.000Z',
  });
  assert.equal(result.total, 4);
  assert.equal(result.placed, 3);
  assert.equal(result.blocked.count, 1);
  assert.deepEqual(result.points.map((point) => point.label).sort(), [
    'African Region (AFRO)',
    'Western Africa',
    'Échelle mondiale',
  ]);

  const region = result.points.find((point) => point.label === 'Western Africa');
  assert.ok(region);
  assert.equal(region.basis, 'point-derive');
  assert.equal(region.regionPoint, true);
  assert.equal(region.worldPoint, undefined);
  assert.equal(region.lat, 15);
  assert.equal(region.lon, 5);
  assert.equal(region.proof.kind, 'zone');
  assert.equal(region.proof.zone, 'Western Africa');
  assert.equal(region.proof.zoneSourceLabel, 'West Africa');
  assert.equal(region.proof.zoneKind, 'region');
  assert.match(region.proof.precision, /point de région, pas de pays/);
  assert.deepEqual(region.proof.geometryExtent, [0, 10, 10, 20]);
  assert.equal(
    region.proof.url,
    'https://www.who.int/emergencies/disease-outbreak-news/item/1998_10_14-en',
  );
  assert.match(region.proof.excerpt, /West Africa/);
  for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
    assert.ok(typeof region.proof[field] === 'string' && region.proof[field].length > 0, `zone ${field}`);
  }

  const afro = result.points.find((point) => point.label === 'African Region (AFRO)');
  assert.ok(afro);
  assert.equal(afro.regionPoint, true);
  assert.equal(afro.basis, 'point-derive');
  assert.equal(afro.lat, 5);
  assert.equal(afro.lon, 5);
  assert.equal(afro.proof.kind, 'zone');
  assert.equal(afro.proof.zoneKind, 'who-region');
  assert.match(afro.proof.precision, /point de région, pas de pays/);
  assert.match(afro.proof.geometrySource, /Natural Earth 1:10m/);
  assert.equal(afro.proof.zoneCountries, 1);

  const world = result.points.find((point) => point.label === 'Échelle mondiale');
  assert.ok(world);
  assert.equal(world.basis, 'point-derive');
  assert.equal(world.worldPoint, true);
  assert.equal(world.regionPoint, undefined);
  assert.equal(world.lat, 15);
  assert.equal(world.lon, 55);
  assert.equal(world.proof.kind, 'zone');
  assert.equal(world.proof.zoneKind, 'world');
  assert.match(world.proof.precision, /point d’échelle mondiale/);
  assert.match(world.proof.precision, /pas un pays/);
  assert.match(world.proof.method || world.method, /point d’échelle mondiale/);
  assert.equal(result.blocked.entries[0].key, 'Severe acute respiratory syndrome - Multi-country');
  assert.match(result.blocked.entries[0].cause, /multi-pays sans zone géographique unique/);
});

test('OMS zone : un point de région officiel ne fusionne pas avec un lieu du même nom géocodé', async () => {
  const index = await localIndex();
  const zones = buildZoneCatalogue({
    ne110: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            NAME: 'Laos',
            CONTINENT: 'Asia',
            SUBREGION: 'South-Eastern Asia',
            REGION_UN: 'Asia',
            REGION_WB: 'East Asia & Pacific',
          },
          geometry: {
            type: 'Polygon',
            coordinates: [[[100, 10], [110, 10], [110, 20], [100, 20], [100, 10]]],
          },
        },
      ],
    },
    localPack: null,
    afroSlugs: [],
  });
  const rows = [
    {
      Title: 'Dengue in Asia',
      PublicationDate: '1998-01-01T00:00:00Z',
      UrlName: '1998_01_01-en',
      Summary: '',
      Overview: '',
    },
    {
      Title: 'Avian influenza in Asian countries',
      PublicationDate: '2004-07-16T00:00:00Z',
      UrlName: '2004_07_16-en',
      Summary: '',
      Overview: '',
    },
  ];
  const research = fakeResearch({
    fetchOfficialText: async (url) => {
      if (url.endsWith('/2004_07_16-en')) {
        return '<html><h1>Avian influenza in Asian countries</h1><div class="don-content"><p>Several Asian countries reported outbreaks.</p></div></html>';
      }
      throw new Error('HTTP 404');
    },
    search: async () => ({ ok: true, results: [], provider: 'test' }),
  });
  const result = await deriveDiseaseFromRows(rows, index, {
    geocode: async (query) => {
      if (normalizeName(query) === 'asia') {
        return {
          ok: true,
          lat: 1,
          lon: 2,
          name: 'Asia',
          label: 'Asia',
          geocoder: 'géocodeur de test',
          matched: 'Asia',
        };
      }
      return { ok: false, reason: 'stub' };
    },
    research,
    zones,
    now: '2026-12-16T00:00:00.000Z',
  });
  assert.equal(result.placed, 2);
  assert.equal(result.blocked.count, 0);
  const asiaPoints = result.points.filter((point) => point.label === 'Asia');
  assert.equal(asiaPoints.length, 2);
  const place = asiaPoints.find((point) => point.proof.kind === 'lieu');
  const zone = asiaPoints.find((point) => point.proof.kind === 'zone');
  assert.ok(place && zone);
  assert.equal(place.lat, 1);
  assert.equal(place.lon, 2);
  assert.equal(place.regionPoint, undefined);
  assert.equal(zone.lat, 15);
  assert.equal(zone.lon, 105);
  assert.equal(zone.regionPoint, true);
  assert.equal(zone.count, 1);
  assert.match(zone.method, /point de région, pas de pays/);
  assert.equal(zone.proof.zone, 'Asia');
  assert.match(zone.proof.precision, /point de région, pas de pays/);
});

test('OMS étape 4 : Côte d’Ivoire retrouvée par recherche officielle OMS, BSE à Genève par le corps de la page', async () => {
  const index = await localIndex();
  const emptyZones = buildZoneCatalogue({
    ne110: { type: 'FeatureCollection', features: [] },
    localPack: null,
    afroSlugs: [],
  });
  const ivory = {
    Title: "2002 - Cholera in Côte d'Ivoir",
    PublicationDate: '2002-08-13T00:00:00Z',
    UrlName: '2002_08_13a-en',
    Summary: '',
    Overview: '',
  };
  const bse = {
    Title: '1996 - Bovine Spongiform Encephalopathy (BSE) - Update',
    PublicationDate: '1996-04-04T00:00:00Z',
    UrlName: '1996_04_04a-en',
    Summary: '',
    Overview: '',
  };
  const research = fakeResearch({
    fetchOfficialText: async (url) => {
      if (url.endsWith('/2002_08_13a-en')) {
        return '<html><h1>2002 - Cholera in Côte d\'Ivoir</h1><div class="don-content"><p>A cholera outbreak was reported in Abidjan. Institut Pasteur is assisting.</p></div></html>';
      }
      if (url.endsWith('/1996_04_04a-en')) {
        return '<html><h1>1996 - Bovine Spongiform Encephalopathy (BSE) - Update</h1><div class="don-content"><p>A WHO Consultation was held in Geneva on 2-3 April 1996.</p></div></html>';
      }
      throw new Error('HTTP 404');
    },
    search: async (key, opts) => {
      assert.match(key, /2002_08_13a-en$/);
      assert.match(opts.query, /Côte d'Ivoir/);
      return {
        ok: true,
        provider: 'Parallel MCP (web_search)',
        query: opts.query,
        results: [
          {
            url: 'https://www.who.int/api/emergencies/diseaseoutbreaknews?$filter=Title',
            title: "Cholera - Côte d'Ivoire",
            text: "Cholera - Côte d'Ivoire",
          },
          {
            url: 'https://www.who.int/emergencies/disease-outbreak-news/item/2003DON148',
            title: "Cholera - Côte d'Ivoire",
            text: "Cholera - Côte d'Ivoire\n1. Home / Disease Outbreak News. A cholera outbreak was reported in Abidjan, Côte d'Ivoire.",
          },
        ],
      };
    },
  });
  const geocode = async (query) => {
    if (normalizeName(query) === 'geneva') {
      return {
        ok: true,
        lat: 46.2256509,
        lon: 6.1439209,
        name: 'Geneva',
        label: 'Geneva, Switzerland',
        geocoder: 'géocodeur de test',
        matched: 'Geneva, Switzerland',
      };
    }
    return { ok: false, reason: 'aucun résultat géographique' };
  };
  const result = await deriveDiseaseFromRows([ivory, bse], index, {
    geocode,
    research,
    zones: emptyZones,
    now: '2026-12-16T00:00:00.000Z',
  });
  assert.equal(result.total, 2);
  assert.equal(result.placed, 2);
  assert.equal(result.blocked.count, 0);
  const ivoryPoint = result.points.find((point) => point.iso3 === 'CIV');
  assert.ok(ivoryPoint);
  assert.equal(ivoryPoint.basis, 'pays-derive');
  assert.equal(ivoryPoint.proof.kind, 'web-search');
  assert.equal(
    ivoryPoint.proof.url,
    'https://www.who.int/emergencies/disease-outbreak-news/item/2003DON148',
  );
  assert.match(ivoryPoint.proof.excerpt, /Côte d'Ivoire/);
  assert.match(ivoryPoint.proof.precision, /résultat officiel OMS/);
  assert.match(ivoryPoint.method, /recherche Internet/);

  const geneva = result.points.find((point) => point.label === 'Geneva');
  assert.ok(geneva);
  assert.equal(geneva.basis, 'point-derive');
  assert.equal(geneva.lat, 46.2256509);
  assert.equal(geneva.lon, 6.1439209);
  assert.equal(geneva.proof.kind, 'lieu');
  assert.match(geneva.proof.precision, /pas un pays/);
  assert.match(geneva.method, /ville ou lieu de la réunion/);
  assert.equal(geneva.proof.url, 'https://www.who.int/emergencies/disease-outbreak-news/item/1996_04_04a-en');
});

test('registre UE étape 4 : lieu de naissance, adresse et remarque localisée ; géocodage sans pays', async () => {
  const index = await localIndex();
  const listing = `<export>
    <sanctionEntity euReferenceNumber="EU.10"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="enterprise"/>
      <address city="Belgrade" countryDescription="SERBIA"/>
      <birthdate year="1970" month="1" day="1" city="Belgrade" countryDescription="SERBIA"/>
      <remark>Place of registration: Belgrade, Serbia</remark>
    </sanctionEntity>
    <sanctionEntity euReferenceNumber="EU.11"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="person"/>
      <birthdate year="1980" month="1" day="1" city="Springfield" countryDescription="UNKNOWN"/>
    </sanctionEntity>
  </export>`;
  const parsed = parseEuOfficialList(listing);
  assert.equal(parsed.entities.get('EU.10').birthdate.length, 1);
  assert.deepEqual(parsed.entities.get('EU.10').remarks, ['Place of registration: Belgrade, Serbia']);
  const payload = {
    sourceUrl: 'https://example.test/list.xml',
    records: [
      { id: 'EU.10', name: 'Registry Full Entity', subjectType: 'enterprise', regime: 'TAQA · 34/2012 (OJ L15)' },
      { id: 'EU.11', name: 'Registry Birth Entity', subjectType: 'person', regime: 'TAQA · 34/2012 (OJ L15)' },
    ],
  };
  const research = fakeResearch({
    fetchOfficialText: async (url) => {
      if (url === payload.sourceUrl) return listing;
      const error = new Error('HTTP 404');
      error.status = 404;
      throw error;
    },
    search: async () => ({ ok: true, results: [], provider: 'test' }),
  });
  const geocode = async (query) => {
    if (normalizeName(query) === 'springfield') {
      return {
        ok: true,
        lat: 51.5,
        lon: -0.1,
        countryCode: 'GB',
        name: 'Springfield',
        label: 'Springfield, United Kingdom',
        geocoder: 'géocodeur de test',
      };
    }
    return { ok: false, reason: 'stub' };
  };
  const authority = { ok: false, reason: 'European Union non résolue' };
  const investigated = await researchSanctionsBlocked('sanctions-eu', payload, index, {
    authority,
    research,
    geocode,
  });
  const resolutions = new Map([...investigated.resolved, ...investigated.failures]);
  const result = deriveGroups('sanctions-eu', payload, index, { authority, resolutions });
  assert.equal(result.placed, 2);
  assert.equal(result.blocked.count, 0);
  assert.equal(result.points.length, 2);
  const serbia = result.points.find((point) => point.label === 'Serbia');
  const uk = result.points.find((point) => point.label === 'United Kingdom');
  assert.ok(serbia && uk);
  assert.equal(serbia.proof.kind, 'web-search');
  assert.equal(serbia.proof.url, payload.sourceUrl);
  assert.match(serbia.proof.precision, /lieu de naissance/);
  assert.match(serbia.proof.precision, /pas un siège/);
  assert.match(serbia.proof.sourceField, /adresse/);
  assert.match(serbia.proof.sourceField, /lieu de naissance/);
  assert.match(serbia.proof.sourceField, /lieu d’enregistrement/);
  assert.equal(serbia.proof.entityRef, 'EU.10');
  assert.equal(serbia.proof.noticeRef, 'TAQA · 34/2012 (OJ L15)');
  assert.match(serbia.proof.matched, /Belgrade/);
  assert.match(serbia.proof.geocoder, /Registre officiel UE/);
  for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision']) {
    assert.ok(typeof serbia.proof[field] === 'string' && serbia.proof[field].length > 0, `serbia ${field}`);
  }
  assert.equal(uk.proof.kind, 'web-search');
  assert.equal(uk.proof.url, payload.sourceUrl);
  assert.equal(uk.proof.sourceField, 'lieu de naissance');
  assert.match(uk.proof.geocoder, /géocodeur de test/);
  assert.match(uk.proof.matched, /Springfield/);
  assert.match(uk.proof.precision, /lieu de naissance/);
  assert.match(uk.proof.precision, /pas un siège/);
});

test('sanctions UE étape 4 : preuve Internet acceptée seulement depuis une source officielle, sinon point programme', async () => {
  const index = await localIndex();
  const payload = {
    sourceUrl: 'https://example.test/list.xml',
    records: [
      { id: 'EU.30', name: 'Global Entity', subjectType: 'enterprise', regime: 'TAQA · 34/2012 (OJ L15)' },
    ],
  };
  const listing = `<export>
    <sanctionEntity euReferenceNumber="EU.30"><regulation programme="TAQA" numberTitle="34/2012 (OJ L15)"><publicationUrl>https://example.test/oj</publicationUrl></regulation><subjectType code="enterprise"/></sanctionEntity>
  </export>`;
  const contactHtml =
    '<html><body><p>Physical address for visitors Publications Office of the European Union 20, rue de Reims L-2985 Luxembourg LUXEMBOURG</p></body></html>';
  const geocode = async (query, { kind } = {}) => {
    if (
      kind === 'authority' &&
      normalizeName(query) === 'publications office of the european union'
    ) {
      return {
        ok: true,
        lat: 49.5997375,
        lon: 6.1304695,
        countryCode: 'LU',
        name: 'Publications Office of the European Union',
        label: 'Luxembourg, Luxembourg',
        geocoder: 'géocodeur de test',
      };
    }
    return { ok: false, reason: 'stub' };
  };

  const searchResearch = fakeResearch({
    search: async (key) => {
      if (key === 'eu:entity:EU.30') {
        return {
          ok: true,
          provider: 'Parallel MCP (web_search)',
          query: '"Global Entity" TAQA sanctions EU official seat country',
          results: [
            {
              url: 'https://opensanctions.org/entities/Q60499905/',
              title: 'Global Entity — OpenSanctions',
              text: 'Address: Philippines.',
            },
            {
              url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32012R0034',
              title: 'Global Entity — EU sanctions list',
              text: 'Address: Serbia. First listed in 2012.',
            },
          ],
        };
      }
      return { ok: true, provider: 'test', query: key, results: [] };
    },
  });
  const authority = { ok: false, reason: 'European Union non résolue' };
  const searched = await researchSanctionsBlocked('sanctions-eu', payload, index, {
    authority,
    research: searchResearch,
    geocode: null,
  });
  const resolution = searched.resolved.get('EU.30');
  assert.ok(resolution?.ok);
  assert.equal(resolution.places.length, 1);
  assert.equal(resolution.places[0].place.name, 'Serbia');
  assert.equal(resolution.proof.kind, 'web-search');
  assert.match(resolution.proof.url, /^https:\/\/eur-lex\.europa\.eu\//);
  assert.match(resolution.proof.precision, /champ « adresse »/);
  assert.match(resolution.proof.precision, /recherche officiel/);
  assert.equal(resolution.proof.sourceField, 'adresse');
  const searchedResult = deriveGroups(
    'sanctions-eu',
    payload,
    index,
    { authority, resolutions: new Map([...searched.resolved, ...searched.failures]) },
  );
  assert.equal(searchedResult.placed, 1);
  assert.equal(searchedResult.points[0].label, 'Serbia');
  assert.equal(searchedResult.points[0].proof.url, resolution.proof.url);

  const programmeResearch = fakeResearch({
    fetchOfficialText: async (url) => {
      if (url === payload.sourceUrl) return listing;
      if (url === 'https://op.europa.eu/en/web/about-us/contact-us') return contactHtml;
      const error = new Error('HTTP 404');
      error.status = 404;
      throw error;
    },
    search: async (key) => {
      if (key === 'eu:entity:EU.30') {
        return {
          ok: true,
          provider: 'test',
          query: 'Global Entity TAQA',
          results: [
            {
              url: 'https://stratlink.meci.gov.cy/sanction/eu?page=1',
              title: 'Global Entity — StratLink',
              text: 'Address: Philippines.',
            },
          ],
        };
      }
      return { ok: true, provider: 'test', query: key, results: [] };
    },
  });
  const programmed = await researchSanctionsBlocked('sanctions-eu', payload, index, {
    authority,
    research: programmeResearch,
    geocode,
  });
  const programme = programmed.resolved.get('EU.30');
  assert.ok(programme?.ok);
  assert.equal(programme.basis, 'point-derive');
  assert.equal(programme.programmePoint, true);
  assert.equal(programme.place.programmePoint, true);
  assert.match(programme.place.name, /Publications Office of the European Union \(point programme UE\)/);
  assert.match(programme.method, /point programme/);
  assert.equal(programme.proof.kind, 'programme');
  assert.equal(programme.proof.url, 'https://op.europa.eu/en/web/about-us/contact-us');
  assert.equal(programme.proof.source, programme.proof.url);
  assert.equal(programme.proof.programmePoint, true);
  assert.match(programme.proof.matched, /Publications Office of the European Union/);
  assert.match(programme.proof.matched, /20, rue de Reims/);
  assert.match(programme.proof.excerpt, /Physical address for visitors/);
  assert.match(programme.proof.geocoder, /adresse officielle UE/);
  assert.match(programme.proof.precision, /point programme/);
  assert.match(programme.proof.precision, /pas le siège de l’entité/);
  assert.match(programme.proof.searchStatus, /aucun champ de lieu/);
  for (const field of ['kind', 'text', 'url', 'source', 'geocoder', 'matched', 'precision', 'excerpt']) {
    assert.ok(typeof programme.proof[field] === 'string' && programme.proof[field].length > 0, `programme ${field}`);
  }
  const programmeResult = deriveGroups(
    'sanctions-eu',
    payload,
    index,
    { authority, resolutions: new Map([...programmed.resolved, ...programmed.failures]) },
  );
  assert.equal(programmeResult.placed, 1);
  assert.equal(programmeResult.blocked.count, 0);
  const point = programmeResult.points[0];
  assert.equal(point.basis, 'point-derive');
  assert.equal(point.programmePoint, true);
  assert.match(point.label, /Publications Office of the European Union \(point programme UE\)/);
  assert.equal(point.proof.kind, 'programme');
  assert.equal(point.count, 1);

  const brokenResearch = fakeResearch({
    fetchOfficialText: async (url) => {
      if (url === payload.sourceUrl) return listing;
      throw new Error('HTTP 503');
    },
    search: async (key) => ({ ok: true, provider: 'test', query: key, results: [] }),
  });
  const blockedInvestigation = await researchSanctionsBlocked('sanctions-eu', payload, index, {
    authority,
    research: brokenResearch,
    geocode,
  });
  const failed = blockedInvestigation.failures.get('EU.30');
  assert.ok(failed && failed.ok === false);
  assert.match(failed.reason, /aucun pays publié/);
  assert.match(failed.reason, /recherche Internet sans lieu fiable/);
  assert.match(failed.reason, /point programme indisponible/);
  const blockedResult = deriveGroups(
    'sanctions-eu',
    payload,
    index,
    {
      authority,
      resolutions: new Map([
        ...blockedInvestigation.resolved,
        ...blockedInvestigation.failures,
      ]),
    },
  );
  assert.equal(blockedResult.placed, 0);
  assert.equal(blockedResult.points.length, 0);
  assert.equal(blockedResult.blocked.count, 1);
  assert.match(blockedResult.blocked.entries[0].cause, /Global Entity/);
  assert.match(blockedResult.blocked.entries[0].cause, /point programme indisponible/);
});

test('OMS étape 5 : une fiche bloquée en étape 4 est relue sur la page officielle et reste bloquée avec cause nommée', async () => {
  const index = await localIndex();
  const row = {
    Title: '1997 - Transmissible spongiform encephalopathies (TSEs)',
    PublicationDate: '1997-10-02T00:00:00Z',
    UrlName: '1997_10_02a-en',
    Summary: '',
    Overview: '',
  };
  const research = fakeResearch({
    fetchOfficialText: async () =>
      '<html><h1>1997</h1><div class="don-content"><p>WHO organized jointly with the Office International des Epizooties on 24-26 March 1997 a consultation on medicinal products.</p></div></html>',
    search: async () => ({ ok: true, results: [], provider: 'test' }),
  });
  research.setResolution(
    'who:1997 transmissible spongiform encephalopathies tses|1997-10-02|1997_10_02a-en',
    { ok: false, policy: 'step4', reason: 'ancien blocage étape 4' },
  );
  const zones = buildZoneCatalogue({
    ne110: { type: 'FeatureCollection', features: [] },
    localPack: null,
    afroSlugs: [],
  });
  const result = await deriveDiseaseFromRows([row], index, {
    geocode: async () => ({ ok: false, reason: 'stub' }),
    research,
    zones,
    now: '2026-12-16T00:00:00.000Z',
  });
  assert.equal(result.placed, 0);
  assert.equal(result.blocked.count, 1);
  assert.match(result.blocked.entries[0].cause, /page OMS relue/);
  assert.match(result.blocked.entries[0].cause, /aucun pays, lieu ou zone nommé/);
  const stored = research.getResolution(
    'who:1997 transmissible spongiform encephalopathies tses|1997-10-02|1997_10_02a-en',
  );
  assert.equal(stored.policy, 'step5');
});

test('déplacement : pays d’origine sans point -> repli pays d’asile avec preuve explicite', async () => {
  const index = await localIndex();
  const payload = {
    records: [
      {
        year: '2024',
        origin: 'French Guiana',
        originIso: 'GUF',
        asylum: 'United Kingdom',
        asylumIso: 'GB',
      },
      {
        year: '2024',
        origin: 'Stateless',
        originIso: 'XXA',
        asylum: 'Rep. of Korea',
      },
      {
        year: '2024',
        origin: 'Unknown',
        originIso: 'UNK',
        asylum: 'Serbia and Kosovo: S/RES/1244 (1999)',
      },
    ],
  };
  const result = deriveDisplacement(index, payload, { now: '2026-12-16T00:00:00.000Z' });
  assert.equal(result.drawn, 3);
  assert.equal(result.derived.blocked.count, 0);
  assert.equal(result.derived.fallbacks.count, 3);
  assert.equal(result.derived.fallbacks.withoutOrigin, 3);
  assert.ok(result.derived.fallbacks.byOrigin.some((item) => item.origin === 'French Guiana' && item.count === 1));
  assert.equal(result.points.length, 3);
  const france = result.points.find((item) => item.label === 'United Kingdom');
  assert.ok(france);
  assert.equal(france.method, "pays d'asile");
  assert.equal(france.proof.fallback, true);
  assert.match(france.proof.precision, /pays d'asile/);
  assert.match(france.proof.precision, /pas le pays d'origine/);
  const korea = result.points.find((item) => item.label === 'South Korea');
  assert.ok(korea);
  assert.equal(korea.method, "pays d'asile");
  assert.equal(korea.proof.fallback, true);
  assert.match(result.records[0].position, /pays d'asile/);
  assert.match(result.records[2].position, /zone S\/RES\/1244/);
  const kosovo = result.points.find((item) => item.label === 'Kosovo');
  assert.ok(kosovo);
  assert.equal(kosovo.method, "zone d'asile");
  assert.equal(kosovo.basis, 'zone-derive');
  assert.equal(kosovo.proof.kind, 'zone');
  assert.equal(kosovo.proof.fallback, true);
  assert.match(kosovo.proof.precision, /zone S\/RES\/1244, pas un pays reconnu/);
  assert.equal(result.meta['Fiches sans point de pays'], '3');
  assert.equal(result.meta['Repli pays d’asile'], '3');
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
      for (const proof of point.proofs || []) {
        for (const field of ['kind', 'text', 'geocoder', 'matched', 'precision']) {
          assert.ok(
            typeof proof[field] === 'string' && proof[field].length > 0,
            `${id} proof[].${field}`,
          );
        }
        assert.notEqual(proof.kind, 'point-lu', `${id} preuve[] ne doit jamais être publiée par la source`);
        if (['web-search', 'ai-analysis'].includes(proof.kind)) {
          assert.ok(
            typeof (proof.url || proof.source) === 'string' &&
              (proof.url || proof.source).length > 0,
            `${id} proof[].url ou source`,
          );
        }
      }
      if (['web-search', 'ai-analysis'].includes(point.proof.kind)) {
        assert.ok(
          typeof (point.proof.url || point.proof.source) === 'string' &&
            (point.proof.url || point.proof.source).length > 0,
          `${id} proof.url ou source`,
        );
      }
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
