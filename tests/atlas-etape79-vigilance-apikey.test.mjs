import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { collecterContexte } from '../scripts/atlas-contexte-decisif.mjs';

const lire = (p) => { const f = `public/atlas/referentiels/${p}`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const envAvec = (extra = {}) => ({ ...extra, ASSETS: { fetch: async (req) => { const path = new URL(req.url, 'https://atlas.test').pathname; const data = lire(path.replace('/atlas/referentiels/', '')); return data ? new Response(JSON.stringify(data), { status: 200 }) : new Response('{}', { status: 404 }); } } });
const dossier = { scenario: 'implantation', bestCode: '08409', dept: '08', rows: [{ code: '08409', nom: 'Sedan', pop: 16000, centre: { lat: 49.7019, lon: 4.9403 } }], equipe: { actualites: { articles: [] } } };

function fetchVigilance({ statut = 200 } = {}) {
  const appels = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('public-api.meteofrance.fr')) {
      appels.push({ url: u, headers: opts.headers || {} });
      if (statut === 401) return new Response(JSON.stringify({ code: '900902', message: 'Invalid Credentials' }), { status: 401, headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer realm="meteo-test"' } });
      return new Response(JSON.stringify({ update_time: '2026-12-24T05:00:06Z', vigilance: [{ domain_id: '08', couleur: 'jaune', phenomene: 'vent', echeance: '2026-12-24T16:00:00Z' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.includes('api.open-meteo.com')) return new Response(JSON.stringify({ current: { time: '2026-12-24T09:00', temperature_2m: 4.2, precipitation: 0.4 }, daily: { time: ['2026-12-24'], temperature_2m_max: [5], temperature_2m_min: [-1], precipitation_sum: [1] } }), { status: 200 });
    if (u.includes('/observations_tr')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response('{}', { status: 200 });
  };
  return { fetchImpl, appels };
}

test('étape 79 : Vigilance API Key — en-tête apikey seul, jamais Authorization, réponse lue', async () => {
  const { fetchImpl, appels } = fetchVigilance({ statut: 200 });
  const ctx = await collecterContexte({ dossier, question: 'Ouvrir une pharmacie ?', env: envAvec({ METEO_FRANCE_TOKEN: 'clef-api-test' }), fetchImpl, requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(appels.length, 1, 'un appel vigilance');
  const h = appels[0].headers;
  assert.equal(h.apikey, 'clef-api-test');
  assert.equal(h.Authorization, undefined, 'aucun Authorization avec une API Key');
  assert.equal(h.Accept, 'application/json');
  assert.equal(ctx.vigilance.ok, true);
  assert.equal(ctx.vigilance.tokenLength, 'clef-api-test'.length);
  assert.equal(ctx.vigilance.niveau, 'jaune');
  assert.equal(ctx.vigilance.departement, '08');
  assert.equal(ctx.vigilance.date, '2026-12-24');
  assert.equal(ctx.vigilance.echeance, '2026-12-24T16:00:00Z');
  assert.ok(ctx.vigilance.source.includes('Vigilance Météo-France'));
  assert.ok(ctx.dimensions.find((d) => d.id === 'meteo').faits.some((f) => /Vigilance Météo-France/.test(f.libelle) && /jaune/.test(f.valeur)));
});

test('étape 79 : Vigilance OAuth2 explicite — Authorization seul, jamais apikey', async () => {
  const { fetchImpl, appels } = fetchVigilance({ statut: 200 });
  const ctx = await collecterContexte({ dossier, question: 'Ouvrir une pharmacie ?', env: envAvec({ METEO_FRANCE_TOKEN: 'Bearer jeton-oauth-test' }), fetchImpl, requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(appels.length, 1);
  const h = appels[0].headers;
  assert.equal(h.apikey, undefined, 'aucun apikey avec un jeton OAuth2');
  assert.equal(h.Authorization, 'Bearer jeton-oauth-test');
  assert.equal(h.Accept, 'application/json');
  assert.equal(ctx.vigilance.ok, true);
});

test('étape 79 : Vigilance HTTP 401 — aucune valeur inventée, erreur et blocage daté écrits', async () => {
  const { fetchImpl } = fetchVigilance({ statut: 401 });
  const ctx = await collecterContexte({ dossier, question: 'Ouvrir une pharmacie ?', env: envAvec({ METEO_FRANCE_TOKEN: 'clef-refusee' }), fetchImpl, requestUrl: 'https://atlas.test/', maxNet: 10 });
  assert.equal(ctx.vigilance.ok, false);
  assert.equal(ctx.vigilance.niveau, null);
  assert.ok(ctx.vigilance.errors.some((e) => /HTTP 401/.test(e)));
  assert.equal(ctx.vigilance.tokenLength, 'clef-refusee'.length);
  assert.equal(ctx.vigilance.httpStatus, 401);
  assert.equal(ctx.vigilance.wwwAuthenticate, 'Bearer realm="meteo-test"');
  assert.match(ctx.vigilance.bodyStart, /900902/);
  assert.ok(!JSON.stringify(ctx.vigilance).includes('clef-refusee'), 'la valeur du jeton ne sort jamais');
  const blocage = (ctx.blocages || []).find((b) => /Vigilance/i.test(b.source || ''));
  assert.ok(blocage, 'blocage vigilance présent');
  assert.match(blocage.raison, /HTTP 401/);
  assert.equal(blocage.dateTest, new Date().toISOString().slice(0, 10));
  assert.equal(blocage.ouvert, false);
  assert.ok(/HTTP 401/.test(ctx.dimensions.find((d) => d.id === 'meteo').manque));
  assert.ok(!ctx.dimensions.find((d) => d.id === 'meteo').faits.some((f) => /Vigilance.*(vert|jaune|orange|rouge)/i.test(f.valeur)));
});
