import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CoquilleScene } from '../../organisms/coquille/coquille-scene.tsx';

/**
 * Mount the scene chrome into a page anchor and return its teardown.
 *
 * The render is synchronous (`flushSync`) so the chrome exists as soon as the
 * Vue view that owns the anchor has mounted: the owners that wire themselves
 * to `#title-bar`, `#top-center-actions` and the chips find them at once, and
 * a test that mounts the view reads the same DOM without waiting a frame.
 */
export function monterCoquille(
  ancre: HTMLElement,
  pinia?: unknown,
): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<CoquilleScene pinia={pinia} />));
  return () => root.unmount();
}
