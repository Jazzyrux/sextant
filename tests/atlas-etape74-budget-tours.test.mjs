import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { executerEquipeAgents, chargerDecoupage } from '../scripts/atlas-equipe-agents.mjs';
import { repondreSuiteEquipe } from '../scripts/atlas-dossier-metier.mjs';
import { OUTRE_MER_AUDIT, auditOutreMer } from '../scripts/atlas-outre-mer-audit.mjs';

const point = (lon, lat) => ({ type: 'Point', coordinates: [lon, lat] });
let envSeq = 0;
const assetEnv = () => ({ _id: ++envSeq,
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${decodeURIComponent(url.pathname)}`, import.meta.url);
      try { return new Response(await readFile(path), { status: 200, headers: { 'content-type': 'application/json' } }); }
      catch { return new Response('{}', { status: 404 }); }
    },
  },
});

const RSS_SEDAN = `<?xml version="1.0"?><rss><channel>
<item><title>Sedan : une maison de santé ouvre rue de la Victoire</title><link>https://exemple.test/actus/sedan-sante</link><pubDate>Tue, 23 Dec 2026 09:00:00 GMT</pubDate><source>Presse Locale</source></item>
</channel></rss>`;
const RSS_ARDE = `<?xml version="1.0"?><rss><channel>
<item><title>Ardennes : le département lance son plan de redynamisation</title><link>https://exemple.test/actus/ardennes-plan</link><pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate><source>Presse Départementale</source></item>
</channel></rss>`;
const RSS_VIDE = `<?xml version="1.0"?><rss><channel></channel></rss>`;

const dossierLieux = (codes, noms, scenario = 'logistique', dept = '08', deptLabel = 'Ardennes (08)') => {
  const rows = noms.map((nom, i) => ({ code: codes[i], nom, pop: 1500 + i * 1000, centre: { lon: 4.9 + i * 0.01, lat: 49.7 + i * 0.01 }, concurrents: 2, total: 2 }));
  return { scenario, dept, deptLabel, consult: '2026-12-24', bestCode: codes[0], rows, sourceConcurrents: 'test' };
};

test('étape 74 — descente presse complète : commune → canton → arrondissement → département, chaque niveau dit avec date et URL', async () => {
  const env = assetEnv();
  const vus = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    vus.push(u);
    if (u.includes('news.google.com')) {
      const q = new URL(u).searchParams.get('q') || '';
      if (q === 'Ardennes actualité locale') return new Response(RSS_ARDE, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
      if (q === 'Balan Ardennes') return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
      return new Response(RSS_VIDE, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    }
    return new Response('indisponible', { status: 503 });
  };
  const out = await executerEquipeAgents({
    question: 'Je cherche un entrepôt logistique à Balan (08).', scenario: 'logistique', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(['08043', '08409'], ['Balan', 'Sedan']), env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel: null, maxNet: 60,
  });
  const act = out.equipe.actualites;
  assert.equal(act.niveau, 'departement');
  assert.equal(act.query, 'Ardennes actualité locale');
  const n = act.niveaux;
  assert.equal(n.find((x) => x.niveau === 'commune').statut, 'aucun article ne cite la commune');
  assert.equal(n.find((x) => x.niveau === 'canton').statut, 'aucun article');
  assert.equal(n.find((x) => x.niveau === 'canton').territoire, 'Sedan-3');
  assert.equal(n.find((x) => x.niveau === 'arrondissement').statut, 'aucun article');
  assert.equal(n.find((x) => x.niveau === 'arrondissement').territoire, 'Sedan');
  const dep = n.find((x) => x.niveau === 'departement');
  assert.equal(dep.statut, 'article trouvé');
  assert.equal(dep.articles, 1);
  assert.equal(dep.source, 'Google News RSS');
  assert.equal(dep.urls[0].date, '2026-12-22');
  assert.equal(dep.urls[0].url, 'https://exemple.test/actus/ardennes-plan');
  assert.match(act.descendu, /Aucune presse propre à Balan/);
  assert.match(act.descendu, /canton « Sedan-3 Ardennes actualité locale » : aucun article/);
  assert.match(act.descendu, /arrondissement « Sedan Ardennes actualité locale » : aucun article/);
  assert.match(act.descendu, /département « Ardennes actualité locale » : article trouvé/);
  assert.match(act.descendu, /Trouvé au niveau departement \(Ardennes\)/);
  assert.match(act.descendu, /2026-12-22 https:\/\/exemple\.test\/actus\/ardennes-plan/);
  assert.equal(act.articles[0].url, 'https://exemple.test/actus/ardennes-plan');
  assert.match(out.texte, /Trouvé au niveau departement/);
  assert.equal(out.ecran.actualites.niveau, 'departement');
  const google = vus.filter((u) => u.includes('news.google.com')).map((u) => new URL(u).searchParams.get('q'));
  assert.deepEqual(google.filter((q) => /actualité locale/.test(q) || q === 'Balan Ardennes').slice(0, 4), ['Balan Ardennes', 'Sedan-3 Ardennes actualité locale', 'Sedan Ardennes actualité locale', 'Ardennes actualité locale']);
  assert.ok(google.length >= 4, 'les niveaux de descente sont interrogés dans l’ordre');
});

test('étape 74 — Mayotte : découpage COG 2026 sans arrondissement, pseudo-canton ville, aucun prix DVF ni revenu inventé', async () => {
  const env = assetEnv();
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('news.google.com')) return new Response(RSS_VIDE, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    return new Response('indisponible', { status: 503 });
  };
  const reader = { async assetJson(path) { return JSON.parse(await readFile(new URL(`../public${path}`, import.meta.url), 'utf8')); }, env };
  const dec = await chargerDecoupage(reader, '976');
  assert.equal(dec.byCode['97611'].a, null);
  assert.equal(dec.byCode['97611'].an, null);
  assert.equal(dec.byCode['97611'].c, '97699');
  assert.equal(dec.byCode['97611'].cn, 'Mamoudzou');
  assert.match(dec.meta.millesime, /COG INSEE 2026/);
  const out = await executerEquipeAgents({
    question: 'Je cherche une maison de santé à Mamoudzou (976).', scenario: 'sante', dept: '976', deptLabel: 'Mayotte (976)',
    dossier: dossierLieux(['97611'], ['Mamoudzou'], 'sante', '976', 'Mayotte (976)'), env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel: null, maxNet: 60,
  });
  const traces = out.equipe.descentePresse.traces;
  assert.equal(traces.find((x) => x.niveau === 'canton').statut, 'non applicable');
  assert.match(traces.find((x) => x.niveau === 'canton').raison, /pseudo-canton ville/);
  assert.equal(traces.find((x) => x.niveau === 'arrondissement').statut, 'non applicable');
  assert.match(traces.find((x) => x.niveau === 'arrondissement').raison, /Mayotte n’en a pas/);
  assert.equal(traces.find((x) => x.niveau === 'departement').statut, 'aucun article');
  assert.match(out.equipe.actualites.descendu, /Mayotte n’en a pas/);
  assert.equal(out.equipe.dvfAnnees.byCode['97611'], undefined);
  assert.deepEqual(out.equipe.iris.byCode, {});
  assert.equal(out.equipe.inseeSeries.byCode['97611'], undefined);
  assert.match(out.texte, /Outre-mer — Mayotte \(976\) : trous dits par source/);
  assert.equal(out.equipe.outreMer.brut.dvf.statut, 'non publié');
  assert.match(out.equipe.outreMer.brut.dvf.source, /DGFiP/);
  assert.equal(out.ecran.outreMer.nom, 'Mayotte');
});

test('étape 74 — cache lieu/jour : une relance le même jour ne refait aucune lecture réseau (actualité, BODACC, référentiels)', async () => {
  const env = assetEnv();
  let appels = 0;
  const fetchImpl = async (url) => {
    appels += 1;
    const u = String(url);
    if (u.includes('news.google.com')) return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    if (u.includes('bodacc-datadila')) return Response.json({ results: [] });
    if (u.includes('recherche-entreprises') || u.includes('osrm')) return new Response('indisponible', { status: 503 });
    return new Response('indisponible', { status: 503 });
  };
  const premier = await executerEquipeAgents({
    question: 'Maison de santé à Sedan (08), population et offre de soins.', scenario: 'sante', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(['08409', '08043'], ['Sedan', 'Balan'], 'sante'), env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel: null, maxNet: 60,
  });
  assert.ok(premier.sousRequetes <= 10, `équipe seule bornée à 10 sous-requêtes (${premier.sousRequetes})`);
  assert.equal(premier.equipe.comptes.plafond, 10);
  const sources = premier.equipe.comptes.parSource;
  assert.ok(sources.some((s) => /iris/.test(s.source) && s.appels === 1), 'IRIS lu une seule fois pour tous les agents');
  assert.ok(sources.some((s) => /series-08/.test(s.source) && s.appels === 1), 'série INSEE lue une seule fois');
  assert.ok(sources.some((s) => /rpps|generalistes/.test(s.source) && s.appels === 1), 'RPPS lu une seule fois');
  assert.ok(sources.some((s) => /zonage-ars/.test(s.source) && s.appels === 1), 'zonage ARS lu une seule fois');
  const eco = premier.equipe.comptes.parAgent.find((a) => a.agent === 'economie');
  const soci = premier.equipe.comptes.parAgent.find((a) => a.agent === 'sociologie');
  const sante = premier.equipe.comptes.parAgent.find((a) => a.agent === 'sante');
  assert.ok(eco.sources.some((s) => /iris/.test(s.source) && s.appels === 1), 'Économie porte la lecture IRIS');
  assert.ok(soci.sources.some((s) => /series|iris/.test(s.source)), 'Sociologie voit les sources partagées');
  assert.ok(sante.sources.some((s) => /rpps|generalistes|zonage/.test(s.source)), 'Santé voit RPPS et zonage');
  assert.match(premier.texte, /Comptes par source/);
  assert.match(premier.texte, /Comptes par agent \(par source\)/);
  assert.equal(premier.ecran.comptes.total, premier.sousRequetes);

  // Deuxième tour le même jour : tous les appels réseau sont interdits.
  appels = 0;
  const precedent = premier.equipe;
  const deuxieme = await executerEquipeAgents({
    question: 'Et avec 3 concurrents max ?', scenario: 'sante', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(['08409', '08043'], ['Sedan', 'Balan'], 'sante'), env, requestUrl: 'https://atlas.internal/',
    fetchImpl: async () => { appels += 1; throw new Error('aucun appel réseau attendu au tour 2'); },
    callModel: null, precedent, relance: true, maxNet: 10,
  });
  assert.equal(appels, 0, 'aucun appel réseau au tour 2');
  assert.equal(deuxieme.sousRequetes, 0, 'aucune sous-requête au tour 2');
  assert.match(deuxieme.equipe.actualites.repris, /cache lieu\/jour/);
  assert.equal(deuxieme.equipe.bodacc.ok, true);
  assert.equal(deuxieme.equipe.actualites.articles.length > 0, true);
  assert.ok(deuxieme.equipe.comptes.parSource.some((s) => /cache lieu\/jour/.test(s.source) && s.appels === 0));
  assert.doesNotMatch(deuxieme.texte, /\[BUDGET\]/);
});

test('étape 74 — disjoncteur Google 503 et réserve BODACC : un tour froid à 10 sous-requêtes ne sort aucun [BUDGET]', async () => {
  const env = assetEnv();
  let google = 0;
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('news.google.com')) { google += 1; return new Response('indisponible', { status: 503 }); }
    if (u.includes('news.bing.com') || u.includes('ici.fr')) return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    if (u.includes('bodacc-datadila')) return Response.json({ results: [] });
    return new Response('indisponible', { status: 503 });
  };
  const out = await executerEquipeAgents({
    question: 'Maison de santé à Balan (08).', scenario: 'sante', dept: '08', deptLabel: 'Ardennes (08)',
    dossier: dossierLieux(['08043', '08409'], ['Balan', 'Sedan'], 'sante'), env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel: null, maxNet: 10,
  });
  assert.equal(google, 1, 'Google News RSS en HTTP 503 n’est appelé qu’une fois avant coupure');
  assert.equal(out.equipe.bodacc.ok, true, 'la réserve de 1 sous-requête protège le BODACC');
  assert.ok(out.sousRequetes <= 10, `équipe bornée à 10 sous-requêtes (${out.sousRequetes})`);
  assert.doesNotMatch(out.texte, /\[BUDGET\]/, 'aucune erreur de budget dans le tour');
  const src = out.equipe.comptes.parSource;
  assert.ok(src.some((s) => /Google News RSS/.test(s.source) && s.appels === 1), 'un seul appel Google compté');
  assert.ok(src.some((s) => /BODACC \(DILA/.test(s.source) && s.appels === 1), 'BODACC lu une fois');
});

test('étape 74 — passe 2 côté client : repondreSuiteEquipe donne le tour complet en 2 invocations et leurs comptes', async () => {
  const env = assetEnv();
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('news.google.com')) return new Response(RSS_SEDAN, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    if (u.includes('bodacc-datadila')) return Response.json({ results: [] });
    if (u.includes('news.bing.com') || u.includes('ici.fr')) return new Response(RSS_VIDE, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    return new Response('indisponible', { status: 503 });
  };
  const dossier = dossierLieux(['08409', '08043'], ['Sedan', 'Balan'], 'sante');
  const res = await repondreSuiteEquipe({
    question: 'Maison de santé à Sedan (08).', dossier, precedentEquipe: null, relance: false, sousRequetesMoteur: 5,
    comptesMoteur: { total: 5, parSource: [{ source: 'geo.api.gouv.fr — communes', appels: 1 }] },
  }, { env, requestUrl: 'https://atlas.internal/', fetchImpl, callModel: null });
  assert.equal(res.ok, true);
  assert.equal(res.sousRequetesMoteur, 5);
  assert.ok(res.sousRequetesEquipe <= 10, `équipe bornée à 10 (${res.sousRequetesEquipe})`);
  assert.equal(res.comptes.total, 5 + res.sousRequetesEquipe);
  assert.match(res.texte, /tour complet en 2 invocations Worker séparées : moteur 5 sous-requête\(s\).*équipe \d+.*= \d+/);
  assert.ok(res.action?.ecran?.comptes, 'écran avec comptes');
  assert.ok(res.action.ecran.comptes.parAgent.length >= 7);
  assert.match(res.texte, /Comptes par source/);
  assert.doesNotMatch(res.texte, /Too many subrequests/);
});

test('étape 74 — Outre-mer : audit par territoire, sources publiées, Mayotte sans DVF ni IRIS RP ni FiLoSoFi, aucun chiffre inventé', async () => {
  assert.match(OUTRE_MER_AUDIT.territoires['976'].dvf.source, /DGFiP/);
  assert.equal(OUTRE_MER_AUDIT.territoires['976'].dvf.statut, 'non publié');
  assert.equal(OUTRE_MER_AUDIT.territoires['976'].iris.statut, 'non publié');
  assert.match(OUTRE_MER_AUDIT.territoires['976'].iris.forme, /France hors Mayotte/);
  assert.equal(OUTRE_MER_AUDIT.territoires['976'].revenu.statut, 'non publié par FiLoSoFi');
  assert.match(OUTRE_MER_AUDIT.territoires['976'].population.source, /recensement de la population à Mayotte/);
  for (const d of ['971', '972', '973', '974']) {
    assert.equal(OUTRE_MER_AUDIT.territoires[d].dvf.statut, 'branché');
    assert.equal(OUTRE_MER_AUDIT.territoires[d].iris.statut, 'branché');
    assert.equal(OUTRE_MER_AUDIT.territoires[d].population.statut, 'branché');
  }
  assert.match(OUTRE_MER_AUDIT.territoires['972'].revenu.source, /FiLoSoFi 2021/);
  assert.equal(OUTRE_MER_AUDIT.territoires['972'].revenu.statut, 'branché');
  assert.equal(OUTRE_MER_AUDIT.territoires['974'].revenu.statut, 'branché');
  const s972 = JSON.parse(await readFile(new URL('../public/atlas/referentiels/insee/series-972.json', import.meta.url), 'utf8'));
  const s974 = JSON.parse(await readFile(new URL('../public/atlas/referentiels/insee/series-974.json', import.meta.url), 'utf8'));
  assert.ok(Object.values(s972.communes).every((c) => c.rev && c.rev['2021']), 'Martinique : revenu médian FiLoSoFi 2021 branché');
  assert.ok(Object.values(s974.communes).every((c) => c.rev && c.rev['2021']), 'La Réunion : revenu médian FiLoSoFi 2021 branché');
  assert.match(OUTRE_MER_AUDIT.territoires['971'].revenu.statut, /non publié/);
  const a = auditOutreMer('976');
  assert.equal(a.nom, 'Mayotte');
  assert.ok(a.lignes.some((l) => /dvf : non publié/.test(l)));
  assert.equal(auditOutreMer('08'), null);
});

test('étape 74 — écran et client : comptes par source/agent, descente lisible, chrono du tour complet et passe 2', async () => {
  const worker = await readFile(new URL('../scripts/site-worker.mjs', import.meta.url), 'utf8');
  const client = await readFile(new URL('../public/atlas/ai-workspace.js', import.meta.url), 'utf8');
  const atelier = await readFile(new URL('../public/atlas/dossier-atelier.js', import.meta.url), 'utf8');
  assert.match(worker, /\/dossier-suite/);
  assert.match(worker, /sansEquipe: true/);
  assert.match(worker, /sse\('dossierSuite'/);
  assert.match(client, /\/api\/ai\/dossier-suite/);
  assert.match(client, /Tour complet \(envoi → texte affiché\)/);
  assert.match(client, /eventName === 'dossierSuite'/);
  assert.match(atelier, /Comptes de sous-requêtes — équipe seule/);
  assert.match(atelier, /Par agent/);
  assert.match(atelier, /descente : \$\{esc\(act\.niveau\)\}/);
  assert.match(atelier, /Outre-mer — trous par source/);
});
