/**
 * L'écran de contrôle `/statut/`, porté sur React + Tailwind + shadcn/ui.
 *
 * La page ne calcule aucun chiffre : elle lit `./data/etat.json`, produit par
 * `site/build.mjs`, et compare le sha publié au sha de tête de `main`. Un champ
 * absent s'affiche « inconnu » ou « — », jamais une valeur inventée.
 */
import * as React from 'react';
import { AlertCircleIcon, ExternalLinkIcon, RefreshCwIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/theme-toggle';

const DEPOT = 'Jazzyrux/sextant';
const INTERVALLE = 30_000;

type Mode = 'attente' | 'ok' | 'neuf' | 'alerte';

type Endpoint = { methode?: string; chemin?: string; resume?: string };
type Pays = { iso2?: string; nom?: string; atteint?: string; plafond?: string };
type Maillon = { n?: number; fait?: boolean; fichiers?: { nom?: string }[] };
type Fichier = { nom?: string; taille?: number };
type Chaine = {
  iso?: string;
  nom?: string;
  atteint?: string | null;
  plafond_atteint?: string | null;
  affirmations?: number | null;
  maillons?: Maillon[];
  fichiers?: Fichier[];
};
type Volume = { id?: string; titre?: string; notes?: number };
type Workflow = { nom?: string; conclusion?: string; lien?: string; date?: string };
type Source = {
  id?: string;
  nom?: string;
  type?: string;
  licence?: string;
  couverture?: string;
  autorite?: string;
  plafond?: string;
  iso2?: string;
};
type Etat = {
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

function quand(iso?: string | null) {
  if (!iso) return 'date inconnue';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'date inconnue';
  return date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function heure(date: Date) {
  return date.toLocaleTimeString('fr-FR', { hour12: false });
}

type Pastille = { variant: 'default' | 'secondary' | 'destructive'; label: string };

function pastille(valeur?: string): Pastille {
  const v = String(valeur || '').toLowerCase();
  if (['success', 'vert'].includes(v)) return { variant: 'default', label: valeur || 'inconnu' };
  if (['failure', 'rouge', 'timed_out', 'cancelled'].includes(v))
    return { variant: 'destructive', label: valeur || 'inconnu' };
  return { variant: 'secondary', label: valeur || 'inconnu' };
}

function StatutBadge({ valeur }: { valeur?: string }) {
  const p = pastille(valeur);
  return <Badge variant={p.variant}>{p.label}</Badge>;
}

/** Table large : le défilement reste dans la carte, la page ne déborde pas.
 *
 * Le conteneur du composant Table porte déjà `overflow-x-auto`. On ne
 * l'imbrique pas dans une ScrollArea : deux zones de défilement imbriquées
 * élargissaient la page à 390 px. La ScrollArea sert plus bas aux listes de
 * fichiers, où le défilement est vertical.
 */
function TableScroll({ children, minWidth = '44rem' }: { children: React.ReactNode; minWidth?: string }) {
  return (
    <div className="w-full max-w-full overflow-x-auto rounded-md border">
      <Table style={{ minWidth }}>{children}</Table>
    </div>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-titre`} className="mt-10 first:mt-0">
      <Separator className="mb-6" />
      <h2 id={`${id}-titre`} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function LienExterne({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="front-target inline-flex items-center gap-1 rounded-md px-2 font-medium underline underline-offset-4"
    >
      {children}
      <ExternalLinkIcon className="size-4" aria-hidden="true" />
    </a>
  );
}

function CommitCard({ commit }: { commit: Etat['commit'] }) {
  if (!commit) return <p className="text-sm text-muted-foreground">Commit non lisible.</p>;
  const lignes: [string, React.ReactNode][] = [
    ['sha', <code className="break-all font-mono">{commit.court || 'inconnu'}</code>],
    ['message', commit.message || '(sans message)'],
    ['date', quand(commit.date)],
    ['auteur', commit.auteur || 'inconnu'],
  ];
  return (
    <Card>
      <CardContent className="pt-6">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[7rem_1fr]">
          {lignes.map(([label, valeur]) => (
            <React.Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="m-0 break-words">{valeur}</dd>
            </React.Fragment>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

type PaysServi = { iso2: string; nom: string; atteint?: string | null; plafond: string };

function ApiSection({ api, pays }: { api?: Etat['api']; pays: PaysServi[] }) {
  if (!api || !api.nombre) {
    return <p className="text-sm text-muted-foreground">Contrat OpenAPI non lisible.</p>;
  }
  const endpoints = api.endpoints || [];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {api.titre || 'API'} {api.version ? `· version ${api.version}` : ''} ·{' '}
        <strong className="text-foreground">{api.nombre} endpoints</strong> · lus dans{' '}
        <code className="break-all">{api.lecture || 'inconnu'}</code>
      </p>
      <Tabs defaultValue="endpoints" className="w-full">
        <TabsList className="h-auto min-h-11 w-full flex-wrap justify-start">
          <TabsTrigger value="endpoints" className="front-target min-h-11 px-4">
            Endpoints
          </TabsTrigger>
          <TabsTrigger value="pays" className="front-target min-h-11 px-4">
            Pays servis
          </TabsTrigger>
        </TabsList>
        <TabsContent value="endpoints">
          <TableScroll minWidth="38rem">
            <TableHeader>
              <TableRow>
                <TableHead>Méthode</TableHead>
                <TableHead>Chemin</TableHead>
                <TableHead>Opération</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {endpoints.map((e, index) => (
                <TableRow key={`${e.methode}-${e.chemin}-${index}`}>
                  <TableCell className="font-mono">{e.methode || 'inconnu'}</TableCell>
                  <TableCell className="break-all font-mono">{e.chemin || 'inconnu'}</TableCell>
                  <TableCell>{e.resume || 'inconnu'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableScroll>
        </TabsContent>
        <TabsContent value="pays">
          <TableScroll minWidth="34rem">
            <TableHeader>
              <TableRow>
                <TableHead>ISO</TableHead>
                <TableHead>Pays</TableHead>
                <TableHead>État atteint</TableHead>
                <TableHead>Plafond</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pays.length ? (
                pays.map((p) => (
                  <TableRow key={p.iso2}>
                    <TableCell className="font-mono">{p.iso2 || 'inconnu'}</TableCell>
                    <TableCell>{p.nom || 'inconnu'}</TableCell>
                    <TableCell>
                      {p.atteint ? p.atteint : <em>aucun état atteint</em>}
                    </TableCell>
                    <TableCell>{p.plafond || 'non tranché'}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={4}>Aucun pays servi dans les chaînes.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </TableScroll>
          <p className="mt-2 text-sm text-muted-foreground">
            L’état atteint est celui des données. Un plafond n’est jamais dépassé, même si une
            source le laisse croire.
          </p>
        </TabsContent>
      </Tabs>
    </>
  );
}

function ChainesSection({ chaines }: { chaines?: (Chaine | null)[] }) {
  const list = (chaines || []).filter((c): c is Chaine => Boolean(c));
  if (!list.length) return <p className="text-sm text-muted-foreground">Aucune chaîne lisible.</p>;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {list.map((chaine) => {
        const maillons = chaine.maillons || [];
        const fichiers = chaine.fichiers || [];
        return (
          <Card key={chaine.iso || chaine.nom} className="min-w-0">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-sm">{chaine.iso || 'inconnu'}</span>
                <span>{chaine.nom || 'Pays sans nom'}</span>
                <StatutBadge valeur={chaine.atteint || 'aucun état atteint'} />
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {chaine.plafond_atteint ? (
                <p className="text-sm text-muted-foreground">
                  Plafond déclaré par le dossier : {chaine.plafond_atteint}
                </p>
              ) : null}
              {chaine.affirmations != null ? (
                <p className="text-sm text-muted-foreground">
                  {chaine.affirmations} affirmations dans le dossier.
                </p>
              ) : null}
              <TableScroll minWidth="26rem">
                <TableHeader>
                  <TableRow>
                    <TableHead>Maillon</TableHead>
                    <TableHead>État</TableHead>
                    <TableHead>Fichiers</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {maillons.length ? (
                    maillons.map((m) => (
                      <TableRow key={m.n}>
                        <TableCell className="font-mono">maillon {m.n ?? '?'}</TableCell>
                        <TableCell>
                          <StatutBadge
                            valeur={
                              !m.fait && !(m.fichiers || []).length
                                ? 'non commencé'
                                : m.fait
                                  ? 'fait'
                                  : 'en cours'
                            }
                          />
                        </TableCell>
                        <TableCell className="break-words">
                          {m.fichiers?.length
                            ? m.fichiers.map((f) => f.nom).join(', ')
                            : 'aucun fichier'}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3}>Aucun maillon déclaré.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </TableScroll>
              <div>
                <p className="text-sm text-muted-foreground">
                  Fichiers présents ({fichiers.length}) :
                </p>
                <ScrollArea className="mt-1 h-40 w-full rounded-md border p-2">
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {fichiers.length ? (
                    fichiers.map((f) => (
                      <li key={f.nom} className="break-words">
                        <code>{f.nom || 'fichier sans nom'}</code>
                        {Number.isFinite(f.taille)
                          ? ` · ${Math.round(Number(f.taille) / 102.4) / 10} Ko`
                          : ' · taille inconnue'}
                      </li>
                    ))
                  ) : (
                    <li>aucun fichier</li>
                  )}
                </ul>
                </ScrollArea>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function CoffreSection({ coffre }: { coffre?: Etat['coffre'] }) {
  if (!coffre) return <p className="text-sm text-muted-foreground">Coffre non lisible.</p>;
  const volumes = coffre.volumes || [];
  const taches = coffre.taches || {};
  return (
    <>
      <TableScroll minWidth="30rem">
        <TableHeader>
          <TableRow>
            <TableHead>Vol.</TableHead>
            <TableHead>Titre</TableHead>
            <TableHead>Notes</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {volumes.length ? (
            volumes.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono">{v.id || 'inconnu'}</TableCell>
                <TableCell>{v.titre || 'inconnu'}</TableCell>
                <TableCell>{Number.isFinite(v.notes) ? v.notes : 'inconnu'}</TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={3}>Aucun volume lisible.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </TableScroll>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-foreground">notes</dt>
        <dd className="m-0 break-words">
          <strong>{coffre.notes_total ?? 'inconnu'}</strong> dans les volumes
          {coffre.notes_racine ? ` · ${coffre.notes_racine} à la racine du coffre` : ''}
        </dd>
        <dt className="text-muted-foreground">tâches</dt>
        <dd className="m-0 break-words">
          <strong>{taches.total ?? 'inconnu'}</strong> tâches globales
          {taches.faites != null ? ` · ${taches.faites} cochées` : ''}
        </dd>
        <dt className="text-muted-foreground">apprent.</dt>
        <dd className="m-0 break-words">
          <strong>{coffre.apprentissages ?? 'inconnu'}</strong> entrées d’apprentissage
        </dd>
      </dl>
    </>
  );
}

function WorkflowsSection({ workflows }: { workflows?: Workflow[] }) {
  if (!workflows || !workflows.length) {
    return <p className="text-sm text-muted-foreground">État des workflows indisponible pour le moment.</p>;
  }
  return (
    <>
      <TableScroll minWidth="38rem">
        <TableHeader>
          <TableRow>
            <TableHead>Workflow</TableHead>
            <TableHead>État</TableHead>
            <TableHead>Lien</TableHead>
            <TableHead>Passage</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {workflows.map((w) => (
            <TableRow key={`${w.nom}-${w.date || ''}`}>
              <TableCell>{w.nom || 'inconnu'}</TableCell>
              <TableCell>
                <StatutBadge valeur={w.conclusion} />
              </TableCell>
              <TableCell>
                {w.lien ? (
                  <LienExterne href={w.lien}>dernier passage</LienExterne>
                ) : (
                  '—'
                )}
              </TableCell>
              <TableCell>{quand(w.date)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </TableScroll>
      <p className="text-sm text-muted-foreground">
        Le lien mène au dernier passage sur <code>main</code>. Le dépôt est privé : le lien
        s’ouvre pour les membres.
      </p>
    </>
  );
}

function SourcesSection({ sources }: { sources?: Etat['sources'] }) {
  if (!sources) return <p className="text-sm text-muted-foreground">Liste des sources non lisible.</p>;
  const retenues = sources.retenues || [];
  const ecartees = sources.ecartees || [];
  const pays = sources.pays || [];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">{retenues.length} couches retenues</strong>,{' '}
        {ecartees.length} écartées · lues dans <code>data/sources/layers.json</code>
        {sources.verifie_le ? ` · vérifiées le ${quand(sources.verifie_le)}` : ''}
      </p>
      <Tabs defaultValue="couches" className="w-full">
        <TabsList className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="couches" className="front-target min-h-11 px-4">
            Couches retenues
          </TabsTrigger>
          <TabsTrigger value="pays" className="front-target px-4">
            Plafonds par pays
          </TabsTrigger>
        </TabsList>
        <TabsContent value="couches">
          <TableScroll minWidth="44rem">
            <TableHeader>
              <TableRow>
                <TableHead>Id</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Licence</TableHead>
                <TableHead>Couverture</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {retenues.length ? (
                retenues.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-mono">{l.id || 'inconnu'}</TableCell>
                    <TableCell>{l.nom || 'inconnu'}</TableCell>
                    <TableCell>{l.type || 'inconnu'}</TableCell>
                    <TableCell>{l.licence || 'inconnu'}</TableCell>
                    <TableCell>{l.couverture || 'inconnu'}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={5}>Aucune couche retenue.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </TableScroll>
        </TabsContent>
        <TabsContent value="pays">
          <TableScroll minWidth="34rem">
            <TableHeader>
              <TableRow>
                <TableHead>ISO</TableHead>
                <TableHead>Pays</TableHead>
                <TableHead>Autorité</TableHead>
                <TableHead>Plafond</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pays.length ? (
                pays.map((p) => (
                  <TableRow key={p.iso2}>
                    <TableCell className="font-mono">{p.iso2 || 'inconnu'}</TableCell>
                    <TableCell>{p.nom || 'inconnu'}</TableCell>
                    <TableCell>{p.autorite || '—'}</TableCell>
                    <TableCell>{p.plafond || 'non tranché'}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={4}>Aucun plafond par pays déclaré.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </TableScroll>
        </TabsContent>
      </Tabs>
    </>
  );
}

async function lireJson(chemin: string) {
  const r = await fetch(`${chemin}${chemin.includes('?') ? '&' : '?'}t=${Date.now()}`, {
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function shaDeTete(): Promise<string | null> {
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

export function App() {
  const [etat, setEtat] = React.useState<Etat | null>(null);
  const [mode, setMode] = React.useState<Mode>('attente');
  const [texte, setTexte] = React.useState('connexion…');
  const [dernierSucces, setDernierSucces] = React.useState<Date | null>(null);
  const [erreur, setErreur] = React.useState<string | null>(null);
  const [chargement, setChargement] = React.useState(false);
  const sha = React.useRef<string | null>(null);
  const etatRef = React.useRef<Etat | null>(null);
  const succesRef = React.useRef<Date | null>(null);

  const charger = React.useCallback(async () => {
    setChargement(true);
    try {
      const data = (await lireJson('./data/etat.json')) as Etat;
      if (!data || !data.commit) throw new Error('données incomplètes');
      setEtat(data);
      etatRef.current = data;
      sha.current = data.commit.sha || null;
      const maintenant = new Date();
      setDernierSucces(maintenant);
      succesRef.current = maintenant;
      setErreur(null);
      setMode('ok');
      setTexte(`à jour · ${heure(maintenant)}`);
    } catch (e) {
      // On garde les dernières données affichées, jamais de page blanche.
      if (!etatRef.current) {
        const message = e instanceof Error ? e.message : String(e);
        setErreur(
          `Les données ne sont pas joignables (${message}). La page réessaie seule toutes les 30 s.`,
        );
        setMode('alerte');
        setTexte('connexion impossible');
      } else {
        setMode('alerte');
        setTexte(`hors ligne · dernier succès ${heure(succesRef.current || new Date())}`);
      }
    } finally {
      setChargement(false);
    }
  }, []);

  const sonder = React.useCallback(async () => {
    if (!etatRef.current) {
      await charger();
      return;
    }
    const tete = await shaDeTete();
    if (!tete) {
      setMode('alerte');
      setTexte(`hors ligne · dernier succès ${heure(succesRef.current || new Date())}`);
      return;
    }
    if (sha.current && tete !== sha.current) {
      setMode('neuf');
      setTexte(`nouvelle version · ${heure(new Date())}`);
      await charger();
    } else if (!sha.current) {
      await charger();
    } else {
      const maintenant = new Date();
      succesRef.current = maintenant;
      setDernierSucces(maintenant);
      setMode('ok');
      setTexte(`à jour · ${heure(maintenant)}`);
    }
  }, [charger]);

  React.useEffect(() => {
    void charger();
    const timer = window.setInterval(() => {
      if (!document.hidden) void sonder();
    }, INTERVALLE);
    const onVisible = () => {
      if (!document.hidden) void sonder();
    };
    const onOnline = () => void sonder();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [charger, sonder]);

  const pays: PaysServi[] = ((etat?.sources?.pays as Pays[]) || [])
    .map((p) => ({
      iso2: p.iso2 || 'inconnu',
      nom: p.nom || 'inconnu',
      atteint: null,
      plafond: p.plafond || 'non tranché',
    }))
    .map((p) => {
      const chaine = (etat?.chaines || []).find((c) => c && c.iso === p.iso2);
      return { ...p, atteint: chaine?.atteint ?? null, nom: chaine?.nom || p.nom };
    });
  // Une chaîne sans plafond déclaré garde « non tranché ».
  const paysServis: PaysServi[] = ((etat?.chaines || []).filter(Boolean) as Chaine[]).map((c) => {
    const declaration = pays.find((p) => p.iso2 === c.iso);
    return {
      iso2: c.iso || 'inconnu',
      nom: c.nom || 'inconnu',
      atteint: c.atteint ?? null,
      plafond: declaration?.plafond || 'non tranché',
    };
  });

  const pastilleMode: Pastille =
    mode === 'ok'
      ? { variant: 'default', label: texte }
      : mode === 'neuf'
        ? { variant: 'secondary', label: texte }
        : mode === 'alerte'
          ? { variant: 'destructive', label: texte }
          : { variant: 'secondary', label: texte };

  return (
    <TooltipProvider delayDuration={200}>
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6 sm:px-6">
        <header>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            ATLAS / Sextant
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            État réel du projet
          </h1>
          <p className="mt-1 text-muted-foreground">
            Ce qui est déployé aujourd’hui, et rien de plus. Lecture seule.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Badge
              role="status"
              aria-live="polite"
              variant={pastilleMode.variant}
              className="front-target px-3 py-1 text-sm"
            >
              {texte}
            </Badge>
            {etat?.commit?.court ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="front-target inline-flex items-center rounded-md border px-3 text-sm text-muted-foreground">
                    version publiée : <code className="ml-1 font-mono">{etat.commit.court}</code>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Commit dont les données sont affichées.</TooltipContent>
              </Tooltip>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="front-target"
                    aria-label="Relire l’état publié"
                    disabled={chargement}
                    onClick={() => void charger()}
                  >
                    <RefreshCwIcon aria-hidden="true" className={chargement ? 'animate-spin' : ''} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Relire l’état publié maintenant.</TooltipContent>
              </Tooltip>
              <ThemeToggle />
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Dernier succès : {dernierSucces ? heure(dernierSucces) : 'inconnu'}
          </p>
        </header>

        {erreur ? (
          <Alert variant="destructive" className="mt-6">
            <AlertCircleIcon aria-hidden="true" />
            <AlertTitle>Données indisponibles</AlertTitle>
            <AlertDescription>
              <p>{erreur}</p>
              <Button
                type="button"
                variant="outline"
                className="front-target mt-3"
                onClick={() => void charger()}
              >
                Réessayer
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        <main id="main" className="mt-8">
          <Section id="s-commit" title="Dernier commit de main">
            <CommitCard commit={etat?.commit} />
          </Section>

          <Section id="s-api" title="API des registres">
            <ApiSection api={etat?.api} pays={paysServis} />
          </Section>

          <Section id="s-chain" title="Chaînes pays">
            <ChainesSection chaines={etat?.chaines} />
          </Section>

          <Section id="s-vault" title="Coffre Obsidian">
            <CoffreSection coffre={etat?.coffre} />
          </Section>

          <Section id="s-wf" title="Workflows GitHub Actions">
            <WorkflowsSection workflows={etat?.workflows} />
          </Section>

          <Section id="s-src" title="Sources mondiales retenues">
            <SourcesSection sources={etat?.sources} />
          </Section>
        </main>

        <footer className="mt-12 border-t pt-4 text-xs text-muted-foreground">
          <p>
            Page statique + une petite fonction serveur. Aucun jeton dans cette page. Les données
            viennent du dépôt <code>{DEPOT}</code>, branche <code>main</code>.
          </p>
          {etat ? (
            <p className="mt-1">
              Données assemblées le {quand(etat.genere_le)} · commit{' '}
              {etat.commit?.court || '?'}.
            </p>
          ) : null}
        </footer>
      </div>
    </TooltipProvider>
  );
}
