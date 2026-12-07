/**
 * Continuous CNPJ worker for the detached supervisor.
 *
 * One process stays attached to one archive until that archive ends. It does
 * not rescan the ZIP between lots: the line stream is consumed once and every
 * committed lot writes a durable line offset. A killed worker loses only the
 * uncommitted lot; the next worker opens the same archive, skips the valid rows
 * already recorded, and continues. `INSERT OR IGNORE` plus the unique
 * `(source,source_id)` index makes that replay harmless.
 *
 * The queue is the ten Empresas archives resolved from the public WebDAV share,
 * with Empresas0.zip first. A finished file gets a checksum/line receipt and is
 * deleted only after validation; the next file is then downloaded and started
 * by the supervisor, without an operator.
 */

import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable, Transform } from 'node:stream';
import { resolve } from 'node:path';
import { openZipEntry, readZipDirectory, isReadableZip } from '../services/starnet/agents/zipArchive.js';
import { openBusinessStore } from '../services/starnet/agents/store.js';
import {
  mapCnpj,
  parseCsvLine,
  productById,
} from '../services/starnet/agents/censusImporters.js';
import { resolveBulkDownload } from '../services/starnet/agents/bulkDirectories.js';

const DOWNLOADS = resolve(process.env.CNPJ_DOWNLOAD_DIR || 'D:/sextant-db/downloads');
const DB = resolve(process.env.CNPJ_DB || 'D:/sextant-db/census-cnpj.sqlite');
const PROGRESS = resolve(process.env.CNPJ_PROGRESS || resolve(DOWNLOADS, '.cnpj-progress.json'));
const BATCH = Number(process.env.CNPJ_BATCH_SIZE) || 25_000;
const DEFAULT_LINE_COUNT = 30_614_846;
const USER_AGENT = 'Sextant census corps/1.0';

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}
const now = () => new Date().toISOString();
const readJson = (path, fallback) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
};
function writeJsonAtomic(path, value) {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}
function windows1252(stream) {
  const decoder = new TextDecoder('windows-1252');
  return stream.pipe(
    new Transform({
      transform(chunk, _encoding, callback) {
        try {
          callback(null, decoder.decode(chunk, { stream: true }));
        } catch (error) {
          callback(error);
        }
      },
      flush(callback) {
        try {
          callback(null, decoder.decode());
        } catch (error) {
          callback(error);
        }
      },
    }),
  );
}
async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function download(url, path, auth) {
  const part = `${path}.part`;
  let offset = existsSync(part) ? statSync(part).size : 0;
  const headers = {
    Accept: 'application/zip, application/octet-stream, */*',
    'User-Agent': USER_AGENT,
  };
  if (auth) headers.Authorization = `Basic ${auth}`;
  if (offset) headers.Range = `bytes=${offset}-`;
  const response = await fetch(url, { headers, redirect: 'follow' });
  if (!response.ok && response.status !== 206)
    throw new Error(`téléchargement ${url}: HTTP ${response.status}`);
  const append = offset > 0 && response.status === 206;
  if (!append) offset = 0;
  if (!response.body) throw new Error('corps vide');
  const file = await import('node:fs').then((fs) =>
    fs.createWriteStream(part, { flags: append ? 'a' : 'w' }),
  );
  await import('node:stream/promises').then(({ pipeline }) =>
    pipeline(Readable.fromWeb(response.body), file),
  );
  renameSync(part, path);
}

function normalizeFile(state, entry, index) {
  const previous = state.files?.[entry.name] || {};
  const f = {
    ...previous,
    index,
    name: entry.name,
    url: entry.url || previous.url || null,
    archive: resolve(DOWNLOADS, `cnpj-${index + 1}.zip`),
    state: previous.state === 'completed' ? 'completed' : 'reading',
    status: previous.state === 'completed' ? 'completed' : 'partial',
    lineOffset: Number(previous.lineOffset ?? previous.rowsRead ?? 0) || 0,
    linesRead: Number(previous.lineOffset ?? previous.rowsRead ?? 0) || 0,
    lineCount: Number(previous.lineCount) || (index === 0 ? DEFAULT_LINE_COUNT : null),
    rowsMapped: Number(previous.rowsMapped ?? previous.rowsWritten ?? previous.lineOffset ?? 0) || 0,
    rowsInserted: Number(previous.rowsInserted) || 0,
    rowsSkipped: Number(previous.rowsSkipped) || 0,
    batches: Array.isArray(previous.batches) ? previous.batches.slice(-30) : [],
    updatedAt: previous.updatedAt || now(),
  };
  f.rowsRead = f.lineOffset;
  f.rowsWritten = f.rowsMapped;
  return f;
}

function chooseFile(state, queue) {
  const completed = new Set((state.completed || []).map(Number));
  let index = Number(state.currentIndex);
  if (!Number.isInteger(index) || completed.has(index) || index < 0 || index >= queue.length)
    index = queue.findIndex((_, i) => !completed.has(i));
  if (index < 0) return null;
  return { index, entry: queue[index], file: normalizeFile(state, queue[index], index) };
}

async function main() {
  if (!existsSync(DB)) throw new Error(`base absente: ${DB}`);
  mkdirSync(DOWNLOADS, { recursive: true });
  const state = readJson(PROGRESS, {});
  state.version = 4;
  state.product = 'cnpj';
  state.month = state.month || '2026-11';
  state.dbPath = DB;
  state.completed = Array.isArray(state.completed) ? state.completed.map(Number) : [];
  state.files = state.files && typeof state.files === 'object' ? state.files : {};

  // The queue is authoritative in the checkpoint once written. Resolve only
  // when it is absent; this avoids a WebDAV round-trip on every worker start.
  let queue = Array.isArray(state.queue) ? state.queue : null;
  let auth = process.env.CNPJ_AUTH || null;
  if (!queue?.length) {
    const resolved = await resolveBulkDownload('cnpj');
    queue = (resolved.files || []).map((file) => ({ name: file.name, url: file.url }));
    auth = auth || resolved.auth;
    if (!queue.length) throw new Error('CNPJ: aucun fichier Empresas');
  }
  state.queue = queue;
  const selected = chooseFile(state, queue);
  if (!selected) {
    state.supervisor = { ...(state.supervisor || {}), state: 'finished', updatedAt: now() };
    state.updatedAt = now();
    writeJsonAtomic(PROGRESS, state);
    return { state: 'all-complete' };
  }
  const { index, file } = selected;
  state.currentIndex = index;
  state.files[file.name] = file;
  state.current = file;
  state.supervisor = {
    ...(state.supervisor || {}),
    state: 'running',
    currentFile: file.name,
    currentIndex: index,
    updatedAt: now(),
  };
  delete file.stopReason;
  writeJsonAtomic(PROGRESS, state);

  const store = openBusinessStore({ file: DB });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      store.close();
    } catch {
      // Process is unwinding.
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      file.stopReason = 'signal';
      file.updatedAt = now();
      state.files[file.name] = file;
      state.current = file;
      state.updatedAt = now();
      writeJsonAtomic(PROGRESS, state);
      close();
      process.exit(signal === 'SIGINT' ? 130 : 143);
    });

  try {
    // Download first: hashing an archive that was never fetched threw ENOENT
    // and stopped the supervisor before Empresas1.zip could be requested.
    if (!existsSync(file.archive)) {
      if (!file.url) throw new Error(`URL absente pour ${file.name}`);
      file.state = 'downloading';
      file.updatedAt = now();
      state.files[file.name] = file;
      state.current = file;
      writeJsonAtomic(PROGRESS, state);
      await download(file.url, file.archive, auth || process.env.CNPJ_AUTH);
      file.bytes = statSync(file.archive).size;
      file.sha256 = await sha256(file.archive);
      file.state = 'reading';
      file.updatedAt = now();
      state.files[file.name] = file;
      state.current = file;
      writeJsonAtomic(PROGRESS, state);
    }
    if (!file.sha256) {
      file.sha256 = await sha256(file.archive);
      file.sha256At = now();
      state.files[file.name] = file;
      state.current = file;
      writeJsonAtomic(PROGRESS, state);
    }
    if (!isReadableZip(file.archive)) throw new Error(`archive illisible: ${file.archive}`);
    if (file.bytes && statSync(file.archive).size !== file.bytes)
      throw new Error(`taille archive ${statSync(file.archive).size} != reçu ${file.bytes}`);
    if (!file.sourceRowsBefore) file.sourceRowsBefore = store.count('WHERE source = ?', ['cnpj']);
    if (!file.sourceRowsAfter) file.sourceRowsAfter = file.sourceRowsBefore;

    const members = readZipDirectory(file.archive)
      .map((member) => member.name)
      .filter((name) => /EMPRECSV$/i.test(name));
    if (!members.length) throw new Error(`aucun EMPRECSV dans ${file.name}`);
    const stream = openZipEntry(file.archive, members[0]).stream;
    const lines = createInterface({ input: windows1252(stream), crlfDelay: Infinity });
    const product = productById('cnpj');
    if (!product) throw new Error('produit cnpj introuvable');

    let seen = 0;
    let batchRead = 0;
    let batchMapped = 0;
    let batchSkipped = 0;
    let batchInserted = 0;
    let batchStartedAt = Date.now();
    let pending = [];
    let stop = false;
    const batchSize = Math.max(1_000, Number(arg('batch-size', BATCH)) || BATCH);

    const flush = () => {
      if (!pending.length) return;
      const result = store.insertMany(pending);
      batchInserted += Number(result.inserted) || 0;
      pending = [];
    };
    const commit = (stateAfter, ended = false) => {
      if (!batchRead) return;
      flush();
      const before = Number(file.sourceRowsAfter) || Number(file.sourceRowsBefore) || 0;
      const after = before + batchInserted;
      file.lineOffset = seen;
      file.linesRead = seen;
      file.rowsRead = seen;
      file.rowsMapped += batchMapped;
      file.rowsWritten = file.rowsMapped;
      file.rowsInserted += batchInserted;
      file.rowsSkipped += batchSkipped;
      file.sourceRowsAfter = after;
      file.state = ended ? 'validating' : stateAfter;
      file.status = 'partial';
      file.batches = [
        ...(file.batches || []).slice(-29),
        {
          at: now(),
          lineOffset: seen,
          linesRead: batchRead,
          rowsMapped: batchMapped,
          rowsInserted: batchInserted,
          rowsSkipped: batchSkipped,
          sourceRowsAfter: after,
          durationMs: Date.now() - batchStartedAt,
        },
      ];
      file.updatedAt = now();
      state.files[file.name] = file;
      state.current = file;
      state.resumeFrom = {
        file: file.name,
        index,
        lineOffset: seen,
        rowsRead: seen,
        rowsWritten: file.rowsMapped,
        rowsInserted: file.rowsInserted,
        sourceRowsAfter: after,
        archive: file.archive,
        sha256: file.sha256,
        updatedAt: now(),
      };
      state.updatedAt = now();
      writeJsonAtomic(PROGRESS, state);
      batchRead = 0;
      batchMapped = 0;
      batchSkipped = 0;
      batchInserted = 0;
      batchStartedAt = Date.now();
    };

    for await (const raw of lines) {
      const line = raw.replace(/\r$/, '');
      if (!line.trim()) continue;
      const cells = parseCsvLine(line, ';');
      if (!/^\d{8}$/.test((cells[0] || '').trim())) continue;
      seen += 1;
      if (seen <= file.lineOffset) continue;
      batchRead += 1;
      const company = mapCnpj(cells, product);
      if (!company?.name || !company?.sourceId) {
        batchSkipped += 1;
      } else {
        pending.push(company);
        batchMapped += 1;
      }
      if (batchRead >= batchSize) {
        commit('reading');
        // One process remains attached to this archive; there is no archive
        // rescan between lots. Only a real worker death causes a new stream.
      }
    }
    stop = true;
    lines.close();
    stream.destroy();
    commit('validating', true);
    if (!file.lineOffset)
      throw new Error(`aucune ligne EMPRECSV lisible dans ${file.name}`);
    const bytes = statSync(file.archive).size;
    const hash = await sha256(file.archive);
    if (file.sha256 && hash !== file.sha256)
      throw new Error(`checksum ${file.name}: ${hash} != ${file.sha256}`);
    if (Number(file.sourceRowsAfter) < Number(file.sourceRowsBefore))
      throw new Error('validation: le nombre de lignes a reculé');
    const receipt = {
      index,
      name: file.name,
      rowsRead: file.lineOffset,
      rowsWritten: file.rowsMapped,
      rowsInserted: file.rowsInserted,
      rowsSkipped: file.rowsSkipped,
      lineOffset: file.lineOffset,
      sourceRowsBefore: file.sourceRowsBefore,
      sourceRowsAfter: file.sourceRowsAfter,
      bytes,
      sha256: hash,
      completedAt: now(),
      validatedAt: now(),
      method: 'streamed ZIP EMPRECSV; continuous stream; insert-only; unique source:id',
      archiveRemoved: false,
    };
    file.state = 'validated';
    file.status = 'completed';
    file.sha256 = hash;
    file.bytes = bytes;
    file.lastReceipt = receipt;
    state.lastReceipt = receipt;
    state.completed = [...new Set([...state.completed, index])].sort((a, b) => a - b);
    state.files[file.name] = file;
    state.current = file;
    state.currentIndex = index + 1;
    state.updatedAt = now();
    state.resumeFrom = {
      file: null,
      index: index + 1,
      lineOffset: 0,
      lastReceipt: receipt,
      updatedAt: now(),
    };
    writeJsonAtomic(PROGRESS, state);
    // Validation has been written before the archive is removed.
    rmSync(file.archive, { force: true });
    file.archiveRemoved = true;
    receipt.archiveRemoved = true;
    state.files[file.name] = file;
    state.current = file;
    state.lastReceipt = receipt;
    state.updatedAt = now();
    writeJsonAtomic(PROGRESS, state);
    return { state: 'file-complete', file: file.name, receipt };
  } finally {
    close();
  }
}

main()
  .then((result) => console.log(JSON.stringify({ at: now(), pid: process.pid, result })))
  .catch((error) => {
    console.error(JSON.stringify({ at: now(), pid: process.pid, error: String(error?.stack || error) }));
    process.exitCode = 1;
  });
