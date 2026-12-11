import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PanneauCctv } from '../../organisms/rails/panneaux/cctv.tsx';

/**
 * Mount the CCTV panel body into an anchor and return its teardown.
 *
 * The render is synchronous: CctvControls binds `#cctv-enable-btn` and the
 * other controls by id right after the views mount.
 */
export function monterCctv(ancre: HTMLElement, pinia?: unknown): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<PanneauCctv pinia={pinia} />));
  return () => root.unmount();
}
