import assert from 'node:assert/strict';
import test from 'node:test';

import { CKAN_SCREEN_REASON, examineCensus, screenCensus, screenVerdict } from './examine.mjs';
import { closeCensus, openCensus } from './schema.mjs';

const DAY = '2026-12-13T00:00:00.000Z';

function memory() {
  return openCensus({ file: ':memory:' });
}

function insert(
  db,
  {
    id,
    portal = 'au',
    resources = [],
    spatial = null,
    extras = {},
    priority = 10,
    status = 'pending',
  },
) {
  db.prepare(`
    INSERT INTO census_datasets
      (id, portal, title, resources, spatial, extras, priority, status, first_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    portal,
    `Jeu ${id}`,
    JSON.stringify(resources),
    spatial,
    JSON.stringify(extras),
    priority,
    status,
    DAY,
  );
}

function rowOf(db, id) {
  return db.prepare(`SELECT * FROM census_datasets WHERE id = ?`).get(id);
}

test('screenVerdict lit le signal géographique sans réseau', () => {
  assert.equal(screenVerdict({ resources: [{ kind: 'geojson', url: 'a.geojson' }] }), 'geo');
  assert.equal(screenVerdict({ resources: [{ kind: 'wfs', url: 'a?service=WFS' }] }), 'geo');
  assert.equal(screenVerdict({ resources: [{ kind: 'arcgis', url: 'a/FeatureServer' }] }), 'geo');
  assert.equal(screenVerdict({ resources: [{ kind: 'kml', url: 'a.kml' }] }), 'geo');
  assert.equal(screenVerdict({ resources: [{ kind: 'csv', datastore: true }] }), 'geo');
  assert.equal(screenVerdict({ resources: [{ kind: 'pdf', geo: true }] }), 'geo');
  assert.equal(screenVerdict({ resources: [], spatial: 'POLYGON((0 0,1 0,1 1,0 0))' }), 'geo');
  assert.equal(
    screenVerdict({ resources: [], extras: JSON.stringify({ bbox: '151.1,33.4,151.3,33.5' }) }),
    'geo',
  );
  assert.equal(
    screenVerdict({ resources: [], extras: { 'spatial-reference': 'EPSG:4326' } }),
    'geo',
  );
});

test('screenVerdict laisse une fiche administrative tranquille', () => {
  assert.equal(
    screenVerdict({ resources: [{ kind: 'pdf', format: 'PDF', url: 'budget.pdf' }] }),
    'clear',
  );
  assert.equal(
    screenVerdict({
      resources: [{ kind: 'xlsx', format: 'XLSX', url: 'rapport.xlsx' }],
      extras: JSON.stringify({ 'contact-email': 'a@b.c' }),
    }),
    'clear',
  );
  assert.equal(screenVerdict({}), 'clear');
  assert.equal(screenVerdict({ resources: 'pas du json', extras: 'x' }), 'clear');
});

test('screenCensus date les fiches vides et relève la priorité des candidates', () => {
  const db = memory();
  try {
    insert(db, { id: 'au:geo', resources: [{ kind: 'geojson', url: 'a.geojson' }], priority: 5 });
    insert(db, {
      id: 'au:spatial',
      resources: [{ kind: 'pdf', url: 'a.pdf' }],
      spatial: 'Canberra',
      priority: 5,
    });
    insert(db, { id: 'au:pdf', resources: [{ kind: 'pdf', url: 'budget.pdf' }] });
    insert(db, {
      id: 'au:done',
      resources: [{ kind: 'pdf', url: 'old.pdf' }],
      status: 'connected',
    });
    const result = screenCensus({ db, now: () => DAY });
    assert.equal(result.screened, 3);
    assert.equal(result.geo, 2);
    assert.equal(result.clear, 1);
    assert.deepEqual(result.byPortal, [{ portal: 'au', screened: 3, geo: 2, clear: 1 }]);

    const geo = rowOf(db, 'au:geo');
    assert.equal(geo.status, 'pending');
    assert.ok(geo.priority >= 60);
    assert.equal(rowOf(db, 'au:spatial').status, 'pending');

    const clear = rowOf(db, 'au:pdf');
    assert.equal(clear.status, 'no-location');
    assert.equal(clear.reason, CKAN_SCREEN_REASON);
    assert.equal(clear.examined_at, DAY);

    // Une fiche déjà lue ne change ni de statut ni de date.
    const done = rowOf(db, 'au:done');
    assert.equal(done.status, 'connected');
    assert.equal(done.examined_at, null);
    assert.equal(done.priority, 10);

    // Rejouer le tri ne ferme plus rien : seules les candidates restent
    // `pending`, et leur priorité est déjà relevée.
    const again = screenCensus({ db, now: () => DAY });
    assert.equal(again.screened, 2);
    assert.equal(again.clear, 0);
    assert.equal(again.geo, 2);
  } finally {
    closeCensus(db);
  }
});

test('screenCensus borne par portail et par limite', () => {
  const db = memory();
  try {
    for (const portal of ['au', 'ca']) {
      for (const index of [1, 2, 3]) {
        insert(db, {
          id: `${portal}:${index}`,
          portal,
          resources: [{ kind: 'pdf', url: `${index}.pdf` }],
          priority: 10 - index,
        });
      }
    }
    const bounded = screenCensus({ db, portal: 'ca', limit: 2, now: () => DAY });
    assert.equal(bounded.screened, 2);
    assert.equal(bounded.clear, 2);
    assert.deepEqual(
      bounded.byPortal.map((entry) => entry.portal),
      ['ca'],
    );
    assert.equal(
      db.prepare(`SELECT COUNT(*) AS n FROM census_datasets WHERE portal = 'ca' AND status = 'pending'`).get().n,
      1,
    );
    assert.equal(
      db.prepare(`SELECT COUNT(*) AS n FROM census_datasets WHERE portal = 'au' AND status = 'pending'`).get().n,
      3,
    );
    const rest = screenCensus({ db, now: () => DAY });
    assert.equal(rest.screened, 4);
  } finally {
    closeCensus(db);
  }
});

test('examineCensus se borne à un seul portail', async () => {
  const db = memory();
  try {
    insert(db, { id: 'au:1', resources: [{ kind: 'geojson', url: 'https://example.invalid/a.geojson' }] });
    insert(db, { id: 'ca:1', portal: 'ca', resources: [{ kind: 'geojson', url: 'https://example.invalid/b.geojson' }] });
    const offline = () => Promise.reject(new Error('réseau coupé'));
    const result = await examineCensus({
      db,
      portal: 'au',
      limit: 5,
      concurrency: 1,
      fetchImpl: offline,
    });
    assert.equal(result.requested, 1);
    assert.equal(result.done, 1);
    assert.equal(rowOf(db, 'ca:1').status, 'pending');
    assert.notEqual(rowOf(db, 'au:1').status, 'pending');
  } finally {
    closeCensus(db);
  }
});

test('examineCensus écrit le budget de lecture et la raison datée', async () => {
  const db = memory();
  try {
    db.prepare(`
      INSERT INTO census_portals (id, label, base, country, status)
      VALUES ('au', 'data.gov.au', 'https://data.gov.au', 'AU', 'complete')
    `).run();
    for (let index = 1; index <= 4; index += 1)
      insert(db, {
        id: `au:${index}`,
        resources: [{ kind: 'geojson', url: `https://example.invalid/${index}.geojson` }],
      });
    const offline = () => Promise.reject(new Error('réseau coupé'));
    const result = await examineCensus({
      db,
      portal: 'au',
      limit: 2,
      concurrency: 1,
      fetchImpl: offline,
      budget: { datasets: 2, ms: 60_000 },
    });
    assert.equal(result.requested, 2);
    assert.equal(result.done, 2);
    const portal = db.prepare(`SELECT * FROM census_portals WHERE id = 'au'`).get();
    assert.equal(portal.examine_budget_datasets, 2);
    assert.equal(portal.examine_budget_ms, 60_000);
    assert.match(portal.examine_error, /budget d'examen atteint le /);
    assert.ok(portal.examine_read_at);
    const left = db
      .prepare(`SELECT COUNT(*) AS count FROM census_datasets WHERE status = 'pending'`)
      .get();
    assert.equal(left.count, 2);
  } finally {
    closeCensus(db);
  }
});
