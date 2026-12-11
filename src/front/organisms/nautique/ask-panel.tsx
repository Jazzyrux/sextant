/**
 * Organisme :« La question ». Le formulaire, les exemples, la ligne de source
 * et la zone de réponse. Il reçoit l'état, il ne le crée pas.
 */
import type * as React from 'react';
import { Loader2Icon } from 'lucide-react';
import { AskForm } from '@/molecules/ask-form';
import { DataSourceLine } from '@/molecules/data-source-line';
import { ExampleQuestions } from '@/molecules/example-questions';
import { Answer } from './answer';
import { ErrorPanel } from './error-panel';

export function AskPanel({
  question,
  onQuestion,
  onAsk,
  hint,
  dataSource,
  pending,
  result,
  error,
  inputRef,
}: {
  question: string;
  onQuestion: (value: string) => void;
  onAsk: (raw: string) => void;
  hint: string;
  dataSource: string;
  pending: boolean;
  result: any;
  error: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">La question</h2>
      <AskForm
        value={question}
        onChange={onQuestion}
        onSubmit={() => onAsk(question)}
        hint={hint}
        inputRef={inputRef}
      />
      <ExampleQuestions
        onPick={(example) => {
          onQuestion(example);
          onAsk(example);
        }}
      />
      <DataSourceLine line={dataSource} />
      <div id="result" aria-live="polite" aria-atomic="false">
        {pending ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            Calcul de la réponse à partir des données chargées…
          </p>
        ) : null}
        {error ? <ErrorPanel message={error} /> : null}
        {!pending && result ? <Answer result={result} /> : null}
        {!pending && !result && !error ? (
          <p className="mt-6 text-sm text-muted-foreground">
            Aucune réponse pour l’instant : posez une question pour lire l’extrait daté.
          </p>
        ) : null}
      </div>
    </div>
  );
}
