import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PanneauStreetLevel } from '../../organisms/rails/panneaux/street-level.tsx';

/**
 * Mount the Street Level panel body into an anchor and return its teardown.
 *
 * The render is synchronous: StreetLevelControls binds `#sl-status`, the
 * viewer host and the EXPAND button by id right after the views mount.
 */
export function monterStreetLevel(
  ancre: HTMLElement,
  pinia?: unknown,
): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<PanneauStreetLevel pinia={pinia} />));
  return () => root.unmount();
}
