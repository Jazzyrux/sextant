import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DockCommandes } from '../../organisms/dock/dock-commandes.tsx';

/**
 * The dock as static markup, for the server-rendered page.
 *
 * `renderApplicationHtml()` renders the views with Vue's server renderer and
 * the page's markup tests read the result, so the dock has to exist there too.
 * This module is imported only on that path: the browser mounts the island.
 */
export function dockMarkup(): string {
  return renderToStaticMarkup(createElement(DockCommandes));
}
