import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import worker from '../scripts/site-worker.mjs';
import { genererDatasetAtlas, DATASET_SEED_DEFAUT } from '../scripts/atlas-modele-dataset.mjs';
import { genererValidationHorsGabarits, HORS_GABARITS_CHEMIN, HORS_GABARITS_SEED } from '../scripts/atlas-modele-hors-gabarits.mjs';
import {
  genererValidationHorsGabaritsV5,
  HORS_GABARITS_V5_CHEMIN,
  HORS_GABARITS_V5_SEED,
} from '../scripts/atlas-modele-hors-gabarits-v5.mjs';
import { ZONE_REFERENTIAL_NAMES } from '../scripts/atlas-zone-flux.mjs';
import { evaluerModele } from '../scripts/train-atlas-policy.mjs';
import { aiChargerCatalogueCouches, aiFicheModelePolitique, aiModelePolitiqueValide, aiPolitiqueDemander } from '../scripts/atlas-ai-outils.mjs';

const modele = JSON.parse(readFileSync(new URL('../public/data/atlas-policy/policy-model.json', import.meta.url), 'utf8'));
const rapport = JSON.parse(readFileSync(new URL('../public/data/atlas-policy/training-report.json', import.meta.url), 'utf8'));
const VALIDATION_IID_SHA = '73d4d91cfd21946bae1029067a4525dae076c162dd4fb497fe011c18a47fba06';
const HORS_GABARITS_SHA = '8ece09817a744ec81ec4a073fb3057193d74e4a3541b256f9172d7e7c320bee5';
const HORS_GABARITS_V5_SHA = 'a408088389f58833aeb58dcb7b6b84b89938dbab5b7e070746fa811f6a6d378c';

const req = (path, options) => new Request('https://atlas.test' + path, options);
const post = (path, body) => req(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
});

function assetEnv(overrides = {}) {
  return {
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        if (Object.prototype.hasOwnProperty.call(overrides, path)) {
          const value = overrides[path];
          if (typeof value === 'function') return value(request);
          return jsonRes(value);
        }
        try {
          const relative = path.startsWith('/') ? path.slice(1) : path;
          const text = await readFile(new URL('../public/' + relative, import.meta.url), 'utf8');
          return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
        }
      },
    },
  };
}

function parseSse(text) {
  return text.split('\n\n').map((block) => {
    let event = 'message';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (!data.length) return null;
    try { return { event, data: JSON.parse(data.join('\n')) }; } catch { return null; }
  }).filter(Boolean);
}

function toolCall(id, name, args) {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

const OUTILS_FAMILLES = [
  'atlas_search_layers', 'atlas_search_sources', 'atlas_read_layer', 'atlas_wfs_zone',
  'atlas_zone_flux', 'atlas_simulation', 'atlas_geocode', 'atlas_place',
  'atlas_zone_referentials', 'atlas_zone_travel', 'atlas_map', 'atlas_select_layer',
  'atlas_globe_focus', 'atlas_list_layers', 'atlas_cases', 'atlas_route',
  'atlas_compute', 'atlas_connector', 'atlas_mcp', 'atlas_skill', 'atlas_zone_sources',
];

test('jeu de données : généré depuis les catalogues réels, graine reproductible, validation séparée', async () => {
  const a = await genererDatasetAtlas({ seed: DATASET_SEED_DEFAUT, ecrire: false });
  const b = await genererDatasetAtlas({ seed: DATASET_SEED_DEFAUT, ecrire: false });
  assert.equal(a.manifest.total, b.manifest.total);
  assert.deepEqual(a.manifest.sha256, b.manifest.sha256, 'même graine → même jeu');
  assert.ok(a.manifest.train >= 15000, `train ${a.manifest.train}`);
  assert.equal(a.manifest.validation, 6002, 'la validation i.i.d. de référence reste figée à 6 002 exemples');
  assert.equal(a.manifest.sha256.validation, VALIDATION_IID_SHA, 'empreinte de la validation i.i.d. inchangée depuis v4');
  assert.ok(a.manifest.compteurs.variantesGeneriques >= 15000, `variantes naturelles train-only : ${a.manifest.compteurs.variantesGeneriques}`);
  assert.equal(a.manifest.train + a.manifest.validation, a.manifest.total);
  assert.ok(a.manifest.compteurs.cas >= 10000, 'les 10 000 cas existants sont couverts');
  assert.ok(a.manifest.compteurs.couchesCatalogue >= 200, 'les couches réelles sont couvertes');
  assert.ok(a.manifest.compteurs.sourcesCas >= 50, 'les sources réelles sont couvertes');
  for (const outil of OUTILS_FAMILLES) {
    assert.ok(a.manifest.outils[outil] > 0, `famille d’outil couverte : ${outil}`);
  }
  const indexInvention = JSON.parse(readFileSync(new URL('../data/atlas/invention/index.json', import.meta.url), 'utf8'));
  const corpus = indexInvention.passes.flatMap((passe) => readFileSync(new URL(`../data/atlas/invention/${passe.file}`, import.meta.url), 'utf8')
    .trim().split('\n').filter(Boolean).map((ligne) => JSON.parse(ligne)));
  const corpusParDemande = new Map(corpus.map((row) => [row.demande, row]));
  assert.ok(corpus.length >= 3000, `cas du corpus : ${corpus.length}`);
  assert.ok(corpus.every((row) => row.langue === 'fr'), 'le corpus v2 est en français seulement');
  assert.equal(a.manifest.compteurs.casInvention, corpus.length, 'tous les cas du corpus d’invention sont lus');
  assert.ok(a.manifest.familles['simulation-invention'] >= 3000, 'les cas d’invention alimentent la famille simulation-invention');
  assert.ok(a.manifest.sources.corpusSupplementaires.some((fichier) => fichier.startsWith('data/atlas/invention/')));
  assert.deepEqual(a.manifest.compteurs.languesInvention, ['fr'], 'français seulement dans le jeu');
  assert.equal(a.manifest.compteurs.typesInvention, new Set(corpus.map((row) => row.type_calcul)).size);
  assert.equal(a.manifest.compteurs.decisionsInvention, new Set(corpus.map((row) => row.type_demande)).size);
  assert.equal(a.manifest.compteurs.secteursInvention, new Set(corpus.map((row) => row.secteur)).size);
  const contraintesCorpus = new Set(corpus.flatMap((row) => (row.contraintes_metier || []).map((contrainte) => `${row.secteur}|${contrainte.libelle}`)));
  assert.ok(contraintesCorpus.size >= 400, `contraintes métier : ${contraintesCorpus.size}`);
  assert.equal(a.manifest.compteurs.contraintesInvention, contraintesCorpus.size, 'les contraintes métier réelles sont couvertes');
  const inventions = [...a.train, ...a.validation].filter((row) => row.famille === 'simulation-invention' && !row.variante);
  assert.equal(inventions.length, corpus.length, 'un exemple de base par cas d’invention, sans perte');
  for (const row of inventions) {
    const source = corpusParDemande.get(row.demande);
    assert.ok(source, `demande issue du corpus : ${row.id}`);
    assert.equal(row.attendu.outil, 'atlas_simulation');
    assert.deepEqual(row.attendu.parametres, { type: source.type_calcul, zone: source.zone }, 'cible type de calcul + zone réels du cas');
  }
  const variantes = a.train.filter((row) => row.famille === 'simulation-invention' && row.variante);
  assert.ok(variantes.length >= corpus.length * 3, `variantes d’entraînement d’invention : ${variantes.length}`);
  assert.equal(a.validation.filter((row) => row.variante).length, 0, 'les variantes d’invention restent dans le train');
  const pairesCorpus = new Set(corpus.map((row) => `${row.type_calcul}|${row.zone}`));
  for (const row of variantes) {
    assert.equal(row.attendu.outil, 'atlas_simulation');
    assert.ok(pairesCorpus.has(`${row.attendu.parametres.type}|${row.attendu.parametres.zone}`), 'variante rattachée à un type et une zone réels du corpus');
  }
  assert.ok(a.train.some((row) => row.famille === 'simulation-invention' && row.demande.includes('Contrainte structurante')) || a.validation.some((row) => row.famille === 'simulation-invention' && row.demande.includes('Contrainte structurante')), 'les situations métier du corpus sont conservées');
  assert.ok(a.manifest.familles.skill >= 1500, `skill varié : ${a.manifest.familles.skill}`);
  assert.ok(a.manifest.familles['lecture-couche'] >= 1500, `lecture-couche variée : ${a.manifest.familles['lecture-couche']}`);
  assert.ok(a.manifest.familles['recherche-couches'] >= 1000, `recherche-couches variée : ${a.manifest.familles['recherche-couches']}`);
  assert.ok(a.manifest.familles['liste-couches'] >= 100, `liste-couches : ${a.manifest.familles['liste-couches']}`);
  assert.ok(a.manifest.familles.referentiels >= 70, `référentiels : ${a.manifest.familles.referentiels}`);
  const famillesValidation = {};
  for (const row of a.validation) famillesValidation[row.famille] = (famillesValidation[row.famille] || 0) + 1;
  assert.ok((famillesValidation.skill || 0) >= 100, `validation skill : ${famillesValidation.skill}`);
  assert.ok((famillesValidation['lecture-couche'] || 0) >= 100, `validation lecture-couche : ${famillesValidation['lecture-couche']}`);
  assert.ok((famillesValidation['liste-couches'] || 0) >= 18, `validation liste-couches : ${famillesValidation['liste-couches']}`);
  assert.ok((famillesValidation.referentiels || 0) >= 10, `validation référentiels : ${famillesValidation.referentiels}`);
  const demandes = new Set();
  for (const row of [...a.train, ...a.validation]) {
    const cle = row.demande.toLowerCase().replace(/\s+/g, ' ').trim();
    assert.ok(!demandes.has(cle), `demande dupliquée : ${row.demande}`);
    demandes.add(cle);
    assert.ok(row.attendu && typeof row.attendu.outil === 'string');
    assert.ok(row.attendu.parametres && typeof row.attendu.parametres === 'object');
    assert.ok(Array.isArray(row.attendu.sequence) && row.attendu.sequence[0].outil === row.attendu.outil);
  }
  const valSet = new Set(a.validation.map((row) => row.demande.toLowerCase()));
  assert.ok(a.train.every((row) => !valSet.has(row.demande.toLowerCase())), 'aucune demande partagée train/validation');
  const inventaire = JSON.parse(readFileSync(new URL('../public/data/atlas-zones/inventory.json', import.meta.url), 'utf8'));
  const ids = new Set(inventaire.layers.map((layer) => layer.id));
  const exemple = a.train.find((row) => row.attendu.outil === 'atlas_read_layer');
  assert.ok(exemple && ids.has(exemple.attendu.parametres.layer), 'les identifiants de couche viennent du catalogue réel');
  const casIds = new Set(a.train.filter((row) => row.attendu.parametres.cas).map((row) => row.attendu.parametres.cas));
  assert.ok(casIds.has('ATL-00001') || casIds.has('ATL-00002'), 'les cas réels sont la source des exemples de simulation');
});

test('validation hors gabarits : jeu séparé dérivé des catalogues réels, jamais dans le train', async () => {
  const hors = await genererValidationHorsGabarits({ seed: HORS_GABARITS_SEED });
  const hors2 = await genererValidationHorsGabarits({ seed: HORS_GABARITS_SEED });
  assert.equal(hors.texte, hors2.texte, 'même graine → même jeu hors gabarits');
  const fichier = readFileSync(new URL('../' + HORS_GABARITS_CHEMIN, import.meta.url), 'utf8');
  assert.equal(fichier, hors.texte, 'le fichier versionné correspond au générateur');
  assert.ok(hors.rows.length >= 150, `hors gabarits : ${hors.rows.length}`);
  assert.equal(hors.manifest.total, hors.rows.length);
  for (const famille of ['simulation-invention', 'skill', 'lecture-couche', 'recherche-couches', 'liste-couches', 'referentiels', 'affichage-zone']) {
    assert.ok((hors.manifest.familles[famille] || 0) >= 10, `hors gabarits couvre ${famille}`);
  }
  const catalogue = JSON.parse(readFileSync(new URL('../public/atlas/ai/catalog.json', import.meta.url), 'utf8'));
  const couchesReelles = await aiChargerCatalogueCouches(assetEnv(), 'https://atlas.test', { catalogue });
  const idsCouches = new Set(couchesReelles.layers.map((layer) => layer.id));
  const idsSkills = new Set((catalogue.skills || []).map((skill) => skill.id));
  const refs = new Set(ZONE_REFERENTIAL_NAMES);
  const indexInvention = JSON.parse(readFileSync(new URL('../data/atlas/invention/index.json', import.meta.url), 'utf8'));
  const corpus = indexInvention.passes.flatMap((passe) => readFileSync(new URL(`../data/atlas/invention/${passe.file}`, import.meta.url), 'utf8')
    .trim().split('\n').filter(Boolean).map((ligne) => JSON.parse(ligne)));
  const couplesCorpus = new Set(corpus.map((row) => `${row.type_calcul}|${row.zone}`));
  for (const row of hors.rows) {
    assert.ok(row.demande && row.attendu && typeof row.attendu.outil === 'string');
    assert.ok(row.attendu.parametres && typeof row.attendu.parametres === 'object');
    if (row.attendu.couche) assert.ok(idsCouches.has(row.attendu.couche), `couche réelle hors gabarits : ${row.attendu.couche}`);
    if (row.attendu.outil === 'atlas_skill') assert.ok(idsSkills.has(row.attendu.parametres.id), `skill réel hors gabarits : ${row.attendu.parametres.id}`);
    if (row.attendu.outil === 'atlas_zone_referentials') assert.ok(refs.has(row.attendu.parametres.name), `référentiel réel hors gabarits : ${row.attendu.parametres.name}`);
    if (row.famille === 'simulation-invention') {
      assert.ok(couplesCorpus.has(`${row.attendu.parametres.type}|${row.attendu.parametres.zone}`), 'type et zone réels du corpus pour l’invention hors gabarits');
    }
  }
  const dataset = await genererDatasetAtlas({ seed: DATASET_SEED_DEFAUT, ecrire: false });
  const norm = (texte) => String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  const trainSet = new Set(dataset.train.map((row) => norm(row.demande)));
  const valSet = new Set(dataset.validation.map((row) => norm(row.demande)));
  for (const row of hors.rows) {
    const cle = norm(row.demande);
    assert.ok(!trainSet.has(cle), `hors gabarits jamais dans le train : ${row.demande}`);
    assert.ok(!valSet.has(cle), `hors gabarits séparé de la validation i.i.d. : ${row.demande}`);
  }
  assert.equal(rapport.dataset.horsGabarits.fichier, HORS_GABARITS_CHEMIN);
  assert.equal(rapport.dataset.horsGabarits.sha256, hors.manifest.sha256);
  assert.equal(rapport.dataset.horsGabarits.exemples, hors.rows.length);
  assert.equal(modele.source.horsGabarits.sha256, hors.manifest.sha256);
  assert.equal(modele.source.horsGabarits.exemples, hors.rows.length);

  const horsV5 = await genererValidationHorsGabaritsV5({ seed: HORS_GABARITS_V5_SEED });
  const horsV5b = await genererValidationHorsGabaritsV5({ seed: HORS_GABARITS_V5_SEED });
  assert.equal(horsV5.texte, horsV5b.texte, 'même graine → même jeu hors gabarits v5');
  const fichierV5 = readFileSync(new URL('../' + HORS_GABARITS_V5_CHEMIN, import.meta.url), 'utf8');
  assert.equal(fichierV5, horsV5.texte, 'le fichier v5 versionné correspond au générateur');
  assert.ok(horsV5.rows.length >= 250, `hors gabarits v5 : ${horsV5.rows.length}`);
  assert.equal(horsV5.manifest.sha256, HORS_GABARITS_V5_SHA);
  const famillesV5 = ['simulation-invention', 'skill', 'lecture-couche', 'recherche-couches', 'liste-couches', 'referentiels', 'affichage-zone', 'action-carte', 'cadrage', 'cas-recherche', 'fiche-lieu', 'geocodage', 'selection-couche', 'simulation-cas', 'trajet'];
  for (const famille of famillesV5) {
    assert.ok((horsV5.manifest.familles[famille] || 0) >= 8, `hors gabarits v5 couvre ${famille}`);
  }
  const oldHorsSet = new Set(hors.rows.map((row) => norm(row.demande)));
  for (const row of horsV5.rows) {
    assert.ok(row.demande && row.attendu && typeof row.attendu.outil === 'string');
    assert.ok(row.attendu.parametres && typeof row.attendu.parametres === 'object');
    if (row.attendu.couche) assert.ok(idsCouches.has(row.attendu.couche), `couche réelle hors gabarits v5 : ${row.attendu.couche}`);
    if (row.attendu.outil === 'atlas_skill') assert.ok(idsSkills.has(row.attendu.parametres.id), `skill réel hors gabarits v5 : ${row.attendu.parametres.id}`);
    if (row.attendu.outil === 'atlas_zone_referentials') assert.ok(refs.has(row.attendu.parametres.name), `référentiel réel hors gabarits v5 : ${row.attendu.parametres.name}`);
    if (row.famille === 'simulation-invention') {
      assert.ok(couplesCorpus.has(`${row.attendu.parametres.type}|${row.attendu.parametres.zone}`), 'type et zone réels du corpus pour l’invention hors gabarits v5');
    }
    const cle = norm(row.demande);
    assert.ok(!oldHorsSet.has(cle), `hors gabarits v5 distinct du jeu 180 : ${row.demande}`);
    assert.ok(!trainSet.has(cle), `hors gabarits v5 jamais dans le train : ${row.demande}`);
    assert.ok(!valSet.has(cle), `hors gabarits v5 séparé de la validation i.i.d. : ${row.demande}`);
  }
  assert.equal(rapport.dataset.horsGabaritsV5.fichier, HORS_GABARITS_V5_CHEMIN);
  assert.equal(rapport.dataset.horsGabaritsV5.sha256, horsV5.manifest.sha256);
  assert.equal(rapport.dataset.horsGabaritsV5.exemples, horsV5.rows.length);
  assert.equal(modele.source.horsGabaritsV5.sha256, horsV5.manifest.sha256);
  assert.equal(modele.source.horsGabaritsV5.exemples, horsV5.rows.length);
});

test('modèle personnel : poids versionnés, avant/après mesurés, inférence réelle et repli propre', () => {
  assert.equal(modele.nom, 'atlas-policy');
  assert.equal(modele.version, 'atlas-policy-1.2.0');
  assert.equal(modele.dimension, 768);
  assert.ok(aiModelePolitiqueValide(modele));
  assert.match(modele.architecture, /4-grammes/);
  assert.match(modele.architecture, /tête gabarit par outil/);
  assert.ok(modele.tetes.parametresOutil?.parOutil && Object.keys(modele.tetes.parametresOutil.parOutil).length >= 20, 'tête gabarit par outil présente');
  assert.ok(statSync(new URL('../public/data/atlas-policy/policy-model.json', import.meta.url)).size < 20 * 1024 * 1024, 'poids sous 20 Mo');
  assert.ok(modele.source.sha256.train && modele.source.sha256.validation);
  assert.equal(modele.source.sha256.validation, VALIDATION_IID_SHA);
  assert.equal(rapport.dataset.sha256.validation, VALIDATION_IID_SHA);
  assert.equal(rapport.metriques.validation.exemples, 6002);
  assert.equal(rapport.metriques.validation.sha256, VALIDATION_IID_SHA);
  assert.equal(modele.source.train, rapport.dataset.train);
  assert.equal(modele.source.validation, rapport.dataset.validation);
  assert.deepEqual(modele.metriques.avant, rapport.metriques.avant);
  assert.deepEqual(modele.metriques.apres, rapport.metriques.apres);
  assert.ok(modele.metriques.avant.outil < 50);
  assert.ok(modele.metriques.avant.parametres < 50);
  assert.ok(modele.metriques.apres.outil >= 95, `outil entraîné ${modele.metriques.apres.outil}`);
  assert.ok(modele.metriques.apres.couche >= 90, `couche entraînée ${modele.metriques.apres.couche}`);
  assert.ok(modele.metriques.apres.parametres >= 90, `paramètres entraînés ${modele.metriques.apres.parametres}`);
  assert.ok(modele.metriques.gain.combine > 50);
  assert.ok(modele.metriques.courbe.length === modele.hyperparametres.epochs);
  assert.equal(modele.metriques.apres.combine, 100, 'validation i.i.d. : aucune erreur de combinaison');
  assert.equal(modele.metriques.validation.replis <= 16, true, 'replis i.i.d. contenus');
  assert.equal(modele.metriques.validation.erreurs.length, 0);
  assert.deepEqual(modele.metriques.horsGabarits, rapport.metriques.horsGabarits);
  assert.ok(modele.metriques.horsGabarits.avant.combine < 10, 'avant entraînement : quasi hasard, hors effet de copie');
  assert.ok(modele.metriques.horsGabarits.apres.outil >= 98.5, `hors gabarits outil ${modele.metriques.horsGabarits.apres.outil}`);
  assert.ok(modele.metriques.horsGabarits.apres.combine >= 98.5, `hors gabarits combiné ${modele.metriques.horsGabarits.apres.combine}`);
  assert.ok(modele.metriques.horsGabarits.gain.combine > 50);
  assert.equal(rapport.dataset.horsGabarits.sha256, HORS_GABARITS_SHA);
  assert.equal(modele.source.horsGabarits.sha256, HORS_GABARITS_SHA);
  const lignesHors = readFileSync(new URL('../' + HORS_GABARITS_CHEMIN, import.meta.url), 'utf8').trim().split('\n').map((ligne) => JSON.parse(ligne));
  const essaiHors = evaluerModele(modele, lignesHors);
  assert.equal(essaiHors.combine.exactitude, modele.metriques.horsGabarits.apres.combine, 'métriques hors gabarits relues depuis le fichier');
  assert.equal(essaiHors.erreurs.length, 2, 'deux échecs sur les 180 formulations libres');
  assert.ok(essaiHors.replis <= 2);

  const lignesV5 = readFileSync(new URL('../' + HORS_GABARITS_V5_CHEMIN, import.meta.url), 'utf8').trim().split('\n').map((ligne) => JSON.parse(ligne));
  assert.deepEqual(modele.metriques.horsGabaritsV5, rapport.metriques.horsGabaritsV5);
  assert.equal(rapport.dataset.horsGabaritsV5.sha256, HORS_GABARITS_V5_SHA);
  assert.equal(modele.source.horsGabaritsV5.sha256, HORS_GABARITS_V5_SHA);
  const essaiV5 = evaluerModele(modele, lignesV5);
  assert.equal(essaiV5.combine.exactitude, modele.metriques.horsGabaritsV5.apres.combine, 'métriques hors gabarits v5 relues depuis le fichier');
  assert.ok(essaiV5.combine.exactitude >= 99, `hors gabarits v5 combiné ${essaiV5.combine.exactitude}`);
  assert.ok(essaiV5.replis <= 3, `hors gabarits v5 replis ${essaiV5.replis}`);
  const fiche = aiFicheModelePolitique(modele);
  assert.ok(fiche && fiche.classes.cible > 0 && fiche.metriques.apres.outil >= 95);
  assert.ok(fiche.classes.parametresOutil > 0, 'classes de la tête gabarit par outil comptées');

  const routes = aiPolitiqueDemander(modele, 'Affiche la couche Routes (France, IGN — flux WFS) dans Département des Landes (40)');
  assert.equal(routes.disponible, true);
  assert.equal(routes.repli, false);
  assert.equal(routes.proposition.outil, 'atlas_wfs_zone');
  assert.equal(routes.proposition.couche, 'lignes-france-roads');
  assert.equal(routes.proposition.parametres.layer, 'lignes-france-roads');
  assert.match(routes.proposition.parametres.place, /Landes/);

  const naturelle = aiPolitiqueDemander(modele, 'Affiche les routes du département des Landes');
  assert.equal(naturelle.proposition.outil, 'atlas_wfs_zone');
  assert.equal(naturelle.proposition.couche, 'lignes-france-roads');
  assert.equal(naturelle.proposition.parametres.layer, 'lignes-france-roads');
  assert.match(naturelle.proposition.parametres.place, /Landes/);
  assert.equal(naturelle.repli, false, 'la paraphrase libre est résolue avec confiance par le vocabulaire élargi');

  const entreprises = aiPolitiqueDemander(modele, 'Affiche la couche Ventes immobilières géolocalisées (DVF) dans Département des Landes (40)');
  assert.equal(entreprises.proposition.outil, 'atlas_zone_flux');
  assert.equal(entreprises.proposition.couche, 'fr-dvf-sales');
  assert.equal(entreprises.proposition.parametres.layer, 'fr-dvf-sales');
  assert.match(entreprises.proposition.parametres.place, /Landes/);
  assert.equal(entreprises.repli, false);

  const simulation = aiPolitiqueDemander(modele, 'Lance la simulation du cas ATL-00001 : zones à cibler dans l’Ain');
  assert.equal(simulation.proposition.outil, 'atlas_simulation');
  assert.equal(simulation.proposition.parametres.cas, 'ATL-00001', 'copie de l’identifiant depuis la demande');

  const casInvention = JSON.parse(readFileSync(new URL('../data/atlas/invention/cases-pass-01.jsonl', import.meta.url), 'utf8').trim().split('\n')[0]);
  const invention = aiPolitiqueDemander(modele, casInvention.demande);
  assert.equal(invention.disponible, true);
  assert.equal(invention.repli, false);
  assert.equal(invention.proposition.outil, 'atlas_simulation');
  assert.equal(invention.proposition.parametres.type, casInvention.type_calcul, 'type de calcul réel du corpus prédit');
  assert.equal(invention.proposition.parametres.zone, casInvention.zone, 'zone réelle du corpus prédite');

  const indexInvention = JSON.parse(readFileSync(new URL('../data/atlas/invention/index.json', import.meta.url), 'utf8'));
  const corpusInvention = indexInvention.passes.flatMap((passe) => readFileSync(new URL(`../data/atlas/invention/${passe.file}`, import.meta.url), 'utf8')
    .trim().split('\n').filter(Boolean).map((ligne) => JSON.parse(ligne)));
  const casStress = corpusInvention.find((row) => row.type_calcul === 'stress_foncier' && String(row.zone).includes('Aveyron'));
  assert.ok(casStress, 'cas réel stress_foncier d’Aveyron présent dans le corpus');
  const stress = aiPolitiqueDemander(modele, casStress.demande);
  assert.equal(stress.proposition.outil, 'atlas_simulation');
  assert.equal(stress.proposition.parametres.type, casStress.type_calcul, 'dernière erreur d’invention corrigée par les n-grammes et les variantes métier');
  assert.equal(stress.proposition.parametres.zone, casStress.zone);
  assert.equal(stress.repli, false);

  const catalogue = JSON.parse(readFileSync(new URL('../public/atlas/ai/catalog.json', import.meta.url), 'utf8'));
  const skillRepo = (catalogue.skills || []).find((skill) => String(skill.id).startsWith('repo:') && skill.name);
  assert.ok(skillRepo, 'skill repo réel présent dans le catalogue');
  const reponseSkill = aiPolitiqueDemander(modele, `Exécute le skill ${skillRepo.name}`);
  assert.equal(reponseSkill.proposition.outil, 'atlas_skill');
  assert.equal(reponseSkill.proposition.parametres.id, skillRepo.id, 'identifiant de skill copié génériquement depuis son nom');
  const skillLibre = lignesHors.find((row) => row.attendu.outil === 'atlas_skill' && row.attendu.parametres.id.startsWith('repo:') && !/skill/i.test(row.demande));
  assert.ok(skillLibre, 'formulation libre de skill sans le mot « skill »');
  const reponseSkillLibre = aiPolitiqueDemander(modele, skillLibre.demande);
  assert.equal(reponseSkillLibre.proposition.outil, 'atlas_skill');
  assert.equal(reponseSkillLibre.proposition.parametres.id, skillLibre.attendu.parametres.id);

  const tableNaf = aiPolitiqueDemander(modele, 'C’est quoi comme table naf ?');
  assert.equal(tableNaf.proposition.outil, 'atlas_zone_referentials', 'petite famille référentielle comprise');
  assert.deepEqual(tableNaf.proposition.parametres, { name: 'naf' });
  assert.equal(tableNaf.repli, false);
  const catalogueComplet = aiPolitiqueDemander(modele, 'Affiche le catalogue complet');
  assert.equal(catalogueComplet.proposition.outil, 'atlas_list_layers');
  assert.deepEqual(catalogueComplet.proposition.parametres, {});
  assert.equal(catalogueComplet.repli, false);

  const resultatCas = aiPolitiqueDemander(modele, 'Résultat pour ATL-00008');
  assert.equal(resultatCas.proposition.outil, 'atlas_simulation');
  assert.deepEqual(resultatCas.proposition.parametres, { cas: 'ATL-00008' }, 'entité ATL copiée et gabarit cas choisi');
  const simulationCourte = aiPolitiqueDemander(modele, 'Simulation ATL-00010');
  assert.deepEqual(simulationCourte.proposition.parametres, { cas: 'ATL-00010' });

  const trajet = aiPolitiqueDemander(modele, 'Comment rejoindre Commune de Clermont-Ferrand (63113) depuis Commune de Aix-en-Provence (13001) ?');
  assert.equal(trajet.proposition.outil, 'atlas_zone_travel');
  assert.equal(trajet.proposition.parametres.from, 'Commune de Aix-en-Provence (13001)', 'from = origine même placée après dans la phrase');
  assert.equal(trajet.proposition.parametres.to, 'Commune de Clermont-Ferrand (63113)', 'to = destination');
  const trajet2 = aiPolitiqueDemander(modele, 'Trajet de Commune de Aix-en-Provence (13001) à Commune de Clermont-Ferrand (63113)');
  assert.deepEqual(trajet2.proposition.parametres, { from: 'Commune de Aix-en-Provence (13001)', to: 'Commune de Clermont-Ferrand (63113)' });

  const inventionCitee = lignesV5.find((row) => row.famille === 'simulation-invention' && row.demande.includes('«'));
  assert.ok(inventionCitee, 'exemple d’invention avec libellé cité dans le jeu v5');
  const reponseInventionCitee = aiPolitiqueDemander(modele, inventionCitee.demande);
  assert.equal(reponseInventionCitee.proposition.outil, 'atlas_simulation');
  assert.deepEqual(reponseInventionCitee.proposition.parametres, inventionCitee.attendu.parametres, 'type et zone réels malgré la citation');

  const sourcesIndex = JSON.parse(readFileSync(new URL('../public/atlas/catalogue-cas/index.json', import.meta.url), 'utf8')).sources || [];
  const sourceTiree = sourcesIndex.find((source) => /—/.test(String(source.libelle || '')) && String(source.nom || '').length >= 3);
  assert.ok(sourceTiree, 'source réelle avec séparateur présentée dans le catalogue');
  const reponseSource = aiPolitiqueDemander(modele, `Trouve la source ${sourceTiree.libelle}`);
  assert.equal(reponseSource.proposition.outil, 'atlas_search_sources');
  assert.equal(reponseSource.proposition.parametres.q, sourceTiree.nom, 'copie exacte préférée à une copie partielle par mots');

  const debutLatence = performance.now();
  for (let i = 0; i < 50; i += 1) aiPolitiqueDemander(modele, lignesHors[i % lignesHors.length].demande, { seuilConfiance: 0.45 });
  const latenceMoyenne = (performance.now() - debutLatence) / 50;
  assert.ok(latenceMoyenne < 50, `inférence moyenne ${latenceMoyenne.toFixed(2)} ms < 50 ms`);

  const incertain = aiPolitiqueDemander(modele, 'bonjour', { seuilConfiance: 0.99 });
  assert.equal(incertain.disponible, true);
  assert.equal(incertain.repli, true);
  assert.equal(incertain.raison, 'confiance_faible');
  assert.ok(incertain.proposition);

  const absent = aiPolitiqueDemander(null, 'Affiche les routes des Landes');
  assert.equal(absent.disponible, false);
  assert.equal(absent.repli, true);
  assert.equal(absent.proposition, null);
});

test('zéro réponse hardcodée : runtime, entraînement et MCP ne contiennent pas d’identifiant de couche ou de cas en dur', () => {
  const fichiers = [
    '../scripts/atlas-ai-outils.mjs',
    '../scripts/train-atlas-policy.mjs',
    '../mcp/sextant-3d/modelePersonnel.mjs',
    '../scripts/atlas-modele-dataset.mjs',
    '../scripts/atlas-modele-hors-gabarits.mjs',
    '../scripts/atlas-modele-hors-gabarits-v5.mjs',
  ];
  const interdits = ['lignes-france-roads', 'fr-entreprises', 'ATL-00001', 'Département des Landes (40)'];
  for (const fichier of fichiers) {
    const source = readFileSync(new URL(fichier, import.meta.url), 'utf8');
    for (const interdit of interdits) {
      assert.ok(!source.includes(interdit), `${fichier} ne doit pas hardcoder ${interdit}`);
    }
  }
});

test('chat agent : atlas_modele_personnel est appelable, rend une proposition et ne bloque pas en repli', async (t) => {
  let n = 0;
  const mock = async () => {
    n += 1;
    if (n === 1) {
      return jsonRes({
        model: 'test-model',
        choices: [{
          message: {
            role: 'assistant', content: null,
            tool_calls: [toolCall('p1', 'atlas_modele_personnel', { demande: 'Affiche la couche Routes (France, IGN — flux WFS) dans Département des Landes (40)' })],
          },
        }],
      });
    }
    return jsonRes({ model: 'test-model', choices: [{ message: { role: 'assistant', content: 'Proposition reçue.' } }] });
  };
  t.mock.method(globalThis, 'fetch', mock);
  const response = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Affiche la couche Routes (France, IGN — flux WFS) dans Département des Landes (40)' }],
    context: {},
    enabledTools: ['atlas_modele_personnel'],
  }), { ...assetEnv(), DEEPSEEK_API_KEY: 'test-key' });
  assert.equal(response.status, 200);
  const events = parseSse(await response.text());
  const tool = events.find((entry) => entry.event === 'tool');
  assert.ok(tool, 'résultat d’outil émis en SSE');
  assert.equal(tool.data.name, 'atlas_modele_personnel');
  assert.equal(tool.data.result.ok, true);
  assert.equal(tool.data.result.disponible, true);
  assert.equal(tool.data.result.repli, false);
  assert.equal(tool.data.result.proposition.outil, 'atlas_wfs_zone');
  assert.equal(tool.data.result.proposition.couche, 'lignes-france-roads');
  assert.equal(tool.data.path, '/data/atlas-policy/policy-model.json');
  assert.equal(events[events.length - 1].event, 'done');
  assert.equal(events[events.length - 1].data.ok, true);

  let m = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    m += 1;
    if (m === 1) {
      return jsonRes({
        model: 'test-model',
        choices: [{ message: { role: 'assistant', content: null, tool_calls: [toolCall('p2', 'atlas_modele_personnel', { demande: 'Affiche les routes des Landes' })] } }],
      });
    }
    return jsonRes({ model: 'test-model', choices: [{ message: { role: 'assistant', content: 'Je poursuis avec les outils ordinaires.' } }] });
  });
  const withoutModel = await worker.fetch(post('/api/ai/chat', {
    messages: [{ role: 'user', content: 'Affiche les routes des Landes' }],
    context: {},
    enabledTools: ['atlas_modele_personnel'],
  }), {
    ...assetEnv({ '/data/atlas-policy/policy-model.json': () => new Response('{}', { status: 404 }) }),
    DEEPSEEK_API_KEY: 'test-key',
  });
  assert.equal(withoutModel.status, 200);
  const events2 = parseSse(await withoutModel.text());
  const tool2 = events2.find((entry) => entry.event === 'tool');
  assert.equal(tool2.data.result.ok, true);
  assert.equal(tool2.data.result.disponible, false);
  assert.equal(tool2.data.result.repli, true);
  assert.equal(tool2.data.result.raison, 'modele_indisponible');
  assert.match(tool2.data.result.conseil, /atlas_search_layers/);
  assert.equal(events2[events2.length - 1].data.ok, true);
  const deltas = events2.filter((entry) => entry.event === 'delta').map((entry) => entry.data.text).join('');
  assert.equal(deltas, 'Je poursuis avec les outils ordinaires.');
});
