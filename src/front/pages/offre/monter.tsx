import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PanneauOffre } from '../../organisms/rails/panneaux/offre.tsx';

/**
 * Mount the offer panel's body into its element and return its teardown.
 *
 * The anchor is the body (`.offer-panel`): the rail measures a panel's direct
 * children, so a wrapper would measure zero. The render is synchronous, so the
 * plans are on screen in the same frame as the shell's.
 */
export function monterOffre(ancre: HTMLElement): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<PanneauOffre />));
  return () => root.unmount();
}
