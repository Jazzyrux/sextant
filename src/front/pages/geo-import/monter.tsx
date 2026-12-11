import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { ImportGeo } from '../../organisms/rails/import-geo.tsx';

/**
 * Mount DISPLAY ▸ Import into an anchor and return its teardown.
 *
 * The render is synchronous: the file import binds `#geo-import-button` and
 * the picker by id right after the views mount.
 */
export function monterImportGeo(
  ancre: HTMLElement,
  pinia?: unknown,
): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<ImportGeo pinia={pinia} />));
  return () => root.unmount();
}
