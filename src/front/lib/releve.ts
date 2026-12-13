/**
 * Une seule façon de lire un relevé cuit avec le build.
 *
 * Un site publié est statique : `GET /api/…` y rend la page elle-même, en
 * `200 text/html`, et un `response.json()` échoue avec un message technique à
 * l'écran. Les chiffres qu'un panneau montre vivent donc dans
 * `public/data/<nom>.json` : un script d'export les écrit, `vite build` copie
 * le dossier `public/` tel quel, et ce module les lit. Un panneau n'a pas sa
 * propre copie de cette lecture.
 */

import { probeServerPresence } from '../../mechanics/serverPresence.js';

/** Où le build dépose les relevés, dans le paquet publié. */
export const RELEVE_DIR = 'data';

/** What a panel says when the page is published without its server. */
export const PHRASE_SANS_SERVEUR =
  'Ce site est publié sans serveur : le registre local n’est pas ici, seules les valeurs cuites restent lisibles.';

/** The one sentence a failed request is allowed to show. */
export const PHRASE_SERVEUR_MUET =
  'Le serveur n’a pas répondu à cette demande. Réessayez quand il répond.';

/**
 * Ce que le cadre d'une caméra dit quand la page n'a pas de serveur pour le
 * servir : le motif, nommé, jamais un rectangle noir muet.
 */
export const PHRASE_IMAGES_SANS_SERVEUR =
  'Le catalogue /api/cctv/sources n’est pas servi : ce site est publié statique, sans serveur d’images. La source est donc nommée ici, sans image.';

/**
 * Ask the host once what it is. A static host answers `/health` with its own
 * JSON code, the application answers with the page; the probe memoises.
 */
export async function serveurAbsent(signal?: AbortSignal): Promise<boolean> {
  try {
    const answer = await probeServerPresence(signal ? { signal } : {});
    return answer.absent === true;
  } catch {
    return false;
  }
}

/**
 * Map a failure to a sentence a person can read: a parser message, an HTTP code
 * or a network error never reaches the screen.
 */
export function phraseErreur(failure: unknown): string {
  const text = String((failure as Error)?.message ?? failure ?? '').trim();
  const technique =
    /Unexpected token|not valid JSON|HTTP \d|Failed to |NetworkError|Load failed|aborted|ERR_/i.test(
      text,
    );
  return !text || technique ? PHRASE_SERVEUR_MUET : text;
}

/** Ce que la page dit quand un relevé n'est pas dans le build. */
export class ReleveAbsent extends Error {
  constructor(nom: string) {
    super(`Le relevé « ${nom} » manque à ce build.`);
    this.name = 'ReleveAbsent';
  }
}

/** L'adresse d'un relevé, sous la base du site. */
export function releveUrl(nom: string, base = '/'): string {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}${RELEVE_DIR}/${encodeURIComponent(nom)}.json`;
}

export type OptionsReleve = {
  fetchImpl?: typeof fetch;
  base?: string;
  signal?: AbortSignal;
};

/** L'adresse d'un relevé par son chemin, sans le dossier `data/`. */
export function releveCheminUrl(chemin: string, base = '/'): string {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}${RELEVE_DIR}/${chemin}.json`;
}

/**
 * Read one baked snapshot. A missing file, a page sent instead of JSON or a
 * network failure all raise `ReleveAbsent`, so the caller shows one sentence
 * and never a parser message.
 */
export async function lireReleve<T>(
  nom: string,
  options: OptionsReleve = {},
): Promise<T> {
  return lireReleveChemin<T>(nom, options);
}

/**
 * Read one baked snapshot by its path under `data/` — a paquet of a registry
 * lives in a folder, not in the flat `data/<nom>.json` namespace.
 */
export async function lireReleveChemin<T>(
  chemin: string,
  { fetchImpl = fetch, base = '/', signal }: OptionsReleve = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(releveCheminUrl(chemin, base), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch (failure) {
    if ((failure as Error)?.name === 'AbortError') throw failure;
    throw new ReleveAbsent(chemin);
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok || !body || typeof body !== 'object' || Array.isArray(body))
    throw new ReleveAbsent(chemin);
  return body as T;
}
