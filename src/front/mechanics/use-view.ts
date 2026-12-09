/**
 * Couche état du routeur : la vue se lit dans le hash et suit `hashchange`.
 * Le parsing lui-même est dans `router.mjs`.
 */
import * as React from 'react';
import { parseView } from './router.mjs';

export function useView<T extends string>(views: readonly T[], fallback: T): T {
  const [view, setView] = React.useState<T>(() =>
    parseView(window.location.hash, views, fallback),
  );

  React.useEffect(() => {
    const onHash = () => setView(parseView(window.location.hash, views, fallback));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // `views` is a module constant: the listener is installed once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return view;
}
