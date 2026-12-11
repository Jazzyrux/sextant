import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BarreChat } from '../../organisms/chat/barre-chat.tsx';

/**
 * The chat as static markup, for the server-rendered page.
 *
 * The page's markup tests render the views with Vue's server renderer and read
 * the result, so the bar has to exist there too. This module is imported only
 * on that path: the browser mounts the island instead.
 */
export function barreChatMarkup(): string {
  return renderToStaticMarkup(createElement(BarreChat));
}
