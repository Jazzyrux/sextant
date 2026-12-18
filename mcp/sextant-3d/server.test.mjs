import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '..', '..');
const SERVEUR = path.join(ICI, 'server.mjs');

function session(env = {}) {
  const process_ = spawn(process.execPath, [SERVEUR], { stdio: ['pipe', 'pipe', 'pipe'], cwd: RACINE, env: { ...process.env, ...env } });
  const attentes = [];
  let tampon = '';
  process_.stderr.on('data', () => {});
  process_.stdout.on('data', (bloc) => {
    tampon += bloc.toString('utf8');
    let index = tampon.indexOf('\n');
    while (index >= 0) {
      const ligne = tampon.slice(0, index).trim();
      tampon = tampon.slice(index + 1);
      index = tampon.indexOf('\n');
      if (!ligne) continue;
      const resolveur = attentes.shift();
      if (resolveur) resolveur(JSON.parse(ligne));
    }
  });
  const envoyerBrut = (ligne) =>
    new Promise((resoudre, rejeter) => {
      attentes.push(resoudre);
      process_.stdin.write(`${ligne}\n`);
      setTimeout(() => rejeter(new Error(`pas de réponse à ${ligne.slice(0, 60)}`)), 5000).unref?.();
    });
  return {
    envoyer: (message) => envoyerBrut(JSON.stringify(message)),
    envoyerBrut,
    fermer() {
      process_.stdin.end();
      process_.kill();
    },
  };
}

test('handshake, catalogue d’outils et schémas fermés', async () => {
  const s = session();
  try {
    const init = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    });
    assert.equal(init.result.serverInfo.name, 'sextant-3d');
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.ok(init.result.capabilities.tools);
    assert.ok(init.result.capabilities.resources);

    const liste = await s.envoyer({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const noms = liste.result.tools.map((outil) => outil.name);
    assert.deepEqual(
      noms.sort(),
      [
        'atlas_modele_personnel',
        'bibliotheque_lire',
        'bibliotheque_lister',
        'coffre_apprendre',
        'coffre_apprentissages',
        'coffre_chercher',
        'coffre_contexte',
        'coffre_index',
        'coffre_lire_note',
        'coffre_taches_globales',
        'revit_geometrie_lire',
        'revit_rendre_3d',
      ].sort(),
    );
    for (const outil of liste.result.tools) {
      assert.equal(outil.inputSchema.type, 'object');
      assert.equal(outil.inputSchema.additionalProperties, false);
      assert.ok(outil.description.length > 40, `${outil.name} doit être décrit`);
    }
  } finally {
    s.fermer();
  }
});

test('ressources : CONTEXTE.md est la première et se lit', async () => {
  const s = session();
  try {
    const liste = await s.envoyer({ jsonrpc: '2.0', id: 1, method: 'resources/list' });
    assert.equal(liste.result.resources[0].uri, 'coffre://CONTEXTE.md');
    assert.ok(liste.result.resources.some((ressource) => ressource.uri === 'coffre://INDEX.md'));

    const lecture = await s.envoyer({ jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: 'coffre://CONTEXTE.md' } });
    const texte = lecture.result.contents[0].text;
    assert.equal(lecture.result.contents[0].mimeType, 'text/markdown');
    assert.match(texte, /Contexte — ATLAS \/ STARNET/);

    const taches = await s.envoyer({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'coffre://TACHES-GLOBALES.md' } });
    assert.match(taches.result.contents[0].text, /52 actions/);

    const inconnue = await s.envoyer({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'coffre://nope' } });
    assert.equal(inconnue.error.code, -32602);
  } finally {
    s.fermer();
  }
});

test('les erreurs JSON-RPC sont correctes et le process survit', async () => {
  const s = session();
  try {
    await s.envoyer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });

    const methode = await s.envoyer({ jsonrpc: '2.0', id: 2, method: 'tools/detruire' });
    assert.equal(methode.error.code, -32601);

    const outilInconnu = await s.envoyer({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nope', arguments: {} } });
    assert.equal(outilInconnu.error.code, -32602);
    assert.ok(outilInconnu.error.data.outils.includes('bibliotheque_lister'));

    const argumentsInvalides = await s.envoyer({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'bibliotheque_lister', arguments: { racine: '/etc' } } });
    assert.equal(argumentsInvalides.error.code, -32602);
    assert.match(argumentsInvalides.error.message, /argument inconnu/);

    const mauvaisJson = await s.envoyerBrut('pas du json');
    assert.equal(mauvaisJson.error.code, -32700);

    const ping = await s.envoyer({ jsonrpc: '2.0', id: 5, method: 'ping' });
    assert.deepEqual(ping.result, {});
  } finally {
    s.fermer();
  }
});

test('bibliotheque_lister répond depuis le disque', async () => {
  const s = session();
  try {
    const reponse = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'bibliotheque_lister', arguments: {} },
    });
    const donnees = reponse.result.structuredContent;
    assert.ok(['ok', 'absente'].includes(donnees.etat));
    assert.ok(Array.isArray(donnees.composants));
    assert.ok(reponse.result.content[0].text.includes('etat'));
  } finally {
    s.fermer();
  }
});

test('revit_rendre_3d écrit un SVG depuis le jeu de test et le nomme comme tel', async () => {
  const sortie = path.join('mcp', 'sextant-3d', '.tmp-rendu.svg');
  const s = session();
  try {
    const reponse = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'revit_rendre_3d', arguments: { source: 'fixture', sortie: sortie.replace(/\\/g, '/'), largeur: 1000, hauteur: 700 } },
    });
    const donnees = reponse.result.structuredContent;
    assert.equal(donnees.etat, 'ok');
    assert.deepEqual(donnees.sources, ['fixture']);
    assert.ok(donnees.octets > 1024);
    assert.ok(donnees.polygones > 0);
    assert.ok(existsSync(path.resolve(RACINE, donnees.sortie)));

    const horsDepot = await s.envoyer({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'revit_rendre_3d', arguments: { source: 'fixture', sortie: '../../etc/x.svg' } },
    });
    assert.equal(horsDepot.result.structuredContent.etat, 'refus');
  } finally {
    s.fermer();
    rmSync(path.resolve(RACINE, sortie), { force: true });
  }
});

test('atlas_modele_personnel propose outil, couche et paramètres depuis le modèle réel, avec ressource de fiche', async () => {
  const s = session();
  try {
    const appel = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'atlas_modele_personnel', arguments: { demande: 'Affiche la couche Routes (France, IGN — flux WFS) dans Département des Landes (40)' } },
    });
    const donnees = appel.result.structuredContent;
    assert.equal(donnees.etat, 'ok');
    assert.equal(donnees.disponible, true);
    assert.equal(donnees.repli, false);
    assert.equal(donnees.proposition.outil, 'atlas_wfs_zone');
    assert.equal(donnees.proposition.couche, 'lignes-france-roads');
    assert.equal(donnees.proposition.parametres.layer, 'lignes-france-roads');
    assert.match(donnees.proposition.parametres.place, /Landes/);
    assert.ok(donnees.proposition.confiance.globale >= 0.45);

    const ressources = await s.envoyer({ jsonrpc: '2.0', id: 2, method: 'resources/list' });
    assert.ok(ressources.result.resources.some((ressource) => ressource.uri === 'atlas://modele-personnel'));
    const fiche = await s.envoyer({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'atlas://modele-personnel' } });
    const contenu = JSON.parse(fiche.result.contents[0].text);
    assert.equal(contenu.nom, 'atlas-policy');
    assert.ok(contenu.metriques.apres.outil > 90);
    assert.ok(contenu.classes.cible > 0);
  } finally {
    s.fermer();
  }
});

test('atlas_modele_personnel fait un repli propre quand le modèle est indisponible ou peu sûr', async () => {
  const s = session({ ATLAS_POLICY_MODEL: 'public/data/atlas-policy/modele-absent-pour-test.json' });
  try {
    const appel = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'atlas_modele_personnel', arguments: { demande: 'Affiche les routes des Landes' } },
    });
    const donnees = appel.result.structuredContent;
    assert.equal(donnees.etat, 'ok');
    assert.equal(donnees.disponible, false);
    assert.equal(donnees.repli, true);
    assert.equal(donnees.raison, 'modele_indisponible');
    assert.equal(donnees.proposition, null);
    assert.match(donnees.conseil, /atlas_search_layers/);
    assert.equal(appel.result.isError, false);
  } finally {
    s.fermer();
  }
  const s2 = session();
  try {
    const incertain = await s2.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'atlas_modele_personnel', arguments: { demande: 'bonjour', seuil_confiance: 0.99 } },
    });
    const donnees = incertain.result.structuredContent;
    assert.equal(donnees.etat, 'ok');
    assert.equal(donnees.repli, true);
    assert.equal(donnees.raison, 'confiance_faible');
    assert.ok(donnees.proposition);
    assert.match(donnees.conseil, /Confiance faible/);
  } finally {
    s2.fermer();
  }
});

test('coffre_apprendre refuse une entrée vide et un type inconnu, sans rien écrire', async () => {
  const s = session();
  try {
    const vide = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'coffre_apprendre', arguments: { sujet: '', contenu: 'x', type: 'decision', session: 'test', notes: ['INDEX'] } },
    });
    assert.equal(vide.result.structuredContent.etat, 'refus');
    assert.equal(vide.result.isError, true);
    assert.match(vide.result.structuredContent.erreur, /sujet vide/);

    const contenuVide = await s.envoyer({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'coffre_apprendre', arguments: { sujet: 's', contenu: '   ', type: 'piege', session: 'test', notes: ['INDEX'] } },
    });
    assert.equal(contenuVide.result.structuredContent.etat, 'refus');

    const typeInconnu = await s.envoyer({
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'coffre_apprendre', arguments: { sujet: 's', contenu: 'c', type: 'opinion', session: 'test', notes: ['INDEX'] } },
    });
    assert.equal(typeInconnu.error.code, -32602);
    assert.match(typeInconnu.error.message, /doit valoir/);

    const evasion = await s.envoyer({
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'coffre_apprendre', arguments: { sujet: 's', contenu: 'c', type: 'decision', session: 'test', notes: ['../../chain/AO/ENT'] } },
    });
    assert.equal(evasion.result.structuredContent.etat, 'refus');
  } finally {
    s.fermer();
  }
});

test('coffre_apprentissages relit le dossier et filtre par type', async () => {
  const s = session();
  try {
    const tout = await s.envoyer({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'coffre_apprentissages', arguments: {} } });
    const donnees = tout.result.structuredContent;
    assert.equal(donnees.etat, 'ok');
    assert.equal(donnees.dossier, 'obsidian/apprentissages');
    assert.ok(Array.isArray(donnees.entrees));
    assert.equal(donnees.index_a_jour, true);

    const filtre = await s.envoyer({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'coffre_apprentissages', arguments: { type: 'decision' } } });
    assert.equal(filtre.result.structuredContent.etat, 'ok');

    const periode = await s.envoyer({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'coffre_apprentissages', arguments: { depuis: '2026-01-01', jusqua: '2026-12-31' } } });
    assert.equal(periode.result.structuredContent.filtre.depuis, '2026-01-01');

    const mauvais = await s.envoyer({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'coffre_apprentissages', arguments: { type: 'opinion' } } });
    assert.equal(mauvais.error.code, -32602);
  } finally {
    s.fermer();
  }
});

test('un pont injoignable ne produit aucun volume', async () => {
  const s = session();
  try {
    const reponse = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'revit_rendre_3d', arguments: { source: 'pont', base: 'http://127.0.0.1:59999/mcp' } },
    });
    assert.equal(reponse.result.structuredContent.etat, 'injoignable');
    assert.equal(reponse.result.structuredContent.rendu, null);
    assert.equal(reponse.result.isError, true);
  } finally {
    s.fermer();
  }
});
