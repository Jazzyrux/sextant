import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { ASSISTANT_NAME } from '../../../voice/control.js';
import { useMagasin } from '../../lib/pont.ts';
import { useVoiceStore } from '../../../ui/stores/voice.js';
import { BoutonUi } from '../bouton-ui.tsx';
import { BoutonsLayout } from './boutons-layout.tsx';

type Any = Record<string, any>;

/**
 * The typed chat in the command dock, as its owner writes the voice control.
 * Messages arrive apart from the view, so a reply revealed frame by frame
 * re-renders only this list.
 */
export function PanneauChat({
  view,
  emit,
  pinia,
}: {
  view: Any;
  emit: (name: string, ...args: any[]) => void;
  pinia?: unknown;
}) {
  const store = useMagasin(useVoiceStore(pinia as any));
  const messages = store.chat;
  const list = React.useRef<HTMLDivElement>(null);
  const layerSelect = React.useRef<HTMLSelectElement>(null);
  const [layerChoice, setLayerChoice] = React.useState('');
  const draft = React.useRef<HTMLTextAreaElement>(null);

  // The input holds what the person types until its owner writes it (history
  // recall, a suggestion, clearing after send): only then is it replaced.
  const revision = view.chat.draftRevision;
  React.useEffect(() => {
    const field = draft.current;
    if (field && field.value !== view.chat.draft) field.value = view.chat.draft;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  // Keep the newest message in view as the conversation grows, while the
  // reader is at the bottom: one who scrolled up stays there until they send.
  const stuck = React.useRef(true);
  const lastSent = (entries: Any[]) =>
    entries?.findLast((entry) => entry.role === 'user')?.id;
  const previous = React.useRef<Any[]>([]);
  React.useEffect(() => {
    const before = previous.current;
    previous.current = messages ?? [];
    const sent =
      messages?.at(-1)?.role === 'user' && lastSent(messages) !== lastSent(before);
    if (!stuck.current && !sent) return;
    const element = list.current;
    if (element) element.scrollTop = element.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  const attachLayer = () => {
    const value = layerChoice;
    setLayerChoice('');
    if (layerSelect.current) layerSelect.current.value = '';
    if (value) emit('chat-layer', value);
  };
  const quickPrompts = () => [t('Fly to Tokyo'), t('Show live flights')];

  return (
    <section
      id="gev-chat-panel"
      hidden={!view.chat.open}
      data-minimized={view.chat.minimized ? 'true' : undefined}
      aria-label={t('AI chat')}
    >
      <header className="gev-chat-header">
        <div>
          <strong>{t('GEV CHAT')}</strong>
          <p>{t('Ask about the map. Tell it where to go.')}</p>
        </div>
        <div id="gev-chat-header-actions">
          <BoutonsLayout
            docked={view.layout.docked}
            minimized={view.chat.minimized}
            onDock={() => emit('layout-dock')}
            onMinimize={() => emit('chat-minimize')}
          />
          {view.panel ? (
            <BoutonUi
              id="gev-voice-settings-button"
              className="gev-voice-settings-button"
              label={t('Settings')}
              aria-controls="gev-voice-panel"
              aria-expanded={String(view.voicePanel.settingsExpanded)}
              onClick={() => emit('settings-button')}
            >
              <span className="material-symbols-outlined gev-voice-settings-icon" aria-hidden="true">
                settings
              </span>
            </BoutonUi>
          ) : null}
          <BoutonUi id="gev-chat-close" label={t('Close chat')} onClick={() => emit('chat-close')}>
            ×
          </BoutonUi>
        </div>
      </header>
      <div
        id="gev-chat-messages"
        ref={list}
        role="log"
        aria-label={t('Conversation')}
        aria-live="polite"
        aria-busy={view.chat.busy || view.chat.revealing ? 'true' : undefined}
        onScroll={() => {
          const element = list.current;
          if (element) stuck.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
        }}
      >
        <div id="gev-chat-empty" hidden={!view.chat.empty}>
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <ellipse cx="12" cy="12" rx="4" ry="10" />
            <path d="M2 12h20" />
          </svg>
          <h3>{t('Explore with a question')}</h3>
          <p>{t('Find a place, explore live data, or change your view.')}</p>
          {quickPrompts().map((prompt) => (
            <button
              key={prompt}
              type="button"
              hidden={!view.chat.quickChecked}
              onClick={() => emit('chat-prompt', prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
        {(messages ?? []).map((message: Any) => (
          <div key={message.id} className="gev-chat-message" data-role={message.role}>
            <small>{message.role === 'user' ? t('YOU') : ASSISTANT_NAME}</small>
            <span>{message.text}</span>
          </div>
        ))}
      </div>
      <p id="gev-chat-status" role="status">
        {view.chat.status}
      </p>
      {view.chat.authNote ? <p id="gev-chat-auth-note">{view.chat.authNote}</p> : null}
      <div
        id="gev-chat-attachments"
        aria-label={t('Attachments')}
        hidden={!view.chat.attachments.length}
      >
        {view.chat.attachments.map((item: Any) => (
          <button
            key={item.key}
            type="button"
            disabled={view.chat.locked}
            aria-label={`${t('Remove attachment')}: ${item.name}`}
            onClick={() => emit('chat-attachment-remove', item.key)}
          >
            {item.name} ×
          </button>
        ))}
      </div>
      <div
        id="gev-chat-attach-menu"
        hidden={!view.chat.attachMenuOpen}
        onKeyDown={(event) => emit('chat-attach-keydown', event)}
      >
        <label htmlFor="gev-chat-layer">{t('Attach a map layer')}</label>
        <div id="gev-chat-layer-row">
          <select
            id="gev-chat-layer"
            ref={layerSelect}
            disabled={view.chat.locked}
            onChange={(event) => setLayerChoice(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              attachLayer();
            }}
          >
            <option value="">{t('Choose a layer…')}</option>
            {view.chat.layers.map((layer: Any) => (
              <option key={layer.value} value={layer.value}>
                {layer.label}
              </option>
            ))}
          </select>
          <button
            id="gev-chat-layer-attach"
            type="button"
            disabled={view.chat.locked || !layerChoice}
            onClick={attachLayer}
          >
            {t('Attach layer')}
          </button>
        </div>
        <button
          id="gev-chat-file-button"
          type="button"
          disabled={view.chat.locked}
          onClick={() => emit('chat-file-button')}
        >
          {t('Attach a file')}
        </button>
        <p>
          {t(
            'TXT, Markdown, CSV, JSON or GeoJSON · up to 10 KB in total. Attachments are sent to your AI provider with your message.',
          )}
        </p>
        <input
          id="gev-chat-file"
          type="file"
          accept=".txt,.md,.csv,.json,.geojson"
          multiple
          hidden
          onChange={(event) => emit('chat-files', event.target)}
        />
      </div>
      <aside
        id="gev-chat-mini-reply"
        hidden={!view.chat.miniReply}
        aria-label={t('Latest AI response')}
      >
        <header>
          <span translate="no">{ASSISTANT_NAME}</span>
          <button
            id="gev-chat-expand-reply"
            type="button"
            aria-label={t('Expand conversation')}
            title={t('Expand conversation')}
            onClick={() => emit('chat-restore')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7" />
            </svg>
          </button>
        </header>
        <p id="gev-chat-mini-text" aria-live="polite">
          {view.chat.miniReply}
        </p>
      </aside>
      <div
        id="gev-chat-suggestions"
        aria-label={t('Command suggestions')}
        hidden={!view.chat.suggestions.length}
      >
        {view.chat.suggestions.map((group: Any) => (
          <div key={group.label}>
            <small>{group.label}</small>
            {group.items.map((command: string) => (
              <button
                key={command}
                type="button"
                title={command}
                onClick={() => emit('chat-suggestion', command)}
              >
                {command}
              </button>
            ))}
          </div>
        ))}
      </div>
      <form
        id="gev-chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          emit('chat-submit');
        }}
      >
        <button
          id="gev-chat-restore"
          type="button"
          aria-label={t('Expand chat')}
          title={t('Expand chat')}
          onClick={() => emit('chat-restore')}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z" />
          </svg>
        </button>
        <button
          id="gev-chat-attach"
          type="button"
          disabled={view.chat.busy}
          aria-label={t('Add attachment')}
          aria-expanded={String(view.chat.attachMenuOpen)}
          aria-controls="gev-chat-attach-menu"
          onClick={() => emit('chat-attach-toggle')}
          onKeyDown={(event) => emit('chat-attach-keydown', event)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="m8 12 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9" />
          </svg>
        </button>
        <textarea
          id="gev-chat-input"
          ref={draft}
          rows={view.chat.rows}
          maxLength={4000}
          aria-label={t('Message GEV')}
          placeholder={t('Ask GEV anything about the map…')}
          onInput={(event) => emit('chat-input', event.target.value)}
          onKeyDown={(event) => emit('chat-keydown', event)}
        />
        <button
          id="gev-chat-send"
          type={view.chat.busy ? 'button' : 'submit'}
          disabled={view.chat.sendDisabled}
          data-busy={String(view.chat.busy)}
          aria-label={view.chat.busy ? t('Stop reply') : t('Send message')}
          title={view.chat.busy ? t('Stop reply') : t('Send message')}
          onClick={() => {
            if (view.chat.busy) emit('chat-stop');
          }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path className="gev-chat-enter-icon" d="M19 5v8H5m5-5-5 5 5 5" />
            <rect className="gev-chat-stop-icon" x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />
          </svg>
        </button>
      </form>
    </section>
  );
}
