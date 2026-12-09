/**
 * Couche état du parcours nautique : la question tapée, l'indice, la réponse
 * courante et l'erreur. Les transitions sont dans `ask-state.mjs`, le calcul
 * dans `ask.mjs` : ce fichier ne fait que les brancher.
 */
import * as React from 'react';
import { askNautique, isTooShort, normalizeQuestion } from './ask.mjs';
import { ASK_INITIAL, askReducer } from './ask-state.mjs';

type AskOptions = { quiet?: boolean };

export function useAsk({ records, dataState }: { records: any[]; dataState: any }) {
  const [state, dispatch] = React.useReducer(askReducer, ASK_INITIAL);
  const lastQuestion = React.useRef<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const ask = React.useCallback(
    (raw: string, options: AskOptions = {}) => {
      const text = normalizeQuestion(raw);
      if (isTooShort(text)) {
        dispatch({ type: 'too-short' });
        inputRef.current?.focus();
        return;
      }
      lastQuestion.current = text;
      dispatch({ type: 'begin', quiet: options.quiet });
      try {
        dispatch({ type: 'ok', result: askNautique(text, { records, dataState }) });
      } catch (e) {
        dispatch({ type: 'fail', error: e instanceof Error ? e.message : String(e) });
      }
    },
    [records, dataState],
  );

  /** Rejoue la dernière question avec les données qui viennent d'arriver. */
  const reask = React.useCallback(() => {
    const last = lastQuestion.current;
    if (last) ask(last, { quiet: true });
  }, [ask]);

  const setQuestion = React.useCallback((text: string) => dispatch({ type: 'change', text }), []);

  return {
    question: state.question,
    setQuestion,
    hint: state.hint,
    result: state.result,
    error: state.error,
    pending: state.pending,
    ask,
    reask,
    inputRef,
  };
}
