import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ImportGeo } from '../../organisms/rails/import-geo.tsx';

/** DISPLAY ▸ Import as static markup, for the server-rendered page. */
export function importGeoMarkup(): string {
  return renderToStaticMarkup(createElement(ImportGeo));
}
