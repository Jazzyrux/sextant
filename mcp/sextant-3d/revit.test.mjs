import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { lireGeometrie } from './revit.mjs';

/** A minimal MCP bridge: `tools` decides what it exposes, `rows` what it answers. */
async function demarrerPont({ outils, lignes, sse = false }) {
  const serveur = createServer((requete, reponse) => {
    let corps = '';
    requete.on('data', (bloc) => { corps += bloc; });
    requete.on('end', () => {
      const message = JSON.parse(corps || '{}');
      const envoyer = (charge) => {
        const texte = sse ? `event: message\ndata: ${JSON.stringify(charge)}\n\n` : JSON.stringify(charge);
        reponse.writeHead(200, {
          'content-type': sse ? 'text/event-stream' : 'application/json',
          'mcp-session-id': 'session-test',
        });
        reponse.end(texte);
      };
      if (message.method === 'initialize') {
        envoyer({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'pont-test' } } });
      } else if (message.method === 'notifications/initialized') {
        reponse.writeHead(202).end();
      } else if (message.method === 'tools/list') {
        envoyer({ jsonrpc: '2.0', id: message.id, result: { tools: outils.map((name) => ({ name, inputSchema: { type: 'object' } })) } });
      } else if (message.method === 'tools/call') {
        envoyer({ jsonrpc: '2.0', id: message.id, result: { structuredContent: { elements: lignes } } });
      } else {
        envoyer({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'nope' } });
      }
    });
  });
  await new Promise((resoudre) => serveur.listen(0, '127.0.0.1', resoudre));
  const { port } = serveur.address();
  return { base: `http://127.0.0.1:${port}/mcp`, arreter: () => new Promise((r) => serveur.close(r)) };
}

test('un pont sans outil de géométrie est dit sans-geometrie, sans volume', async () => {
  const pont = await demarrerPont({ outils: ['get_elements', 'get_sheets'], lignes: [] });
  try {
    const lecture = await lireGeometrie({ base: pont.base });
    assert.equal(lecture.etat, 'sans-geometrie');
    assert.deepEqual(lecture.outils, ['get_elements', 'get_sheets']);
    assert.equal(lecture.primitives, undefined);
  } finally {
    await pont.arreter();
  }
});

test('un pont dont la géométrie n’a pas de coordonnées reste sans-geometrie', async () => {
  const pont = await demarrerPont({ outils: ['get_geometry'], lignes: [{ elementId: 1, category: 'Walls' }] });
  try {
    const lecture = await lireGeometrie({ base: pont.base });
    assert.equal(lecture.etat, 'sans-geometrie');
    assert.equal(lecture.lignes, 1);
    assert.equal(lecture.sansPosition, 1);
  } finally {
    await pont.arreter();
  }
});

test('un pont qui publie des boîtes rend ses primitives', async () => {
  const pont = await demarrerPont({
    outils: ['get_geometry'],
    lignes: [{ elementId: 7, category: 'Walls', level: 'Level 1', min: [0, 0, 0], max: [3, 0.2, 2.8] }],
  });
  try {
    const lecture = await lireGeometrie({ base: pont.base });
    assert.equal(lecture.etat, 'ok');
    assert.equal(lecture.primitives.length, 1);
    assert.equal(lecture.outil, 'get_geometry');
    assert.equal(lecture.primitives[0].categorie, 'Walls');
  } finally {
    await pont.arreter();
  }
});

test('le transport SSE est lu comme le transport JSON', async () => {
  const pont = await demarrerPont({
    outils: ['get_geometry'],
    lignes: [{ elementId: 8, category: 'Rooms', min: [0, 0, 0], max: [1, 1, 1] }],
    sse: true,
  });
  try {
    const lecture = await lireGeometrie({ base: pont.base });
    assert.equal(lecture.etat, 'ok');
    assert.equal(lecture.primitives.length, 1);
  } finally {
    await pont.arreter();
  }
});

test('un pont injoignable rend injoignable et son erreur', async () => {
  const lecture = await lireGeometrie({ base: 'http://127.0.0.1:59999/mcp', timeoutMs: 1500 });
  assert.equal(lecture.etat, 'injoignable');
  assert.match(lecture.erreur, /ECONNREFUSED|fetch failed|connect/i);
  assert.equal(lecture.primitives, undefined);
});
