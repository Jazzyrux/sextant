import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  geometryPoint,
  parseCsv,
  readAdsb,
  readArray,
  readCanadaAlerts,
  readCsvByHeader,
  readEntry,
  readOfacSdn,
  readEonet,
  readFeedItems,
  readGeoJson,
  readGpsJamManifest,
  readGppd,
  readODataCount,
  readOpen511,
  readSafecast,
  readHappinessScores,
  readWikidataPlaces,
  readJsonRecords,
  readJsonRecordsByCountry,
  readSanctionsXml,
  readSaskAlert,
} from './readers.mjs';

test('a GeoJSON point stays a point, a polygon becomes its centroid', () => {
  assert.deepEqual(
    geometryPoint({ type: 'Point', coordinates: [2.35, 48.85] }),
    { lon: 2.35, lat: 48.85 },
  );
  assert.deepEqual(
    geometryPoint({
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
          [0, 0],
        ],
      ],
    }),
    { lon: 1, lat: 1 },
  );
  assert.equal(geometryPoint({ type: 'Point', coordinates: ['x', 'y'] }), null);
  assert.equal(geometryPoint(null), null);
});

test('EONET reads its latest geometry, and skips an event without one', () => {
  const result = readEonet({
    events: [
      {
        title: 'Wildfire',
        categories: [{ title: 'Wildfires' }],
        geometry: [{ type: 'Point', coordinates: [-120.5, 39.1] }],
      },
      { title: 'No point', geometry: [] },
    ],
  });
  assert.equal(result.count, 1);
  assert.deepEqual(result.points[0], {
    lon: -120.5,
    lat: 39.1,
    title: 'Wildfire',
    meta: 'Wildfires',
  });
});

test('NWS alerts keep their point and their headline', () => {
  const result = readGeoJson({
    features: [
      {
        properties: { headline: 'Severe Thunderstorm', severity: 'Severe' },
        geometry: { type: 'Point', coordinates: [-97.5, 35.4] },
      },
      { properties: {}, geometry: null },
    ],
  });
  assert.equal(result.count, 1);
  assert.equal(result.points[0].title, 'Severe Thunderstorm');
});

test('Open511 events read the geography they publish', () => {
  const result = readOpen511({
    events: [
      {
        event_type: 'INCIDENT',
        geography: { type: 'Point', coordinates: [-123.1, 49.2] },
        roads: [{ name: 'Highway 1' }],
      },
    ],
  });
  assert.equal(result.count, 1);
  assert.equal(result.points[0].meta, 'Highway 1');
});

test('the aircraft reader keeps positions, and the military reader filters the flag', () => {
  const document = {
    ac: [
      { flight: 'AFR123', lat: 48.9, lon: 2.4, dbFlags: 0 },
      { flight: 'RCH456', lat: 49.1, lon: 2.6, dbFlags: 1 },
      { flight: 'NOPOS', lat: null, lon: null },
    ],
  };
  assert.equal(readAdsb(document).count, 2);
  const military = readAdsb(document, { militaryOnly: true });
  assert.equal(military.count, 1);
  assert.equal(military.points[0].title, 'RCH456');
});

test('a JSON array is count-only, and so is a feed document', () => {
  assert.deepEqual(readArray([{ a: 1 }, { a: 2 }]), { count: 2, points: [] });
  assert.equal(
    readFeedItems('<rss><channel><item/><item/></channel></rss>').count,
    2,
  );
  assert.equal(readFeedItems('<feed><entry/><entry/><entry/></feed>').count, 3);
  assert.throws(() => readFeedItems('<html></html>'), /RSS|Atom/);
  assert.throws(() => readArray({}), /tableau/);
});

test('every point read is stored: there is no reader cap', () => {
  const features = Array.from({ length: 5005 }, (_, index) => ({
    properties: {},
    geometry: { type: 'Point', coordinates: [index / 100, 1] },
  }));
  const result = readGeoJson({ features });
  assert.equal(result.count, 5005);
  assert.equal(result.points.length, 5005, 'aucun point n’est coupé');
  assert.equal(Object.hasOwn(result, 'limite'), false, 'aucune limite déclarée');
});

test('304 613 mineral sites are read and stored whole, with no declared cap', () => {
  const header = 'dep_id,site_name,latitude,longitude,country,commod1,dep_type,url';
  const rows = Array.from(
    { length: 304_613 },
    (_, index) =>
      `${index},Site ${index},${(index % 170) - 85}.5,${(index % 350) - 175}.25,Chile,Copper,Unknown,`,
  );
  const result = readCsvByHeader([header, ...rows].join('\n'), {
    fields: {
      id: 'dep_id',
      name: 'site_name',
      country: 'country',
      commodity: 'commod1',
      lat: 'latitude',
      lon: 'longitude',
    },
    point: { title: 'name', meta: ['commodity', 'country'] },
  });
  assert.equal(result.count, 304_613);
  assert.equal(result.points.length, 304_613);
  assert.equal(Object.hasOwn(result, 'limite'), false);
});

test('an unknown reader is an error, never an empty result', () => {
  assert.throws(() => readEntry({ reader: 'mystery' }, {}), /lecteur inconnu/);
});

test('an ArcGIS event keeps its own title field', () => {
  const result = readGeoJson({
    features: [
      {
        properties: { EVENT_NAME: 'Landslide', ORDER_ALERT_STATUS: 'Alert' },
        geometry: { type: 'Point', coordinates: [-122.4, 52.8] },
      },
    ],
  });
  assert.equal(result.points[0].title, 'Landslide');
  assert.equal(result.points[0].meta, 'Alert');
});

test('Safecast reads one point per measurement and keeps its dose', () => {
  const result = readSafecast([
    {
      value: 39,
      unit: 'cpm',
      latitude: 35.6,
      longitude: 139.6,
      captured_at: '2024-11-16T00:18:30Z',
    },
    { value: 40, unit: 'cpm', latitude: null, longitude: null },
  ]);
  assert.equal(result.count, 1);
  assert.deepEqual(result.points[0], {
    lon: 139.6,
    lat: 35.6,
    title: '39 cpm',
    meta: '2024-11-16T00:18:30Z',
  });
});

test('Saskatchewan CAP points are latitude first', () => {
  const result = readSaskAlert({
    entries: [
      {
        point: '58.059559 -103.431010',
        event_en: 'snowfall',
        coverage_en: 'North',
      },
      { summary_fr: 'sans point' },
    ],
  });
  assert.equal(result.count, 1);
  assert.equal(result.points[0].lat, 58.059559);
  assert.equal(result.points[0].lon, -103.43101);
  assert.equal(result.points[0].title, 'snowfall');
});

test('an OData total is read from @odata.count, never from the page length', () => {
  assert.deepEqual(readODataCount({ '@odata.count': 3211, value: [{}] }), {
    count: 3211,
    points: [],
  });
  assert.throws(() => readODataCount({ value: [{}] }), /@odata.count/);
});

test('the CSV reader honours quotes, doubled quotes and CRLF', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n'), [
    ['a', 'b'],
    ['x, y', 'he said "hi"'],
  ]);
});

test('gpsjam reads the newest day and the count the source publishes', () => {
  const manifest = readGpsJamManifest(
    'date,suspect,num_bad_aircraft_hexes,source\n2026-12-09,false,714,merged\n2026-12-10,false,648,merged\n',
  );
  assert.deepEqual(manifest, { date: '2026-12-10', bad: 648 });
  assert.throws(
    () => readGpsJamManifest('date,source\n2026-12-10,merged\n'),
    /colonnes/,
  );
});

test('the power plant reader keeps renewable plants that publish a position', () => {
  const csv = [
    'name,latitude,longitude,primary_fuel',
    'Kajaki,32.322,65.119,Hydro',
    'Some Coal,-1.2,30.1,Coal',
    'Nowhere,,,Solar',
  ].join('\n');
  const result = readGppd(csv);
  assert.equal(result.count, 1);
  assert.deepEqual(result.points[0], {
    lon: 65.119,
    lat: 32.322,
    title: 'Kajaki',
    meta: 'hydro',
  });
  assert.throws(() => readGppd('a,b\n1,2\n'), /colonnes/);
});

test('Canadian alerts add up three provincial feeds, and an empty one is zero', () => {
  const result = readCanadaAlerts({
    bc: {
      features: [
        {
          properties: { EVENT_NAME: 'Evacuation' },
          geometry: { type: 'Point', coordinates: [-122.4, 52.8] },
        },
      ],
    },
    sask: { entries: [{ point: '58.0 -103.4', event_en: 'snowfall' }] },
    alberta: '<feed><updated>2026-12-11T07:06:02-06:00</updated></feed>',
  });
  assert.equal(result.count, 2);
  assert.equal(result.points.length, 2);
});

test('the CSV reader takes its columns by name, never by order', () => {
  // Same data as the publisher writes it: a report date above the header, and
  // the columns in an order no code may assume.
  const text = [
    'Report Date: 11-Dec-2026',
    'Regime Name,Unique ID,Name 6,Designation Type,Date Designated',
    'Regulations 2020,AFG0002,ROSHAN MONEY EXCHANGE,Entity,29/06/2012',
    '"Regulations, 2019",DPR0075,Petrel 8,Ship,03/10/2017',
  ].join('\n');
  const result = readCsvByHeader(text, {
    fields: {
      id: 'Unique ID',
      name: 'Name 6',
      regime: 'Regime Name',
      designation: 'Designation Type',
      designatedAt: 'Date Designated',
    },
    uniqueBy: 'id',
  });
  assert.equal(result.count, 2);
  assert.equal(result.records[1].regime, 'Regulations, 2019');
  assert.equal(result.records[1].designation, 'Ship');
  assert.equal(result.meta['Report Date'], '11-Dec-2026');
  // No coordinates in the document: no point is invented for a record.
  assert.deepEqual(result.points, []);
});

test('a missing CSV column is a named error, and an empty cell stays empty', () => {
  const text = 'Unique ID,Name 6\nAFG0001,\nAFG0002,\n';
  assert.throws(
    () =>
      readCsvByHeader(text, {
        fields: { id: 'Unique ID', regime: 'Regime Name' },
      }),
    /Regime Name/,
  );
  const result = readCsvByHeader(text, {
    fields: { id: 'Unique ID', name: 'Name 6' },
    uniqueBy: 'id',
  });
  assert.equal(result.count, 2);
  // An empty cell is empty, not a zero and not a dropped row.
  assert.equal(result.records[0].name, '');
  assert.throws(() => readCsvByHeader('a,b\n1,2\n', { fields: {} }), /colonne/);
});

test('a repeated identifier keeps one record, and a later row fills an empty field', () => {
  // The published list opens a person with a name-less row, then names them.
  const text = [
    'Unique ID,Name 1,Name 6,Address Line 1',
    'RUS0078,,,"Ulitsa, 1"',
    'RUS0078,Sergei,Beseda,',
    'RUS0078,Sergey,Beseda,',
  ].join('\n');
  const result = readCsvByHeader(text, {
    fields: {
      id: 'Unique ID',
      givenName: 'Name 1',
      name: 'Name 6',
      address: 'Address Line 1',
    },
    uniqueBy: 'id',
  });
  assert.equal(result.count, 1);
  assert.equal(result.records[0].givenName, 'Sergei');
  assert.equal(result.records[0].name, 'Beseda');
  // The first row's address stays: a later row never overwrites a filled field.
  assert.equal(result.records[0].address, 'Ulitsa, 1');
});

test('the EU sanctions XML reader keeps one record per entity, with its type', () => {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<export generationDate="2026-12-10T15:54:36.135+01:00">',
    '  <sanctionEntity designationDate="2002-06-18" euReferenceNumber="EU.27.28" logicalId="13">',
    '    <regulation programme="IRQ" numberTitle="1210/2003 (OJ L169)"/>',
    '    <subjectType code="person"/>',
    '    <nameAlias wholeName="Saddam Hussein Al-Tikriti" firstName="Saddam" strong="true"/>',
    '    <nameAlias wholeName="Abu Ali" strong="false"/>',
    '  </sanctionEntity>',
    '  <sanctionEntity designationDate="2021-03-02" euReferenceNumber="EU.1.2" logicalId="14">',
    '    <regulation programme="BLR" numberTitle="765/2006"/>',
    '    <subjectType code="enterprise"/>',
    '    <nameAlias wholeName="Belinvestengineering" strong="true"/>',
    '  </sanctionEntity>',
    '</export>',
  ].join('\n');
  const result = readSanctionsXml(xml);
  assert.equal(result.count, 2);
  assert.equal(result.records[0].name, 'Saddam Hussein Al-Tikriti');
  assert.equal(result.records[0].designation, undefined);
  assert.equal(result.records[0].subjectType, 'person');
  assert.equal(result.records[1].subjectType, 'enterprise');
  assert.equal(result.records[1].regime, 'BLR · 765/2006');
  // The export publishes its own date, and no coordinate for anyone.
  assert.equal(result.meta['Report Date'], '2026-12-10');
  assert.deepEqual(result.points, []);
  assert.throws(() => readSanctionsXml('<html></html>'), /sanctionEntity/);
});

test('a CSV with coordinates becomes points, and a row without one is not placed', () => {
  const text = [
    'dep_id,site_name,latitude,longitude,country,commod1,dep_type,url',
    '1,Horse Mountain,39.69999,-106.20061,United States,Uranium,Unknown,https://example.test/show-mrds.php?dep_id=1',
    '2,No Position,,,Chile,Copper,Unknown,https://example.test/show-mrds.php?dep_id=2',
    '3,Tronoh Mine,4.77001,101.10923,Malaysia,Tin,Unknown,',
  ].join('\n');
  const result = readCsvByHeader(text, {
    fields: {
      id: 'dep_id',
      name: 'site_name',
      country: 'country',
      commodity: 'commod1',
      url: 'url',
      lat: 'latitude',
      lon: 'longitude',
    },
    point: { title: 'name', meta: ['commodity', 'country'], link: 'url' },
  });
  // The count is the rows that carry a position: the empty row is not one.
  assert.equal(result.count, 2);
  assert.equal(result.points.length, 2);
  assert.deepEqual(
    { lon: result.points[0].lon, lat: result.points[0].lat },
    { lon: -106.20061, lat: 39.69999 },
  );
  assert.equal(result.points[0].title, 'Horse Mountain');
  assert.equal(result.points[0].meta, 'Uranium · United States');
  assert.match(result.points[0].link, /dep_id=1$/);
  // An empty link cell adds no link, and no row is moved to 0,0.
  assert.equal(result.points[1].link, undefined);
});

test('a point filter keeps one kind of row from a mixed table', () => {
  const text = [
    'id,name,fuel,capacity_mw,latitude,longitude,country',
    '1,Atucha,Nuclear,370,-33.967,-59.2059,Argentina',
    '2,Some Dam,Hydro,100,-32.2,-64.4,Argentina',
    '3,No Place,Nuclear,50,,,Argentina',
  ].join('\n');
  const result = readCsvByHeader(text, {
    fields: {
      id: 'id',
      name: 'name',
      fuel: 'fuel',
      capacity: 'capacity_mw',
      country: 'country',
      lat: 'latitude',
      lon: 'longitude',
    },
    point: {
      title: 'name',
      meta: ['capacity', 'country'],
      keep: { key: 'fuel', equals: 'Nuclear' },
    },
  });
  // Only the nuclear row with a position survives: the dam is another layer,
  // and the placeless reactor is not moved to 0,0.
  assert.equal(result.count, 1);
  assert.equal(result.points[0].title, 'Atucha');
  assert.equal(result.points[0].meta, '370 · Argentina');
});

test('the JSON records reader keeps the source values and builds no point', () => {
  const document = {
    items: [
      {
        year: 2024,
        coo_name: 'Afghanistan',
        coa_name: 'Albania',
        refugees: 5,
        asylum_seekers: 0,
        idps: '0',
        returned_refugees: '0',
        stateless: '0',
      },
      {
        year: 2024,
        coo_name: 'Afghanistan',
        coa_name: 'Egypt',
        refugees: 45,
        asylum_seekers: 408,
        stateless: '-',
      },
    ],
  };
  const result = readJsonRecords(document, {
    fields: {
      year: 'year',
      origin: 'coo_name',
      asylum: 'coa_name',
      refugees: 'refugees',
      stateless: 'stateless',
    },
  });
  assert.equal(result.count, 2);
  assert.deepEqual(result.points, []);
  assert.equal(result.records[0].origin, 'Afghanistan');
  assert.equal(result.records[0].refugees, '5');
  // A key the row does not publish stays empty, and '-' stays '-': the
  // source's own token, never turned into a zero.
  assert.equal(result.records[1].stateless, '-');
  assert.equal(result.records[1].asylum, 'Egypt');
  assert.throws(
    () => readJsonRecords({}, { fields: { year: 'year' } }),
    /items/,
  );
  assert.throws(() => readJsonRecords({ items: [] }, { fields: {} }), /champ/);
});

test('a country position is derived once per country, and the fiche names the reference', () => {
  const document = {
    items: [
      { coo_name: 'Afghanistan', coo_iso: 'AFG', refugees: '5', idps: '0' },
      { coo_name: 'Afghanistan', coo_iso: 'AFG', refugees: '45', idps: '-' },
      { coo_name: 'South Sudan', coo_iso: 'SSD', refugees: '7', idps: '1000' },
      // No country the reference can place: kept as a record, never at 0,0.
      { coo_name: 'Unknown ', coo_iso: 'UNK', refugees: '9', idps: '0' },
    ],
  };
  const reference = {
    meta: { title: 'Natural Earth', aliases: { SSD: 'SDS' } },
    points: {
      AFG: { name: 'Afghanistan', lat: 34.15, lon: 65.8 },
      SDS: { name: 'South Sudan', lat: 8.72, lon: 29.15 },
    },
  };
  const result = readJsonRecordsByCountry(
    document,
    {
      items: 'items',
      fields: {
        origin: 'coo_name',
        originIso: 'coo_iso',
        refugees: 'refugees',
        idps: 'idps',
      },
      position: {
        iso: 'originIso',
        note: "point dérivé du pays d'origine",
        reference: 'référentiel Natural Earth 1:10m admin-0',
      },
    },
    reference,
  );
  // Every fiche is kept; the points are one per country, not one per fiche.
  assert.equal(result.count, 4);
  assert.equal(result.points.length, 2);
  assert.equal(result.points[0].title, 'Afghanistan');
  assert.deepEqual(
    { lon: result.points[0].lon, lat: result.points[0].lat },
    { lon: 65.8, lat: 34.15 },
  );
  assert.equal(
    result.points[0].meta,
    "2 fiches · point dérivé du pays d'origine · référentiel Natural Earth 1:10m admin-0",
  );
  // The alias sends the source code (SSD) to the reference's own code (SDS).
  assert.equal(result.points[1].title, 'South Sudan');
  assert.equal(result.meta['Fiches sans point de pays'], 1);
  assert.equal(result.records[0].position, "point dérivé du pays d'origine · référentiel Natural Earth 1:10m admin-0");
  assert.equal(result.records[3].position, 'pays sans point de reference dans le referentiel');
  assert.throws(() => readJsonRecordsByCountry({}, { fields: { a: 'a' } }), /items/);
  assert.throws(
    () => readJsonRecordsByCountry({ items: [] }, { fields: { a: 'a' } }),
    /pays/,
  );
});

test('happiness keeps the newest year, and the position comes from the World Bank reference', () => {
  const csv = [
    'entity,code,year,cantril_ladder_score',
    'Albania,ALB,2024,6.1',
    'Albania,ALB,2025,5.66',
    'Nowhere,NOW,2025,7',
  ].join('\n');
  const countries = [
    { page: 1 },
    [
      { id: 'ALB', latitude: '41.3317', longitude: '19.8172' },
      { id: 'NOW', latitude: '', longitude: '' },
    ],
  ];
  const result = readHappinessScores(csv, countries);
  // One point for the newest year, and only for a country the reference places.
  assert.equal(result.count, 1);
  assert.equal(result.points.length, 1);
  assert.equal(result.points[0].title, 'Albania');
  assert.deepEqual(
    { lon: result.points[0].lon, lat: result.points[0].lat },
    { lon: 19.8172, lat: 41.3317 },
  );
  assert.match(result.points[0].meta, /5\.66 \/ 10 · 2025/);
  assert.match(result.points[0].meta, /Banque mondiale/);
  assert.equal(result.meta['Rangée la plus récente'], '2025');
});

test('a Wikidata row is a point when it names a place and a WKT point', () => {
  const document = {
    results: {
      bindings: [
        {
          label: { value: 'Tokyo Stock Exchange' },
          coord: { value: 'Point(139.778888888 35.682583333)' },
          note: { value: 'Japan' },
        },
        // No point: the row is dropped, never moved to 0,0.
        { label: { value: 'Somewhere' }, coord: { value: '' } },
        // No name: a point with no title says nothing.
        { coord: { value: 'Point(1 2)' } },
      ],
    },
  };
  const result = readWikidataPlaces(document);
  assert.equal(result.count, 1);
  assert.equal(result.points[0].title, 'Tokyo Stock Exchange');
  assert.equal(result.points[0].meta, 'Japan · position : Wikidata');
  assert.deepEqual(
    { lon: result.points[0].lon, lat: result.points[0].lat },
    { lon: 139.778888888, lat: 35.682583333 },
  );
});

test('the OFAC reader keeps one record per entry, and its date is mm/dd/yyyy', () => {
  // L'OFAC écrit mm/jj/aaaa : 12/10/2026 est le 10 décembre 2026.
  const xml = `<?xml version="1.0"?>
<sdnList>
  <publshInformation><Publish_Date>12/10/2026</Publish_Date><Record_Count>2</Record_Count></publshInformation>
  <sdnEntry>
    <uid>36</uid><lastName>AEROCARIBBEAN AIRLINES</lastName><sdnType>Entity</sdnType>
    <programList><program>CUBA</program></programList>
  </sdnEntry>
  <sdnEntry>
    <uid>2676</uid><firstName>Saddam</firstName><lastName>HUSSEIN</lastName><sdnType>Individual</sdnType>
    <programList><program>IRAQ2</program></programList>
  </sdnEntry>
</sdnList>`;
  const result = readOfacSdn(xml);
  assert.equal(result.count, 2);
  assert.deepEqual(result.points, [], 'aucune coordonnée : aucun point');
  assert.equal(result.meta['Report Date'], '2026-12-10');
  assert.equal(result.records[0].subjectType, 'entity');
  assert.equal(result.records[0].updatedAt, '2026-12-10');
  assert.equal(result.records[1].givenName, 'Saddam');
  assert.equal(result.records[1].regime, 'IRAQ2');
});

test('the emergency reader is the aircraft reader on the merged documents', () => {
  const result = readEntry(
    { reader: 'adsb-emergency' },
    { ac: [{ hex: 'c047c9', lat: 47.4, lon: -122.2, squawk: '7700' }] },
  );
  assert.equal(result.count, 1);
  assert.equal(result.points[0].lon, -122.2);
});
