import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { RailContexte } from '../../organisms/rails/rail-contexte.tsx';

/**
 * Mount the right rail into a page anchor and return its teardown.
 *
 * The render is synchronous: ContextControls binds `#global-context-flights-btn`
 * and the other controls by id right after the views mount, and a test reads
 * the same DOM without waiting for a frame.
 */
export function monterRailContexte(
  ancre: HTMLElement,
  pinia?: unknown,
): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<RailContexte pinia={pinia} />));
  return () => root.unmount();
}
