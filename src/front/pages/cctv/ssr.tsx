import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PanneauCctv } from '../../organisms/rails/panneaux/cctv.tsx';

/** The CCTV panel body as static markup, for the server-rendered page. */
export function cctvMarkup(): string {
  return renderToStaticMarkup(createElement(PanneauCctv));
}
