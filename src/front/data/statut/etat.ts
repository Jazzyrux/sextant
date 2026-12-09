/**
 * Accès aux données de `/statut/` : les deux fichiers publiés par
 * `scripts/build-statut-data.mjs` et le sha de tête de `main`.
 *
 * Cette couche ne calcule rien et ne rend rien. Elle ne rend que des objets
 * bruts, ou une erreur lisible.
 */
export const DEPOT = 'Jazzyrux/sextant';

export type Endpoint = { methode?: string; chemin?: string; resume?: string };
export type Pays = { iso2?: string; nom?: string; atteint?: string; plafond?: string };
export type Maillon = { n?: number; fait?: boolean; fichiers?: { nom?: string }[] };
export type Fichier = { nom?: string; taille?: number };
export type Chaine = {
  iso?: string;
  nom?: string;
  atteint?: string | null;
  plafond_atteint?: string | null;
  affirmations?: number | null;
  maillons?: Maillon[];
  fichiers?: Fichier[];
};
export type Volume = { id?: string; titre?: string; notes?: number };
export type Workflow = { nom?: string; conclusion?: string; lien?: string; date?: string };
export type Source = {
  id?: string;
  nom?: string;
  type?: string;
  licence?: string;
  couverture?: string;
  autorite?: string;
  plafond?: string;
  iso2?: string;
};
export type Etat = {
  genere_le?: string;
  commit?: { sha?: string; court?: string; message?: string; date?: string; auteur?: string };
  api?: { titre?: string; version?: string; nombre?: number; lecture?: string; endpoints?: Endpoint[] };
  coffre?: {
    notes_total?: number;
    notes_racine?: number;
    apprentissages?: number;
    volumes?: Volume[];
    taches?: { total?: number; faites?: number };
  };
  chaines?: (Chaine | null)[];
  workflows?: Workflow[];
  sources?: {
    retenues?: Source[];
    ecartees?: Source[];
    pays?: Pays[];
    verifie_le?: string;
  };
};

async function lireJson(chemin: string) {
  const r = await fetch(`${chemin}${chemin.includes('?') ? '&' : '?'}t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** L'état publié. Un fichier incomplet est une erreur, pas un état vide. */
export async function lireEtat(): Promise<Etat> {
  const data = (await lireJson('./data/etat.json')) as Etat;
  if (!data || !data.commit) throw new Error('données incomplètes');
  return data;
}

/** Le sha de tête de `main` : d'abord l'API, sinon le fichier publié. */
export async function shaDeTete(): Promise<string | null> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`https://api.github.com/repos/${DEPOT}/commits/main`, {
      headers: { accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: ctl.signal,
    });
    clearTimeout(t);
    if (r.ok) {
      const j = await r.json();
      if (j && j.sha) return j.sha as string;
    }
  } catch {
    /* on passe au fichier publié */
  }
  try {
    const v = await lireJson('./data/version.json');
    return v && v.sha ? String(v.sha) : null;
  } catch {
    return null;
  }
}
