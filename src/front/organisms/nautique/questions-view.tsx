/**
 * Organisme : le jeu de questions annoté. Le comptage des questions hors
 * domaine se fait sur les données reçues, pas sur une constante écrite ici.
 */
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export function QuestionsView({ questions }: { questions: any[] }) {
  if (!questions.length) {
    return (
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Jeu de questions annoté</h2>
        <p className="text-sm text-muted-foreground">
          Le jeu de questions n’est pas encore écrit.
        </p>
      </section>
    );
  }
  const out = questions.filter((question) => question.scope === 'out').length;
  const rows = (filter: 'all' | 'in' | 'out') =>
    questions.filter(
      (q) => filter === 'all' || (filter === 'out' ? q.scope === 'out' : q.scope !== 'out'),
    );
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Jeu de questions annoté</h2>
      <p id="questions-summary" className="text-muted-foreground">
        {questions.length} questions, dont {out} hors domaine. Chaque question dit la réponse
        attendue et ce que le système doit faire. Le rapport de rejeu est écrit dans le dépôt.
      </p>
      <Tabs defaultValue="all" className="w-full">
        <TabsList className="h-auto min-h-11 w-full flex-wrap justify-start">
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
                        <Badge variant={question.scope === 'out' ? 'destructive' : 'secondary'}>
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
