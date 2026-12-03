/**
 * Shared result shape for enterprise adapters.
 *
 * Adapter failures are shown in the Extensions console, so they must never
 * include a DSN, an API key, a token, or a signed URL. The message is reduced to
 * a short, generic detail; the caller can still see the elapsed time.
 */

export function probeOk(started, detail = 'répond') {
  return {
    ok: true,
    status: 200,
    ms: Math.max(0, Date.now() - started),
    detail,
  };
}

export function probeFailed(started, detail) {
  return {
    ok: false,
    status: 0,
    ms: Math.max(0, Date.now() - started),
    detail: String(detail || 'connexion impossible').slice(0, 180),
  };
}

/** Redact common credential shapes before a driver/network error is surfaced. */
export function safeErrorDetail(error) {
  return String(error?.message || error || 'connexion impossible')
    .replace(/(?:postgres(?:ql)?|mysql2?):\/\/[^\s]+/gi, '[dsn]')
    .replace(
      /([?&]X-Amz-(?:Signature|Credential|Security-Token)=)[^&\s]+/gi,
      '$1[redacted]',
    )
    .replace(/\b(password|secret|token|signature)=[^\s&,)]+/gi, '$1=[redacted]')
    .replace(/(?:Bearer|Basic)\s+[A-Za-z0-9+/=._~-]+/g, '[auth]')
    .slice(0, 180);
}
