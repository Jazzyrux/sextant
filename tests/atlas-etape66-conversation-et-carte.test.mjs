import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extraireDossier, repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';

const env = {
  ASSETS: {
    fetch: async (req) => {
      const url = new URL(req.url);
      const path = new URL(`../public${url.pathname}`, import.meta.url);
      try {
        const body = await readFile(path);
        return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
      } catch {
        return new Response('{}', { status: 404 });
      }
    },
  },
};

function geoFetch() {
  return async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([{ nom: 'Eure-et-Loir', code: '28' }, { nom: 'Ardennes', code: '08' }]);
    if (u.includes('codeDepartement=28')) return Response.json([
      { nom: 'Châteaudun', code: '28085', population: 12830, centre: { type: 'Point', coordinates: [1.34, 48.07] }, contour: null },
      { nom: 'Mainvilliers', code: '28229', population: 10629, centre: { type: 'Point', coordinates: [1.46, 48.45] }, contour: null },
    ]);
    if (u.includes('codeDepartement=08')) return Response.json([
      { nom: 'Sedan', code: '08409', population: 16200, centre: { type: 'Point', coordinates: [4.94, 49.7] }, contour: { type: 'Polygon', coordinates: [[[4.9, 49.68], [4.98, 49.68], [4.98, 49.72], [4.9, 49.72], [4.9, 49.68]]] } },
      { nom: 'Rethel', code: '08362', population: 7400, centre: { type: 'Point', coordinates: [4.36, 49.51] }, contour: { type: 'Polygon', coordinates: [[[4.33, 49.49], [4.39, 49.49], [4.39, 49.53], [4.33, 49.53], [4.33, 49.49]]] } },
    ]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
}

test('étape 66 — une conversation existante ouvre un nouveau dossier quand le métier change, et une relance garde le sien', async () => {
  const first = await repondreDossierMetier("Je veux ouvrir une boulangerie dans le 28 à Châteaudun. Moins de 2 concurrents, local sous 1 600 €/m².", { env, requestUrl: 'https://atlas.internal/', fetchImpl: geoFetch() });
  assert.equal(first.scenario, 'implantation');
  assert.equal(first.action?.type, 'map');
  assert.equal(first.action?.action, 'dossier');
  assert.ok(first.action.communes.length >= 1);
  assert.ok(first.action.legend.length >= 2);
  assert.match(first.action.source, /contours communaux geo\.api\.gouv\.fr/);
  assert.match(first.texte, /\*\*Carte\*\* : action posée/);
  const hist = [{ role: 'user', content: 'boulangerie' }, { role: 'assistant', content: first.texte }];

  const relance = await repondreDossierMetier('et avec 3 concurrents max ?', { env, requestUrl: 'https://atlas.internal/', fetchImpl: geoFetch(), historique: hist });
  assert.equal(relance.relance, true);
  assert.equal(relance.scenario, 'implantation');
  assert.equal(relance.dossier.criteres.maxConcurrents, 3);
  assert.equal(relance.action?.action, 'dossier');
  assert.ok(relance.action.communes.length >= 1);
  assert.match(relance.texte, /\*\*Carte\*\* : action posée/);

  const second = await repondreDossierMetier("Je cherche une maison de santé autour de Sedan (08).", { env, requestUrl: 'https://atlas.internal/', fetchImpl: geoFetch(), historique: hist });
  assert.equal(second.ok, true);
  assert.notEqual(second.relance, true, 'la nouvelle demande ouvre un dossier, pas une relance du dossier précédent');
  assert.equal(second.scenario, 'sante');
  assert.equal(second.dept, '08');
  assert.equal(second.dossier.dept, '08');
  const d2 = extraireDossier([{ role: 'assistant', content: second.texte }]);
  assert.equal(d2.scenario, 'sante');
  assert.equal(d2.dept, '08');
  assert.match(second.texte, /Maison de santé — Ardennes \(08\)/);
  assert.equal(second.action?.action, 'dossier');
  assert.ok(second.action.communes.some((c) => c.contour && c.contour.length >= 4), 'limites communales posées sur la carte');
  assert.ok(second.action.points.some((p) => p.kind === 'commune'));
});
