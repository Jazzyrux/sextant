import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PanneauWorldFeeds } from '../../organisms/rails/panneaux/world-feeds.tsx';

/**
 * The World Feeds panel body's contents as static markup, for the shell's
 * `.wf-panel` element on the server-rendered page.
 */
export function worldFeedsMarkup(): string {
  return renderToStaticMarkup(createElement(PanneauWorldFeeds));
}
