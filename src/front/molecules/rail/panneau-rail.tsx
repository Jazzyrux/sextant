import * as React from 'react';
import { msg, t } from '../../../i18n/index.js';
import { usePanelChromeStore } from '../../../ui/stores/panelChrome.js';
import { applicationPinia } from '../../../ui/vueRuntime.js';
import { BoutonUi } from '../bouton-ui.tsx';
import { useMagasin } from '../../lib/pont.ts';

type Any = Record<string, any>;

/** The words a panel's own collapse button uses, instead of Expand/Collapse. */
export type MotsPanneau = {
  expandLabel: string;
  collapseLabel: string;
  expandTitle: string;
  collapseTitle: string;
};

/**
 * A rail panel, as `UiPanel` and `RailPanel` draw it: the glow, the inner
 * scroller, the header with its title, badge, actions and collapse button,
 * then the body.
 *
 * The state classes come from the panel chrome store, the owner PanelChrome
 * publishes to; until it presents the panel, `demarreReplie` is the markup's
 * state. The root keeps every other class the panel passes (`active`,
 * `has-shots`, a context mode): they are part of its markup, not its state.
 */
export function PanneauRail({
  id,
  titre,
  indice,
  classes,
  demarreReplie = false,
  cache = false,
  sideways = false,
  mots,
  scroll = false,
  railScroller = false,
  glow = true,
  tag = 'div',
  badge,
  actions,
  children,
  pinia,
  ...rest
}: {
  id: string;
  titre: string;
  indice?: string;
  classes?: string;
  demarreReplie?: boolean;
  cache?: boolean;
  sideways?: boolean;
  mots?: MotsPanneau | null;
  scroll?: boolean;
  railScroller?: boolean;
  glow?: boolean;
  tag?: 'div' | 'section' | 'aside';
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  pinia?: unknown;
} & Omit<React.HTMLAttributes<HTMLElement>, 'id' | 'title' | 'className'>) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<typeof applicationPinia>;
  const chrome = useMagasin(usePanelChromeStore(magasin));
  const panneaux = chrome.panels as Record<string, Any>;
  const etat = panneaux[id];
  const replie = etat ? Boolean(etat.collapsed) : demarreReplie;

  const noms = ['ui-panel ui-panel--frame panel-collapsible'];
  if (replie) noms.push('collapsed', 'ui-panel--collapsed');
  if (classes) noms.push(classes);
  if (etat?.pinned) noms.push('dock-pinned');
  if (etat?.pinnedTop) noms.push('dock-pinned-top');
  if (etat?.auto === 'layout') noms.push('layout-auto-collapsed');
  if (etat?.auto === 'accordion') noms.push('accordion-collapsed');

  const libelle = mots
    ? replie
      ? mots.expandLabel
      : mots.collapseLabel
    : t(replie ? msg('Expand {name}') : msg('Collapse {name}'), {
        name: titre ?? t('panel'),
      });
  const infobulle = mots
    ? replie
      ? mots.expandTitle
      : mots.collapseTitle
    : libelle;
  const glyphe = sideways ? (replie ? '◀' : '▶') : replie ? '+' : '−';
  const Tag = tag as 'div';

  return (
    <Tag
      {...rest}
      id={id}
      data-panel-id={id}
      className={noms.join(' ')}
      hidden={cache || undefined}
    >
      {glow ? <div className="panel-glow"></div> : null}
      <div
        className={`${id}-inner${scroll ? ' ui-scroll' : ''}`}
        data-panel-scroller=""
        data-rail-scroller={railScroller ? '' : undefined}
      >
        <div className="ui-panel__head panel-header" data-panel-header="">
          <span className="ui-panel__title panel-title" title={indice}>
            {titre}
          </span>
          {badge}
          <span className="panel-divider"></span>
          {actions}
          <BoutonUi
            variant="icon"
            className="panel-collapse-btn"
            data-collapse-target={id}
            label={libelle}
            title={infobulle}
            aria-expanded={String(!replie)}
            onClick={() => chrome.act('toggle', id)}
          >
            {glyphe}
          </BoutonUi>
        </div>
        {children}
      </div>
    </Tag>
  );
}
