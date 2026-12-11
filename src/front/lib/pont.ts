import * as React from 'react';
import { flushSync } from 'react-dom';

/**
 * Read a Pinia store from React.
 *
 * The owners keep publishing to the same stores the Vue views read; this hook
 * only re-renders the island when one of them changes. The re-render is
 * synchronous, like a Vue view's, so a test that publishes and then reads the
 * DOM sees the new markup without waiting for a frame.
 */
// One flush at a time: a publish that lands while the island is already
// rendering must not start a second synchronous render from inside the first.
let flushing = false;

// The subscription must exist as soon as the island commits: a panel mounts
// and its owner publishes in the same task, before passive effects run.
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

export function useMagasin<T extends object>(store: T): T {
  const [, setVersion] = React.useState(0);
  useIsomorphicLayoutEffect(() => {
    const stop = (store as unknown as {
      $subscribe: (fn: () => void, options: { flush: 'sync' }) => () => void;
    }).$subscribe(() => {
      if (flushing) return;
      flushing = true;
      try {
        flushSync(() => setVersion((version) => version + 1));
      } finally {
        flushing = false;
      }
    }, { flush: 'sync' });
    return stop;
  }, [store]);
  return store;
}

/**
 * Toggle classes on an element without owning its class attribute.
 *
 * Some chrome elements carry classes other code sets (a panel-avoid marker on
 * a chip). A React `className` would erase them on the next render, so the
 * island adds and removes only the names it owns.
 */
export function useClasses(
  ref: React.RefObject<HTMLElement | null>,
  classes: Record<string, boolean>,
): void {
  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    for (const [name, on] of Object.entries(classes))
      element.classList.toggle(name, Boolean(on));
  });
}
