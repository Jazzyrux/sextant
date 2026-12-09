/**
 * Dépôt du harness local — couche 1 : transmettre un verdict, rendre la
 * réponse brute. Aucune décision sur ce qu'elle vaut.
 */

export async function postRating({ runId, verdict, epoch }) {
  const token = process.env.STARNET_API_TOKEN || 'sextant-dev-token';
  const response = await fetch('http://127.0.0.1:8787/api/growth/ratings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://127.0.0.1:8787',
      'X-StarNet-Token': token,
    },
    body: JSON.stringify({ runId, verdict, epoch }),
  });
  const payload = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body: payload };
}
