/**
 * Layer 1 — write a response body to disk.
 *
 * Streams the body into `<destination>.part`, hashes it, enforces the byte cap
 * and reports progress. On any failure the partial file is removed. It knows
 * nothing about manifest or import.
 */
import { createHash } from 'node:crypto';
import { renameSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';

export async function writeBody({
  response,
  destination,
  partial,
  maxBytes,
  declared,
  progress,
  loadId,
  humanBytes,
}) {
  const hash = createHash('sha256');
  let reported = 0;
  let reportedAt = Date.now();
  let bytes = 0;
  const out = await open(partial, 'w');
  try {
    for await (const chunk of Readable.fromWeb(response.body)) {
      bytes += chunk.length;
      // Report every 2 MiB (or every second on a slow link), not every chunk.
      if (
        progress &&
        bytes - reported >= 2 * 1024 * 1024 &&
        Date.now() - reportedAt >= 300
      ) {
        progress.addLoad(loadId, {
          extracted: bytes - reported,
          total: Number.isFinite(declared) ? declared : null,
          unit: 'octets',
        });
        reported = bytes;
        reportedAt = Date.now();
      }
      if (bytes > maxBytes)
        throw new Error(
          `response exceeded the ${humanBytes(maxBytes)} cap; partial file removed`,
        );
      hash.update(chunk);
      await out.write(chunk);
    }
  } catch (error) {
    await out.close();
    rmSync(partial, { force: true });
    throw error;
  }
  await out.close();
  renameSync(partial, destination);
  progress?.addLoad(loadId, {
    extracted: bytes - reported,
    total: bytes,
    unit: 'octets',
    status: 'done',
  });
  return { bytes, sha256: hash.digest('hex') };
}
