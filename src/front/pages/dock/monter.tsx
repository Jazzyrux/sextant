import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { DockCommandes } from '../../organisms/dock/dock-commandes.tsx';

/**
 * Mount the command dock into a page anchor and return its teardown.
 *
 * The render is synchronous: `shellElements.js` holds `#location-search` and
 * the panel chrome measures the trays right after the views mount, and a test
 * reads the same DOM without waiting for a frame.
 */
export function monterDock(ancre: HTMLElement, pinia?: unknown): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<DockCommandes pinia={pinia} />));
  return () => root.unmount();
}
