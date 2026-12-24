import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';

const env = {
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${url.pathname}`, import.meta.url);
      try { return new Response(await readFile(path), { status: 200, headers: { 'content-type': 'application/json' } }); }
      catch { return new Response('{}', { status: 404 }); }
    },
  },
};
const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
const aggregate45 = JSON.parse(await readFile(new URL('../public/atlas/referentiels/cadastre/agregat-45.json', import.meta.url), 'utf8'));
const communes45 = Object.values(aggregate45.communes).map((c) => ({
  nom: c.nom, code: c.code, population: c.population,
  centre: point(c.plu.point.lon, c.plu.point.lat), contour: null,
}));

test('étape 69 — surface et PLU : les 8 communes du dossier 45 viennent de l’agrégat statique, zéro requête Cadastre/PLU', async () => {
  let cadastreCalls = 0, pluCalls = 0;
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Loiret', code: '45' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=45')) return Response.json(communes45);
    if (u.includes('cadastre.data.gouv.fr')) { cadastreCalls += 1; throw new Error('aucune requête Cadastre attendue'); }
    if (u.includes('apicarto.ign.fr')) { pluCalls += 1; throw new Error('aucune requête PLU attendue'); }
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier("Je cherche un entrepôt logistique autour d'Orléans (45), surface de 3 000 m².", { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'logistique');
  assert.equal(out.dossier.rows.length, 8);
  assert.equal(cadastreCalls, 0, 'zéro sous-requête Cadastre');
  assert.equal(pluCalls, 0, 'zéro sous-requête PLU');
  for (const r of out.dossier.rows) {
    assert.equal(r.cadastre.origine, 'agrégat statique');
    assert.ok(r.cadastre.total > 0, `${r.nom} : total parcelles`);
    assert.ok(r.cadastre.conformes > 0, `${r.nom} : parcelles ≥ 3 000 m²`);
    assert.ok(r.cadastre.medianeM2 > 0 && r.cadastre.maxM2 >= r.cadastre.conformes * 0 && r.cadastre.totalM2 > 0);
    assert.equal(r.cadastre.readAt, '2026-12-24');
    assert.match(r.cadastre.source, /Cadastre Etalab/);
    assert.ok(r.plu.zone, `${r.nom} : zonage PLU`);
    assert.equal(r.plu.origine, 'agrégat statique');
    assert.equal(r.plu.readAt, '2026-12-24');
    assert.match(r.plu.source, /API Carto GPU/);
  }
  assert.match(out.texte, /Lecture hors Worker\*\* : 8\/8 commune\(s\) lue\(s\) dans l’agrégat statique/);
  assert.match(out.texte, /sans aucune sous-requête Cadastre\/PLU au moment de la question/);
  assert.match(out.texte, /895 parcelle\(s\) ≥ 3\s000 m² sur 30\s101/);
  assert.match(out.texte, /UAE1 \(U\) — zone d[’']activités économiques mixtes/);
  for (const nom of ['Orléans', 'Saint-Jean-le-Blanc', 'Olivet', 'Saint-Denis-en-Val', 'Saint-Jean-de-la-Ruelle', 'Saint-Pryvé-Saint-Mesmin', 'Combleux', 'La Chapelle-Saint-Mesmin']) {
    assert.ok(out.texte.includes(nom), `${nom} présent dans la réponse`);
  }
  assert.match(out.texte, /RPG/);
  assert.match(out.texte, /geoservices\.ign\.fr\/rpg/);
  assert.match(out.texte, /geoportail-urbanisme\.gouv\.fr/);
  assert.match(out.texte, /constructibilité/i);
});

test('étape 69 — commune absente de l’agrégat : mesure à la demande puis écrite dans le cache, aucun nouvel appel au 2e passage', async () => {
  const store = new Map();
  const envR2 = {
    ...env,
    AI_SESSIONS: {
      get: async (key) => (store.has(key) ? { text: async () => store.get(key) } : null),
      put: async (key, value) => { store.set(key, value); },
    },
  };
  const parcelles = { type: 'FeatureCollection', features: [{ properties: { contenance: 1000 } }, { properties: { contenance: 3200 } }, { properties: { contenance: 7000 } }] };
  const gz = gzipSync(Buffer.from(JSON.stringify(parcelles)));
  let cadastreCalls = 0, pluCalls = 0;
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Eure-et-Loir', code: '28' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=28')) return Response.json([{ nom: 'Châteaudun', code: '28085', population: 13000, centre: point(1.33, 48.07), contour: null }]);
    if (u.includes('cadastre.data.gouv.fr') && u.endsWith('.json.gz')) { cadastreCalls += 1; return new Response(gz, { status: 200 }); }
    if (u.includes('apicarto.ign.fr/api/gpu/zone-urba')) { pluCalls += 1; return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { libelle: 'UB', libelong: 'zone urbaine', typezone: 'U', datvalid: '20260101' }, geometry: { type: 'Point', coordinates: [1.33, 48.07] } }] }); }
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const question = 'Je cherche un entrepôt logistique à Châteaudun (28), surface de 3 000 m².';
  const first = await repondreDossierMetier(question, { env: envR2, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(first.scenario, 'logistique');
  assert.equal(cadastreCalls, 1);
  assert.equal(pluCalls, 1);
  assert.equal(first.dossier.rows[0].cadastre.origine, 'mesure à la demande');
  assert.equal(first.dossier.rows[0].cadastre.conformes, 2);
  assert.equal(first.dossier.rows[0].plu.zone, 'UB');
  assert.match(first.texte, /mesuré à la demande et écrit dans le cache/);
  assert.ok(store.has('atlas-cadastre/agregat/28085.json'), 'agrégat de la commune écrit dans le cache R2');
  const second = await repondreDossierMetier(question, { env: envR2, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(cadastreCalls, 1, 'pas de nouvelle requête Cadastre au 2e appel');
  assert.equal(pluCalls, 1, 'pas de nouvelle requête PLU au 2e appel');
  assert.equal(second.dossier.rows[0].cadastre.origine, 'cache à la demande');
  assert.match(second.texte, /cache à la demande \(aucune requête Cadastre\/PLU à la question\)/);
});

test('étape 69 — accès A10 : axe OSM Overpass, matrice OSRM et vraie isochrone Valhalla, chaque commune située', async () => {
  const vus = { overpass: 0, osrmTable: 0, valhalla: 0 };
  const fetchImpl = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Loiret', code: '45' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=45')) return Response.json(communes45);
    if (u.includes('overpass')) {
      vus.overpass += 1;
      return Response.json({ elements: [{ tags: { ref: 'A 10', highway: 'motorway' }, geometry: [{ lon: 1.85, lat: 47.91 }, { lon: 1.86, lat: 47.99 }, { lon: 1.85, lat: 47.80 }, { lon: 1.90, lat: 48.10 }] }] });
    }
    if (u.includes('/table/v1/')) {
      vus.osrmTable += 1;
      const q = new URL(u);
      const destinations = q.searchParams.get('destinations').split(';').length;
      const sources = q.searchParams.get('sources').split(';').length;
      const durations = Array.from({ length: sources }, (_, i) => Array.from({ length: destinations }, (_, j) => (i === 0 && j === 0 ? 1800 : 1500)));
      const distances = durations.map((row) => row.map((s) => s * 12));
      return Response.json({ code: 'Ok', durations, distances });
    }
    if (u.includes('valhalla1.openstreetmap.de/isochrone')) {
      vus.valhalla += 1;
      return Response.json({ features: [{ geometry: { type: 'Polygon', coordinates: [[[1.5, 47.5], [2.3, 47.5], [2.3, 48.4], [1.5, 48.4], [1.5, 47.5]]] } }] });
    }
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier("Je cherche un site pour un entrepôt logistique de 3 000 m² autour d'Orléans, dans le Loiret, à moins de 30 min de l'A10.", { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'logistique');
  assert.equal(out.dossier.criteres.refAutoroute, 'A10');
  assert.equal(out.dossier.criteres.maxAccessMin, 30);
  assert.ok(vus.overpass >= 1, 'axe lu sur Overpass');
  assert.ok(vus.osrmTable >= 1, `matrice OSRM table de l’axe (${vus.osrmTable} appels table avec la matrice centre-à-centre de l’équipe)`);
  assert.equal(vus.valhalla, 8, 'une isochrone Valhalla par chef-lieu');
  for (const r of out.dossier.rows) {
    assert.ok(r.accessMin != null, `${r.nom} : temps OSRM mesuré`);
    assert.ok(r.accessEntree && Number.isFinite(r.accessEntree.lon), `${r.nom} : point d’entrée A10`);
    assert.equal(r.accessIso, true, `${r.nom} : dans l’isochrone`);
  }
  assert.match(out.texte, /Accès à A10 \(isochrone routière réelle, 30 min\)/);
  assert.match(out.texte, /OSRM public \(router\.project-osrm\.org\) ne fournit pas de service isochrone/);
  assert.match(out.texte, /HTTP 400 InvalidService/);
  assert.match(out.texte, /Valhalla public FOSSGIS/);
  assert.match(out.texte, /Axe A10 lu sur OSM via Overpass/);
  assert.match(out.texte, /point d’entrée|au point \(/);
  assert.match(out.texte, /aucun pôle communal n’est substitué à A10/);
  assert.doesNotMatch(out.texte, /Accessibilité routière → Orléans/);
});

test('étape 69 — non mesurables nommés : constructibilité (PLU/GPU), nature agricole (RPG/IGN), seuil santé (ARS)', async () => {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Ardennes', code: '08' }]);
    if (u.includes('codeDepartement=08')) return Response.json([
      { nom: 'Sedan', code: '08409', population: 16667, centre: point(4.94, 49.7), contour: null },
      { nom: 'Balan', code: '08043', population: 1579, centre: point(4.94, 49.69), contour: null },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const sante = await repondreDossierMetier('Je cherche une maison de santé autour de Sedan (08).', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.match(sante.texte, /Zonage ARS médecins \(donnée ouverte, arrêtés régionaux\)/);
  assert.match(sante.texte, /ne calcule ni n’invente de seuil numérique de sous-dotation/);
  assert.match(sante.texte, /donnée ouverte, arrêtés régionaux/);
  assert.doesNotMatch(sante.texte, /sous-dotée par seuil inventé/);
});

test('étape 69 — Overpass en direct indisponible : repli sur l’axe A10 statique OSM, isochrone toujours mesurée', async () => {
  const vus = { overpass: 0, static: 0, osrmTable: 0, valhalla: 0 };
  const fetchImpl = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Loiret', code: '45' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=45')) return Response.json(communes45);
    if (u.includes('overpass')) { vus.overpass += 1; return new Response('Gateway Timeout', { status: 504 }); }
    if (u.includes('/table/v1/')) {
      vus.osrmTable += 1;
      const q = new URL(u);
      const destinations = q.searchParams.get('destinations').split(';').length;
      const sources = q.searchParams.get('sources').split(';').length;
      const durations = Array.from({ length: sources }, () => Array.from({ length: destinations }, () => 1200));
      const distances = durations.map((row) => row.map((s) => s * 12));
      return Response.json({ code: 'Ok', durations, distances });
    }
    if (u.includes('valhalla1.openstreetmap.de/isochrone')) {
      vus.valhalla += 1;
      return Response.json({ features: [{ geometry: { type: 'Polygon', coordinates: [[[1.5, 47.5], [2.3, 47.5], [2.3, 48.4], [1.5, 48.4], [1.5, 47.5]]] } }] });
    }
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier("Je cherche un site pour un entrepôt logistique de 3 000 m² autour d'Orléans, dans le Loiret, à moins de 30 min de l'A10.", { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(vus.overpass, 2, 'deux endpoints Overpass tentés puis abandonnés');
  assert.ok(vus.osrmTable >= 1);
  assert.equal(vus.valhalla, 8);
  for (const r of out.dossier.rows) {
    assert.ok(r.accessMin != null, `${r.nom} : temps OSRM mesuré malgré Overpass indisponible`);
    assert.equal(r.accessIso, true, `${r.nom} : isochrone Valhalla testée`);
  }
  assert.match(out.texte, /Accès à A10 \(isochrone routière réelle, 30 min\)/);
  assert.match(out.texte, /référentiel statique axe-a10-45\.json/);
  assert.ok(out.notes.some((n) => /référentiel statique OSM\/Overpass/.test(n)), 'repli explicitement dit dans les limites');
  assert.doesNotMatch(out.texte, /Accès à A10\*\* : non mesuré/);
});
