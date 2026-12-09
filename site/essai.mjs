// Essai local du Worker, sans réseau et sans jeton réel.
// On remplace fetch par des réponses fixes, puis on lit /api/etat.
import worker from './worker.js';

const commit = {
  sha: 'abc1234def5678',
  commit: { message: 'chain(AU): maillon 3 en cours\n\ncorps', author: { name: 'J. Riva', date: '2026-12-09T01:30:00Z' } },
};
const tree = {
  tree: [
    { path: 'obsidian/volumes/vol-01/00-index.md', type: 'blob', size: 900 },
    { path: 'obsidian/volumes/vol-01/01-a.md', type: 'blob', size: 900 },
    { path: 'obsidian/volumes/vol-02/00-index.md', type: 'blob', size: 900 },
    { path: 'obsidian/volumes/vol-02/01-b.md', type: 'blob', size: 900 },
    { path: 'obsidian/volumes/vol-02/02-c.md', type: 'blob', size: 900 },
    { path: 'obsidian/CONTEXTE.md', type: 'blob', size: 900 },
    { path: 'obsidian/TACHES-GLOBALES.md', type: 'blob', size: 900 },
    { path: 'obsidian/apprentissages/a-01.md', type: 'blob', size: 300 },
    { path: 'obsidian/apprentissages/a-02.md', type: 'blob', size: 300 },
    { path: 'chain/AO/step1-sources.json', type: 'blob', size: 35188 },
    { path: 'chain/AO/step2-sources-validees.json', type: 'blob', size: 9248 },
    { path: 'chain/AO/step3-dossier.json', type: 'blob', size: 9430 },
    { path: 'chain/AU/step1-sources.json', type: 'blob', size: 9122 },
    { path: 'chain/AU/step1-sources-part2.json', type: 'blob', size: 5772 },
    { path: 'chain/AU/step2-sources-validees.json', type: 'blob', size: 7787 },
    { path: 'services/registers/openapi.json', type: 'blob', size: 8998 },
  ],
};

const chemins = [
  '/v1/jurisdictions', '/v1/jurisdictions/{iso2}', '/v1/jurisdictions/{iso2}/sources',
  '/v1/jurisdictions/{iso2}/channels', '/v1/entities', '/v1/entities/{id}',
  '/v1/sources', '/v1/sources/{id}', '/v1/state', '/v1/chain/{iso2}', '/openapi.json',
];
const openapi = {
  openapi: '3.1.0',
  info: { title: 'API de registres', version: '0.1.0' },
  paths: Object.fromEntries(chemins.map((c) => [c, { get: { summary: 'lire ' + c } }])),
};
const layers = {
  verifie_le: '2026-12-09T01:01:47Z',
  layers: [
    { id: 'L01', nom: 'GLEIF API LEI', type: 'registre', http: 200, retenue: true, licence: { nom: 'CC0 1.0' }, couverture: { AO: 86, AU: 54152 }, verifie: true },
    { id: 'L04', nom: 'OpenCorporates API', type: 'agregateur', http: 401, retenue: false, licence: { nom: 'ODbL (doc)' }, couverture: 'non verifiee', verifie: true },
  ],
  countries: [
    { iso2: 'AO', name: 'Angola', plafond: 'catalogued', autorite_locale: { nom: 'GUE' }, replis: ['L01', 'L03', 'L02'], ce_que_le_monde_ne_prouve_pas: ['a', 'b'] },
    { iso2: 'AU', name: 'Australie', plafond: 'non tranche', autorite_locale: { nom: 'ASIC' }, replis: ['L10'], ce_que_le_monde_ne_prouve_pas: ['a'] },
  ],
};
const taches = '- [ ] faire\n- [x] fait\n- [x] fait aussi\n';

const reponse = (corps, brut = false) => new Response(brut ? corps : JSON.stringify(corps), { status: 200 });

globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('/commits/main')) return reponse(commit);
  if (u.includes('/git/trees/main')) return reponse(tree);
  if (u.includes('/actions/runs')) return reponse({ workflow_runs: [
    { workflow_id: 1, name: 'ci', conclusion: 'success', status: 'completed', html_url: 'https://github.com/x', created_at: '2026-12-09T01:20:00Z', event: 'push' },
    { workflow_id: 2, name: 'site-etat', conclusion: null, status: 'in_progress', html_url: 'https://github.com/y', created_at: '2026-12-09T01:31:00Z', event: 'push' },
  ] });
  if (u.includes('openapi.json')) return reponse(JSON.stringify(openapi), true);
  if (u.includes('layers.json')) return reponse(JSON.stringify(layers), true);
  if (u.includes('TACHES-GLOBALES.md')) return reponse(taches, true);
  if (u.includes('chain/AO/step3-dossier.json')) return reponse(JSON.stringify({ state: { reached: 'catalogued' }, state_ceiling_reached: 'catalogued', claims: new Array(30).fill(0) }), true);
  if (u.includes('chain/AU/step3-dossier.json')) return reponse(JSON.stringify({ state: { reached: null }, claims: [] }), true);
  return new Response('absent', { status: 404 });
};

const env = { GITHUB_TOKEN: 'faux', ASSETS: { fetch: async () => new Response('asset') } };

const rep = await worker.fetch(new Request('https://site.test/api/etat'), env);
const etat = await rep.json();

console.log('HTTP', rep.status);
console.log('commit      :', etat.commit.court, '|', etat.commit.message, '|', etat.commit.auteur);
console.log('endpoints   :', etat.api.nombre);
console.log('notes       :', etat.coffre.notes_total, 'racine', etat.coffre.notes_racine);
console.log('taches      :', JSON.stringify(etat.coffre.taches));
console.log('apprent.    :', etat.coffre.apprentissages);
console.log('AO          :', etat.chaines[0].atteint, '| plafond', etat.chaines[0].plafond_atteint, '| maillons', etat.chaines[0].maillons.map((m) => m.n + ':' + m.fait).join(' '));
console.log('AU          :', etat.chaines[1].atteint, '| maillons', etat.chaines[1].maillons.map((m) => m.n + ':' + m.fait).join(' '));
console.log('workflows   :', etat.workflows.map((w) => w.nom + '=' + w.conclusion).join(' '));
console.log('retenues    :', etat.sources.retenues.length, 'ecartees', etat.sources.ecartees.length, '| pays', JSON.stringify(etat.sources.pays.map((p) => p.iso2 + ':' + p.plafond)));

const sha = await (await worker.fetch(new Request('https://site.test/api/sha'), env)).json();
console.log('sha         :', sha.court);

const sansJeton = await worker.fetch(new Request('https://site.test/api/sha'), { ASSETS: env.ASSETS });
console.log('sans jeton  :', sansJeton.status, await sansJeton.text());
