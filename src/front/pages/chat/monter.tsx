import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BarreChat } from '../../organisms/chat/barre-chat.tsx';

/**
 * Mount the business chat into a page anchor and return its teardown.
 *
 * The render is synchronous, so the bar exists as soon as the Vue view that
 * owns the anchor has mounted: `mobileShell.js` measures `#business-chat
 * .bc-bar` right after mounting the views, and a test reads the same DOM
 * without waiting a frame.
 */
export function monterBarreChat(ancre: HTMLElement): () => void {
  const root = createRoot(ancre);
  flushSync(() => root.render(<BarreChat />));
  return () => root.unmount();
}
