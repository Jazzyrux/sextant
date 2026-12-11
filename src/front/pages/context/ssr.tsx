import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RailContexte } from '../../organisms/rails/rail-contexte.tsx';

/**
 * The right rail as static markup, for the server-rendered page.
 *
 * The page's markup tests read the rail from the HTML, so it has to exist
 * there too. This module is imported only on that path: the browser mounts
 * the island.
 */
export function railContexteMarkup(): string {
  return renderToStaticMarkup(createElement(RailContexte));
}
