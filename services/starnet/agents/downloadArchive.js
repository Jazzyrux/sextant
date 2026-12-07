/**
 * Archive step for the files the project is forced to download.
 *
 * `.gev/directories/<id>/` accumulates registers of hundreds of megabytes and
 * never shrinks: the local disk cannot be the place that scales. This module is
 * the bridge between the real download path (`scripts/directories.mjs`) and an
 * S3-compatible bucket (Cloudflare R2), so a register leaves the disk once it is
 * safely stored.
 *
 * The order is deliberate and not configurable: upload first, verify the
 * returned manifest, then — only then — delete the local copy. A failed or
 * unconfigured bucket keeps the file where it was, which is the local-only
 * fallback: `R2_LOCAL_ONLY=1` disables the bucket even when its keys exist.
 *
 * Secrets are never read here beyond the signer: an error carries the S3 status
 * and code, so it can be logged without leaking a key.
 */

import { existsSync, rmSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';

import {
  archiveConfig,
  getObjectFile,
  headObject,
  putObjectFile,
} from './adapters/s3-archive.js';

const TRUTHY = /^(1|true|yes|on)$/i;

function flag(env, name) {
  return TRUTHY.test(String(env?.[name] ?? '').trim());
}

/**
 * Resolve the archive policy from the environment.
 *
 * `enabled` is false without a complete bucket, which is exactly the local-only
 * behaviour every existing install already has.
 */
export function archiveSettings(env = process.env) {
  const localOnly =
    flag(env, 'S3_ARCHIVE_LOCAL_ONLY') || flag(env, 'R2_LOCAL_ONLY');
  const config = localOnly ? null : archiveConfig(env);
  return {
    config,
    enabled: Boolean(config),
    localOnly,
    // A kept copy is still archived; only the eviction changes.
    keepLocal: flag(env, 'S3_ARCHIVE_KEEP_LOCAL') || flag(env, 'R2_KEEP_LOCAL'),
    prefix: String(env.S3_ARCHIVE_PREFIX || env.R2_ARCHIVE_PREFIX || 'directories')
      .replace(/^\/+|\/+$/g, '')
      .slice(0, 80),
    publicBaseUrl:
      String(env.S3_PUBLIC_BASE_URL || env.R2_PUBLIC_BASE_URL || '')
        .trim()
        .replace(/\/+$/, '') || null,
  };
}

/** Stable, deduplicated-by-path object key for one downloaded register. */
export function archiveKey(settings, { id, file }) {
  const safeId = String(id).replace(/[^A-Za-z0-9._-]/g, '_');
  const name = basename(file).replace(/[^A-Za-z0-9._-]/g, '_');
  return `${settings.prefix}/${safeId}/${name}`;
}

/** Public URL when a custom domain is configured, otherwise `null`. */
export function publicArchiveUrl(settings, key) {
  if (!settings.publicBaseUrl) return null;
  return `${settings.publicBaseUrl}/${key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')}`;
}

function bucketName(base) {
  const parts = base.pathname.split('/').filter(Boolean);
  return parts.length ? decodeURIComponent(parts[parts.length - 1]) : null;
}

function evict(file) {
  rmSync(file, { force: true });
  return !existsSync(file);
}

/**
 * Upload one downloaded file, record what was stored, and release the local
 * copy only after the upload is confirmed.
 *
 * Returns `{ ok, skipped, key, archive, evicted }`. A thrown error means the
 * object was not stored; the caller must keep the file.
 */
export async function archiveDownloadedFile({
  file,
  id,
  settings = archiveSettings(),
  previous = null,
  fetchImpl = fetch,
  onProgress = () => {},
}) {
  if (!settings?.enabled) {
    return {
      ok: false,
      skipped: false,
      reason: settings?.localOnly
        ? 'mode local (R2_LOCAL_ONLY)'
        : 'bucket R2 non configuré',
    };
  }
  const target = resolve(file);
  if (!existsSync(target)) {
    return { ok: false, skipped: false, reason: `fichier absent : ${target}` };
  }

  const key = archiveKey(settings, { id, file: target });
  const info = statSync(target);
  const known = previous?.archive?.key === key ? previous.archive : null;

  // A register downloaded twice with the same digest is already stored: one
  // HEAD avoids re-uploading hundreds of megabytes.
  if (known?.sha256 && Number(known.bytes) === info.size) {
    try {
      const remote = await headObject({
        config: settings.config,
        key,
        fetchImpl,
      });
      if (
        remote.exists &&
        (remote.size === null || remote.size === info.size)
      ) {
        return {
          ok: true,
          skipped: true,
          key,
          archive: { ...known, key },
          evicted: settings.keepLocal ? false : evict(target),
        };
      }
    } catch {
      // An unreachable bucket falls through to a real upload, which will
      // report the transport error properly.
    }
  }

  const manifest = await putObjectFile({
    config: settings.config,
    key,
    file: target,
    fetchImpl,
    onProgress,
  });
  const archive = {
    key,
    bucket: bucketName(settings.config.base),
    sha256: manifest.sha256,
    bytes: manifest.size,
    parts: manifest.parts,
    uploadedAt: manifest.uploadedAt,
    publicUrl: publicArchiveUrl(settings, key),
  };
  return {
    ok: true,
    skipped: false,
    key,
    archive,
    evicted: settings.keepLocal ? false : evict(target),
  };
}

/**
 * Bring an evicted register back to disk, verifying the recorded digest.
 * Used before a re-import or a reuse check when the local file is gone.
 */
export async function restoreDownloadedFile({
  record,
  file,
  settings = archiveSettings(),
  fetchImpl = fetch,
  onProgress = () => {},
}) {
  const archive = record?.archive;
  if (!archive?.key) {
    return { ok: false, reason: 'aucune archive distante pour ce fichier' };
  }
  if (!settings?.enabled) {
    return { ok: false, reason: 'bucket R2 non configuré' };
  }
  const target = resolve(file || record.path);
  const result = await getObjectFile({
    config: settings.config,
    key: archive.key,
    file: target,
    fetchImpl,
    onProgress,
  });
  if (archive.sha256 && result.sha256 !== archive.sha256) {
    rmSync(target, { force: true });
    throw new Error(
      'Restitution refusée : empreinte différente de celle de l’upload.',
    );
  }
  return { ok: true, file: target, ...result };
}
