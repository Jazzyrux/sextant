import test from 'node:test';
import assert from 'node:assert/strict';
import { estDossierMetier, repondreDossierMetier } from '../scripts/atlas-dossier-metier.mjs';

test('étape 65 — une demande libre de métier entre dans le dossier sans gabarit', () => {
  const phrases = [
    "Je veux ouvrir une boulangerie dans le 28 à Châteaudun, Mainvilliers ou Saint-Lubin-des-Joncherets. Moins de 2 concurrents dans la commune, local sous 1 600 €/m². Classe les communes.",
    "je veux racheter une entreprise de nettoyage en seine maritime",
    "il me faut un entrepot vers Orleans",
    "organise une tournee de pharmacies a Chaville",
    "ouvrir une maison medicale a Sedan",
    "prospection de transporteurs en Isere",
    "boulangerie a ouvrir dans le 28",
    "entrepot logistique dans le loiret",
  ];
  for (const phrase of phrases) assert.equal(estDossierMetier(phrase), true, phrase);
  assert.equal(estDossierMetier('bonjour, comment allez-vous ?'), false);
});

test('étape 65 — sans département ni commune résolvable, le dossier pose une seule question de précision', async () => {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('geo.api.gouv.fr/departements')) return Response.json([]);
    if (u.includes('geo.api.gouv.fr/communes')) return Response.json([]);
    throw new Error(`réseau inattendu : ${u}`);
  };
  const out = await repondreDossierMetier('Je veux ouvrir une boulangerie.', { env: {}, requestUrl: 'https://atlas.internal/', fetchImpl });
  assert.equal(out.ok, true);
  assert.equal(out.scenario, 'implantation');
  assert.equal(out.precision, true);
  assert.match(out.texte, /Question de précision/);
  assert.doesNotMatch(out.texte, /non abouti|introuvable/i);
});
