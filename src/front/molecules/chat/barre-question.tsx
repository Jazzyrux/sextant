import * as React from 'react';
import { flushSync } from 'react-dom';
import { t } from '../../../i18n/index.js';

/** A command of the bar's sub-row: a glyph, a live dot and a label. */
function ActionBarre({
  className,
  icon,
  label,
  text,
  pressed = null,
  live = false,
  hint,
  onClick,
}: {
  className: string;
  icon: string;
  label: string;
  text: string;
  pressed?: boolean | null;
  live?: boolean;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      className={`ui-bar__action ui-focus ${className}`}
      type="button"
      aria-pressed={pressed === null ? undefined : String(pressed)}
      title={hint || undefined}
      onClick={onClick}
    >
      {live ? <span className="ui-bar__dot" aria-hidden="true"></span> : null}
      <span className="ui-bar__action-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="ui-bar__action-label">{text || label}</span>
    </button>
  );
}

/**
 * The question bar: a mark, the field, the send button, then the commands of
 * the sub-row. It is one line over the globe; the conversation docks under it.
 */
export function BarreQuestion({
  barRef,
  draft,
  onDraft,
  onAsk,
  busy,
  open,
  collapsed,
  onCollapse,
  onClose,
  agentLine,
  agentsRunning,
  onToggleAgents,
  intelOpen,
  onIntel,
  extensions,
  onExtensions,
}: {
  barRef: React.RefObject<HTMLFormElement | null>;
  draft: string;
  onDraft: (value: string) => void;
  onAsk: () => void;
  busy: boolean;
  open: boolean;
  collapsed: boolean;
  onCollapse: () => void;
  onClose: () => void;
  agentLine: string;
  agentsRunning: boolean;
  onToggleAgents: () => void;
  intelOpen: boolean;
  onIntel: () => void;
  extensions: boolean;
  onExtensions: () => void;
}) {
  // The submit and the field are listened to on the element itself, as the
  // Vue template did with `@submit.prevent` and `v-model`: a submit event made
  // by a test does not bubble, and React listens at the root, so it would
  // never reach it. A real submit bubbles and lands here exactly once.
  const champ = React.useRef<HTMLInputElement>(null);
  const onAskRef = React.useRef(onAsk);
  onAskRef.current = onAsk;
  const onDraftRef = React.useRef(onDraft);
  onDraftRef.current = onDraft;

  // A layout effect: the listeners must exist as soon as the bar is in the
  // DOM, before any caller measures or submits it.
  const useListen = typeof document === 'undefined' ? React.useEffect : React.useLayoutEffect;

  useListen(() => {
    const form = barRef.current;
    if (!form) return;
    const onNativeSubmit = (event: Event) => {
      event.preventDefault();
      onAskRef.current();
    };
    form.addEventListener('submit', onNativeSubmit);
    return () => form.removeEventListener('submit', onNativeSubmit);
  }, [barRef]);

  useListen(() => {
    const input = champ.current;
    if (!input) return;
    // The field commits at once, as `v-model` did: a caller that reads the bar
    // right after typing (mobileShell measures it, a test submits it) sees the
    // text and an enabled send button.
    const onNativeInput = () => {
      flushSync(() => onDraftRef.current(input.value));
    };
    input.addEventListener('input', onNativeInput);
    return () => input.removeEventListener('input', onNativeInput);
  }, []);

  return (
    <form ref={barRef} className="bc-bar">
      <div
        className="ui-bar"
        role="group"
        aria-label={t('Business intelligence chat')}
      >
        <div className="ui-bar__row">
          <span className="bc-mark" aria-hidden="true">
            ◆
          </span>
          <span className="bc-wordmark" translate="no">
            BI
          </span>
          <input
            ref={champ}
            className="ui-bar__input bc-input"
            type="text"
            value={draft}
            aria-label={t('Ask about a market, a sector or your targets')}
            placeholder={t('Ask about a market, a sector or your targets…')}
            maxLength={2000}
            autoComplete="off"
            onChange={(event) => onDraft(event.target.value)}
          />
          <button
            className="bc-send"
            type="submit"
            disabled={busy || !draft.trim()}
          >
            {busy ? '···' : '↵'}
          </button>
          {open ? (
            <button
              className="bc-icon"
              type="button"
              aria-label={
                collapsed ? t('Expand conversation') : t('Collapse conversation')
              }
              onClick={onCollapse}
            >
              {collapsed ? '▴' : '▾'}
            </button>
          ) : null}
          {open ? (
            <button
              className="bc-icon"
              type="button"
              aria-label={t('Close conversation')}
              onClick={onClose}
            >
              ✕
            </button>
          ) : null}
        </div>
        <div className="ui-bar__actions">
          <ActionBarre
            className="bc-agents"
            icon="◉"
            label={agentLine}
            text={agentLine}
            live={agentsRunning}
            hint={
              agentsRunning ? t('Stop both agents') : t('Start both agents')
            }
            onClick={onToggleAgents}
          />
          <ActionBarre
            className="bc-agents bc-intel"
            icon="◈"
            label={t('Intelligence')}
            text={t('Intelligence')}
            pressed={intelOpen}
            hint={t('Intelligence: studies, sectorisation, routes, datasets')}
            onClick={onIntel}
          />
          <ActionBarre
            className="bc-agents bc-ext"
            icon="◇"
            label={t('Extensions')}
            text={t('Extensions')}
            pressed={extensions}
            hint={t('Platform: layers, agents, connectors, skills and requests')}
            onClick={onExtensions}
          />
        </div>
      </div>
    </form>
  );
}
