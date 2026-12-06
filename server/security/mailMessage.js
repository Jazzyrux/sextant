/**
 * RFC 5322 — la seule définition du format de message du dépôt.
 *
 * `mimeMessage` renvoie le message encodé en base64url, la convention attendue
 * par la couche de transport (Gmail API : `raw` est du base64url). `parseMessage`
 * relit ce même format, pour que le test puisse vérifier les octets réellement
 * écrits sur disque sans dépendre d'un clone externe.
 *
 * Aucun agent, aucun sidecar : ce module appartient au produit et ne dépend que
 * de la bibliothèque standard.
 */

const CRLF = '\r\n';
const NON_ASCII = /[^\x20-\x7E]/;
const ENCODED_WORD = /=\?UTF-8\?B\?([^?]+)\?=/gi;

/** Encode un en-tête non ASCII selon la RFC 2047 (B-encoding). */
export function encodeHeaderValue(value) {
  const text = String(value);
  if (!NON_ASCII.test(text)) return text;
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

/** Décode les mots encodés RFC 2047 d'un en-tête. */
export function decodeHeaderValue(value) {
  return String(value).replace(ENCODED_WORD, (_, base64) =>
    Buffer.from(base64, 'base64').toString('utf8'),
  );
}

/**
 * Construit un message texte UTF-8 et le renvoie en base64url.
 * `to` accepte une chaîne ou un tableau d'adresses.
 */
export function mimeMessage({ from, to, subject, date, body }) {
  if (!from) throw new Error('mimeMessage : expéditeur requis');
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (recipients.length === 0)
    throw new Error('mimeMessage : destinataire requis');
  if (!date) throw new Error('mimeMessage : date requise');
  const message = [
    `From: ${from}`,
    `To: ${recipients.join(', ')}`,
    `Subject: ${encodeHeaderValue(subject ?? '')}`,
    `Date: ${date}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    String(body ?? '').replace(/\r?\n/g, CRLF),
  ].join(CRLF);
  return Buffer.from(message, 'utf8').toString('base64url');
}

/** Relit un message (Buffer ou texte) : en-têtes décodés et corps brut. */
export function parseMessage(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
  const separator = text.indexOf(`${CRLF}${CRLF}`);
  const split = separator === -1 ? text.indexOf('\n\n') : separator;
  const head = split === -1 ? text : text.slice(0, split);
  const body = split === -1 ? '' : text.slice(split).replace(/^\r?\n\r?\n/, '');
  const headers = {};
  for (const line of head.split(/\r?\n/)) {
    if (!line || /^\s/.test(line)) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    headers[line.slice(0, colon).toLowerCase()] = decodeHeaderValue(
      line.slice(colon + 1).trim(),
    );
  }
  return { headers, text: body };
}
