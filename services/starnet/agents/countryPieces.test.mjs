import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COUNTRY_PIECES,
  EU_COUNTRIES,
  ckanPieceRow,
  interrogatePiece,
  pieceFor,
  pieceUrl,
  piecesStatus,
  stringOf,
} from './countryPieces.js';

/**
 * Une pièce pays est une interface, pas une copie : on demande, on reçoit les
 * lignes de la question, et rien n'est écrit. Ces tests tiennent la table des
 * pièces, la lecture CKAN et le fait qu'un pays sans pièce le dise.
 */

test('la table des pièces ne contient que des interfaces vérifiées', () => {
  const status = piecesStatus();
  // La pièce « EU » fédère, elle n'est pas un pays : elle ne compte pas ici.
  assert.equal(status.countries, COUNTRY_PIECES.filter((piece) => piece.country !== 'EU').length);
  assert.equal(status.pieces.length, COUNTRY_PIECES.length);
  for (const piece of status.pieces) {
    assert.ok(['mcp', 'ckan', 'udata', 'dane', 'ee', 'hub'].includes(piece.transport));
    assert.match(piece.endpoint, /^https:\/\//);
    assert.ok(piece.country.length === 2);
    assert.ok(piece.licence, `${piece.id} doit porter sa licence`);
  }
  assert.equal(status.transports.mcp, 1);
  assert.equal(pieceFor('fr').country, 'FR');
  assert.equal(pieceFor('XX'), null);
});

test('un pays sans pièce le dit, sans inventer une ligne', async () => {
  const answer = await interrogatePiece({ country: 'ZZ', fetchImpl: async () => { throw new Error('appelé'); } });
  assert.equal(answer.ok, false);
  assert.equal(answer.reason, 'Aucune pièce pour ce pays');
  assert.deepEqual(answer.rows || [], []);
});

test('CKAN : les jeux rendus portent leur identifiant, leur organisme et leur propre URL de portail', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        result: {
          count: 42,
          results: [
            {
              id: 'abc',
              name: 'companies-house',
              title: 'Companies House - Free Company Data Product',
              organization: { title: 'Companies House' },
              resources: [{ format: 'CSV' }, { format: 'JSON' }],
              metadata_modified: '2026-10-01T00:00:00Z',
            },
          ],
        },
      }),
    };
  };
  const answer = await interrogatePiece({ country: 'GB', query: 'companies', fetchImpl });
  assert.equal(answer.ok, true);
  assert.equal(answer.transport, 'ckan');
  assert.equal(answer.licence, 'Open Government Licence 3.0');
  assert.equal(answer.total, 42);
  assert.equal(answer.rows.length, 1);
  assert.deepEqual(answer.rows[0], {
    id: 'abc',
    name: 'Companies House - Free Company Data Product',
    organisation: 'Companies House',
    resources: 2,
    updated: '2026-10-01T00:00:00Z',
    url: 'https://data.gov.uk/dataset/companies-house',
  });
  assert.match(seen[0], /q=companies/);
  // Une pièce canadienne ne renvoie pas un lien data.gov.uk.
  const ca = ckanPieceRow(
    { id: 'x', name: 'loan', title: 'Loan companies' },
    'https://open.canada.ca/data',
  );
  assert.equal(ca.url, 'https://open.canada.ca/data/dataset/loan');
});

test('CKAN : refus, HTTP en erreur et HTML deviennent des raisons lisibles', async () => {
  const refused = await interrogatePiece({
    country: 'IT',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ success: false, error: { message: 'denied' } }) }),
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'denied');

  const broken = await interrogatePiece({
    country: 'DE',
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  assert.equal(broken.ok, false);
  assert.equal(broken.reason, 'HTTP 503');

  const html = await interrogatePiece({
    country: 'DE',
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error('html'); } }),
  });
  assert.equal(html.ok, false);
  assert.equal(html.reason, 'réponse non JSON');
});

test('le transport MCP passe par la session et rend les lignes du serveur', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body.method);
    const reply = (message) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify(message),
    });
    if (body.method === 'initialize')
      return reply({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'data.gouv.fr MCP server' } } });
    if (body.method === 'tools/list')
      return reply({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          tools: [
            { name: 'search_datasets', inputSchema: { properties: { query: { type: 'string' }, page_size: { type: 'integer', maximum: 100 } } } },
          ],
        },
      });
    if (body.method === 'tools/call')
      return reply({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          content: [
            {
              type: 'text',
              text: "Found 1 dataset(s) for query: 'entreprises'\n\n1. Base Sirene\n   ID: 5b7ffc618b4c4169d30727e0\n   Organization: Insee\n   Resources: 24\n",
            },
          ],
        },
      });
    return reply({ jsonrpc: '2.0', id: body.id, result: {} });
  };
  const answer = await interrogatePiece({ country: 'FR', query: 'entreprises', fetchImpl });
  assert.equal(answer.ok, true);
  assert.equal(answer.transport, 'mcp');
  assert.equal(answer.tool, 'search_datasets');
  assert.equal(answer.rows.length, 1);
  assert.equal(answer.rows[0].id, '5b7ffc618b4c4169d30727e0');
  assert.equal(answer.rows[0].name, 'Base Sirene');
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
});

test('les 27 États membres sont comptés : ceux qui ont une pièce, et ceux qui n’en ont pas', () => {
  const status = piecesStatus();
  assert.equal(EU_COUNTRIES.length, 27);
  assert.equal(status.eu.members, 27);
  // Une pièce par pays vérifié ; la pièce « EU » n'est pas un pays.
  assert.equal(status.pieces.filter((piece) => piece.country === 'EU').length, 1);
  assert.equal(status.eu.withPiece + status.eu.missing.length, 27);
  // Aucun pays ne peut être à la fois pourvu et manquant.
  for (const code of status.eu.missing) assert.equal(pieceFor(code), null);
  for (const piece of status.pieces)
    if (piece.country !== 'EU') assert.ok(status.eu.withPiece > 0);
});

test('un titre multilingue ou emballé devient une chaîne, jamais « [object Object] »', () => {
  assert.equal(stringOf('Entreprises'), 'Entreprises');
  assert.equal(stringOf([{ _value: 'Empresas' }]), 'Empresas');
  assert.equal(stringOf({ el: 'Δεδομένα', en: 'Data' }), 'Data');
  assert.equal(stringOf({ pl: 'Firmy' }), 'Firmy');
  assert.equal(stringOf(null), null);
  assert.equal(stringOf({}), null);
});

test('chaque transport construit l’URL que son portail attend', () => {
  assert.equal(
    pieceUrl({ transport: 'ckan', endpoint: 'https://x/api/3/action/package_search' }, { query: 'a b', limit: 5 }),
    'https://x/api/3/action/package_search?q=a%20b&rows=5',
  );
  assert.equal(
    pieceUrl({ transport: 'udata', endpoint: 'https://x/api/1/datasets/' }, { query: 'a', limit: 5 }),
    'https://x/api/1/datasets/?q=a&page_size=5',
  );
  assert.equal(
    pieceUrl({ transport: 'dane', endpoint: 'https://x/1.4/datasets' }, { query: 'a', limit: 5 }),
    'https://x/1.4/datasets?q=a&per_page=5',
  );
  // Le catalogue estonien ne prend pas de terme : il ne reçoit pas de q vide.
  assert.equal(
    pieceUrl({ transport: 'ee', endpoint: 'https://x/api/datasets' }, { query: 'zzz', limit: 3 }),
    'https://x/api/datasets?limit=3',
  );
});

test('Pologne, Estonie et hub européen : les trois formes de réponse sont lues', async () => {
  const dane = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: [
        { id: 45, attributes: { title: 'PSR 2010 - Użytkowanie gruntów', slug: 'psr-2010', institution: { name: 'GUS' } } },
      ],
    }),
  });
  const pl = await interrogatePiece({ country: 'PL', query: 'firmy', fetchImpl: dane });
  assert.equal(pl.ok, true);
  assert.equal(pl.transport, 'dane');
  assert.equal(pl.rows[0].id, '45');
  assert.equal(pl.rows[0].name, 'PSR 2010 - Użytkowanie gruntów');
  assert.equal(pl.rows[0].organisation, 'GUS');

  const ee = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ data: [{ id: '0f25', title: 'Eesti keele puudepangad', organization: 'Haridus- ja Teadusministeerium' }] }),
  });
  const est = await interrogatePiece({ country: 'EE', query: 'ettevotted', fetchImpl: ee });
  assert.equal(est.ok, true);
  assert.equal(est.query, null);
  assert.equal(est.rows[0].name, 'Eesti keele puudepangad');

  const hub = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      result: {
        count: 17877,
        results: [
          { identifier: ['abc'], title: { el: 'Δεικτες' }, publisher: { name: 'EU' }, distributions: [{}, {}] },
        ],
      },
    }),
  });
  const eu = await interrogatePiece({ country: 'EU', query: 'companies', fetchImpl: hub });
  assert.equal(eu.ok, true);
  assert.equal(eu.total, 17877);
  assert.equal(eu.rows[0].id, 'abc');
  assert.equal(eu.rows[0].name, 'Δεικτες');
  assert.equal(eu.rows[0].resources, 2);
});

test('la limite demandée reste bornée', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      success: true,
      result: {
        count: 1,
        results: Array.from({ length: 80 }, (_, index) => ({
          id: `id-${index}`,
          name: `jeu-${index}`,
          title: `Jeu ${index}`,
        })),
      },
    }),
  });
  const answer = await interrogatePiece({ country: 'CA', query: 'x', limit: 500, fetchImpl });
  assert.equal(answer.count, 50);
  assert.equal(answer.rows.length, 50);
});
