/**
 * Le harness de la station, vu depuis les migrations.
 *
 * Une migration qui écrit doit savoir si le harness écoute : écrire pendant
 * qu'il tourne, c'est risquer qu'il écrase le fichier au prochain
 * enregistrement. Les quatre migrations posaient la même question avec le même
 * délai ; la réponse est ici, une fois.
 */

export const HARNESS = 'http://127.0.0.1:8787';

/**
 * Vrai quand le harness répond. Un délai de 900 ms suffit : la question porte
 * sur une machine locale, et une réponse plus lente vaut « il tourne ».
 */
export async function harnessAlive() {
  try {
    const response = await fetch(`${HARNESS}/api/version`, {
      signal: AbortSignal.timeout(900),
      headers: {
        'X-StarNet-Token': process.env.STARNET_API_TOKEN || 'sextant-dev-token',
      },
    });
    return response.ok;
  } catch {
    return false;
  }
}
