import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';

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
const RSS_BING = `<?xml version="1.0"?><rss><channel>
<item><title>Châteaudun : un chantier d’extension en centre-bourg</title><link>https://exemple.test/actus/chantier-centre</link><pubDate>Tue, 23 Dec 2026 07:00:00 GMT</pubDate><source>Presse Locale</source></item>
<item><title>Un permis de construire déposé à Mainvilliers</title><link>https://exemple.test/actus/permis-mainvilliers</link><pubDate>Mon, 22 Dec 2026 09:00:00 GMT</pubDate><source>Presse Locale</source></item>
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
  if (u.includes('bing.com/news')) return new Response(RSS_BING, { headers: { 'Content-Type': 'application/rss+xml' } });
  if (u.includes('news.google.com/rss')) return new Response('refus', { status: 403 });
  if (u.includes('api.gdeltproject.org')) return Response.json({ articles: [] });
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

test('étape 71 — implantation : écran structuré avec dossier, indicateurs sourcés/datés, film du débat, passé/futur et web par métier', async () => {
  const out = await repondreDossierMetier('Je veux ouvrir une boulangerie à Châteaudun, Mainvilliers et Saint-Lubin-des-Joncherets (28). Compare ces communes.', { env, requestUrl: 'https://atlas.internal/', fetchImpl: fetchImplantation, callModel: null });
  assert.equal(out.scenario, 'implantation');
  const e = out.action.ecran;
  assert.ok(e, 'écran structuré présent dans action.ecran');
  assert.equal(e.v, 1);
  assert.equal(e.tours, 1);
  assert.equal(e.retenue, 'Châteaudun');
  assert.match(e.nom, /Implantation commerciale — Châteaudun/);
  assert.match(e.question, /boulangerie/);
  assert.deepEqual(e.lieu, ['Châteaudun', 'Mainvilliers', 'Saint-Lubin-des-Joncherets']);

  // Dossier : agents, questions, mesures sourcées et datées.
  assert.ok(e.agents.length >= 7);
  for (const a of e.agents) {
    assert.ok(a.nom && Array.isArray(a.mesures) && Array.isArray(a.echecs));
    for (const m of a.mesures) { assert.ok(m.libelle && m.valeur != null && m.source, `mesure sourcée ${m.libelle}`); }
  }

  // Sélecteur d'indicateurs : chaque indicateur porte agent, source, date, valeurs géolocalisées et usage dans la réponse.
  assert.ok(e.indicateurs.length >= 3, `indicateurs (${e.indicateurs.length})`);
  const ids = e.indicateurs.map((i) => i.id);
  for (const id of ['ind-population', 'ind-concurrents', 'ind-acces']) assert.ok(ids.includes(id), `indicateur ${id}`);
  for (const ind of e.indicateurs) {
    assert.ok(ind.label && ind.agentNom && ind.source && ind.date, `métadonnées ${ind.id}`);
    assert.ok(Array.isArray(ind.valeurs) && ind.valeurs.length >= 1, `valeurs ${ind.id}`);
    for (const v of ind.valeurs) { assert.ok(Number.isFinite(v.lat) && Number.isFinite(v.lon)); assert.ok(v.lieu && v.affiche != null); }
    assert.ok(Array.isArray(ind.usedIn) && ind.usedIn.length >= 1, `usage ${ind.id}`);
  }
  const pop = e.indicateurs.find((i) => i.id === 'ind-population');
  assert.equal(pop.valeurs.length, 3);
  assert.match(pop.source, /INSEE/);
  assert.ok(pop.usedIn.some((u) => /Scénario/.test(u)));

  // Film du débat : intro, questions/mesures par agent, contradiction, confrontation, scénarios.
  assert.ok(e.film.length >= 10, `étapes du film (${e.film.length})`);
  assert.equal(e.film[0].kind, 'intro');
  assert.ok(e.film.some((s) => s.kind === 'question' && s.agent === 'Concurrence' && s.texte.includes('Mesuré')));
  assert.ok(e.film.some((s) => s.kind === 'contradiction'));
  assert.ok(e.film.some((s) => s.kind === 'confrontation' && s.tour === 2));
  assert.ok(e.film.some((s) => s.kind === 'scenario' && s.terrain === true));
  for (const s of e.film) assert.ok(s.titre && s.texte && s.agent, `étape ${s.titre}`);

  // Passé / futur : séries datées, projets datés URLs + requête, hypothèses écrites, tendances non inventées.
  assert.ok(e.passe.series.some((s) => s.indicateur === 'Population municipale' && s.points.length >= 2 && s.source.includes('INSEE')));
  assert.ok(e.passe.series.some((s) => s.lieu === 'Châteaudun' && s.source.includes('INSEE RP 2022')));
  assert.ok(e.passe.note.includes('extrapol'));
  assert.ok(Array.isArray(e.futur.tendances));
  assert.ok(e.futur.hypotheses.length >= 2, 'hypothèses [H] des scénarios');
  assert.ok(e.futur.projets.length >= 1, 'projets datés');
  for (const p of e.futur.projets) { assert.ok(p.date && p.titre && p.url && p.agent && p.requete, 'projet daté URL requête'); }
  assert.ok(e.futur.projets.some((p) => /https:\/\/exemple\.test\/actus\//.test(p.url)));

  // Actualité + recherches web ciblées par métier : requête employée, source, date, URL, échecs montrés.
  assert.ok(e.actualites && e.actualites.query.includes('Châteaudun'));
  assert.ok(e.actualites.readAt && e.actualites.source);
  assert.ok(e.actualites.articles.some((a) => a.url === 'https://exemple.test/actus/chantier-centre' && a.date));
  assert.ok(Array.isArray(e.recherchesAgent) && e.recherchesAgent.length >= 2, 'recherches par métier');
  for (const r of e.recherchesAgent) {
    assert.ok(r.agent && r.agentNom && r.requete.includes('Châteaudun') && r.source && r.date, `recherche ${r.agent}`);
    assert.equal(r.ok, true);
    assert.ok(r.articles.length >= 1 && r.articles[0].url && r.articles[0].date);
  }
  assert.ok(e.recherchesAgent.some((r) => r.agent === 'concurrence') && e.recherchesAgent.some((r) => r.agent === 'passeFutur'));

  // Scénarios simulés et échecs tels quels.
  assert.ok(e.scenarios.length >= 2);
  for (const s of e.scenarios) { assert.ok(s.titre && s.hypotheses.length && s.calculs.length && s.incertitudes.length); }
  assert.ok(Array.isArray(e.echecs));
  assert.ok(JSON.stringify(e).length < 90000, `taille écran (${JSON.stringify(e).length})`);
});

test('étape 71 — front : dossier à l’écran, sélecteur d’indicateurs, film avec pause/avance/sortie et onglets mobile branchés', async () => {
  const js = await readFile(new URL('../public/atlas/dossier-atelier.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/atlas/experience-integration.css', import.meta.url), 'utf8');
  const aw = await readFile(new URL('../public/atlas/ai-workspace.js', import.meta.url), 'utf8');
  const awCss = await readFile(new URL('../public/atlas/ai-workspace.css', import.meta.url), 'utf8');
  const boot = await readFile(new URL('../public/atlas/boot-deferred.js', import.meta.url), 'utf8');
  const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(js, /window\.ATLAS_DOSSIER\s*=/);
  assert.match(js, /data-ind-id/);
  assert.match(js, /data-adp-play-film/);
  assert.match(js, /adpFilmPlay/);
  assert.match(js, /adpFilmNext/);
  assert.match(js, /adpFilmPrev/);
  assert.match(js, /adpFilmExit/);
  assert.match(js, /atlas-film-reading/);
  assert.match(js, /data-adp-tab="carte"/);
  assert.match(js, /data-adp-tab="chat"/);
  assert.match(js, /data-adp-tab="dossier"/);
  assert.match(js, /A servi à/);
  assert.match(js, /Hypothèse \[H\]/);
  assert.match(js, /Recherche locale/);
  assert.match(aw, /ATLAS_DOSSIER\?\.load\?\.\(action\.ecran/);
  assert.match(aw, /ATLAS_DOSSIER\?\.clear/);
  assert.match(boot, /dossier-atelier\.js\?v=20261224d/);
  assert.match(index, /20261224d/);
  assert.match(css, /\.adp-panel\{/);
  assert.match(css, /\.adp-film\{/);
  assert.match(css, /\.adp-tabs\{/);
  assert.match(awCss, /body\.ai-mode-chat \.aiw\{left:0;right:auto/);
  const exp = await readFile(new URL('../public/atlas/experience-integration.js', import.meta.url), 'utf8');
  assert.match(exp, /p\.kind==='indicateur'/);
});
