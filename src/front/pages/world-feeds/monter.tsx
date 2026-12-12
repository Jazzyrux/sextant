import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PanneauWorldFeeds } from '../../organisms/rails/panneaux/world-feeds.tsx';

/**
 * Mount the World Feeds panel body into its element and return its teardown.
 *
 * The anchor is the body (`.wf-panel`): the rail measures a panel's direct
 * children, so a wrapper would measure zero. The render is synchronous: the
 * panel's own controls are read by role right after the views mount, and a
 * test reads the same DOM without waiting for a frame.
 */
export function monterWorldFeeds(
  ancre: HTMLElement,
  pinia?: unknown,
): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<PanneauWorldFeeds pinia={pinia} />));
  return () => root.unmount();
}
