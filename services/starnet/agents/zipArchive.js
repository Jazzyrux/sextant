/**
 * ZIP reading without a system binary.
 *
 * The census importers used to shell out to `unzip` for every archive: the
 * listing, the integrity test and the data stream itself. That made a whole
 * country's import depend on a program that is not installed on Windows by
 * default, so a machine that could download a register could not read it.
 *
 * This module reads the archive's own central directory (the same index `unzip`
 * reads) and either decompresses a member in memory (`zipMembers`) or streams
 * it from disk (`openZipEntry`). Streaming reads only the member's byte range,
 * so a 1 GB archive is never loaded whole. ZIP64, encryption and exotic
 * compression methods are refused with a readable message instead of guessed at.
 */

import { closeSync, createReadStream, openSync, readSync, statSync } from 'node:fs';
import { createInflateRaw, inflateRawSync } from 'node:zlib';

export const LOCAL_HEADER = 0x04034b50;
export const CENTRAL_HEADER = 0x02014b50;
export const END_OF_CENTRAL = 0x06054b50;

const MAX_TAIL = 22 + 0xffff;
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024;

/** The end-of-central-directory record, searched backwards from the tail. */
export function endOfCentral(buffer) {
  // The record sits in the last 22 bytes plus an optional comment (max 64 KiB).
  const start = Math.max(0, buffer.length - MAX_TAIL);
  for (let offset = buffer.length - 22; offset >= start; offset -= 1) {
    if (buffer.readUInt32LE(offset) === END_OF_CENTRAL) return offset;
  }
  return -1;
}

function membersFromDirectory(buffer) {
  const count = buffer.readUInt16LE(10);
  const directorySize = buffer.readUInt32LE(12);
  const directoryOffset = buffer.readUInt32LE(16);
  if (directoryOffset === 0xffffffff || directorySize === 0xffffffff)
    throw new Error(
      'archive ZIP64 : au-delà de 4 Go, non pris en charge par ce lecteur',
    );
  return { count, directoryOffset, directorySize };
}

function parseCentral(buffer, offset, count, { decompress }) {
  const members = [];
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.length) break;
    if (buffer.readUInt32LE(offset) !== CENTRAL_HEADER) break;
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer
      .toString('utf8', offset + 46, offset + 46 + nameLength)
      .replace(/\\/g, '/');
    offset += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    if (flags & 1)
      throw new Error(`archive chiffrée : ${name} demande un mot de passe`);
    if (compressedSize === 0xffffffff || localOffset === 0xffffffff)
      throw new Error('archive ZIP64 : au-delà de 4 Go, non pris en charge');
    const member = {
      name,
      method,
      flags,
      compressedSize,
      size: uncompressedSize,
      localOffset,
    };
    if (decompress) {
      if (localOffset + 30 > buffer.length) continue;
      if (buffer.readUInt32LE(localOffset) !== LOCAL_HEADER) continue;
      const localName = buffer.readUInt16LE(localOffset + 26);
      const localExtra = buffer.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localName + localExtra;
      const raw = buffer.subarray(dataStart, dataStart + compressedSize);
      let data = null;
      try {
        if (method === 0) data = Buffer.from(raw);
        else if (method === 8) data = inflateRawSync(raw);
      } catch {
        data = null;
      }
      if (data) member.data = data;
      else continue;
    }
    members.push(member);
  }
  return members;
}

/**
 * Members of a ZIP archive, decompressed, from an in-memory buffer. Only the
 * stored (0) and deflate (8) methods exist in the archives the directories
 * publish; anything else is skipped rather than guessed at.
 */
export function zipMembers(buffer) {
  const eocd = endOfCentral(buffer);
  if (eocd < 0)
    throw new Error('répertoire central absent (fichier tronqué ou pas un ZIP)');
  const { count, directoryOffset } = membersFromDirectory(buffer.subarray(eocd));
  return parseCentral(buffer, directoryOffset, count, { decompress: true });
}

function readAt(fd, start, length) {
  const buffer = Buffer.alloc(length);
  const read = readSync(fd, buffer, 0, length, start);
  return read === length ? buffer : buffer.subarray(0, read);
}

/**
 * The archive's index, read from disk without decompressing anything.
 * Each member has `{name, method, compressedSize, size, localOffset}`.
 */
export function readZipDirectory(file) {
  const size = statSync(file).size;
  if (size < 22) throw new Error('fichier trop court pour être un ZIP');
  const fd = openSync(file, 'r');
  try {
    const tailLength = Math.min(size, MAX_TAIL);
    const tailStart = size - tailLength;
    const tail = readAt(fd, tailStart, tailLength);
    const eocd = endOfCentral(tail);
    if (eocd < 0)
      throw new Error('répertoire central absent (fichier tronqué ou pas un ZIP)');
    const { count, directoryOffset, directorySize } = membersFromDirectory(
      tail.subarray(eocd),
    );
    if (directorySize > MAX_DIRECTORY_BYTES)
      throw new Error('répertoire central anormalement volumineux');
    const directory = readAt(fd, directoryOffset, directorySize);
    return parseCentral(directory, 0, count, { decompress: false });
  } finally {
    closeSync(fd);
  }
}

/** The largest member whose name matches `test`, or null. */
export function largestMember(members, test) {
  return (
    members
      .filter((member) => test(member.name))
      .sort((left, right) => right.size - left.size)[0] || null
  );
}

/**
 * Stream one member from disk. Deflate is inflated on the fly, stored members
 * are read as-is; the bytes between members are never touched.
 *
 * @returns {{stream: import('node:stream').Readable, size: number,
 *   method: number, name: string}}
 */
export function openZipEntry(file, name) {
  const members = readZipDirectory(file);
  const member = members.find((entry) => entry.name === name);
  if (!member) throw new Error(`membre absent de l'archive : ${name}`);
  const fd = openSync(file, 'r');
  let dataStart;
  try {
    const header = readAt(fd, member.localOffset, 30);
    if (header.length < 30 || header.readUInt32LE(0) !== LOCAL_HEADER)
      throw new Error(`en-tête local illisible : ${name}`);
    dataStart =
      member.localOffset +
      30 +
      header.readUInt16LE(26) +
      header.readUInt16LE(28);
  } finally {
    closeSync(fd);
  }
  const end = dataStart + member.compressedSize - 1;
  const raw = createReadStream(file, {
    start: dataStart,
    end: member.compressedSize > 0 ? end : dataStart,
  });
  if (member.method === 0)
    return { stream: raw, size: member.size, method: 0, name };
  if (member.method === 8)
    return {
      stream: raw.pipe(createInflateRaw()),
      size: member.size,
      method: 8,
      name,
    };
  throw new Error(
    `méthode de compression ${member.method} non prise en charge pour ${name}`,
  );
}

/** Whole member in memory, with a ceiling so a huge table cannot blow the heap. */
export function readZipEntry(file, name, { maxBytes = 256 * 1024 * 1024 } = {}) {
  const members = readZipDirectory(file);
  const member = members.find((entry) => entry.name === name);
  if (!member) throw new Error(`membre absent de l'archive : ${name}`);
  if (member.size > maxBytes)
    throw new Error(
      `${name} fait ${Math.round(member.size / 1e6)} Mo, au-delà du plafond mémoire de ${Math.round(maxBytes / 1e6)} Mo`,
    );
  return readZipEntrySync(file, member);
}

function readZipEntrySync(file, member) {
  const fd = openSync(file, 'r');
  try {
    const header = readAt(fd, member.localOffset, 30);
    const dataStart =
      member.localOffset +
      30 +
      header.readUInt16LE(26) +
      header.readUInt16LE(28);
    const raw = readAt(fd, dataStart, member.compressedSize);
    if (member.method === 0) return Buffer.from(raw);
    if (member.method === 8) return inflateRawSync(raw);
    throw new Error(`méthode de compression ${member.method} non prise en charge`);
  } finally {
    closeSync(fd);
  }
}

/**
 * True when the archive's index parses and its first member is present.
 * Read synchronously on purpose: an integrity probe must not leave a pending
 * file handle behind, and it must not decompress a whole table to answer.
 */
export function isReadableZip(file) {
  try {
    const members = readZipDirectory(file);
    if (!members.length) return false;
    const first = members[0];
    if (![0, 8].includes(first.method)) return false;
    const fd = openSync(file, 'r');
    try {
      const header = readAt(fd, first.localOffset, 30);
      if (header.length < 30 || header.readUInt32LE(0) !== LOCAL_HEADER)
        return false;
      const start =
        first.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      const probe = readAt(fd, start, Math.min(16, Math.max(1, first.compressedSize)));
      return probe.length > 0;
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}
