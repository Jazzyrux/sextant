import * as React from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../../i18n/index.js';
import { MOBILE_SHEET_HANDLE_ID, tabCountBadge } from '../../../ui/mobileShell.js';
import { useDisplayStore } from '../../../ui/stores/display.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { useMagasin } from '../../lib/pont.ts';

type Any = Record<string, any>;

/**
 * The phone shell's tab bar, sheet grabber and sheet backdrop.
 *
 * The Vue view teleported them to the end of the page, after the scene's
 * credits, and they leave it with the shell: this island does the same with a
 * portal. Desktop CSS hides them while the shell is off, so the markup is
 * written whenever the shell has published its tabs, exactly as before.
 */
export function BarreOngletsTelephone({ pinia }: { pinia?: unknown } = {}) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const display = useMagasin(useDisplayStore(magasin));
  const phone = display.phoneShell as Any | null;
  if (!phone || typeof document === 'undefined') return null;
  // La barre entre dans la grille (zone `tabs`) au lieu de flotter sur la
  // feuille. Si l'ancre manque (page de test), le portail retombe sur le corps.
  const ancre = document.querySelector('#app-tabs') ?? document.body;
  return createPortal(
    <>
      <div id="mobile-sheet-backdrop" hidden={!phone.sheet} />
      <nav
        id="mobile-tab-bar"
        className="mobile-tab-bar"
        aria-label={t('Panels')}
        aria-hidden={String(!phone.enabled)}
      >
        {(phone.tabs as Any[]).map((tab) => {
          const badge = tabCountBadge(tab);
          const current = phone.sheet === tab.sheet;
          return (
            <button
              key={tab.sheet}
              type="button"
              className="mobile-tab"
              data-mobile-sheet={tab.sheet}
              aria-expanded={String(current)}
              aria-current={current ? 'page' : undefined}
            >
              <span
                className="material-symbols-outlined mobile-tab-icon"
                aria-hidden="true"
              >
                {tab.icon}
              </span>
              <span className="mobile-tab-label">{t(tab.label)}</span>
              {badge ? (
                <span className="mobile-tab-count" aria-hidden="true">
                  {badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
      {phone.sheet ? (
        <div
          id={MOBILE_SHEET_HANDLE_ID}
          className="mobile-sheet-handle"
          aria-hidden="true"
        />
      ) : null}
    </>,
    ancre,
  );
}
