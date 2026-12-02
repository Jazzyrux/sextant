import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ENTERPRISE_CONNECTORS,
  enterpriseConnectorCatalog,
  missingEnv,
} from './enterpriseConnectors.js';
import {
  DOC_CATEGORIES,
  renderConnectorTable,
} from '../../../scripts/generate-connector-docs.mjs';

test('the enterprise catalog is unique, documented and credential-aware', () => {
  assert.ok(ENTERPRISE_CONNECTORS.length >= 60);
  const ids = ENTERPRISE_CONNECTORS.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const entry of ENTERPRISE_CONNECTORS) {
    assert.match(entry.id, /^[a-z0-9][a-z0-9-]*$/);
    assert.match(entry.docs, /^https:\/\//);
    assert.ok(
      entry.requires.length > 0,
      `${entry.id} must declare credentials`,
    );
    assert.ok(
      entry.data.length > 0,
      `${entry.id} must declare readable domains`,
    );
    assert.equal(typeof entry.probe, 'function');
    for (const envName of entry.requires)
      assert.match(envName, /^[A-Z][A-Z0-9_]+$/);
  }
});

test('readiness never invents a configured connector', () => {
  const catalog = enterpriseConnectorCatalog({});
  assert.equal(catalog.length, ENTERPRISE_CONNECTORS.length);
  assert.ok(catalog.every((entry) => entry.status === 'needs-config'));
  assert.ok(
    catalog.every((entry) => entry.missing.length === entry.requires.length),
  );
  assert.ok(catalog.filter((entry) => entry.operational).length > 30);
});

test('a configured HTTP connector becomes ready without exposing the secret', () => {
  const catalog = enterpriseConnectorCatalog({
    HUBSPOT_PRIVATE_APP_TOKEN: 'test-token',
  });
  const hubspot = catalog.find((entry) => entry.id === 'hubspot');
  assert.equal(hubspot.status, 'ready');
  assert.equal(hubspot.operational, true);
  assert.deepEqual(hubspot.missing, []);
  assert.equal(JSON.stringify(hubspot).includes('test-token'), false);
});

test('the encrypted admin vault is a readiness source without entering the catalog', () => {
  const catalog = enterpriseConnectorCatalog(
    {},
    {
      stored: {
        hubspot: { HUBSPOT_PRIVATE_APP_TOKEN: 'vault-token' },
      },
    },
  );
  const hubspot = catalog.find((entry) => entry.id === 'hubspot');
  assert.equal(hubspot.status, 'ready');
  assert.deepEqual(hubspot.missing, []);
  assert.equal(JSON.stringify(catalog).includes('vault-token'), false);
});

test('the four implemented adapters become operational without exposing secrets', () => {
  const env = {
    POSTGRES_URL: 'postgres://reader:pg-secret@localhost/app',
    MYSQL_URL: 'mysql://reader:mysql-secret@localhost/app',
    AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
    AWS_SECRET_ACCESS_KEY: 'aws-secret',
    AWS_REGION: 'eu-west-1',
    S3_BUCKET: 'reports',
    S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com',
    B2_APPLICATION_KEY_ID: 'b2-key-id',
    B2_APPLICATION_KEY: 'b2-secret',
    B2_BUCKET: 'sextant-archives',
    B2_REGION: 'eu-central-003',
    NETSUITE_ACCOUNT_ID: '123_SB1',
    NETSUITE_CONSUMER_KEY: 'consumer-key',
    NETSUITE_CONSUMER_SECRET: 'consumer-secret',
    NETSUITE_TOKEN_ID: 'token-id',
    NETSUITE_TOKEN_SECRET: 'token-secret',
  };
  const catalog = enterpriseConnectorCatalog(env);
  for (const id of [
    'postgresql',
    'mysql',
    'amazon-s3',
    'backblaze-b2',
    'netsuite',
  ]) {
    const entry = catalog.find((candidate) => candidate.id === id);
    assert.equal(entry.status, 'ready', id);
    assert.equal(entry.operational, true, id);
    assert.deepEqual(entry.missing, [], id);
  }
  for (const secret of [
    'pg-secret',
    'mysql-secret',
    'aws-secret',
    'b2-secret',
    'consumer-secret',
    'token-secret',
  ])
    assert.equal(JSON.stringify(catalog).includes(secret), false);
  assert.deepEqual(
    missingEnv(
      catalog.find((entry) => entry.id === 'postgresql'),
      env,
    ),
    [],
  );
});

test('the remaining prepared adapters stay needs-adapter with credentials', () => {
  const catalog = enterpriseConnectorCatalog({
    MSSQL_URL: 'mssql://localhost/x',
  });
  const sqlServer = catalog.find((entry) => entry.id === 'sql-server');
  assert.equal(sqlServer.status, 'needs-adapter');
  assert.equal(sqlServer.operational, false);
});

function documentedConnectorRows(markdown) {
  const start = markdown.indexOf('## Tableau');
  const end = markdown.indexOf('## Ajouter un connecteur', start);
  assert.ok(start >= 0 && end > start, 'la section Tableau est introuvable');
  return markdown
    .slice(start, end)
    .split('\n')
    .filter((line) => /^\|/.test(line.trim()))
    .filter((line) => !/^\|\s*Connecteur\s*\|/.test(line.trim()))
    .filter((line) => !/^\|[\s:|-]+\|$/.test(line.trim()))
    .map((line) => {
      const cells = line
        .trim()
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim());
      assert.equal(cells.length, 5, `ligne de tableau invalide : ${line}`);
      return {
        label: cells[0],
        category: cells[1],
        auth: cells[2],
        adapter: cells[3],
        variables: [...cells[4].matchAll(/`([^`]+)`/g)].map(
          (match) => match[1],
        ),
      };
    });
}

test('la documentation du registre enterprise reste synchronisée', async () => {
  const markdown = await readFile(
    new URL('../../../docs/ENTERPRISE-CONNECTORS.md', import.meta.url),
    'utf8',
  );
  assert.ok(
    markdown.includes(renderConnectorTable()),
    'le tableau doit être la sortie du générateur, pas une copie manuelle',
  );
  const documented = documentedConnectorRows(markdown);
  const count = ENTERPRISE_CONNECTORS.length;
  const operational = ENTERPRISE_CONNECTORS.filter(
    (entry) => entry.probe && !entry.probe.cataloguedOnly,
  ).length;
  const http = ENTERPRISE_CONNECTORS.filter(
    (entry) =>
      (entry.adapter || (entry.probe ? 'http' : 'custom')) === 'http' &&
      entry.probe &&
      !entry.probe.cataloguedOnly,
  ).length;
  const prepared = count - operational;

  assert.equal(
    documented.length,
    count,
    'le tableau doit lister chaque connecteur',
  );
  assert.ok(
    markdown.includes(`**${count} connecteurs**`),
    `la documentation doit annoncer ${count} connecteurs`,
  );
  assert.ok(
    markdown.includes(`**${count} entrées`),
    `l’inventaire documenté doit annoncer ${count} entrées`,
  );
  assert.ok(
    markdown.includes(
      `**${operational} connecteurs ont une sonde de connexion réelle**`,
    ),
    `la documentation doit annoncer ${operational} connecteurs opérationnels`,
  );
  assert.ok(
    markdown.includes(`${http} sondes HTTP`),
    `la documentation doit annoncer ${http} sondes HTTP`,
  );
  assert.ok(
    markdown.includes(`**${prepared} connecteurs n’ont pas de sonde**`),
    `la documentation doit annoncer ${prepared} connecteurs sans sonde`,
  );
  assert.ok(
    markdown.includes(`### Les ${prepared} connecteurs sans sonde`),
    `la liste des ${prepared} connecteurs sans sonde doit être présente`,
  );

  const byLabel = new Map(documented.map((row) => [row.label, row]));
  assert.equal(
    byLabel.size,
    documented.length,
    'un libellé documenté est en double',
  );
  for (const entry of ENTERPRISE_CONNECTORS) {
    const row = byLabel.get(entry.label);
    assert.ok(row, `${entry.id} (${entry.label}) manque dans la documentation`);
    assert.equal(
      row.category,
      DOC_CATEGORIES[entry.category],
      `${entry.id} : catégorie documentée incorrecte`,
    );
    assert.equal(
      row.auth,
      entry.auth,
      `${entry.id} : auth documentée incorrecte`,
    );
    assert.equal(
      row.adapter,
      entry.adapter || (entry.probe ? 'http' : 'custom'),
      `${entry.id} : adaptateur documenté incorrect`,
    );
    assert.deepEqual(
      row.variables,
      entry.requires,
      `${entry.id} : variables documentées incorrectes`,
    );
  }
  for (const label of byLabel.keys()) {
    assert.ok(
      ENTERPRISE_CONNECTORS.some((entry) => entry.label === label),
      `${label} est documenté mais absent du registre`,
    );
  }
});
