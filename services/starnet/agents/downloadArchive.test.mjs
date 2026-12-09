import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';

import {
  archiveDownloadedFile,
  archiveSettings,
  restoreDownloadedFile,
} from './downloadArchive.js';

const R2_ENV = {
  R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  R2_ACCESS_KEY_ID: 'r2-key',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET: 'sextant-archives',
};

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function okPut() {
  return { ok: true, status: 200, headers: { get: () => null } };
}

function headResponse({ exists = true, size = 0 } = {}) {
  if (!exists) {
    return {
      ok: false,
      status: 404,
      headers: { get: () => null },
      text: async () => '<Error><Code>NoSuchKey</Code></Error>',
      body: null,
    };
  }
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name) =>
        ({ 'content-length': String(size), etag: '"etag-1"' })[name] || null,
    },
    body: null,
  };
}

function getResponse(buffer) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => '',
    body: Readable.toWeb(Readable.from([buffer])),
  };
}

function manifestResponse(payload) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () =>
      JSON.stringify({
        size: payload.length,
        sha256: sha256(payload),
      }),
    body: null,
  };
}

test('a complete bucket archives then releases the local copy', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-dl-archive-'));
  try {
    const file = join(directory, 'basic-company-data.csv');
    const payload = Buffer.from('company,number\nAlpha,1\n');
    writeFileSync(file, payload);
    const puts = [];
    const fetchImpl = async (url, init) => {
      puts.push({ url: String(url), method: init?.method });
      return okPut();
    };
    const settings = archiveSettings(R2_ENV);
    assert.equal(settings.enabled, true);

    const result = await archiveDownloadedFile({
      file,
      id: 'companieshouse',
      settings,
      fetchImpl,
    });

    assert.equal(result.ok, true);
    assert.equal(result.skipped, false);
    assert.equal(result.evicted, true);
    assert.equal(existsSync(file), false);
    assert.equal(result.archive.sha256, sha256(payload));
    assert.equal(result.archive.bytes, payload.length);
    assert.equal(result.archive.bucket, 'sextant-archives');
    assert.equal(
      result.archive.key,
      'directories/companieshouse/basic-company-data.csv',
    );
    // Object then its manifest, both signed, never a plaintext secret.
    assert.equal(puts.length, 2);
    assert.match(
      puts[0].url,
      /sextant-archives\/directories\/companieshouse\//,
    );
    assert.match(puts[1].url, /\.manifest\.json$/);
    assert.equal(JSON.stringify(result).includes('r2-secret'), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a failed upload keeps the local file and reports it', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-dl-archive-fail-'));
  try {
    const file = join(directory, 'registre.csv');
    const payload = Buffer.from('id\n1\n');
    writeFileSync(file, payload);
    const fetchImpl = async () => ({
      ok: false,
      status: 403,
      headers: { get: () => null },
      text: async () =>
        '<Error><Code>AccessDenied</Code><Message>denied</Message></Error>',
      body: null,
    });
    await assert.rejects(
      archiveDownloadedFile({
        file,
        id: 'brreg',
        settings: archiveSettings(R2_ENV),
        fetchImpl,
      }),
      /S3 PUT 403/,
    );
    assert.equal(existsSync(file), true, 'le fichier local doit rester');
    assert.deepEqual(readFileSync(file), payload);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an unchanged archive is not uploaded twice (HEAD deduplication)', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-dl-archive-dedupe-'));
  try {
    const file = join(directory, 'registre.csv');
    const payload = Buffer.from('id\n1\n2\n');
    writeFileSync(file, payload);
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push(init?.method || 'GET');
      if (init?.method === 'HEAD') {
        return headResponse({ exists: true, size: payload.length });
      }
      return okPut();
    };
    const key = `directories/brreg/${basename(file)}`;
    const result = await archiveDownloadedFile({
      file,
      id: 'brreg',
      settings: archiveSettings(R2_ENV),
      previous: {
        archive: { key, sha256: sha256(payload), bytes: payload.length },
      },
      fetchImpl,
    });
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
    assert.deepEqual(calls, ['HEAD']);
    assert.equal(result.evicted, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a missing remote object is uploaded instead of trusted', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-dl-archive-miss-'));
  try {
    const file = join(directory, 'registre.csv');
    const payload = Buffer.from('id\n1\n2\n');
    writeFileSync(file, payload);
    const methods = [];
    const fetchImpl = async (url, init) => {
      methods.push(init?.method || 'GET');
      if (init?.method === 'HEAD') return headResponse({ exists: false });
      return okPut();
    };
    const key = `directories/brreg/${basename(file)}`;
    const result = await archiveDownloadedFile({
      file,
      id: 'brreg',
      settings: archiveSettings(R2_ENV),
      previous: {
        archive: { key, sha256: sha256(payload), bytes: payload.length },
      },
      fetchImpl,
    });
    assert.equal(result.skipped, false);
    assert.deepEqual(methods, ['HEAD', 'PUT', 'PUT']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the local fallback is kept and can be forced with R2_LOCAL_ONLY', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-dl-archive-local-'));
  try {
    const file = join(directory, 'registre.csv');
    writeFileSync(file, Buffer.from('id\n1\n'));
    const unconfigured = archiveSettings({});
    assert.equal(unconfigured.enabled, false);
    const localOnly = archiveSettings({ ...R2_ENV, R2_LOCAL_ONLY: '1' });
    assert.equal(localOnly.enabled, false);
    assert.equal(localOnly.localOnly, true);

    for (const settings of [unconfigured, localOnly]) {
      const result = await archiveDownloadedFile({
        file,
        id: 'brreg',
        settings,
      });
      assert.equal(result.ok, false);
      assert.equal(existsSync(file), true);
    }

    const kept = archiveSettings({ ...R2_ENV, R2_KEEP_LOCAL: '1' });
    assert.equal(kept.keepLocal, true);
    const uploaded = await archiveDownloadedFile({
      file,
      id: 'brreg',
      settings: kept,
      fetchImpl: async () => okPut(),
    });
    assert.equal(uploaded.ok, true);
    assert.equal(uploaded.evicted, false);
    assert.equal(existsSync(file), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('upload then restore round-trips the exact bytes', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'sextant-dl-archive-trip-'));
  try {
    const file = join(directory, 'registre.csv');
    const payload = Buffer.from('company,number\nAlpha,1\nBeta,2\n');
    writeFileSync(file, payload);
    const fetchImpl = async (url, init) => {
      if (init?.method === 'HEAD') {
        return headResponse({ exists: true, size: payload.length });
      }
      if (init?.method === 'PUT') return okPut();
      if (String(url).endsWith('.manifest.json'))
        return manifestResponse(payload);
      return getResponse(payload);
    };
    const settings = archiveSettings(R2_ENV);
    const archived = await archiveDownloadedFile({
      file,
      id: 'brreg',
      settings,
      fetchImpl,
    });
    assert.equal(existsSync(file), false);

    const restored = await restoreDownloadedFile({
      record: { path: file, archive: archived.archive },
      file,
      settings,
      fetchImpl,
    });
    assert.equal(restored.ok, true);
    assert.equal(restored.sha256, sha256(payload));
    assert.deepEqual(readFileSync(file), payload);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the download script actually calls the archive step', async () => {
  const { readFile } = await import('node:fs/promises');
  // The command is a façade over layers: the archive step lives in the download
  // and archive layers, so the check reads the whole command, not only its entry.
  const source = (
    await Promise.all(
      [
        '../../../scripts/directories.mjs',
        '../../../scripts/directories/downloads.mjs',
        '../../../scripts/directories/archive.mjs',
        '../../../scripts/directories/commands.mjs',
      ].map((file) => readFile(new URL(file, import.meta.url), 'utf8')),
    )
  ).join('\n');
  assert.match(source, /downloadArchive\.js/);
  assert.match(source, /await archiveAfterDownload\(entry, data\)/);
  assert.match(source, /await restoreIfArchived\(entry\.id\)/);
  assert.match(source, /case 'restore'/);
});
