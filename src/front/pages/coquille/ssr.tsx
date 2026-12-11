import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CoquilleScene } from '../../organisms/coquille/coquille-scene.tsx';

/**
 * The chrome as static markup, for the server-rendered page.
 *
 * The page's markup tests render the views with Vue's server renderer and read
 * the result, so the chrome has to exist there too. This module is imported
 * only on that path: the browser mounts the island instead.
 */
export function coquilleMarkup(pinia?: unknown): string {
  return renderToStaticMarkup(createElement(CoquilleScene, { pinia }));
}
