import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PanneauOffre } from '../../organisms/rails/panneaux/offre.tsx';

/**
 * The offer panel body's contents as static markup, for the shell's
 * `.offer-panel` element on the server-rendered page.
 */
export function offreMarkup(): string {
  return renderToStaticMarkup(createElement(PanneauOffre));
}
