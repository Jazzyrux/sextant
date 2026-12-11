import { t } from '../../../i18n/index.js';
import { ASSISTANT_NAME } from '../../../voice/control.js';

type Any = Record<string, any>;

/**
 * Captions, plan and result, as the card's owner presents them. Captions
 * update silently; the polite live region carries final replies only.
 */
export function CarteVoix({ card, onDismiss }: { card: Any; onDismiss: () => void }) {
  return (
    <section
      id="gev-voice-card"
      className="gev-voice-card ui-scroll"
      hidden={!card.visible}
      data-busy={card.busy == null ? undefined : String(card.busy)}
      aria-label={t('Voice assistant')}
    >
      <div className="gev-voice-card-header">
        <span className="gev-voice-card-kicker">{t('VOICE')}</span>
        <span id="gev-voice-card-phase" className="gev-voice-card-phase">
          {card.phase}
        </span>
        <button
          id="gev-voice-card-dismiss"
          className="gev-voice-card-dismiss"
          type="button"
          aria-label={t('Dismiss voice card')}
          onClick={onDismiss}
        >
          ×
        </button>
      </div>
      <p
        id="gev-voice-card-user"
        className="gev-voice-card-caption"
        data-role="user"
        hidden={!card.user.visible}
      >
        <span id="gev-voice-card-user-who" className="gev-voice-card-who">
          {card.user.label}
        </span>
        <span id="gev-voice-card-user-text" className="gev-voice-card-text">
          {card.user.text}
        </span>
      </p>
      <p
        id="gev-voice-card-pointer"
        className="gev-voice-card-pointer"
        hidden={!card.pointer.visible}
      >
        <span id="gev-voice-card-pointer-kind" className="gev-voice-card-who">
          {card.pointer.kind}
        </span>
        <span className="gev-voice-card-sr">: </span>
        <span id="gev-voice-card-pointer-text" className="gev-voice-card-pointer-label">
          {card.pointer.text}
        </span>
      </p>
      <p
        id="gev-voice-card-assistant"
        className="gev-voice-card-caption"
        data-role="assistant"
        hidden={!card.assistant.visible}
      >
        <span className="gev-voice-card-who">{ASSISTANT_NAME}</span>
        <span id="gev-voice-card-assistant-text" className="gev-voice-card-text">
          {card.assistant.text}
        </span>
      </p>
      <ol
        id="gev-voice-card-plan"
        className="gev-voice-card-plan"
        aria-label={t('Plan')}
        hidden={card.steps.length === 0}
      >
        {card.steps.map((step: Any, index: number) => (
          <li key={step.key ?? index} className="gev-voice-card-step" data-status={step.status}>
            <span className="gev-voice-card-step-label">{step.label}</span>
            <span className="gev-voice-card-sr">
              {step.statusText ? `, ${step.statusText}` : ''}
            </span>
            {step.detail ? (
              <span className="gev-voice-card-step-detail">{step.detail}</span>
            ) : null}
          </li>
        ))}
      </ol>
      <div id="gev-voice-card-result" className="gev-voice-card-result" hidden={!card.result.visible}>
        <div id="gev-voice-card-result-title" className="gev-voice-card-result-title">
          {card.result.title}
        </div>
        <div
          id="gev-voice-card-chips"
          className="gev-voice-card-chips"
          hidden={card.result.chips.length === 0}
        >
          {card.result.chips.map((chip: string, index: number) => (
            <span key={index} className="ui-chip gev-voice-card-chip" data-tone={chip}>
              {chip}
            </span>
          ))}
        </div>
        <ul id="gev-voice-card-lines" className="gev-voice-card-lines">
          {card.result.lines.map((line: string, index: number) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
        <ol
          id="gev-voice-card-referents"
          className="gev-voice-card-referents"
          aria-label={t('Referenced items')}
          hidden={card.result.referents.length === 0}
        >
          {card.result.referents.map((item: Any, index: number) => (
            <li key={index} value={item.n}>
              {item.label}
            </li>
          ))}
        </ol>
        <details
          id="gev-voice-card-notes"
          className="gev-voice-card-notes"
          hidden={card.result.notes.length === 0}
        >
          <summary>{t('NOTES & SOURCES')}</summary>
          <ul id="gev-voice-card-note-list" className="gev-voice-card-lines">
            {card.result.notes.map((note: string, index: number) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        </details>
      </div>
      <div id="gev-voice-card-live" className="gev-voice-card-sr" aria-live="polite" aria-atomic="true">
        {card.announce}
      </div>
    </section>
  );
}
