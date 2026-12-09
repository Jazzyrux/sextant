/**
 * Les vues fixes du parcours nautique : périmètre, catalogue, questions et
 * historique. Le contenu vient de `states.js`, `catalogue.js`, `questions.js`
 * et du moteur ; rien n'est écrit en double ici.
 */
import * as React from 'react';
import { answerNauticalQuestion } from '../../nautique/engine';
import { REGISTER_FIXTURE } from '../../nautique/register-fixture';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CorrectionsBlock, HistoryBlock } from './answer';
import { formatDate, stateVariant } from './format';

const HISTORY_QUESTION = 'Compare la réponse d’hier et celle d’aujourd’hui pour le Batavia.';
const CORRECTION_QUESTIONS = [
  'Quelle correction a touché le lien navire-société ?',
  'Quelle correction a touché l’affirmation sur le registre ASIC ?',
];

export function PerimeterView({ domain }: { domain: any }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Périmètre du domaine</h2>
      <p className="text-muted-foreground">
        Le domaine est borné. Une question hors de ce périmètre reçoit un refus explicite, jamais
        une réponse présentée comme validée.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ce que le domaine traite</CardTitle>
          </CardHeader>
          <CardContent>
            <ul id="handles-full" className="list-disc space-y-2 pl-5 text-sm">
              {(domain.handles || []).map((item: string) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ce qu’il ne traite pas</CardTitle>
          </CardHeader>
          <CardContent>
            <ul id="rejects-full" className="list-disc space-y-2 pl-5 text-sm">
              {(domain.rejects || []).map((item: string) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Limites connues du moteur</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul id="perimeter-limits" className="list-disc space-y-2 pl-5 text-sm">
            {(domain.limits || []).map((item: string) => (
              <li key={item} className="break-words">
                {item}
              </li>
            ))}
          </ul>
          <p id="perimeter-limit" className="text-sm text-muted-foreground">
            Le dossier chain/AU documente le registre ASIC, mais le jeu de données n’est pas
            installé. Le domaine dit « inconnu » pour tout lien non prouvé, et ne transforme jamais
            une fixture en donnée réelle.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}

export function CatalogueView({ capabilities }: { capabilities: any[] }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Catalogue du premier domaine</h2>
      <p className="text-muted-foreground">
        Chaque capacité garde son statut réel. Un statut ne monte que sur une preuve, jamais sur une
        intention.
      </p>
      {capabilities.length ? (
        <div id="catalogue-list" className="grid gap-4 md:grid-cols-2">
          {capabilities.map((capability) => (
            <Card key={capability.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <CardTitle className="text-base">
                    {capability.label || capability.id || 'Capacité'}
                  </CardTitle>
                  <Badge variant={stateVariant(capability.status)}>
                    {capability.status || 'inconnu'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {capability.limits ? (
                  <p className="break-words">Limites : {capability.limits}</p>
                ) : null}
                {capability.proof ? (
                  <p className="break-words text-muted-foreground">Preuve : {capability.proof}</p>
                ) : null}
                {capability.preuveManquante ? (
                  <p className="break-words text-muted-foreground">
                    Preuve manquante : {capability.preuveManquante}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Le catalogue n’est pas encore écrit.</p>
      )}
    </section>
  );
}

export function QuestionsView({ questions }: { questions: any[] }) {
  if (!questions.length) {
    return (
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Jeu de questions annoté</h2>
        <p className="text-sm text-muted-foreground">Le jeu de questions n’est pas encore écrit.</p>
      </section>
    );
  }
  const out = questions.filter((question) => question.scope === 'out').length;
  const rows = (filter: 'all' | 'in' | 'out') =>
    questions.filter((q) => filter === 'all' || (filter === 'out' ? q.scope === 'out' : q.scope !== 'out'));
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Jeu de questions annoté</h2>
      <p id="questions-summary" className="text-muted-foreground">
        {questions.length} questions, dont {out} hors domaine. Chaque question dit la réponse
        attendue et ce que le système doit faire. Le rapport de rejeu est écrit dans le dépôt.
      </p>
      <Tabs defaultValue="all" className="w-full">
        <TabsList className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="all" className="front-target px-4">
            Toutes ({questions.length})
          </TabsTrigger>
          <TabsTrigger value="in" className="front-target px-4">
            Dans le domaine ({questions.length - out})
          </TabsTrigger>
          <TabsTrigger value="out" className="front-target px-4">
            Hors domaine ({out})
          </TabsTrigger>
        </TabsList>
        {(['all', 'in', 'out'] as const).map((filter) => (
          <TabsContent key={filter} value={filter}>
            <ol id={filter === 'all' ? 'questions-list' : undefined} className="space-y-3">
              {rows(filter).map((question) => (
                <li key={question.id}>
                  <Card>
                    <CardHeader>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={question.scope === 'out' ? 'destructive' : 'secondary'}
                        >
                          {question.scope === 'out' ? 'hors domaine' : 'dans le domaine'}
                        </Badge>
                        {question.expected?.verdict ? (
                          <Badge variant="outline">
                            verdict attendu : {question.expected.verdict}
                          </Badge>
                        ) : null}
                        <span className="font-mono text-xs text-muted-foreground">
                          {question.id}
                        </span>
                      </div>
                      <CardTitle className="mt-1 text-base leading-snug break-words">
                        {question.question || question.id || 'Question'}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[13rem_1fr]">
                        <dt className="text-muted-foreground">Ce que le système doit faire</dt>
                        <dd className="m-0 break-words">{question.mustDo || 'inconnu'}</dd>
                        <dt className="text-muted-foreground">Pourquoi</dt>
                        <dd className="m-0 break-words">{question.why || 'inconnu'}</dd>
                      </dl>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ol>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}

export function HistoryView({
  records,
  dataState,
}: {
  records: any[];
  dataState: any;
}) {
  const { result, corrections, error } = React.useMemo(() => {
    const options = { records, register: REGISTER_FIXTURE, dataState };
    try {
      const historyResult = answerNauticalQuestion(HISTORY_QUESTION, options);
      const seen = new Set<string>();
      const list: any[] = [];
      for (const question of CORRECTION_QUESTIONS) {
        let found: any;
        try {
          found = answerNauticalQuestion(question, options);
        } catch {
          found = null;
        }
        for (const correction of found?.corrections ?? []) {
          if (seen.has(correction.id)) continue;
          seen.add(correction.id);
          list.push(correction);
        }
      }
      return { result: historyResult, corrections: list, error: null as string | null };
    } catch (e) {
      return {
        result: null,
        corrections: [] as any[],
        error: e instanceof Error ? e.message : String(e),
      };
    }
  }, [records, dataState]);

  if (error) {
    return (
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Historique d’une réponse</h2>
        <p className="text-sm text-muted-foreground">Historique indisponible : {error}</p>
      </section>
    );
  }
  if (!result?.history) {
    return (
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Historique d’une réponse</h2>
        <p className="text-sm text-muted-foreground">
          Aucun historique daté n’est disponible pour cette question.
        </p>
      </section>
    );
  }
  return (
    <section id="history-content" className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Historique d’une réponse</h2>
      <p className="text-muted-foreground">
        Une réponse passée et une réponse actuelle peuvent différer. Cette vue montre les deux
        versions datées, puis les corrections de registre. Une copie de la même origine n’est jamais
        une confirmation indépendante.
      </p>
      <HistoryBlock history={result.history} />
      <p className="text-sm text-muted-foreground">
        La réponse actuelle du moteur date du {formatDate(result.answerDate) ?? 'inconnu'}. La donnée
        qu’elle utilise date du {formatDate(result.dataDate) ?? 'inconnu'}.
      </p>
      <Separator />
      <CorrectionsBlock corrections={corrections} />
      {corrections.length ? null : (
        <p className="text-sm text-muted-foreground">
          Aucune correction de registre n’est enregistrée.
        </p>
      )}
    </section>
  );
}
