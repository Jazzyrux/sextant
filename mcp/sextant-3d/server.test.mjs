import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '..', '..');
const SERVEUR = path.join(ICI, 'server.mjs');

function session() {
  const process_ = spawn(process.execPath, [SERVEUR], { stdio: ['pipe', 'pipe', 'pipe'], cwd: RACINE });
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

    const liste = await s.envoyer({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const noms = liste.result.tools.map((outil) => outil.name);
    assert.deepEqual(
      noms.sort(),
      [
        'bibliotheque_lire',
        'bibliotheque_lister',
        'empreintes_rendre_3d',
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

test('empreintes_rendre_3d extrude les empreintes et refuse un chemin hors dépôt', async () => {
  const sortie = path.join('mcp', 'sextant-3d', '.tmp-empreintes.svg');
  const s = session();
  try {
    const reponse = await s.envoyer({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'empreintes_rendre_3d',
        arguments: { sortie: sortie.replace(/\\/g, '/'), niveauDetail: 1, largeur: 900, hauteur: 640 },
      },
    });
    const donnees = reponse.result.structuredContent;
    assert.equal(donnees.etat, 'ok');
    assert.deepEqual(donnees.sources, ['fixture']);
    assert.equal(donnees.comptes.empreintes, 5);
    assert.equal(donnees.comptes.retenues, 4);
    // L'empreinte sans hauteur publiée n'est jamais extrudée.
    assert.equal(donnees.comptes.sansHauteur, 1);
    assert.equal(donnees.primitives, 4);
    assert.ok(donnees.mesh.faces >= 8);
    assert.ok(donnees.aireTotale > 0);
    assert.ok(existsSync(path.resolve(RACINE, donnees.sortie)));

    const horsDepot = await s.envoyer({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'empreintes_rendre_3d', arguments: { entree: '../../etc/passwd' } },
    });
    assert.equal(horsDepot.result.structuredContent.etat, 'refus');
    assert.equal(horsDepot.result.isError, true);
  } finally {
    s.fermer();
    rmSync(path.resolve(RACINE, sortie), { force: true });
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
