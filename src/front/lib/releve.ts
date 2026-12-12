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

/** Où le build dépose les relevés, dans le paquet publié. */
export const RELEVE_DIR = 'data';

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

/**
 * Read one baked snapshot. A missing file, a page sent instead of JSON or a
 * network failure all raise `ReleveAbsent`, so the caller shows one sentence
 * and never a parser message.
 */
export async function lireReleve<T>(
  nom: string,
  { fetchImpl = fetch, base = '/', signal }: OptionsReleve = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(releveUrl(nom, base), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch (failure) {
    if ((failure as Error)?.name === 'AbortError') throw failure;
    throw new ReleveAbsent(nom);
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok || !body || typeof body !== 'object' || Array.isArray(body))
    throw new ReleveAbsent(nom);
  return body as T;
}
