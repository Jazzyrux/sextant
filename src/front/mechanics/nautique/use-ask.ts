/**
 * Couche état du parcours nautique : la question tapée, l'indice, la réponse
 * courante et l'erreur. Le calcul lui-même est dans `ask.mjs`.
 */
import * as React from 'react';
import { askNautique, HINT_IDLE, HINT_TOO_SHORT, isTooShort } from './ask.mjs';

type AskOptions = { quiet?: boolean };

export function useAsk({ records, dataState }: { records: any[]; dataState: any }) {
  const [question, setQuestion] = React.useState('');
  const [hint, setHint] = React.useState(HINT_IDLE);
  const [result, setResult] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const lastQuestion = React.useRef<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const ask = React.useCallback(
    (raw: string, options: AskOptions = {}) => {
      const text = String(raw ?? '').trim();
      if (isTooShort(text)) {
        setHint(HINT_TOO_SHORT);
        inputRef.current?.focus();
        return;
      }
      setHint(HINT_IDLE);
      lastQuestion.current = text;
      if (!options.quiet) setPending(true);
      try {
        setResult(askNautique(text, { records, dataState }));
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

  /** Rejoue la dernière question avec les données qui viennent d'arriver. */
  const reask = React.useCallback(() => {
    const last = lastQuestion.current;
    if (last) ask(last, { quiet: true });
  }, [ask]);

  return { question, setQuestion, hint, result, error, pending, ask, reask, inputRef };
}
