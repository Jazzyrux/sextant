import { msg, t } from '../../i18n/index.js';

/** A tray's state as its owner publishes it, or nothing while none has. */
export type EtatPanneau =
  | {
      collapsed?: boolean;
      pinned?: boolean;
      pinnedTop?: boolean;
      auto?: string | null;
    }
  | undefined;

/**
 * A tray root's classes: its own names, then the state its owner published.
 * `v-panel-state` drew these five names on the root with `classList`; a React
 * render owns the attribute, so it writes them here. `base` carries no state
 * name: until the owner presents the tray, the markup's `collapsed` stands.
 */
export function classesPanneau(base: string, state: EtatPanneau): string {
  if (!state) return `${base} collapsed`;
  const names = [base];
  if (state.collapsed) names.push('collapsed');
  if (state.pinned) names.push('dock-pinned');
  if (state.pinnedTop) names.push('dock-pinned-top');
  if (state.auto === 'layout') names.push('layout-auto-collapsed');
  if (state.auto === 'accordion') names.push('accordion-collapsed');
  return names.join(' ');
}

/**
 * A tray toggle's words, or `fallback` until the tray is presented.
 */
export function motsTiroir(
  panneaux: Record<string, EtatPanneau>,
  panelId: string,
  name: string,
  fallback: string,
): string {
  const state = panneaux[panelId];
  if (!state) return fallback;
  return t(state.collapsed ? msg('Expand {name}') : msg('Collapse {name}'), {
    name,
  });
}
