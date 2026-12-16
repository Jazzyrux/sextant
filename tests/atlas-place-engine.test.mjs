import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const script = readFileSync(new URL('../public/atlas/place-engine.js', import.meta.url), 'utf8');

function engine() {
  const ctx = {console, setTimeout, clearTimeout};
  vm.runInNewContext(script, ctx);
  return ctx.ATLAS_PLACE;
}

const readAt = '2026-12-15T10:00:00.000Z';

// Couche jouet d'un autre pays : noms de champs et type de clé sans rapport
// avec les couches existantes. Aucune coordonnée dans les lignes.
const toyRecords = [
  {reference_territoriale: 'RX-0042', intitule: 'Poste Boréal', annee_releve: 1998},
  {adresse_complete: '18 chemin des Pins, 99420 Havnvik', intitule: 'Dépôt nord', mise_en_service: '2004-05-12'},
  {adresse_complete: '7 route du Port, 99000 Autreville', intitule: 'Hangar côtier', ouvert_en: 2011},
  {denomination_site: 'Observatoire de Fjellheim'},
  {denomination_site: 'Lieu inconnu sans page'},
];

function toyPivot(api) {
  api.addPivotService({
    id: 'toy-pivot',
    label: 'Service de pivot jouet',
    async reverse() {
      return {
        status: 'ok',
        sourceUrl: 'https://exemple.invalid/reverse?lat=60&lon=5',
        readAt,
        keys: [
          {type: 'district-code', value: 'RX-0042', label: 'district RX-42'},
          {type: 'place-name', value: 'Havnvik', label: 'Havnvik'},
          {type: 'postal-code', value: '99420', label: '99420 Havnvik'},
        ],
        extents: [],
      };
    },
  });
}

function toyServices(api, {aiAvailable = false} = {}) {
  api.addGeocoder({
    id: 'toy-geocoder',
    label: 'Géocodeur jouet',
    url: 'https://exemple.invalid/geocode',
    async search(query) {
      if (!/\d/.test(query)) return {status: 'vide', results: [], url: 'https://exemple.invalid/geocode?q=' + encodeURIComponent(query), readAt, reason: 'aucune adresse'};
      const url = 'https://exemple.invalid/geocode?q=' + encodeURIComponent(query);
      return {
        status: 'ok',
        url,
        readAt,
        results: [{lat: 60.0004, lon: 5.0004, label: query, keys: [], source: 'Géocodeur jouet', readAt, url}],
      };
    },
  });
  api.addNameWebSearch({
    id: 'toy-web',
    label: 'Pages web jouet',
    url: 'https://exemple.invalid/search',
    async search(query) {
      const url = 'https://exemple.invalid/search?q=' + encodeURIComponent(query);
      if (!/Fjellheim/.test(query)) return {status: 'vide', results: [], url, readAt, reason: 'aucune page'};
      return {
        status: 'ok',
        url,
        readAt,
        results: [{
          title: 'Observatoire de Fjellheim',
          lat: 60.002,
          lon: 5.002,
          url: 'https://exemple.invalid/observatoire-de-fjellheim',
          extract: 'Page de présentation de l’observatoire.',
          source: 'Pages web jouet',
          readAt,
          confidence: 0.78,
        }],
      };
    },
  });
  api.addAiService({
    id: 'toy-ai',
    label: 'IA jouet',
    endpoint: '/api/ai/insight',
    async resolve(text) {
      if (!aiAvailable) {
        return {available: false, reason: 'aucune clé IA configurée côté serveur (clé de test absente)', endpoint: '/api/ai/status', readAt, proposals: []};
      }
      if (/Ambigu/.test(text)) {
        return {
          available: true,
          model: 'modele-jouet',
          endpoint: '/api/ai/insight',
          sourceUrl: 'https://exemple.invalid/page-lue',
          readAt,
          proposals: [{
            name: 'Havnvik',
            lat: 60.0005,
            lon: 5.0005,
            justification: 'le contexte cite Havnvik et le district RX-42',
            confidence: 0.72,
            sourceUrl: 'https://exemple.invalid/page-lue',
          }],
        };
      }
      return {available: true, model: 'modele-jouet', endpoint: '/api/ai/insight', readAt, sourceUrl: null, proposals: []};
    },
  });
}

test('couche jouet d’un autre pays : clé, adresse sans coordonnée et nom seul associés sans modifier le code', async () => {
  const api = engine();
  toyPivot(api);
  toyServices(api);
  const pivot = await api.resolvePivot(60, 5);
  assert.equal(pivot.keys.find(k => k.type === 'district-code')?.value, 'RX-0042');

  const layer = {id: 'toy-layer', label: 'Couche jouet', records: toyRecords, readAt, provider: 'Source jouet'};
  const summary = await api.summarize({pivot, layers: [layer], live: false});
  const result = summary.layers[0];

  assert.equal(result.status, 'joined');
  assert.equal(result.schema.keys[0].field, 'reference_territoriale');
  assert.equal(result.schema.spatial, null, 'aucune coordonnée détectée dans la couche jouet');
  assert.equal(result.matched, 4);

  const byLabel = Object.fromEntries(summary.layers[0].matches.map(m => [m.label, m]));
  assert.equal(byLabel['Poste Boréal'].mode, 'cle');
  assert.equal(byLabel['Poste Boréal'].confidence, 0.85);
  assert.equal(byLabel['Dépôt nord'].mode, 'adresse-rattachee');
  assert.match(byLabel['Dépôt nord'].detail, /postal-code 99420/);
  assert.equal(byLabel['Hangar côtier'].mode, 'geocodage');
  assert.match(byLabel['Hangar côtier'].detail, /https:\/\/exemple\.invalid\/geocode/);
  assert.equal(byLabel['Observatoire de Fjellheim'].mode, 'nom-web');
  assert.equal(byLabel['Observatoire de Fjellheim'].url, 'https://exemple.invalid/observatoire-de-fjellheim');
  assert.ok(!byLabel['Lieu inconnu sans page']);

  // L’absence d’IA est tracée, pas cachée.
  assert.ok(result.attempts.some(a => a.step === 'ia' && a.status === 'indisponible' && /clé IA/.test(a.reason || '')));

  // Chronologie : seules les dates présentes dans les données.
  const dates = summary.timeline.map(t => t.date);
  assert.ok(dates.includes('1998'));
  assert.ok(dates.includes('2004-05-12'));
  assert.ok(dates.includes('2011'));
  assert.equal(summary.timeline.length, 3);
});

test('résolution par nom : recherche web citée, croisement, et absence d’IA écrite', async () => {
  const api = engine();
  toyPivot(api);
  toyServices(api);
  const answer = await api.resolveQuery('Observatoire de Fjellheim');
  assert.equal(answer.candidates[0].url, 'https://exemple.invalid/observatoire-de-fjellheim');
  assert.equal(answer.candidates[0].step, 'recherche-web');
  assert.ok(answer.steps.some(s => s.step === 'recherche-web' && s.status === 'ok'));
  assert.equal(answer.ai.available, false);
  assert.match(answer.ai.reason, /clé IA/);
  assert.ok(answer.steps.some(s => s.step === 'ia' && s.status === 'indisponible'));

  const crossed = await api.resolveQuery('Havnvik', {
    crossLookup: () => ({lat: 60.003, lon: 5.003, label: 'Havnvik', source: 'Couche déjà chargée'}),
  });
  assert.ok(crossed.candidates.some(c => c.step === 'croisement' && c.source === 'Couche déjà chargée'));
  assert.ok(crossed.steps.some(s => s.step === 'croisement' && s.status === 'ok'));
});

test('analyse IA disponible : proposition datée, justifiée et sourcée, mode « associé par analyse IA »', async () => {
  const api = engine();
  toyPivot(api);
  toyServices(api, {aiAvailable: true});
  const pivot = await api.resolvePivot(60, 5);
  const layer = {id: 'toy-layer', label: 'Couche jouet', records: [{denomination_site: 'Toponyme Ambigu'}], readAt};
  const summary = await api.summarize({pivot, layers: [layer], live: false});
  const match = summary.layers[0].matches[0];
  assert.equal(summary.layers[0].status, 'joined');
  assert.equal(match.mode, 'ia');
  assert.match(match.detail, /associé par analyse IA/);
  assert.match(match.detail, /modele-jouet/);
  assert.match(match.detail, /page-lue/);
  assert.equal(match.aiModel, 'modele-jouet');
  assert.equal(match.aiReadAt, readAt);

  const answer = await api.resolveQuery('Toponyme Ambigu');
  assert.equal(answer.ai.available, true);
  assert.ok(answer.candidates.some(c => c.step === 'ia' && c.extract.includes('Havnvik')));
});

test('un nom récent reste trouvé par la recherche web sans IA, même si l’IA échoue', async () => {
  const api = engine();
  toyPivot(api);
  api.addNameWebSearch({
    id: 'actualites-jouet',
    label: 'Actualités jouet',
    url: 'https://exemple.invalid/actualites',
    async search(query) {
      if (!/Cyclone/.test(query)) return {status: 'vide', results: [], url: 'https://exemple.invalid/actualites', readAt, reason: 'aucun article'};
      return {
        status: 'ok',
        url: 'https://exemple.invalid/actualites?q=Cyclone',
        readAt,
        results: [{
          title: 'Cyclone Récent',
          lat: 60.004,
          lon: 5.004,
          url: 'https://exemple.invalid/article-cyclone',
          extract: 'Événement récent géolocalisé.',
          source: 'Actualités jouet',
          readAt,
          confidence: 0.74,
        }],
      };
    },
  });
  api.addAiService({
    id: 'ia-en-panne',
    label: 'IA en panne',
    endpoint: '/api/ai',
    async resolve() { throw new Error('panne IA simulée'); },
  });
  const answer = await api.resolveQuery('Cyclone Récent');
  const found = answer.candidates.find(c => c.title === 'Cyclone Récent');
  assert.ok(found, 'la recherche web doit trouver le lieu malgré la panne IA');
  assert.equal(found.url, 'https://exemple.invalid/article-cyclone');
  assert.equal(found.source, 'Actualités jouet');
  assert.equal(answer.ai.available, false);
  assert.match(answer.ai.reason, /panne IA simulée/);
  assert.ok(answer.steps.some(s => s.step === 'recherche-web' && s.id === 'actualites-jouet' && s.status === 'ok'));
});

test('IA disponible : proposition datée à côté du chemin déterministe, désaccord géographique affiché', async () => {
  const api = engine();
  api.addGeocoder({
    id: 'geo-toulon', label: 'Géocodeur Toulon', url: 'https://exemple.invalid/geocode',
    async search(query) {
      const url = 'https://exemple.invalid/geocode?q=' + encodeURIComponent(query);
      if (!/Toulon/.test(query)) return { status: 'vide', results: [], url, readAt, reason: 'aucun résultat' };
      return { status: 'ok', url, readAt, results: [{ lat: 43.12, lon: 5.93, label: 'Toulon', keys: [], source: 'Géocodeur Toulon', readAt, url }] };
    },
  });
  api.addAiService({
    id: 'ai-analyse', label: 'IA analyse', endpoint: '/api/ai/insight',
    async resolve() {
      return {
        available: true, model: 'modele-test', provider: 'kilo-gateway', providerLabel: 'Kilo Gateway (sans clé)',
        mode: 'keyless', state: 'keyless', endpoint: '/api/ai/insight', readAt,
        extraction: 'stricte', sourceUrl: 'https://exemple.invalid/source-lue',
        analysis: {
          name: 'Toulon', type: 'commune', lat: 47.0, lon: 2.0,
          justification: 'proposition du modèle', confidence: 70,
          source: 'source lue', sourceUrl: 'https://exemple.invalid/source-lue',
        },
        proposals: [{
          name: 'Toulon', type: 'commune', lat: 47.0, lon: 2.0,
          justification: 'proposition du modèle', confidence: 0.7,
          sourceUrl: 'https://exemple.invalid/source-lue',
        }],
      };
    },
  });
  const answer = await api.resolveQuery('Toulon');
  const det = answer.candidates.find(c => c.step === 'geocodage');
  const aiCandidate = answer.candidates.find(c => c.step === 'ia');
  assert.ok(det, 'le géocodage déterministe reste présent');
  assert.ok(aiCandidate, 'la proposition IA est affichée à côté du chemin déterministe');
  assert.equal(answer.ai.available, true);
  assert.equal(answer.ai.mode, 'keyless');
  assert.equal(answer.ai.providerLabel, 'Kilo Gateway (sans clé)');
  assert.equal(answer.ai.analysis.name, 'Toulon');
  assert.equal(answer.ai.analysis.justification, 'proposition du modèle');
  assert.equal(answer.ai.analysis.sourceUrl, 'https://exemple.invalid/source-lue');
  assert.equal(answer.ai.disagreements.length, 1);
  assert.match(answer.ai.disagreements[0].reason, /l’IA propose/);
  assert.ok(answer.ai.disagreements[0].distanceM > 400000);
  assert.equal(answer.ai.disagreements[0].deterministic.step, 'geocodage');
  assert.ok(answer.steps.some(s => s.step === 'ia' && s.status === 'ok'));
});

test('une couche sans clé, sans géométrie et sans texte est dite non joignable', async () => {
  const api = engine();
  toyPivot(api);
  const pivot = await api.resolvePivot(60, 5);
  const layer = {id: 'opaque', label: 'Couche opaque', records: [{n: 1, ok: true}, {n: 2, ok: false}], readAt};
  const summary = await api.summarize({pivot, layers: [layer], live: false});
  assert.equal(summary.layers[0].status, 'unjoinable');
  assert.match(summary.layers[0].reason, /non joignable/);
  assert.equal(summary.counts.unjoinable, 1);
});

test('une couche déclarée en échec de lecture est indisponible et n’est pas comptée comme lue', async () => {
  const api = engine();
  toyPivot(api);
  const pivot = await api.resolvePivot(60, 5);
  const layer = { id: 'bad', label: 'Couche en échec', records: [], readAt, loadError: 'HTTP 503', declaredIndex: true };
  const summary = await api.summarize({ pivot, layers: [layer], live: false });
  assert.equal(summary.layers[0].status, 'unavailable');
  assert.match(summary.layers[0].reason, /lecture impossible/);
  assert.equal(summary.counts.unavailable, 1);
  assert.equal(summary.counts.loaded, 0);
  assert.equal(summary.counts.declared, 1);
  assert.match(summary.notes[0], /0 couche\(s\) lue\(s\) sur 1 déclarée\(s\)/);
  assert.match(summary.notes[0], /1 indisponible\(s\)/);
});
