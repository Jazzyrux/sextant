import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PanneauStreetLevel } from '../../organisms/rails/panneaux/street-level.tsx';

/** The Street Level panel body as static markup, for the server-rendered page. */
export function streetLevelMarkup(): string {
  return renderToStaticMarkup(createElement(PanneauStreetLevel));
}
