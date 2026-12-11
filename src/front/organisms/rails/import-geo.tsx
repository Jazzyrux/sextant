import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { useDisplayStore } from '../../../ui/stores/display.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { useMagasin } from '../../lib/pont.ts';
import { BoutonUi } from '../../molecules/bouton-ui.tsx';

type Any = Record<string, any>;

const ROW_ACTIONS: Record<string, string> = {
  toggle: 'toggleGeoImport',
  fly: 'flyToGeoImport',
  remove: 'removeGeoImport',
};

/**
 * DISPLAY ▸ Import, as `GeoImport.vue` drew it: the button, the hidden picker,
 * the imported files and the hint. The file import publishes the rows and
 * hint; until it does, the list is empty. A pick and the row buttons call its
 * actions.
 *
 * Before a row holding keyboard focus goes, focus moves to the next row's same
 * button, else the previous row's, else the Import button. `v-focus-safe-
 * children` did that on the Vue list; here the focused row is remembered
 * during render, before React removes it, and the move happens in the layout
 * effect that follows.
 */
export function ImportGeo({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ??
    applicationPinia()) as ReturnType<typeof applicationPinia>;
  const display = useMagasin(useDisplayStore(magasin));
  const geoImport = display.geoImport as Any | null;
  const rows = (geoImport?.rows ?? []) as Any[];
  // No `>` in the markup: the catalog reads its tags with a regex.
  const listed = rows.length > 0;
  const importButton = React.useRef<HTMLButtonElement>(null);
  const picker = React.useRef<HTMLInputElement>(null);
  const list = React.useRef<HTMLUListElement>(null);
  // The focused row's control, seen before the render that may remove it.
  const leaving = React.useRef<Any>(null);
  // The rows the last render showed, in order, for "next, else previous".
  const shownIds = React.useRef<string[]>([]);

  // Read the focused row while it is still in the DOM: React removes it in
  // the commit that follows this render.
  const active = list.current?.ownerDocument.activeElement as HTMLElement | null;
  const activeRow = active?.closest?.('[data-import-id]') as HTMLElement | null;
  if (
    activeRow &&
    list.current?.contains(activeRow) &&
    activeRow.dataset.importId
  )
    leaving.current = {
      id: activeRow.dataset.importId,
      action: active?.dataset.action,
      ids: shownIds.current,
    };
  shownIds.current = rows.map((row) => String(row.id));

  React.useLayoutEffect(() => {
    const gone = leaving.current;
    if (!gone) return;
    leaving.current = null;
    const el = list.current;
    if (!el) return;
    const rowsNow = [...el.querySelectorAll('[data-import-id]')] as HTMLElement[];
    const rowOf = (id: string) =>
      rowsNow.find((row) => row.dataset.importId === id);
    const controlOf = (row: HTMLElement | undefined) =>
      row?.querySelector(
        gone.action
          ? `button[data-action="${gone.action}"]`
          : 'button',
      ) as HTMLElement | null;
    // The focused control is still there: nothing moved.
    if (controlOf(rowOf(gone.id))) return;
    const present = new Set(rows.map((row) => String(row.id)));
    const from = gone.ids.indexOf(gone.id);
    const order = [
      ...gone.ids.slice(from + 1),
      ...gone.ids.slice(0, from).reverse(),
    ];
    for (const id of order) {
      if (!present.has(id)) continue;
      const target = controlOf(rowOf(id)) || rowOf(id)?.querySelector('button');
      if (target) {
        (target as HTMLElement).focus();
        return;
      }
    }
    importButton.current?.focus();
  });

  function openPicker() {
    // The picker opens once the file import has presented itself, so a pick
    // always has somewhere to go.
    if (geoImport) picker.current?.click();
  }

  function pick() {
    const input = picker.current;
    if (!input) return;
    const files = [...(input.files || [])];
    // Clear the selection so choosing the same file again fires `change`.
    input.value = '';
    if (files.length) display.act('importGeoFiles', files);
  }

  // A native listener, as Vue's `@change` was: the browser fires `change` on
  // the input itself, and a test's plain event does not bubble to React's root.
  React.useLayoutEffect(() => {
    const input = picker.current;
    if (!input) return;
    const onChange = () => pick();
    input.addEventListener('change', onChange);
    return () => input.removeEventListener('change', onChange);
  }, [display]);

  return (
    <div className="pp-toggle-group" id="geo-import-group">
      <button
        ref={importButton}
        className="pp-toggle-btn"
        id="geo-import-button"
        type="button"
        onClick={openPicker}
        title={t(
          'Show your own GeoJSON, KML, KMZ or GPX files on the globe (or drop them onto it). File bytes stay on this device; overlays can appear in map screenshots shared with voice.',
        )}
      >
        <span className="pp-icon material-symbols-outlined" aria-hidden="true">
          upload_file
        </span>
        <span className="pp-label">{t('Import')}</span>
      </button>
      <input
        ref={picker}
        type="file"
        id="geo-import-input"
        accept=".geojson,.json,.kml,.kmz,.gpx"
        multiple
        hidden
        aria-label={t('Choose GeoJSON, KML, KMZ or GPX files')}
      />
      <ul
        ref={list}
        className={listed ? 'geo-import-list visible' : 'geo-import-list'}
        id="geo-import-list"
        aria-label={t('Imported files')}
      >
        {rows.map((row) => (
          <li key={row.id} className="geo-import-row" data-import-id={row.id}>
            <span
              className={
                row.ownStyles
                  ? 'geo-import-swatch own-styles'
                  : 'geo-import-swatch'
              }
              style={row.ownStyles ? undefined : { background: row.color }}
            ></span>
            <span className="geo-import-name" title={row.title}>
              {row.name}
            </span>
            {row.actions.map((item: Any) => (
              <BoutonUi
                key={item.action}
                className="geo-import-action"
                data-action={item.action}
                label={item.label}
                pressed={
                  item.pressed === undefined
                    ? undefined
                    : item.pressed === 'true'
                }
                onClick={() =>
                  display.act(ROW_ACTIONS[item.action], row.id)
                }
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {item.icon}
                </span>
              </BoutonUi>
            ))}
          </li>
        ))}
      </ul>
      <span
        className="draw-hint geo-import-hint"
        id="geo-import-hint"
        aria-live="polite"
      >
        {geoImport?.hint ?? ''}
      </span>
    </div>
  );
}
