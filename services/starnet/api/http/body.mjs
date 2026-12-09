/**
 * Lecture d'un corps JSON — couche 1 : transporter des octets, rien de plus.
 * `maxBytes = 0` signifie « pas de plafond », comme la route de notation.
 */

export async function readJsonBody(req, { maxBytes = 0 } = {}) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
    if (maxBytes && Buffer.concat(chunks).length > maxBytes)
      throw new Error('corps trop grand');
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
