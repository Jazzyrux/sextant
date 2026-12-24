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
const marqueur = (d) => `<!--ATLAS-DOSSIER:${Buffer.from(JSON.stringify(d), 'utf8').toString('base64')}-->`;
const histDossier = (d) => [{ role: 'assistant', content: marqueur(d) }];
const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });

const osrmFetch = async (url) => {
  const u = String(url);
  if (u.includes('www.data.gouv.fr/api/1/dataservices')) {
    if (/itineraire/i.test(u)) return Response.json({ data: [{ title: 'API Géoplateforme - Calcul d’itinéraire', base_api_url: 'https://nav.exemple.test/navigation', business_documentation_url: 'https://docs.exemple.test/nav' }] });
    return Response.json({ data: [] });
  }
  if (u.includes('nav.exemple.test/navigation/getcapabilities')) {
    return Response.json({ operations: [{ id: 'route', description: 'calcul d’itinéraire', url: '/route?' }], resources: [{ id: 'test-engine', availableOperations: [{ id: 'route', availableParameters: [{ id: 'profile', values: ['car', 'pedestrian'], defaultValue: 'car' }] }] }] });
  }
  if (u.includes('docs.exemple.test/nav')) return new Response('<html><body><a href="/navigation/itineraire">Itinéraire</a></body></html>', { headers: { 'Content-Type': 'text/html' } });
  if (u.includes('/table/v1/')) {
    const coords = u.split('/table/v1/')[1].split('?')[0].split('/').slice(1).join('/');
    const n = coords.split(';').length;
    const distances = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : (Math.abs(i - j) + 1) * 4000)));
    const durations = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : (Math.abs(i - j) + 1) * 300)));
    return Response.json({ code: 'Ok', distances, durations });
  }
  if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
  throw new Error(`réseau inattendu : ${u}`);
};

test('étape 68 — cache : toutes les versions ATLAS de l’index et du chargement différé sont au millésime du jour', async () => {
  for (const file of ['../index.html', '../public/atlas/boot-deferred.js']) {
    const text = await readFile(new URL(file, import.meta.url), 'utf8');
    const versions = [...text.matchAll(/\/atlas\/[^"'\s?]+\.(?:css|js)\?v=([0-9a-z]+)/gi)].map((m) => m[1]);
    assert.ok(versions.length > 0, `${file} charge des assets ATLAS versionnés`);
    assert.deepEqual([...new Set(versions)], ['20261224h'], `${file} : une seule version du jour`);
    assert.doesNotMatch(text, /20261216q|20261217a/, `${file} : plus d’ancienne version`);
  }
});

test('étape 68 — santé : médecins généralistes RPPS comptés par commune, densité /100 000 hab., aucun « non mesurable »', async () => {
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
  const out = await repondreDossierMetier('Je cherche une maison de santé autour de Sedan (08).', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'sante');
  assert.match(out.texte, /Généralistes RPPS \(densité \/100 000 hab\.\)/);
  assert.match(out.texte, /19 \(114,0 \/100 000 hab\.\)/);
  assert.match(out.texte, /3 \(190,0 \/100 000 hab\.\)/);
  assert.match(out.texte, /densité pour 100 000 habitants calculée avec la population INSEE/);
  assert.match(out.texte, /Zonage ARS médecins \(donnée ouverte, arrêtés régionaux\)/);
  assert.match(out.texte, /ZIP|ZAC|non communiqué/);
  assert.match(out.texte, /ATLAS ne calcule ni n’invente de seuil numérique de sous-dotation/);
  assert.doesNotMatch(out.texte, /non mesurable/i);
  assert.equal(out.dossier.rows[0].generalistes, 19);
  assert.ok(Math.abs(out.dossier.rows[0].densite - (19 / 16667) * 100000) < 0.05);
});

test('étape 68 — prospection : pagination jusqu’au bout, 79/79 nominatifs avec SIREN, adresse et total lu/affiché', async () => {
  const all = Array.from({ length: 79 }, (_, i) => ({
    siren: String(900000000 + i), nom_complet: `Transports ${i + 1}`, tranche_effectif_salarie: '12',
    siege: { commune: '38185', libelle_commune: 'Grenoble', departement: '38', adresse: `${i + 1} rue des Alpes, 38000 Grenoble` },
    matching_etablissements: [{ commune: '38185', libelle_commune: 'Grenoble', siret: `${900000000 + i}00011`, adresse: `${i + 1} rue des Alpes, 38000 Grenoble` }],
  }));
  const pagesSeen = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Isère', code: '38' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=38')) return Response.json([{ nom: 'Grenoble', code: '38185', population: 158000, centre: point(5.72, 45.18), contour: null }]);
    if (u.includes('recherche-entreprises.api.gouv.fr')) {
      const q = new URL(u);
      const page = Number(q.searchParams.get('page') || 1);
      pagesSeen.push(page);
      return Response.json({ total_results: 79, results: all.slice((page - 1) * 25, page * 25) });
    }
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Prospection de transporteurs en Isère (38).', { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'prospection');
  assert.deepEqual(pagesSeen, [1, 2, 3, 4]);
  assert.match(out.texte, /Total lu à la source : 79 ; liste affichée : 79\/79/);
  assert.match(out.texte, /Liste nominative complète \(79\/79, SIREN \+ adresse \+ effectif\)/);
  const lignes = out.texte.split('\n').filter((l) => /^- Transports \d+ — SIREN /.test(l));
  assert.equal(lignes.length, 79);
  assert.match(lignes[0], /SIREN 900000000 — 1 rue des Alpes, 38000 Grenoble/);
  assert.equal(out.dossier.affiches, 79);
});

test('étape 68 — logistique : surface parcellaire cadastrale et zonage PLU mesurés pour 3 000 m²', async () => {
  const parcelles = { type: 'FeatureCollection', features: [{ properties: { contenance: 1200 } }, { properties: { contenance: 3400 } }, { properties: { contenance: 5000 } }] };
  const gz = gzipSync(Buffer.from(JSON.stringify(parcelles)));
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Loiret', code: '45' }]);
    if (u.includes('geo.api.gouv.fr/communes?codeDepartement=45')) return Response.json([
      { nom: 'Orléans', code: '45234', population: 116000, centre: point(1.9, 47.9), contour: null },
      { nom: 'Fleury-les-Aubrais', code: '45147', population: 21804, centre: point(1.92, 47.93), contour: null },
    ]);
    if (u.includes('cadastre.data.gouv.fr') && u.endsWith('.json.gz')) return new Response(gz, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    if (u.includes('apicarto.ign.fr/api/gpu/zone-urba')) return Response.json({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { libelle: 'UC1', libelong: 'zone urbaine de centralité métropolitaine', typezone: 'U', gpu_status: 'production', datvalid: '20261001' }, geometry: { type: 'Point', coordinates: [1.9, 47.9] } }] });
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier("Je cherche un entrepôt logistique autour d'Orléans (45), surface de 3 000 m².", { env, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.scenario, 'logistique');
  assert.equal(out.dossier.criteres.surfaceM2, 3000);
  assert.match(out.texte, /Parcelles cadastrales ≥ 3\s000 m²/);
  assert.match(out.texte, /Zone PLU\/GPU \(chef-lieu\)/);
  assert.match(out.texte, /2 \/ 3 parcelles \(max 5\s000 m²\)/);
  assert.match(out.texte, /UC1 \(U\) — zone urbaine de centralité métropolitaine/);
  assert.equal(out.dossier.rows[0].cadastre.conformes, 895);
  assert.equal(out.dossier.rows[0].cadastre.total, 30101);
  assert.equal(out.dossier.rows[0].cadastre.origine, 'agrégat statique');
  assert.equal(out.dossier.rows[0].plu.zone, 'UAE1');
});

test('étape 68 — OSRM réel dans les comparaisons M&A, « hab. » sans double point', async () => {
  const dossier = {
    v: 1, scenario: 'mna', dept: '76', deptLabel: 'Seine-Maritime (76)', naf: '81.22Z', consult: '2026-12-24',
    criteres: { dateMax: '2015-01-01', minEtab: 2, tranches: ['21', '22'] },
    cibles: [
      { rang: 1, siren: '100', nom: 'Alpha', trancheLabel: '20 à 49 salariés', dvfMedian: 1100, dvfVentes: 50, commune: { code: '76114', nom: 'Cléon', centre: { lon: 1.04, lat: 49.31 } } },
      { rang: 2, siren: '200', nom: 'Beta', trancheLabel: '20 à 49 salariés', dvfMedian: 1300, dvfVentes: 40, commune: { code: '76600', nom: 'Le Havre', centre: { lon: 0.11, lat: 49.49 } } },
    ],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json(dossier.cibles.map((c) => ({ nom: c.commune.nom, code: c.commune.code, centre: point(c.commune.centre.lon, c.commune.centre.lat) })));
    return osrmFetch(url);
  };
  const out = await repondreDossierMetier('Compare les deux meilleures sur le prix au m² et la distance au Havre.', { env, requestUrl: 'https://atlas.internal/', fetchImpl, historique: histDossier(dossier) });
  assert.match(out.texte, /Temps routier OSRM/);
  assert.match(out.texte, /min par la route OSRM/);
  assert.doesNotMatch(out.texte, /distance à vol d'oiseau entre le centre/);
  assert.doesNotMatch(out.texte, /Hab\.\.\s|hab\.\.\s/);

  const dossierTournee = {
    v: 1, scenario: 'tournee', dept: '92', deptLabel: 'Hauts-de-Seine (92)', consult: '2026-12-24',
    criteres: { popMin: 15000, maxPharma: null, maxDurationMin: null, nStops: 3 },
    depart: { code: '92022', nom: 'Chaville', centre: { lon: 2.19, lat: 48.81 } },
    candidats: [
      { code: '92022', nom: 'Chaville', population: 20400, pharmacies: 3, centre: { lon: 2.19, lat: 48.81 } },
      { code: '92033', nom: 'Garches', population: 17743, pharmacies: 4, centre: { lon: 2.18, lat: 48.84 } },
      { code: '92072', nom: 'Sèvres', population: 23500, pharmacies: 5, centre: { lon: 2.22, lat: 48.82 } },
      { code: '92048', nom: 'Meudon', population: 45000, pharmacies: 6, centre: { lon: 2.24, lat: 48.81 } },
    ],
    picks: ['92048', '92072', '92033'], legs: [],
  };
  const tournee = await repondreDossierMetier("Donne-moi l'ordre de passage et le temps de trajet réel.", { env, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(dossierTournee) });
  assert.match(tournee.texte, /tri par temps routier réel OSRM depuis Chaville/);
  assert.match(tournee.texte, /Dossier conservé[^\n]*hab\. \*\*Modifié\*\*/);
  assert.doesNotMatch(tournee.texte, /hab\.\./);
  const tourneeRelance = await repondreDossierMetier('Réduis à 3 arrêts et garde les communes de plus de 20 000 habitants.', { env, requestUrl: 'https://atlas.internal/', fetchImpl: osrmFetch, historique: histDossier(dossierTournee) });
  assert.match(tourneeRelance.texte, /seuil population porté à > 20[\s\u202f\u00a0]000 hab\./);
  assert.doesNotMatch(tourneeRelance.texte, /hab\.\./);
});

test('étape 68 — cosmétiques : HUD sans recouvrement et étiquettes canvas sur plusieurs lignes', async () => {
  const js = await readFile(new URL('../public/atlas/experience-integration.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/atlas/experience-integration.css', import.meta.url), 'utf8');
  assert.match(css, /body\.atlas-dossier-overlay \.hud\{display:flex;flex-direction:column/);
  assert.match(css, /body\.atlas-dossier-overlay \.hud \.place\{[^}]*overflow-wrap:anywhere/);
  assert.match(js, /const lines=wrapCanvasText\(context2d,label\.text,labelMaxW/);
  assert.match(js, /lines\.forEach\(\(line,i\)=>context2d\.fillText/);
});
