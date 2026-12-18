import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

import { loadCaseCatalogue, resetCaseCatalogueCache } from '../scripts/atlas-case-catalogue.mjs';
import { simulationRoute } from '../scripts/atlas-simulation.mjs';
import { resetZoneFluxCaches } from '../src/layers/franceIgn/zoneFlux.js';
import { resetWfsFluxCaches } from '../src/layers/franceIgn/wfsFlux.js';

const publicDir = new URL('../public/', import.meta.url);
const jsonRes = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const xmlRes = (value, status = 200) => new Response(String(value), {
  status,
  headers: { 'Content-Type': 'application/xml' },
});

function chargerOrchestre(fetchImpl) {
  const code = readFileSync(new URL('../public/atlas/simulation-orchestre.js', import.meta.url), 'utf8');
  const sandbox = { window: null, URL, URLSearchParams, setTimeout, console };
  sandbox.window = {
    location: { href: 'https://sextant.test/atlas/' },
    fetch: fetchImpl,
  };
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(code, sandbox);
  return sandbox.window.ATLAS_SIMULATION_ORCHESTRE;
}

function capsXml({ countDefault = 2, href = 'https://data.geopf.fr/wfs' } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata>
    <ows:Operation name="GetFeature">
      <ows:DCP><ows:HTTP><ows:Get xlink:href="${href}"/></ows:HTTP></ows:DCP>
      <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
      <ows:Constraint name="CountDefault"><ows:DefaultValue>${countDefault}</ows:DefaultValue></ows:Constraint>
    </ows:Operation>
  </ows:OperationsMetadata>
  <FeatureType><Name>SERVICE_TEST:adresses</Name><Title>Données Base Adresse Nationale</Title><Abstract>BAN test</Abstract>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS></FeatureType>
</wfs:WFS_Capabilities>`;
}

function banFixture({ matched = 5, pageSize = 2 } = {}) {
  const rows = Array.from({ length: matched }, (_, i) => ({
    type: 'Feature',
    id: `ban.${i}`,
    geometry: { type: 'Point', coordinates: [0.2 + (i % 100) * 0.001, 0.5] },
    properties: { id: `adresse-${i}`, numero: String(i + 1), nom_voie: `Rue ${i + 1}`, code_postal: '00000', nom_commune: 'Test' },
  }));
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    calls.push(parsed.href);
    if (parsed.searchParams.get('request') === 'GetCapabilities') return xmlRes(capsXml({ countDefault: pageSize }));
    if (parsed.searchParams.get('request') === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || pageSize);
      const slice = rows.slice(start, start + count);
      return jsonRes({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice });
    }
    return new Response('not found', { status: 404 });
  };
  return { calls, fetchImpl };
}

const WFS_CAPS = `<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0" xmlns:wfs="http://www.opengis.net/wfs/2.0" xmlns:ows="http://www.opengis.net/ows/1.1" xmlns:xlink="http://www.w3.org/1999/xlink">
  <ows:OperationsMetadata><ows:Operation name="GetFeature">
    <ows:DCP><ows:HTTP><ows:Get xlink:href="https://data.geopf.fr/wfs"/></ows:HTTP></ows:DCP>
    <ows:Parameter name="outputFormat"><ows:AllowedValues><ows:Value>application/json</ows:Value></ows:AllowedValues></ows:Parameter>
    <ows:Constraint name="CountDefault"><ows:DefaultValue>2</ows:DefaultValue></ows:Constraint>
  </ows:Operation></ows:OperationsMetadata>
  <FeatureType><Name>BDTOPO_V3:troncon_de_route</Name><Title>BD TOPO® : Tronçons de route</Title>
    <DefaultCRS>urn:ogc:def:crs:EPSG::4326</DefaultCRS></FeatureType>
</wfs:WFS_Capabilities>`;

const WFS_SCHEMA = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:gml="http://www.opengis.net/gml/3.2">
  <xsd:complexType name="routesType"><xsd:complexContent><xsd:extension base="gml:AbstractFeatureType"><xsd:sequence>
    <xsd:element maxOccurs="1" minOccurs="0" name="cleabs" nillable="true" type="xsd:string"/>
    <xsd:element maxOccurs="1" minOccurs="0" name="geometrie" nillable="true" type="gml:CurvePropertyType"/>
  </xsd:sequence></xsd:extension></xsd:complexContent></xsd:complexType>
  <xsd:element name="troncon_de_route" substitutionGroup="gml:AbstractFeature" type="x:routesType"/>
</xsd:schema>`;

function wfsFixture({ matched = 20 } = {}) {
  const rows = Array.from({ length: matched }, (_, i) => ({
    type: 'Feature',
    id: `route.${i}`,
    geometry: { type: 'LineString', coordinates: [[2.3 + i / 1000, 48.85], [2.31 + i / 1000, 48.86]] },
    properties: { cleabs: `route.${i}` },
  }));
  const calls = [];
  let ticks = 0;
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    const request = parsed.searchParams.get('request');
    calls.push(parsed.href);
    if (request === 'GetCapabilities') return new Response(WFS_CAPS, { status: 200 });
    if (request === 'DescribeFeatureType') return new Response(WFS_SCHEMA, { status: 200 });
    if (request === 'GetFeature' && parsed.searchParams.get('resultType') === 'hits') {
      return new Response(`<wfs:FeatureCollection numberMatched="${matched}" numberReturned="0"/>`, { status: 200 });
    }
    if (request === 'GetFeature') {
      const start = Number(parsed.searchParams.get('startIndex') || 0);
      const count = Number(parsed.searchParams.get('count') || 5000);
      const slice = rows.slice(start, start + count);
      return jsonRes({ type: 'FeatureCollection', numberMatched: matched, numberReturned: slice.length, features: slice });
    }
    return new Response('not found', { status: 404 });
  };
  return { calls, fetchImpl, clock: () => { ticks += 1; return 1000 + ticks; } };
}

test('étape 45 — catalogue : cache de données résolues seulement, jamais de promesse inter-requêtes', async () => {
  resetCaseCatalogueCache();
  let appels = 0;
  let liberer;
  const barriere = new Promise((resolve) => { liberer = resolve; });
  let premier = true;
  const env = {
    ASSETS: {
      fetch: async (request) => {
        appels += 1;
        if (premier) {
          premier = false;
          await barriere;
        }
        const url = new URL(request.url);
        try {
          const text = await readFile(new URL(`.${url.pathname}`, publicDir), 'utf8');
          return new Response(text, { headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('missing', { status: 404 });
        }
      },
    },
  };

  const p1 = loadCaseCatalogue(env);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const p2 = loadCaseCatalogue(env);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(appels >= 2, 'deux chargements concurrents lisent séparément : aucune promesse en cache module-level');
  liberer();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.cases.length, 10000);
  assert.equal(r2.cases.length, 10000);
  assert.ok(appels >= 20);

  const avant = appels;
  const r3 = await loadCaseCatalogue(env);
  assert.equal(appels, avant, 'le cache ne contient que des données résolues, réutilisées sans relire les assets');
  assert.equal(r3.cases.length, 10000);

  resetCaseCatalogueCache();
  let echecs = 0;
  const envCasse = {
    ASSETS: {
      fetch: async () => {
        echecs += 1;
        return new Response('missing', { status: 404 });
      },
    },
  };
  await assert.rejects(() => loadCaseCatalogue(envCasse));
  await assert.rejects(() => loadCaseCatalogue(envCasse));
  assert.equal(echecs, 2, 'un échec de lecture n’est pas mémorisé');
});

test('étape 45 — orchestration : unités lourdes sérialisées et parallélisme par défaut réduit à 1', async () => {
  let actifs = 0;
  let lourdesActives = 0;
  let maxActifs = 0;
  let maxLourdes = 0;
  let ticks = 0;
  const plan = {
    ok: true,
    unite: 'plan',
    orchestre: true,
    cas: 'ATL-45',
    type: 'charge_voirie',
    libelle: 'Charge de voirie',
    bbox: [0, 0, 2, 2],
    origine: { label: 'Test', source: 'test' },
    grille: 2,
    params: { zone: 'Zone test', niveau: 'commune', seuils: {}, filtres: { maille: 'commune' }, rendu: 'reseau', critere_score: null, sources: ['Test'] },
    couches: [
      { couche: 'entreprises', curseurInitial: 1 },
      { couche: 'ban', curseurInitial: 0 },
      { couche: 'population', curseurInitial: 0 },
    ],
    wfs: [{ couche: 'roads', curseurInitial: 0 }],
    nafInfo: null,
    naf: null,
  };
  const fakeFetch = async (url, init = {}) => {
    const parsed = new URL(String(url), 'https://atlas.test');
    const unite = parsed.searchParams.get('unite');
    if (unite === 'plan') return jsonRes(plan);
    if (unite === 'assemblage') {
      const body = JSON.parse(init.body || '{}');
      assert.equal(body.agregats.couches.entreprises.ok, true);
      assert.equal(body.agregats.couches.ban.ok, true);
      assert.equal(body.agregats.couches.population.ok, true);
      assert.equal(body.agregats.wfs.roads.ok, true);
      return jsonRes({ ok: true, statut: 'resultat', type: 'charge_voirie', cas: { id: 'ATL-45' }, totaux: {}, sources: [] });
    }
    const couche = parsed.searchParams.get('couche');
    const lourde = unite === 'wfs' || couche !== 'entreprises';
    actifs += 1;
    if (lourde) lourdesActives += 1;
    maxActifs = Math.max(maxActifs, actifs);
    maxLourdes = Math.max(maxLourdes, lourdesActives);
    await new Promise((resolve) => setTimeout(resolve, 15));
    actifs -= 1;
    if (lourde) lourdesActives -= 1;
    if (unite === 'wfs') {
      return jsonRes({
        ok: true, unite: 'wfs', couche, agregat: true,
        cellules: [{ row: 0, col: 0, compte: 1, metriques: { routes: 1 }, sommes: {}, moyennes: {}, exemples: [] }],
        horsBbox: 0, nextCurseur: null, nextStartIndex: null, done: true,
        objects: 1, objectsRead: 1, matched: 1, pages: 1, bytes: 10, latencyMs: 1,
        source: { name: 'Routes', endpoint: 'r', license: 'LO' },
      });
    }
    return jsonRes({
      ok: true, unite: 'zone-flux', couche, agregat: true,
      cellules: [{ row: 0, col: 0, compte: 1, metriques: { objets: 1 }, sommes: {}, moyennes: {}, exemples: [] }],
      horsBbox: 0, nextCurseur: null, done: true,
      compteurs: { objets: 1, objetsLus: 1, matched: 1, pages: 1, bytes: 10, latencyMs: 1 },
      source: { name: `Source ${couche}`, endpoint: couche, license: 'LO' },
    });
  };
  const api = chargerOrchestre(fakeFetch);

  const parDefaut = await api.orchestrer('/api/atlas/simulation?cas=ATL-45', {
    fetcher: fakeFetch,
    tentatives: 2,
    pause: async () => {},
  });
  assert.equal(parDefaut.orchestre, true);
  assert.equal(parDefaut.result.ok, true);
  assert.equal(maxActifs, 1, 'sans option, toutes les unités sont séquentielles');
  assert.equal(parDefaut.unites, 4);

  actifs = 0;
  lourdesActives = 0;
  maxActifs = 0;
  maxLourdes = 0;
  const parallele = await api.orchestrer('/api/atlas/simulation?cas=ATL-45', {
    fetcher: fakeFetch,
    parallellisme: 3,
    tentatives: 2,
    pause: async () => {},
  });
  assert.equal(parallele.result.ok, true);
  assert.equal(maxLourdes, 1, 'jamais deux unités lourdes simultanées, même avec parallellisme=3');
  assert.ok(maxActifs <= 2, `au plus une unité légère accompagne une unité lourde (max ${maxActifs})`);
  assert.equal(parallele.unites, 4);
});

test('étape 45 — orchestration : reprise 502/503/522/429 au même curseur sans perdre la progression', async () => {
  const journal = [];
  const delais = [];
  let curseur0 = 0;
  let curseur4 = 0;
  const plan = {
    ok: true, unite: 'plan', orchestre: true, cas: 'ATL-CURSEUR', type: 'charge_voirie',
    libelle: 'Charge de voirie', bbox: [0, 0, 2, 2], origine: { label: 'Test' }, grille: 2,
    params: { zone: 'Zone test', niveau: 'commune', seuils: {}, filtres: {}, rendu: 'reseau', critere_score: null, sources: ['Test'] },
    couches: [{ couche: 'ban', curseurInitial: 0 }],
    wfs: [],
    nafInfo: null,
    naf: null,
  };
  const uniteBan = (count, done) => jsonRes({
    ok: true, unite: 'zone-flux', couche: 'ban', agregat: true,
    cellules: [{ row: 0, col: 0, compte: count, metriques: { adresses: count }, sommes: {}, moyennes: {}, exemples: [] }],
    horsBbox: 0,
    nextCurseur: done ? null : 4,
    done,
    compteurs: { objets: count, objetsLus: count, matched: 3, pages: 1, bytes: 10, latencyMs: 1 },
    source: { name: 'BAN', endpoint: 'b', license: 'LO' },
  });
  const fakeFetch = async (url, init = {}) => {
    const parsed = new URL(String(url), 'https://atlas.test');
    const unite = parsed.searchParams.get('unite');
    if (unite === 'plan') return jsonRes(plan);
    if (unite === 'zone-flux') {
      const curseur = parsed.searchParams.get('curseur');
      journal.push(curseur);
      if (curseur === '0') {
        curseur0 += 1;
        if (curseur0 === 1) return new Response('Site unavailable', { status: 502 });
        if (curseur0 === 2) {
          return jsonRes({
            ok: false, statut: 'bloque',
            blocked: { code: 'source_bloquee', source: 'simulation:zone-flux', raison: 'amont 502', responseStatus: 502, chiffres: { objetsLus: 0 } },
          }, 503);
        }
        if (curseur0 === 3) return jsonRes({ ok: false, error: 'Trop de requêtes' }, 429);
        if (curseur0 === 4) return new Response('Site unavailable', { status: 522 });
        return uniteBan(2, false);
      }
      if (curseur === '4') {
        curseur4 += 1;
        if (curseur4 === 1) return new Response('Site unavailable', { status: 503 });
        return uniteBan(1, true);
      }
    }
    if (unite === 'assemblage') {
      const body = JSON.parse(init.body || '{}');
      const ban = body.agregats.couches.ban;
      assert.equal(ban.cellules[0].compte, 3, 'les cellules de la première unité sont conservées après reprise');
      assert.equal(ban.compteurs.objetsLus, 3);
      return jsonRes({ ok: true, statut: 'resultat', type: 'charge_voirie', cas: { id: 'ATL-CURSEUR' }, totaux: { objetsLus: 3 }, sources: [] });
    }
    return new Response('not found', { status: 404 });
  };
  const api = chargerOrchestre(fakeFetch);
  const out = await api.orchestrer('/api/atlas/simulation?cas=ATL-CURSEUR', {
    fetcher: fakeFetch,
    tentatives: 6,
    parallellisme: 1,
    pause: async (ms) => { delais.push(ms); },
  });
  assert.equal(out.orchestre, true);
  assert.equal(out.result.ok, true);
  assert.equal(out.result.statut, 'resultat');
  assert.deepEqual(journal, ['0', '0', '0', '0', '0', '4', '4']);
  assert.equal(curseur0, 5);
  assert.equal(curseur4, 2);
  assert.equal(out.unites, 2, 'les tentatives ne créent pas d’unité supplémentaire');
  assert.equal(delais.length, 5);
  assert.deepEqual(delais.slice(0, 4), [500, 1000, 2000, 4000]);
  assert.equal(delais[4], 500);
});

test('étape 45 — assemblage et exports : reprise 502/503/522 puis service des 4 formats', async () => {
  let assemblagePosts = 0;
  let pdfTentatives = 0;
  const exportsVus = [];
  const plan = {
    ok: true, unite: 'plan', orchestre: true, cas: 'ATL-EXP', type: 'charge_voirie',
    libelle: 'Charge de voirie', bbox: [0, 0, 2, 2], origine: { label: 'Test' }, grille: 2,
    params: { zone: 'Zone test', niveau: 'commune', seuils: {}, filtres: {}, rendu: 'reseau', critere_score: null, sources: ['Test'] },
    couches: [{ couche: 'entreprises', curseurInitial: 1 }],
    wfs: [],
    nafInfo: null,
    naf: null,
  };
  const typesExport = {
    csv: 'text/csv; charset=utf-8',
    texte: 'text/plain; charset=utf-8',
    geojson: 'application/geo+json; charset=utf-8',
    pdf: 'application/pdf',
  };
  const fakeFetch = async (url, init = {}) => {
    const parsed = new URL(String(url), 'https://atlas.test');
    const unite = parsed.searchParams.get('unite');
    if (unite === 'plan') return jsonRes(plan);
    if (unite === 'zone-flux') {
      return jsonRes({
        ok: true, unite: 'zone-flux', couche: 'entreprises', agregat: true,
        cellules: [{ row: 0, col: 0, compte: 1, metriques: { etablissements: 1 }, sommes: {}, moyennes: {}, exemples: [] }],
        horsBbox: 0, nextCurseur: null, done: true,
        compteurs: { objets: 1, objetsLus: 1, matched: 1, pages: 1, bytes: 10, latencyMs: 1 },
        source: { name: 'Entreprises', endpoint: 'e', license: 'LO' },
      });
    }
    if (unite === 'assemblage') {
      const format = parsed.searchParams.get('format');
      if (format === 'json') {
        assemblagePosts += 1;
        if (assemblagePosts === 1) return new Response('Site unavailable', { status: 502 });
        return jsonRes({ ok: true, statut: 'resultat', type: 'charge_voirie', cas: { id: 'ATL-EXP' }, totaux: {}, sources: [] });
      }
      exportsVus.push(format);
      if (format === 'pdf' && pdfTentatives++ === 0) return new Response('Site unavailable', { status: 522 });
      return new Response(`export-${format}`, {
        status: 200,
        headers: {
          'Content-Type': typesExport[format],
          'Content-Disposition': `attachment; filename="simulation.${format === 'texte' ? 'txt' : format}"`,
        },
      });
    }
    return new Response('not found', { status: 404 });
  };
  const api = chargerOrchestre(fakeFetch);
  const out = await api.orchestrer('/api/atlas/simulation?cas=ATL-EXP', {
    fetcher: fakeFetch,
    tentatives: 4,
    pause: async () => {},
  });
  assert.equal(out.result.ok, true);
  assert.equal(assemblagePosts, 2, 'assemblage rejoué après un 502 transitoire');
  assert.ok(api.dernierAssemblage());
  for (const format of ['texte', 'csv', 'geojson', 'pdf']) {
    const response = await api.exporter(format, {
      fetcher: fakeFetch,
      tentatives: 4,
      pause: async () => {},
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), new RegExp(typesExport[format].split(';')[0].replace('+', '\\+')));
    assert.match(response.headers.get('Content-Disposition'), /attachment/);
    assert.equal(await response.text(), `export-${format}`);
  }
  assert.equal(pdfTentatives, 2, 'export PDF rejoué après un 522 transitoire');
  assert.deepEqual(exportsVus.sort(), ['csv', 'geojson', 'pdf', 'pdf', 'texte']);
});

test('étape 45 — Worker : tranches BAN/WFS réduites par défaut et sous-requêtes bornées', async () => {
  resetZoneFluxCaches();
  const ban = banFixture({ matched: 20, pageSize: 2 });
  const banRes = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?type=charge_voirie&unite=zone-flux&couche=ban&bbox=0,0,2,2&grille=2&curseur=0'),
    {},
    { fetchImpl: ban.fetchImpl, clock: () => 1000 },
  );
  assert.equal(banRes.status, 200);
  const banBody = await banRes.json();
  assert.equal(banBody.ok, true);
  assert.equal(banBody.done, false);
  assert.equal(banBody.nextCurseur, 4, '2 pages BAN par défaut au lieu de 4');
  assert.equal(banBody.compteurs.objetsLus, 4);
  assert.equal(ban.calls.length, 3, '1 GetCapabilities + 2 pages GetFeature');
  assert.ok(ban.calls.length <= 50);

  resetZoneFluxCaches();
  ban.calls.length = 0;
  const banCapRes = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?type=charge_voirie&unite=zone-flux&couche=ban&bbox=0,0,2,2&grille=2&curseur=0&slicePages=100'),
    {},
    { fetchImpl: ban.fetchImpl, clock: () => 1000 },
  );
  const banCapBody = await banCapRes.json();
  assert.equal(banCapBody.ok, true);
  assert.equal(banCapBody.nextCurseur, 8, 'slicePages BAN plafonné côté Worker à 4 pages');
  assert.equal(ban.calls.length, 5);
  assert.ok(ban.calls.length <= 50);

  resetWfsFluxCaches();
  const wfs = wfsFixture({ matched: 20 });
  const wfsRes = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?type=charge_voirie&unite=wfs&couche=roads&bbox=2.3,48.85,2.4,48.89&grille=2&curseur=0'),
    {},
    { fetchImpl: wfs.fetchImpl, clock: wfs.clock, pageSize: 2 },
  );
  assert.equal(wfsRes.status, 200);
  const wfsBody = await wfsRes.json();
  assert.equal(wfsBody.ok, true);
  assert.equal(wfsBody.done, false);
  assert.equal(wfsBody.nextStartIndex, 6, '3 pages WFS par défaut au lieu de 6');
  assert.equal(wfsBody.pages, 3);
  assert.equal(wfsBody.objectsRead, 6);
  assert.ok(wfs.calls.length <= 50, `sous-requêtes unité WFS = ${wfs.calls.length}`);

  resetWfsFluxCaches();
  wfs.calls.length = 0;
  const wfsCapRes = await simulationRoute(
    new Request('https://sextant.test/api/atlas/simulation?type=charge_voirie&unite=wfs&couche=roads&bbox=2.3,48.85,2.4,48.89&grille=2&curseur=0&slicePages=100'),
    {},
    { fetchImpl: wfs.fetchImpl, clock: wfs.clock, pageSize: 2 },
  );
  const wfsCapBody = await wfsCapRes.json();
  assert.equal(wfsCapBody.ok, true);
  assert.equal(wfsCapBody.nextStartIndex, 12, 'slicePages WFS plafonné côté Worker à 6 pages');
  assert.equal(wfsCapBody.pages, 6);
  assert.ok(wfs.calls.length <= 50, `sous-requêtes unité WFS plafonnée = ${wfs.calls.length}`);
});

test('étape 45 — assemblage POST : les 4 exports texte, csv, geojson et pdf sont servis', async () => {
  const corps = {
    cas: null,
    type: 'charge_voirie',
    zone: 'Zone test',
    niveau: 'commune',
    seuils: {},
    filtres: { maille: 'commune' },
    rendu: 'tableau_classe',
    bbox: [0, 0, 2, 2],
    origine: { label: 'Test', source: 'test' },
    nafInfo: null,
    agregats: {
      couches: {
        ban: {
          ok: true,
          cellules: [{ row: 0, col: 0, compte: 3, metriques: { adresses: 3 }, sommes: {}, moyennes: {}, exemples: ['1 Rue A'] }],
          horsBbox: 0,
          compteurs: { objets: 3, objetsLus: 3, matched: 3, pages: 1, bytes: 50, latencyMs: 5 },
          source: { name: 'Source BAN', endpoint: 'https://x.test/b', license: 'LO' },
        },
      },
      wfs: {},
    },
  };
  const attendus = {
    texte: /^text\/plain/,
    csv: /^text\/csv/,
    geojson: /^application\/(geo\+json|json)/,
    pdf: /^application\/pdf/,
  };
  for (const [format, contentType] of Object.entries(attendus)) {
    const res = await simulationRoute(
      new Request(`https://sextant.test/api/atlas/simulation?unite=assemblage&format=${format}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
      }),
      {},
      { fetchImpl: async () => { throw new Error('aucun appel externe attendu'); } },
    );
    assert.equal(res.status, 200, `format ${format}`);
    assert.match(res.headers.get('Content-Type') || '', contentType, `content-type ${format}`);
    assert.match(res.headers.get('Content-Disposition') || '', /attachment/, `disposition ${format}`);
    const bytes = (await res.arrayBuffer()).byteLength;
    assert.ok(bytes > 20, `export ${format} non vide (${bytes} octets)`);
  }
});

test('étape 46 — assemblage : 10 tentatives par défaut, backoff 2 s → 30 s et message d’échec clair', async () => {
  const plan = {
    ok: true, unite: 'plan', orchestre: true, cas: 'ATL-ASS', type: 'charge_voirie',
    libelle: 'Charge de voirie', bbox: [0, 0, 2, 2], origine: { label: 'Test' }, grille: 2,
    params: { zone: 'Zone test', niveau: 'commune', seuils: {}, filtres: {}, rendu: 'reseau', critere_score: null, sources: ['Test'] },
    couches: [{ couche: 'entreprises', curseurInitial: 1 }],
    wfs: [],
    nafInfo: null,
    naf: null,
  };
  const unite = () => jsonRes({
    ok: true, unite: 'zone-flux', couche: 'entreprises', agregat: true,
    cellules: [{ row: 0, col: 0, compte: 1, metriques: { etablissements: 1 }, sommes: {}, moyennes: {}, exemples: [] }],
    horsBbox: 0, nextCurseur: null, done: true,
    compteurs: { objets: 1, objetsLus: 1, matched: 1, pages: 1, bytes: 10, latencyMs: 1 },
    source: { name: 'Entreprises', endpoint: 'e', license: 'LO' },
  });
  const fabrique = (echecs) => {
    let posts = 0;
    const fetchImpl = async (url) => {
      const parsed = new URL(String(url), 'https://atlas.test');
      const u = parsed.searchParams.get('unite');
      if (u === 'plan') return jsonRes(plan);
      if (u === 'zone-flux') return unite();
      if (u === 'assemblage') {
        posts += 1;
        if (posts <= echecs) return new Response('Site unavailable', { status: posts % 2 ? 502 : 522 });
        return jsonRes({ ok: true, statut: 'resultat', type: 'charge_voirie', cas: { id: 'ATL-ASS' }, totaux: {}, sources: [] });
      }
      return new Response('not found', { status: 404 });
    };
    return { fetchImpl, posts: () => posts };
  };

  const reprise = fabrique(3);
  const delais = [];
  const api = chargerOrchestre(reprise.fetchImpl);
  const ok = await api.orchestrer('/api/atlas/simulation?cas=ATL-ASS', {
    fetcher: reprise.fetchImpl,
    pause: async (ms) => { delais.push(ms); },
  });
  assert.equal(ok.result.ok, true);
  assert.equal(reprise.posts(), 4, '4e tentative après trois 502/522');
  assert.deepEqual(delais, [2000, 4000, 8000], 'backoff assemblage plus long que les unités');

  const echec = fabrique(999);
  const delaisEchec = [];
  const api2 = chargerOrchestre(echec.fetchImpl);
  const ko = await api2.orchestrer('/api/atlas/simulation?cas=ATL-ASS', {
    fetcher: echec.fetchImpl,
    tentativesAssemblage: 3,
    pause: async (ms) => { delaisEchec.push(ms); },
  });
  assert.equal(ko.result.ok, false);
  assert.equal(ko.result.statut, 'bloque');
  assert.equal(echec.posts(), 3);
  assert.deepEqual(delaisEchec, [2000, 4000]);
  assert.match(ko.result.blocages[0].raison, /après 3 tentatives/);
  assert.equal(ko.result.blocages[0].chiffres.tentatives, 3);
  assert.equal(echec.posts() + reprise.posts(), 7);
});
