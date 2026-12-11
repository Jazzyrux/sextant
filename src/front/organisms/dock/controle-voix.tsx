import * as React from 'react';
import { formatNumber, t } from '../../../i18n/index.js';
import { ASSISTANT_NAME } from '../../../voice/control.js';
import { useClasses } from '../../lib/pont.ts';
import { BoutonUi } from '../../molecules/dock/bouton-ui.tsx';
import { BoutonsLayout } from '../../molecules/dock/boutons-layout.tsx';
import { CarteVoix } from '../../molecules/dock/carte-voix.tsx';
import { PanneauChat } from '../../molecules/dock/panneau-chat.tsx';
import { SelectUi } from '../../molecules/dock/select-ui.tsx';
import { VisualiseurVoix } from '../../molecules/dock/visualiseur-voix.tsx';

type Any = Record<string, any>;

/** A value the owner may restore after a refused change. */
function useWritten<T extends HTMLInputElement | HTMLTextAreaElement>(
  ref: React.RefObject<T | null>,
  value: string | boolean | undefined,
  key: string,
) {
  React.useEffect(() => {
    const field = ref.current;
    if (!field) return;
    if (typeof value === 'boolean') {
      if (field.checked !== value) field.checked = value;
    } else if (value != null && field.value !== value) {
      field.value = value;
    }
    // The key is the owner's revision: the field takes the value only then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

const optional = (value: unknown) => (value == null ? undefined : String(value));
const minutesLabel = (count: number) =>
  formatNumber(count, { style: 'unit', unit: 'minute', unitDisplay: 'long' });

/**
 * The voice control in the command dock, as its presenter holds it. The
 * session owners write the presenter; this renders it and reports what the
 * person does, through `emit`.
 */
export function ControleVoix({
  view,
  emit,
  onDismissError,
  pinia,
}: {
  view: Any;
  emit: (name: string, ...args: any[]) => void;
  /** The presenter's own `dismissError`, as the Vue view called it. */
  onDismissError?: () => void;
  pinia?: unknown;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  useClasses(root, { 'error-dismissed': view.root.errorDismissed });

  const quick = React.useRef<HTMLInputElement>(null);
  useWritten(quick, view.chat.quickChecked, String(view.chat.quickChecked));
  const preview = React.useRef<HTMLInputElement>(null);
  useWritten(preview, view.preferences.previewChecked, String(view.preferences.previewChecked));
  const minutes = React.useRef<HTMLInputElement>(null);
  useWritten(minutes, view.preferences.timeoutMinutes, String(view.preferences.revision));

  // Settings opened from chat take chat's frame, so the switch does not jump.
  const frame: React.CSSProperties = {
    '--chat-frame-width': view.voicePanel.frameWidth ? `${view.voicePanel.frameWidth}px` : undefined,
    '--chat-frame-height': view.voicePanel.frameHeight ? `${view.voicePanel.frameHeight}px` : undefined,
  } as React.CSSProperties;

  const providerField = (kicker: string) => (
    <label
      id="gev-voice-provider-field"
      className="gev-voice-provider-field"
      hidden={view.provider.hidden}
    >
      <span>{t(kicker)}</span>
      <SelectUi
        id="gev-voice-provider"
        className="gev-field"
        aria-label={t('Voice provider')}
        title={view.provider.title}
        value={view.provider.value}
        onChange={(value) => emit('provider-change', value)}
      >
        {view.provider.options.map((option: Any) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectUi>
    </label>
  );

  return (
    <div
      ref={root}
      id="gev-voice-control"
      data-status={view.root.status}
      data-speaker={view.root.speaker}
      data-provider={optional(view.root.provider)}
      data-provider-choice={optional(view.root.providerChoice)}
      data-push-to-talk={optional(view.root.pushToTalk)}
      data-microphone={optional(view.root.microphone)}
      data-row-grace={view.root.rowGrace ? 'true' : undefined}
      data-assistant-mode={view.root.assistantMode}
      data-chat-open={String(view.root.chatOpen)}
      data-chat-busy={String(view.root.chatBusy)}
      data-voice-exchange={view.voiceExchange ? 'true' : undefined}
      onPointerLeave={(event) => emit('pointerleave', event)}
      onPointerEnter={(event) => emit('pointerenter', event)}
    >
      <span className="gev-active-border" aria-hidden="true" />
      {view.panel ? null : providerField('Voice provider')}
      <div className="gev-voice-heading">
        <div className="gev-voice-kicker">{t('AI AGENT')}</div>
        <div id="gev-voice-status">{view.status.text}</div>
        {view.panel ? (
          <span
            id="gev-voice-cost-warning"
            className="gev-voice-cost-value gev-voice-cost-warning"
            hidden={view.costWarning.hidden}
            title={optional(view.costWarning.title)}
            data-level={optional(view.costWarning.level)}
            role="status"
            aria-live="polite"
          >
            {view.costWarning.text}
          </span>
        ) : (
          <div className="gev-voice-cost">
            <BoutonUi
              id="gev-voice-tier"
              className="gev-voice-tier-btn"
              hidden={view.tier.hidden}
              pressed={Boolean(view.tier.pressed)}
              title={view.tier.title}
              onClick={() => emit('tier')}
            >
              {view.tier.text}
            </BoutonUi>
            <span
              id="gev-voice-cost-value"
              className="gev-voice-cost-value"
              hidden={view.cost.hidden}
              data-level={view.cost.level}
              title={view.cost.title}
            >
              {view.cost.text}
            </span>
          </div>
        )}
      </div>
      <BoutonUi
        id="gev-voice-button"
        label={view.button.label}
        pressed={view.button.pressed ?? undefined}
        aria-describedby="gev-voice-help"
        onClick={() => emit('button')}
      >
        <span className="gev-mic-orbit">
          <img src="/mic.svg" alt="" />
        </span>
        <span className="gev-mic-label">{view.mic.text}</span>
      </BoutonUi>
      {view.panel ? (
        <button
          id="gev-chat-button"
          type="button"
          aria-label={t('Open AI chat')}
          aria-controls="gev-chat-panel"
          aria-expanded={String(view.chat.open && !view.chat.minimized)}
          onClick={() => emit('chat-button')}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z" />
          </svg>
          <span className="gev-chat-label">{t('CHAT')}</span>
        </button>
      ) : null}
      {view.panel ? (
        <PanneauChat view={view} emit={emit} pinia={pinia} />
      ) : null}
      <VisualiseurVoix pinia={pinia} />
      <div className="gev-chat-thinking" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div
        id="gev-assistant-phase"
        role="status"
        aria-live={view.root.assistantMode === 'chat' ? 'off' : 'polite'}
        aria-hidden={view.root.assistantMode === 'chat' ? 'true' : undefined}
      >
        {view.phase.text}
      </div>
      <div className="gev-voice-readout">
        <div id="gev-voice-detail" title={optional(view.detail.title)}>
          {view.detail.text}
        </div>
      </div>
      <div id="gev-voice-help" className="gev-voice-help-tray" role="tooltip">
        <span className="gev-voice-help-kicker">{t('VOICE CONTROL')}</span>
        <span className="gev-voice-help-detail">{view.help.text}</span>
      </div>
      {view.panel ? (
        <section
          id="gev-voice-panel"
          className="gev-voice-panel"
          hidden={view.voicePanel.hidden}
          data-view={optional(view.voicePanel.view)}
          data-minimized={view.voicePanel.minimized ? 'true' : undefined}
          data-context={optional(view.voicePanel.context)}
          style={frame}
          aria-label={t('Voice Settings')}
          onKeyDown={(event) => emit('panel-keydown', event)}
        >
          <div className="gev-voice-panel-header">
            <button
              id="gev-chat-back"
              type="button"
              hidden={!view.chat.backVisible}
              onClick={() => emit('chat-back')}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
              <span>{t('Back to chat')}</span>
            </button>
            <button id="gev-voice-back" type="button" onClick={() => emit('voice-back')}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
              <span>{t('Back to voice')}</span>
            </button>
            <span className="gev-voice-panel-title">{t('VOICE')}</span>
            <div className="gev-voice-panel-tabs" role="tablist" aria-label={t('Voice Settings')}>
              <button
                id="gev-voice-preview-tab"
                className="gev-voice-panel-tab"
                type="button"
                role="tab"
                aria-label={t('Preview')}
                title={t('Preview')}
                aria-selected={String(view.voicePanel.selected === 'preview')}
                tabIndex={view.voicePanel.selected === 'preview' ? 0 : -1}
                aria-controls="gev-voice-preview-panel"
                onClick={() => emit('tab', 0)}
                onKeyDown={(event) => emit('tab-keydown', 0, event)}
              >
                <span className="material-symbols-outlined gev-voice-panel-tab-icon" aria-hidden="true">
                  visibility
                </span>
              </button>
              <button
                id="gev-voice-settings-tab"
                className="gev-voice-panel-tab"
                type="button"
                role="tab"
                aria-label={t('Settings')}
                title={t('Settings')}
                aria-selected={String(view.voicePanel.selected === 'settings')}
                tabIndex={view.voicePanel.selected === 'settings' ? 0 : -1}
                aria-controls="gev-voice-settings-panel"
                onClick={() => emit('tab', 1)}
                onKeyDown={(event) => emit('tab-keydown', 1, event)}
              >
                <span className="material-symbols-outlined gev-voice-panel-tab-icon" aria-hidden="true">
                  settings
                </span>
              </button>
            </div>
            <BoutonsLayout
              docked={view.layout.docked}
              minimized={view.voicePanel.minimized}
              onDock={() => emit('layout-dock')}
              onMinimize={() => emit('voice-minimize')}
            />
            <button
              id="gev-voice-settings-close"
              type="button"
              aria-label={t('Close voice panel')}
              onClick={() => emit('settings-close')}
            >
              ×
            </button>
          </div>
          <div className="gev-voice-mini" role="group" aria-label={t('Latest voice exchange')}>
            <p hidden={!view.mini.user}>
              <span className="gev-voice-mini-who">{t('YOU')}</span>
              <span id="gev-voice-mini-user">{view.mini.user}</span>
            </p>
            <p hidden={!view.mini.assistant}>
              <span className="gev-voice-mini-who" translate="no">
                {ASSISTANT_NAME}
              </span>
              <span id="gev-voice-mini-assistant">{view.mini.assistant}</span>
            </p>
          </div>
          <div className="gev-voice-panel-body ui-scroll">
            <section
              id="gev-voice-preview-panel"
              role="tabpanel"
              aria-labelledby="gev-voice-preview-tab"
              hidden={view.voicePanel.previewHidden}
            >
              <p id="gev-voice-preview-empty" hidden={view.previewEmpty.hidden}>
                {view.previewEmpty.text}
              </p>
              <div className="gev-voice-hints" role="group" aria-label={t('Try saying')}>
                <small>{t('Try saying')}</small>
                <q>{t('What am I looking at?')}</q>
                <q>{t('Fly to Tokyo')}</q>
                <q>{t('Show live flights')}</q>
              </div>
              <CarteVoix card={view.card} onDismiss={() => emit('card-dismiss')} />
            </section>
            <section
              id="gev-voice-settings-panel"
              role="tabpanel"
              aria-labelledby="gev-voice-settings-tab"
              hidden={view.voicePanel.settingsHidden}
            >
              {providerField('AI Provider')}
              <p className="gev-voice-settings-note">
                {t('The selected AI provider is shared by voice and chat.')}
              </p>
              <div id="gev-settings-chat">
                <label className="gev-voice-preference gev-voice-preference-toggle">
                  <input
                    id="gev-chat-quick"
                    ref={quick}
                    type="checkbox"
                    onChange={(event) => emit('chat-quick-change', event.target.checked)}
                  />
                  <span>{t('Show quick commands')}</span>
                </label>
                <p>{t('Chat replies are silent. No microphone access is needed.')}</p>
              </div>
              <div id="gev-settings-voice">
                <label className="gev-voice-preference gev-voice-preference-toggle">
                  <input
                    id="gev-voice-preview-enabled"
                    ref={preview}
                    type="checkbox"
                    aria-describedby="gev-voice-preview-note"
                    onChange={(event) => emit('preview-change', event.target.checked)}
                  />
                  <span>{t('Show Voice Preview')}</span>
                </label>
                <p id="gev-voice-preview-note" className="gev-voice-settings-note">
                  {view.preferences.previewNote}
                </p>
                <div className="gev-voice-timeout-group">
                  <label
                    className="gev-voice-preference gev-voice-setting-title"
                    htmlFor="gev-voice-timeout-select"
                  >
                    {t('Voice inactivity timeout')}
                  </label>
                  <div className="gev-voice-timeout-controls">
                    <SelectUi
                      id="gev-voice-timeout-select"
                      className="gev-field"
                      aria-describedby="gev-voice-timeout-note gev-voice-timeout-status"
                      value={view.preferences.timeoutChoice}
                      onChange={(value) => emit('timeout-select', value)}
                    >
                      <option value="3">{minutesLabel(3)}</option>
                      <option value="5">{minutesLabel(5)}</option>
                      <option value="10">{minutesLabel(10)}</option>
                      <option value="15">{minutesLabel(15)}</option>
                      <option value="custom">{t('Custom')}</option>
                      <option value="0">{t('None')}</option>
                    </SelectUi>
                    <label className="gev-voice-timeout-unit" htmlFor="gev-voice-timeout-input">
                      {t('Minutes')}
                    </label>
                    <input
                      id="gev-voice-timeout-input"
                      ref={minutes}
                      type="number"
                      min="1"
                      max="60"
                      step="1"
                      aria-describedby="gev-voice-timeout-note"
                      hidden={view.preferences.timeoutInputHidden}
                      onChange={(event) => emit('timeout-input', event.target.value)}
                    />
                  </div>
                  <p id="gev-voice-timeout-note" className="gev-voice-settings-note">
                    {view.preferences.timeoutNote}
                  </p>
                  <p
                    id="gev-voice-timeout-status"
                    className="gev-voice-settings-note"
                    role="status"
                    aria-live="polite"
                  >
                    {view.preferences.timeoutStatus}
                  </p>
                </div>
                <div className="gev-voice-cost-settings">
                  <div className="gev-voice-cost-setting-row">
                    <span>{t('Voice model tier — applies next session')}</span>
                    <BoutonUi
                      id="gev-voice-tier"
                      className="gev-voice-tier-btn"
                      hidden={view.tier.hidden}
                      pressed={Boolean(view.tier.pressed)}
                      title={view.tier.title}
                      onClick={() => emit('tier')}
                    >
                      {view.tier.text}
                    </BoutonUi>
                  </div>
                  <div className="gev-voice-cost-setting-row">
                    <span>{t('Estimated session cost')}</span>
                    <span
                      id="gev-voice-cost-value"
                      className="gev-voice-cost-value"
                      hidden={view.cost.hidden}
                      data-level={view.cost.level}
                      title={view.cost.title}
                    >
                      {view.cost.text}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </section>
      ) : (
        <CarteVoix card={view.card} onDismiss={() => emit('card-dismiss')} />
      )}
      <div className="gev-voice-error-tray" role="alert" aria-live="assertive">
        <div className="gev-voice-error-header">
          <span>
            {view.error.typed
              ? `${t('Chat')} · ${t('ERROR', { context: 'voice' })}`
              : t('VOICE SYSTEM ERROR')}
          </span>
          <button
            className="gev-voice-error-dismiss"
            type="button"
            onClick={() => onDismissError?.()}
          >
            {t('DISMISS')}
          </button>
        </div>
        <div id="gev-voice-error-detail">{view.error.text}</div>
        <div
          className="gev-voice-error-hint"
          hidden={view.error.typed || view.error.hint === false}
        >
          {t('Check microphone permission and network access, then try again.')}
        </div>
      </div>
    </div>
  );
}
