import { readFileSync } from 'node:fs';

/**
 * Direct TLS for the standalone Vite server.
 *
 * For a public deployment, Caddy (or another local TLS terminator) is usually
 * the better choice because it manages trusted certificates automatically.
 * These options support the alternative where the operator already has a
 * certificate/key pair and wants the app itself to listen on HTTPS.
 *
 * No certificate is generated or invented. Both files are required together;
 * a partial or unreadable configuration throws before the server starts.
 */
export function resolveTlsOptions(env = process.env) {
  const certFile = String(env.GEV_TLS_CERT_FILE || '').trim();
  const keyFile = String(env.GEV_TLS_KEY_FILE || '').trim();
  if (!certFile && !keyFile) return null;
  if (!certFile || !keyFile)
    throw Object.assign(
      new Error(
        'TLS incomplet : GEV_TLS_CERT_FILE et GEV_TLS_KEY_FILE doivent être fournis ensemble.',
      ),
      { code: 'TLS_CONFIG' },
    );
  let cert;
  let key;
  try {
    cert = readFileSync(certFile);
    key = readFileSync(keyFile);
  } catch (error) {
    // Do not include a path or file contents in the error: a deployment log is
    // not the place for a certificate directory or a key fragment.
    throw Object.assign(
      new Error(
        `TLS illisible (${error?.code || 'erreur de lecture'}). Vérifiez les deux fichiers de certificat.`,
      ),
      { code: 'TLS_CONFIG' },
    );
  }
  if (!cert.length || !key.length)
    throw Object.assign(
      new Error('TLS vide : certificat ou clé sans contenu.'),
      {
        code: 'TLS_CONFIG',
      },
    );
  return { cert, key };
}
