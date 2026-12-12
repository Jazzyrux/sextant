/**
 * Le point d'entrée unique des lectures de panneau.
 *
 * Un panneau ne doit pas décider seul si le serveur est là : la garde
 * `serverIsAbsent()` s'applique ici, avant tout départ. Sur un site publié sans
 * serveur, aucune requête ne part et l'appelant reçoit un refus nommé, avec la
 * phrase déjà écrite. Une réponse HTML à une lecture d'API vaut aussi « pas de
 * serveur » : la même règle que `/health`, appliquée au corps de la réponse.
 */

import { noteServerAbsent, presenceReady, serverIsAbsent } from '../mechanics/serverPresence.js';
import { PHRASE_SANS_SERVEUR, PHRASE_SERVEUR_MUET, phraseErreur } from '../front/lib/releve.ts';

/** Ce qu'une lecture rend : la donnée, ou un refus que le panneau peut dire. */
export type Lecture<T> =
  | { ok: true; data: T }
  | { ok: false; motif: 'sans-serveur' | 'echec'; phrase: string };

export type OptionsLecture = {
  init?: RequestInit;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
};

/** Une réponse est-elle une page, et non une donnée ? */
function estUnePage(type: string, texte: string): boolean {
  if (type.toLowerCase().includes('text/html')) return true;
  const tete = texte.trimStart().slice(0, 256).toLowerCase();
  return tete.startsWith('<!doctype') || tete.startsWith('<html');
}

/**
 * Lit une route `/api/…` pour un panneau. Sur un site sans serveur, rend le
 * refus `sans-serveur` sans toucher au réseau.
 */
export async function lireApi<T>(
  chemin: string,
  { init, signal, fetchImpl = globalThis.fetch }: OptionsLecture = {},
): Promise<Lecture<T>> {
  if (!chemin.startsWith('/api/'))
    return { ok: false, motif: 'echec', phrase: PHRASE_SERVEUR_MUET };
  // Wait for the one shared probe: a panel never leaves before the host
  // answered. If it says "no server", nothing goes out.
  await presenceReady();
  if (serverIsAbsent())
    return { ok: false, motif: 'sans-serveur', phrase: PHRASE_SANS_SERVEUR };
  if (typeof fetchImpl !== 'function')
    return { ok: false, motif: 'echec', phrase: PHRASE_SERVEUR_MUET };
  let response: Response;
  try {
    response = await fetchImpl(chemin, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...init,
      ...(signal ? { signal } : {}),
    });
  } catch (failure) {
    return {
      ok: false,
      motif: 'echec',
      phrase: (failure as Error)?.name === 'AbortError' ? '' : phraseErreur(failure),
    };
  }
  const type = response.headers?.get?.('content-type') ?? '';
  const texte = await response.text();
  // Une page à la place d'une donnée : l'hôte ne sert que le client.
  if (estUnePage(type, texte)) {
    noteServerAbsent('page reçue à la place d’une donnée');
    return { ok: false, motif: 'sans-serveur', phrase: PHRASE_SANS_SERVEUR };
  }
  if (!response.ok)
    return { ok: false, motif: 'echec', phrase: PHRASE_SERVEUR_MUET };
  try {
    return { ok: true, data: JSON.parse(texte) as T };
  } catch {
    return { ok: false, motif: 'echec', phrase: PHRASE_SERVEUR_MUET };
  }
}
