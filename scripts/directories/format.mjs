/**
 * Layer 2 — pure formatting of a value.
 *
 * No file, no network: a size in bytes or a URL becomes the text the command
 * prints or the filename it writes.
 */

export function humanBytes(bytes) {
  if (!Number.isFinite(bytes)) return '?';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} Go`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} Mo`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${bytes} o`;
}

/** The filename the resolved URL implies; the response is not read yet. */
export function fileNameFor(url, fallbackId) {
  const name = new URL(url).pathname.split('/').pop() || `${fallbackId}.bin`;
  return name.replace(/[^A-Za-z0-9._-]/g, '_');
}
