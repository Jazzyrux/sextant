/**
 * Le parcours nautique W01/W02, porté sur React + Tailwind + shadcn/ui.
 *
 * `engine.js`, `catalogue.js`, `questions.js`, `states.js` et la fixture ne
 * changent pas : cette page ne calcule aucune réponse, elle rend celle du
 * moteur et nomme ce qui reste inconnu.
 */
import * as React from 'react';
import { BookOpenIcon, CompassIcon, ExternalLinkIcon, Loader2Icon, SearchIcon } from 'lucide-react';
import extract from '../../../data/nautique/australia-wrecks.json';
import { answerNauticalQuestion } from '../../nautique/engine';
import { CAPABILITIES } from '../../nautique/catalogue';
import { QUESTIONS } from '../../nautique/questions';
import { DOMAIN, STATES } from '../../nautique/states';
import { REGISTER_FIXTURE } from '../../nautique/register-fixture';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ThemeToggle } from '@/components/theme-toggle';
import { ErrorPanel, Result } from './answer';
import { formatDate, TARGET } from './format';
import { CatalogueView, HistoryView, PerimeterView, QuestionsView } from './static-views';

const VIEWS = ['parcours', 'historique', 'perimetre', 'catalogue', 'questions'] as const;
type ViewName = (typeof VIEWS)[number];
const VIEW_LABELS: Record<ViewName, string> = {
  parcours: 'Parcours',
  historique: 'Historique',
  perimetre: 'Périmètre',
  catalogue: 'Catalogue',
  questions: 'Questions',
};

const LIVE_TIMEOUT_MS = 20_000;

const EXTRACT_RECORDS: any[] = Array.isArray((extract as any).records) ? (extract as any).records : [];
const EXTRACT_STATE = Object.freeze({
  mode: 'extract',
  label: 'extrait réel Wikidata daté',
  fetchedAt: typeof (extract as any).retrievedAt === 'string' ? (extract as any).retrievedAt : null,
});

const EXAMPLES = [
  'Le Batavia est-il lié à une société australienne enregistrée ?',
  'Que dit le registre sur l’épave du Dunbar ?',
  'Parle-moi de l’épave du HMAS Sydney.',
  'Quel temps fait-il à Sydney ?',
];

function isRecord(value: any): boolean {
  return (
    value &&
    typeof value.id === 'string' &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lon)
  );
}

function currentView(): ViewName {
  const name = window.location.hash.replace(/^#\/?/, '');
  return (VIEWS as readonly string[]).includes(name) ? (name as ViewName) : 'parcours';
}

function LegendDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="front-target w-full sm:w-auto">
          <BookOpenIcon aria-hidden="true" />
          Comment lire la réponse
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Comment lire la réponse</DialogTitle>
          <DialogDescription>
            Chaque mot de cette page a un sens vérifiable.
          </DialogDescription>
        </DialogHeader>
        <dl className="space-y-3 text-sm">
          <div>
            <dt className="font-medium">États</dt>
            <dd className="text-muted-foreground">{STATES.join(' · ')}</dd>
          </div>
          <div>
            <dt className="font-medium">Droits</dt>
            <dd className="text-muted-foreground">
              Accès public, redistribution et apprentissage sont trois questions séparées. Une
              valeur dont la redistribution n’est pas établie est masquée ; sa provenance reste
              visible.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Inconnu</dt>
            <dd className="text-muted-foreground">
              « inconnu » est une réponse. Elle dit ce qu’il faudrait pour connaître la valeur.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Fixture</dt>
            <dd className="text-muted-foreground">
              Une fixture prouve un comportement, jamais une performance réelle. Les ACN affichés
              sont fictifs, même si leur contrôle mod 10 est réel.
            </dd>
          </div>
        </dl>
      </DialogContent>
    </Dialog>
  );
}

export function App() {
  const [view, setView] = React.useState<ViewName>(() => currentView());
  const [records, setRecords] = React.useState<any[]>(EXTRACT_RECORDS);
  const [dataState, setDataState] = React.useState<any>(EXTRACT_STATE);
  const [liveError, setLiveError] = React.useState<string | null>(null);
  const [liveLoading, setLiveLoading] = React.useState(true);
  const [question, setQuestion] = React.useState('');
  const [hint, setHint] = React.useState(
    'Une seule question à la fois. Le domaine répond sur les navires des eaux australiennes et sur le registre australien.',
  );
  const [result, setResult] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const lastQuestion = React.useRef<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const ask = React.useCallback(
    (raw: string, options: { quiet?: boolean } = {}) => {
      const text = String(raw ?? '').trim();
      if (text.length < 3) {
        setHint('Écrivez une question d’au moins 3 caractères. Rien n’est envoyé.');
        inputRef.current?.focus();
        return;
      }
      setHint(
        'Une seule question à la fois. Le domaine répond sur les navires des eaux australiennes et sur le registre australien.',
      );
      lastQuestion.current = text;
      if (!options.quiet) setPending(true);
      try {
        const answer = answerNauticalQuestion(text, {
          records,
          register: REGISTER_FIXTURE,
          dataState,
        });
        setResult(answer);
        setError(null);
      } catch (e) {
        setResult(null);
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setPending(false);
      }
    },
    [records, dataState],
  );

  React.useEffect(() => {
    const onHash = () => setView(currentView());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIVE_TIMEOUT_MS);
    (async () => {
      try {
        const response = await fetch('/api/shipwrecks', {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        const live = Array.isArray(payload?.records) ? payload.records.filter(isRecord) : [];
        if (!live.length) throw new Error('aucun enregistrement utilisable');
        if (cancelled) return;
        setRecords(live);
        setDataState({
          mode: 'live',
          label: '/api/shipwrecks en direct',
          fetchedAt: Number.isFinite(payload.fetchedAt)
            ? new Date(payload.fetchedAt).toISOString()
            : null,
        });
        setLiveError(null);
      } catch (e) {
        if (cancelled) return;
        setLiveError(
          controller.signal.aborted
            ? 'délai dépassé'
            : e instanceof Error
              ? e.message
              : 'erreur',
        );
        setDataState(EXTRACT_STATE);
        setRecords(EXTRACT_RECORDS);
      } finally {
        clearTimeout(timer);
        if (cancelled) return;
        setLiveLoading(false);
        if (lastQuestion.current) ask(lastQuestion.current, { quiet: true });
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
    // `ask` is intentionally read once at boot; a later ask reads the new data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dataSource = React.useMemo(() => {
    const parts: string[] = [];
    if (dataState.mode === 'live') {
      const date = formatDate(dataState.fetchedAt);
      parts.push(
        `Données : /api/shipwrecks en direct · ${records.length} enregistrements` +
          (date ? ` · relevé du ${date}` : ' · date de relevé inconnue') +
          '.',
      );
    } else {
      const date = formatDate(dataState.fetchedAt);
      parts.push(
        `Données : extrait réel Wikidata` +
          (date ? ` du ${date}` : '') +
          ` · ${records.length} enregistrements · licence ${(extract as any).license ?? 'inconnue'}.`,
      );
    }
    if (liveLoading) parts.push('Route /api/shipwrecks : chargement en cours.');
    else if (liveError)
      parts.push(
        `Route /api/shipwrecks indisponible (${liveError}) : l’extrait daté est utilisé.`,
      );
    return parts.join(' ');
  }, [dataState, records.length, liveLoading, liveError]);

  const extractMeta = React.useMemo(() => {
    const date = formatDate((extract as any).retrievedAt);
    return `Extrait : ${EXTRACT_RECORDS.length} enregistrements · relevé du ${date ?? 'inconnu'} · licence ${(extract as any).license ?? 'inconnue'} · source ${(extract as any).source ?? 'inconnue'}.`;
  }, []);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-dvh bg-background text-foreground">
        <header className="border-b">
          <div className="mx-auto w-full max-w-5xl px-4 pb-4 pt-6 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Sextant · domaine pilote · pays #6
                </p>
                <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                  <CompassIcon className="size-7 text-muted-foreground" aria-hidden="true" />
                  Nautique — Australie
                </h1>
              </div>
              <ThemeToggle />
            </div>
            <p className="mt-2 max-w-3xl text-muted-foreground">
              Posez une question bornée sur un navire des eaux australiennes. Vous recevez une
              réponse courte, puis la preuve de chaque affirmation décisive. Ce qui n’est pas prouvé
              est écrit « inconnu ».
            </p>
            <nav aria-label="Vues du parcours" className="mt-4 flex flex-wrap gap-1">
              {VIEWS.map((name) => (
                <a
                  key={name}
                  href={`#${name}`}
                  aria-current={view === name ? 'page' : undefined}
                  className={`front-target inline-flex items-center rounded-md px-3 text-sm font-medium ${
                    view === name
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  }`}
                >
                  {VIEW_LABELS[name]}
                </a>
              ))}
            </nav>
          </div>
        </header>

        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          <Alert role="note" className="mt-4">
            <AlertTitle>Fixtures visibles.</AlertTitle>
            <AlertDescription>
              Les données de registre affichées sont des fixtures. Une fixture prouve un
              comportement, jamais une performance réelle. Le dossier <code>chain/AU</code>{' '}
              documente le registre ASIC, mais le jeu de données n’est pas installé dans cette
              instance.
            </AlertDescription>
          </Alert>

          <section
            aria-labelledby="perimeter-strip-title"
            className="mt-6 rounded-lg border bg-card p-4 text-card-foreground"
          >
            <h2 id="perimeter-strip-title" className="text-base font-semibold">
              Périmètre, en permanence
            </h2>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <div>
                <h3 className="text-sm font-medium">Ce que le domaine traite</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
                  {DOMAIN.handles.slice(0, 2).map((item) => (
                    <li key={item} className="break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-sm font-medium">Ce qu’il ne traite pas</h3>
                <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
                  {DOMAIN.rejects.slice(0, 2).map((item) => (
                    <li key={item} className="break-words">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>

        <main id="main" className="mx-auto w-full max-w-5xl px-4 pb-16 pt-6 sm:px-6">
          {view === 'parcours' ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight">La question</h2>
                <form
                  id="ask-form"
                  noValidate
                  className="mt-3 space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    ask(question);
                  }}
                >
                  <Label htmlFor="ask-input">Votre question, en français</Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      ref={inputRef}
                      id="ask-input"
                      name="q"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      minLength={3}
                      maxLength={300}
                      aria-describedby="ask-hint"
                      placeholder="Ex. : le Batavia est-il lié à une société australienne enregistrée ?"
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      className="h-11"
                    />
                    <Button type="submit" className="front-target h-11 px-5">
                      <SearchIcon aria-hidden="true" />
                      Demander
                    </Button>
                  </div>
                  <p className="text-sm text-muted-foreground" id="ask-hint">
                    {hint}
                  </p>
                </form>

                <div className="mt-4 flex flex-wrap gap-2" aria-label="Questions d’exemple">
                  {EXAMPLES.map((example) => (
                    <Button
                      key={example}
                      type="button"
                      variant="outline"
                      className="front-target h-auto min-h-11 w-full max-w-full shrink items-start justify-start whitespace-normal text-left sm:w-auto"
                      onClick={() => {
                        setQuestion(example);
                        ask(example);
                      }}
                    >
                      {example}
                    </Button>
                  ))}
                </div>

                <p className="mt-4 text-sm text-muted-foreground" id="data-source" aria-live="polite">
                  {dataSource}
                </p>

                <div id="result" aria-live="polite" aria-atomic="false">
                  {pending ? (
                    <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                      Calcul de la réponse à partir des données chargées…
                    </p>
                  ) : null}
                  {error ? <ErrorPanel message={error} /> : null}
                  {!pending && result ? <Result result={result} /> : null}
                </div>
              </div>

              <aside aria-labelledby="aside-title" className="space-y-3">
                <Card>
                  <CardHeader>
                    <CardTitle id="aside-title" className="text-base">
                      Comment lire la réponse
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <div>
                      <p className="font-medium">États</p>
                      <p className="text-muted-foreground" id="states-legend">
                        {STATES.join(' · ')}
                      </p>
                    </div>
                    <Separator />
                    <div>
                      <p className="font-medium">Droits</p>
                      <p className="text-muted-foreground">
                        Accès public, redistribution et apprentissage sont trois questions
                        séparées. Une valeur dont la redistribution n’est pas établie est masquée ;
                        sa provenance reste visible.
                      </p>
                    </div>
                    <Separator />
                    <div>
                      <p className="font-medium">Inconnu</p>
                      <p className="text-muted-foreground">
                        « inconnu » est une réponse. Elle dit ce qu’il faudrait pour connaître la
                        valeur.
                      </p>
                    </div>
                    <LegendDialog />
                  </CardContent>
                </Card>
              </aside>
            </div>
          ) : null}

          {view === 'historique' ? (
            <HistoryView records={records} dataState={dataState} />
          ) : null}
          {view === 'perimetre' ? <PerimeterView domain={DOMAIN} /> : null}
          {view === 'catalogue' ? <CatalogueView capabilities={CAPABILITIES} /> : null}
          {view === 'questions' ? <QuestionsView questions={QUESTIONS} /> : null}
        </main>

        <footer className="border-t">
          <div className="mx-auto w-full max-w-5xl px-4 pb-10 pt-6 sm:px-6">
            <h2 className="text-base font-semibold">Sources et limites</h2>
            <p id="extract-meta" className="mt-2 text-sm text-muted-foreground">
              {extractMeta}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Les épaves viennent de la route <code>/api/shipwrecks</code> de l’application, ou, si
              elle ne répond pas, de l’extrait réel Wikidata daté ci-dessus. Le registre australien
              réel n’est pas installé : seule la fixture est affichée, et elle est marquée.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Une fixture prouve un comportement, jamais une performance réelle. Aucun chiffre n’est
              inventé : une donnée absente s’écrit « inconnu ».
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                className={TARGET}
                href="https://github.com/Jazzyrux/sextant"
                target="_blank"
                rel="noreferrer noopener"
              >
                <ExternalLinkIcon className="size-4" aria-hidden="true" />
                Code source
              </a>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="outline" className="front-target px-3">
                    ACN : fixture marquée
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  Les ACN affichés sont fictifs. Seul leur contrôle mod 10 est réel.
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}
