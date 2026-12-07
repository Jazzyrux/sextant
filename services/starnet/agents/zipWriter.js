/**
 * ZIP writing without a dependency.
 *
 * `zipArchive.js` reads archives (central directory, stored and deflate). This
 * module writes the other direction: the learned connector recipes and the
 * other project files the owner wants to take away are packaged into a real
 * ZIP that Windows Explorer, Finder and `unzip` all open.
 *
 * Stored (method 0) on purpose: the entries here are a few kilobytes of JSON,
 * and a CRC-valid stored archive is the format every extractor reads. Nothing
 * is compressed, so nothing can be decompressed wrongly.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1)
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

/** The ZIP CRC-32 of a byte buffer. */
export function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1)
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(date) {
  const stamp = date instanceof Date ? date : new Date();
  const time =
    (stamp.getHours() << 11) |
    (stamp.getMinutes() << 5) |
    Math.floor(stamp.getSeconds() / 2);
  const day =
    ((stamp.getFullYear() - 1980) << 9) |
    ((stamp.getMonth() + 1) << 5) |
    stamp.getDate();
  return { time, day };
}

const asBuffer = (value) =>
  Buffer.isBuffer(value) ? value : Buffer.from(String(value ?? ''), 'utf8');

/**
 * Build a ZIP archive from `{name, data}` entries. Names are stored with
 * forward slashes and UTF-8, flagged as such, so accents survive the trip.
 *
 * @param {Array<{name: string, data?: string|Buffer, date?: Date}>} entries
 * @returns {Buffer}
 */
export function createZip(entries = []) {
  const files = [];
  const { time, day } = dosTime(new Date());
  for (const entry of entries) {
    const name = String(entry?.name || '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '');
    if (!name || name.includes('..')) continue;
    const data = asBuffer(entry.data);
    files.push({
      name,
      data,
      crc: crc32(data),
      offset: 0,
      date: entry.date instanceof Date ? dosTime(entry.date) : { time, day },
    });
  }
  const chunks = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = Buffer.from(file.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(file.date.time, 10);
    local.writeUInt16LE(file.date.day, 12);
    local.writeUInt32LE(file.crc, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    file.offset = offset;
    chunks.push(local, nameBytes, file.data);
    offset += local.length + nameBytes.length + file.data.length;
  }
  const directoryStart = offset;
  for (const file of files) {
    const nameBytes = Buffer.from(file.name, 'utf8');
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by
    central.writeUInt16LE(20, 6); // needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(file.date.time, 12);
    central.writeUInt16LE(file.date.day, 14);
    central.writeUInt32LE(file.crc, 16);
    central.writeUInt32LE(file.data.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(file.offset, 42);
    chunks.push(central, nameBytes);
    offset += central.length + nameBytes.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset - directoryStart, 12);
  end.writeUInt32LE(directoryStart, 16);
  end.writeUInt16LE(0, 20);
  chunks.push(end);
  return Buffer.concat(chunks);
}
