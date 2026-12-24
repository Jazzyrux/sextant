import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';
import { AGENTS_METIER, construireRapprochement, parseNewsRss, parseGdelt } from '../scripts/atlas-equipe-agents.mjs';

const env = {
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${decodeURIComponent(url.pathname)}`, import.meta.url);
      try { return new Response(await readFile(path), { status: 200, headers: { 'content-type': 'application/json' } }); }
      catch { return new Response('{}', { status: 404 }); }
    },
  },
};
const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Châteaudun : ouverture d’une nouvelle boulangerie en centre-ville</title><link>https://exemple.test/actus/chateaudun-boulangerie</link><pubDate>Tue, 23 Dec 2026 08:00:00 GMT</pubDate><source>Presse Locale</source></item>
<item><title>Un permis de construire déposé rue de la Madeleine</title><link>https://exemple.test/actus/permis-madeleine</link><pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate><source>Presse Locale</source></item>
</channel></rss>`;

const OSRM = async (url) => {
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
  if (u.includes('news.google.com/rss')) return new Response(RSS, { headers: { 'Content-Type': 'application/rss+xml' } });
  if (u.includes('bing.com/news')) return new Response('refus', { status: 403 });
  if (u.includes('api.gdeltproject.org')) return Response.json({ articles: [{ title: 'Châteaudun : un chantier structurant pour le centre-bourg', url: 'https://exemple.test/gdelt/chantier', domain: 'exemple.test', seendate: '20261220T093000Z' }] });
  throw new Error(`réseau inattendu : ${u}`);
};

const fetchImplantation = async (url) => {
  const u = String(url);
  if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Eure-et-Loir', code: '28' }]);
  if (u.includes('geo.api.gouv.fr/communes?codeDepartement=28')) return Response.json([
    { nom: 'Châteaudun', code: '28085', population: 13000, centre: point(1.337, 48.07), contour: null },
    { nom: 'Mainvilliers', code: '28220', population: 11100, centre: point(1.46, 48.45), contour: null },
    { nom: 'Saint-Lubin-des-Joncherets', code: '28346', population: 4100, centre: point(1.2, 48.77), contour: null },
  ]);
  if (u.includes('recherche-entreprises.api.gouv.fr')) {
    return Response.json({ total_results: 2, results: [
      { siren: '100000001', nom_complet: 'Boulangerie du Centre', tranche_effectif_salarie: '00', siege: { commune: '28085', libelle_commune: 'Châteaudun', coordonnees: '48.071,1.338', adresse: '1 rue de la Madeleine 28200 Châteaudun', date_creation: '2024-03-01' } },
      { siren: '100000002', nom_complet: 'Aux Bons Pains', tranche_effectif_salarie: '01', siege: { commune: '28085', libelle_commune: 'Châteaudun', adresse: '5 rue Jean Moulin 28200 Châteaudun' } },
    ] });
  }
  if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
  return OSRM(url);
};

const fetchSante = async (url) => {
  const u = String(url);
  if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Ardennes', code: '08' }]);
  if (u.includes('geo.api.gouv.fr/communes?codeDepartement=08')) return Response.json([
    { nom: 'Sedan', code: '08409', population: 16667, centre: point(4.94, 49.7), contour: null },
    { nom: 'Balan', code: '08043', population: 1579, centre: point(4.94, 49.69), contour: null },
  ]);
  if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
  return OSRM(url);
};

test('étape 70 — l’équipe couvre les 7 métiers préconfigurés et un agent santé conditionnel', () => {
  const ids = AGENTS_METIER.map((a) => a.id);
  for (const id of ['concurrence', 'economie', 'sociologie', 'passeFutur', 'actualites', 'terrain', 'simulation']) assert.ok(ids.includes(id), `agent ${id}`);
  assert.ok(ids.includes('sante'));
  for (const a of AGENTS_METIER) { assert.ok(a.nom && a.mission && a.outils.length, `${a.id} décrit`); }
});

test('étape 70 — implantation : équipe entière, modèle en 2 appels courts, web daté URL citée, 3 scénarios chiffrés, simulation terrain', async () => {
  const prompts = [];
  const callModel = async ({ system, user }) => {
    prompts.push({ system, user });
    if (prompts.length === 1) {
      const etat = JSON.parse(user);
      const agents = {};
      for (const a of etat.agentsActifs) agents[a.id] = { questions: [`Question née du chiffre pour ${a.id}`], outils: [a.outils[0]] };
      return { ok: true, text: JSON.stringify({ agents }), model: 'deepseek-v4.1-flash', provider: 'Token Harbor' };
    }
    return { ok: true, text: JSON.stringify({
      confrontations: Object.fromEntries(['concurrence', 'economie', 'sociologie', 'passeFutur', 'actualites', 'terrain', 'simulation'].map((id) => [id, `Confrontation ${id} sur les chiffres lus.`])),
      questions: { passeFutur: ['Un permis de construire récent à Châteaudun change-t-il la trajectoire ?'] },
      activer: [],
    }), model: 'deepseek-v4.1-flash', provider: 'Token Harbor' };
  };
  const out = await repondreDossierMetier('Je veux ouvrir une boulangerie à Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets (28). Compare ces communes.', { env, requestUrl: 'https://atlas.internal/', fetchImpl: fetchImplantation, callModel });
  assert.equal(out.scenario, 'implantation');
  assert.ok(prompts.length >= 2 && prompts.length <= 3, `appels modèle bornés (${prompts.length})`);
  assert.match(prompts[0].user, /Châteaudun/);
  assert.match(prompts[0].user, /13000|13\s000/);
  assert.match(out.texte, /## Équipe d’agents — 7 agent\(s\), 2 tours/);
  for (const nom of ['Concurrence', 'Économie et démographie', 'Sociologie et usages', 'Passé et futur', 'Actualités et Internet', 'Terrain', 'Simulation et scénarios']) assert.match(out.texte, new RegExp(nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(out.texte, /Questions? née|questions nées des résultats mesurés/);
  assert.match(out.texte, /Question née du chiffre pour concurrence/);
  assert.match(out.texte, /Tour 2 — confrontation/);
  // Web daté, URL citée, échec Bing montré tel quel.
  assert.match(out.texte, /https:\/\/exemple\.test\/actus\/chateaudun-boulangerie/);
  assert.match(out.texte, /2026-12-23/);
  assert.match(out.texte, /Google News RSS|Bing News RSS/);
  assert.match(out.texte, /permis|chantier/i);
  // Rapprochement des sources : au moins une ligne, et l'écart population IRIS vs geo.api montré.
  assert.match(out.texte, /Rapprochement des sources/);
  assert.ok(out.dossier.equipe.rapprochement.length >= 1);
  // Scénarios chiffrés sur données réelles, hypothèses écrites comme hypothèses.
  assert.ok(out.dossier.equipe.scenarios.length >= 2, `au moins 2 scénarios (${out.dossier.equipe.scenarios.length})`);
  assert.match(out.texte, /Scénario S1 —/);
  assert.match(out.texte, /Hypothèses \[H\]/);
  assert.match(out.texte, /Base mesurée \[R\]/);
  assert.match(out.texte, /Résultats calculés \[C\]/);
  assert.match(out.texte, /Incertitudes/);
  assert.match(out.texte, /13\s000|13 000/);
  // Simulation terrain : site réel, concurrents, flux, autres couches éteintes côté front.
  const sim = out.action.simulation;
  assert.ok(sim && sim.active === true);
  assert.equal(sim.site.nom, 'Châteaudun');
  assert.ok(Math.abs(sim.site.lat - 48.07) < 1e-6 && Math.abs(sim.site.lon - 1.337) < 1e-6);
  assert.ok(sim.points.some((p) => p.kind === 'site'));
  assert.ok(sim.points.some((p) => p.kind === 'concurrent'));
  assert.ok(sim.flux.length >= 2);
  assert.ok(sim.zoom >= 9000);
  assert.match(out.texte, /Vue simulation terrain/);
});

test('étape 70 — sans modèle disponible : questions dérivées des chiffres et échec écrit, aucun chiffre inventé', async () => {
  const out = await repondreDossierMetier('Je veux ouvrir une boulangerie à Châteaudun (28).', { env, requestUrl: 'https://atlas.internal/', fetchImpl: fetchImplantation, callModel: null });
  assert.equal(out.scenario, 'implantation');
  assert.match(out.texte, /Modèle\*\* : indisponible pour cette invocation/);
  assert.match(out.texte, /règle dérivée des chiffres/);
  assert.match(out.texte, /Scénario S1/);
  assert.ok(out.dossier.equipe.scenarios.length >= 2);
});

test('étape 70 — santé : l’agent santé s’allume, densité RPPS recalculée, scénarios chiffrés sur généralistes et 65+', async () => {
  const out = await repondreDossierMetier('Je cherche une maison de santé autour de Sedan (08).', { env, requestUrl: 'https://atlas.internal/', fetchImpl: fetchSante, callModel: null });
  assert.equal(out.scenario, 'sante');
  assert.match(out.texte, /Santé et offre de soins/);
  assert.ok(out.dossier.equipe.actifs.includes('sante'));
  const sante = out.dossier.equipe.agents.find((a) => a.id === 'sante');
  assert.ok(sante && sante.mesures.some((m) => /Généralistes RPPS/.test(m.libelle)));
  assert.match(out.texte, /Généralistes RPPS à Sedan/);
  assert.ok(out.dossier.equipe.scenarios.length >= 2);
  assert.match(out.texte, /Densité après ouverture/);
  assert.match(out.texte, /seuil de sous-dotation n’est pas fourni/i);
});

test('étape 70 — rapprochement : accord sous 2 %, désaccord au-delà montré avec son écart, échec de source montré', () => {
  const lieux = [
    { code: '1', nom: 'Accord', pop: 1000, dvfMedian: 1500, dvfVentes: 20, concurrents: 3, noms: [{ nom: 'A', siren: '1' }, { nom: 'B', siren: '2' }, { nom: 'C', siren: '3' }] },
    { code: '2', nom: 'Désaccord', pop: 1000, dvfMedian: 1500, dvfVentes: 20, concurrents: 5, noms: [{ nom: 'A', siren: '1' }] },
  ];
  const iris = { byCode: { 1: { population: 1010 }, 2: { population: 1200 } }, meta: { referentiel: '2026-12-15' } };
  const rows = construireRapprochement(lieux, iris, { byCode: {} }, { ok: true, readAt: '2026-12-24T10:00:00Z', tried: [{ source: 'Bing News RSS', ok: false, reason: 'HTTP 403' }] });
  const accord = rows.find((r) => r.lieu === 'Accord' && r.indicateur === 'Population');
  const desaccord = rows.find((r) => r.lieu === 'Désaccord' && r.indicateur === 'Population');
  assert.equal(accord.verdict, 'accord');
  assert.equal(desaccord.verdict, 'desaccord');
  assert.ok(Math.abs(desaccord.ecartPct) > 2);
  assert.match(desaccord.note, /Écart/);
  assert.ok(rows.some((r) => r.verdict === 'source_indisponible' && /Bing/.test(r.indicateur)));
  const partiel = rows.find((r) => r.lieu === 'Désaccord' && /Concurrents/.test(r.indicateur));
  assert.equal(partiel.verdict, 'perimetres_differents');
  assert.match(partiel.note, /Échantillon partiel/);
});

test('étape 70 — parseurs web : RSS daté et URL, GDELT daté ; front simulation terrain branché', async () => {
  const rss = parseNewsRss(RSS);
  assert.equal(rss.length, 2);
  assert.equal(rss[0].url, 'https://exemple.test/actus/chateaudun-boulangerie');
  assert.equal(rss[0].publishedAt, '2026-12-23T08:00:00.000Z');
  const bingRss = parseNewsRss('<item><title>Ch&#226;teaudun : une boulangerie &amp; un d&#233;p&#244;t</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.lechorepublicain.fr%2farticle-123</link><pubDate>Mon, 22 Dec 2026 09:00:00 GMT</pubDate></item>');
  assert.equal(bingRss[0].title, 'Châteaudun : une boulangerie & un dépôt');
  assert.equal(bingRss[0].url, 'https://www.lechorepublicain.fr/article-123');
  assert.equal(bingRss[0].domain, 'lechorepublicain.fr');
  const gd = parseGdelt({ articles: [{ title: 'Chantier', url: 'https://exemple.test/x', domain: 'exemple.test', seendate: '20261220T093000Z' }] });
  assert.equal(gd[0].publishedAt, '2026-12-20T09:30:00.000Z');
  const exp = await readFile(new URL('../public/atlas/experience-integration.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/atlas/experience-integration.css', import.meta.url), 'utf8');
  const aiw = await readFile(new URL('../public/atlas/ai-workspace.js', import.meta.url), 'utf8');
  assert.match(exp, /function enterSimulationMode/);
  assert.match(exp, /function exitSimulationMode/);
  assert.match(exp, /ATLAS_BUILDINGS\?\.setEnabled\?\.\(true\)/);
  assert.match(exp, /live\.toggle\(id,false\)/);
  assert.match(exp, /Quitter la simulation/);
  assert.match(css, /body\.atlas-simulation-mode #edgeLayers/);
  assert.match(css, /body\.atlas-simulation-mode #liveWorld/);
  assert.match(aiw, /enterSimulationMode\?\.\(action\.simulation, action\)/);
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/20261224a/.test(html));
});
