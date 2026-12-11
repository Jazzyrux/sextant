import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { useContextStore } from '../../../../ui/stores/context.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';
import { useMagasin } from '../../../lib/pont.ts';

type Any = Record<string, any>;

const CONTINUATION = '[data-awareness-focus-continuation]';

/** The identity of a Contacts control, kept across a live repaint. */
function controlKey(element: Element | null): string | null {
  if (!element) return null;
  if ((element as HTMLElement).matches?.(CONTINUATION)) return 'continuation';
  const { awarenessAction, awarenessLayer, awarenessId } = (
    element as HTMLElement
  ).dataset;
  if (awarenessAction) return `action:${awarenessAction}`;
  return awarenessLayer && awarenessId
    ? `target:${awarenessLayer}:${awarenessId}`
    : null;
}

/** The named areas of a Contacts subject or contact, one per line. */
function AwarenessNames({ names }: { names: Any }) {
  return (
    <details className="military-awareness-names">
      <summary>{names.summary}</summary>
      <div className="ui-scroll">
        {names.names.map((name: string, index: number) => (
          <React.Fragment key={index}>
            {index ? <br /> : null}
            {name}
          </React.Fragment>
        ))}
      </div>
    </details>
  );
}

/**
 * The Contacts panel inside Context, as `AwarenessPanel.vue` draws it. The
 * Contacts layer publishes its view (standby, results or empty); until it
 * does, the panel shows its initial markup. Buttons call the layer's
 * navigation as the person's own.
 *
 * A live repaint keeps focus on the same control by identity: browsers drop
 * focus from a node React moves, removes or disables, so the control is found
 * again by its key. When it is gone or disabled, focus continues at the note
 * beyond the list rather than jumping to another contact.
 */
export function PanneauAwareness({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<
    typeof applicationPinia
  >;
  const store = useMagasin(useContextStore(magasin));
  const view = store.awareness as Any | null;
  const layer = store.awarenessLayer as Any | null;
  const user = { origin: 'user' };
  const root = React.useRef<HTMLElement>(null);
  const focusedKey = React.useRef<string | null>(null);
  // A photo whose image failed to load stays hidden until another one
  // arrives. The failing image's own src is recorded, so a late error from a
  // previous photo never hides the current one.
  const [failedPhoto, setFailedPhoto] = React.useState('');

  // Track the control that holds focus by identity, so a repaint can put
  // focus back on it after React moved, removed or disabled its node.
  React.useEffect(() => {
    const panel = root.current;
    if (!panel) return;
    const enter = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      focusedKey.current = controlKey(target) ?? 'continuation';
    };
    const leave = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      const next = event.relatedTarget as Node | null;
      // A node React removed is gone before its focusout; that key must stay,
      // or the repaint would have nothing to put focus back on. A person
      // moving focus outside the panel clears it.
      if (target?.isConnected && (!next || !panel.contains(next)))
        focusedKey.current = null;
    };
    panel.addEventListener('focusin', enter);
    panel.addEventListener('focusout', leave);
    return () => {
      panel.removeEventListener('focusin', enter);
      panel.removeEventListener('focusout', leave);
    };
  }, []);
  // A control the repaint kept may stay focused; one it removed, moved or
  // disabled hands focus to the same control by identity, else the note.
  React.useLayoutEffect(() => {
    const key = focusedKey.current;
    const panel = root.current;
    if (!key || !panel) return;
    const active = document.activeElement as HTMLButtonElement | null;
    if (active && panel.contains(active) && !active.disabled) return;
    const retained =
      key === 'continuation'
        ? null
        : [
            ...panel.querySelectorAll<HTMLButtonElement>(
              'button[data-awareness-action], button[data-awareness-id]',
            ),
          ].find((control) => !control.disabled && controlKey(control) === key);
    (retained ?? panel.querySelector<HTMLElement>(CONTINUATION))?.focus?.({
      preventScroll: true,
    });
  });

  return (
    <aside id="military-awareness-panel" className="ui-scroll" ref={root}>
      {!view ? (
        <div className="military-awareness-standby">
          <strong>{t('CONTACTS CONTEXT OFF')}</strong>
          <span>{t('SELECT CONTACTS TO LOAD OBSERVED / MAPPED PROXIMITY')}</span>
        </div>
      ) : view.kind === 'standby' ? (
        <div className="military-awareness-standby">
          <strong>{view.title}</strong>
          <span>{view.text}</span>
        </div>
      ) : view.kind === 'results' ? (
        <>
          <div className="military-awareness-subject">{view.subject}</div>
          {view.photo && view.photo.src !== failedPhoto ? (
            <a
              className="military-awareness-photo"
              href={view.photo.link}
              target="_blank"
              rel="noopener"
            >
              <img
                src={view.photo.src}
                width={view.photo.width ?? undefined}
                height={view.photo.height ?? undefined}
                alt=""
                onError={(event) =>
                  setFailedPhoto(
                    event.currentTarget.getAttribute('src') ?? '',
                  )
                }
              />
              {view.photo.credit ? <small>{view.photo.credit}</small> : null}
            </a>
          ) : null}
          {view.subjectNames ? (
            <AwarenessNames names={view.subjectNames} />
          ) : null}
          <div
            className="military-awareness-controls"
            role="group"
            aria-label={view.navigation.label}
          >
            <BoutonUi
              data-awareness-action="previous"
              title={view.navigation.previous.title}
              disabled={view.navigation.previous.disabled}
              onClick={() => layer?.navigatePrevious(user)}
            >
              {view.navigation.previous.text}
            </BoutonUi>
            <BoutonUi
              data-awareness-action="focus"
              onClick={() => layer?.focusCurrent(user)}
            >
              {view.navigation.focus.text}
            </BoutonUi>
            <BoutonUi
              data-awareness-action="next"
              title={view.navigation.next.title}
              disabled={view.navigation.next.disabled}
              onClick={() => layer?.navigateNext(user)}
            >
              {view.navigation.next.text}
            </BoutonUi>
          </div>
          {view.rows.map((row: Any) => (
            <section
              key={row.id}
              className={['military-awareness-row', row.relationship]
                .filter(Boolean)
                .join(' ')}
            >
              <div>
                <strong>{row.label}</strong>
                <b aria-live="polite">{row.count}</b>
              </div>
              <small>{row.detail}</small>
              {row.nearest.length ? (
                <ul>
                  {row.nearest.map((item: Any) => (
                    <li key={item.key}>
                      {item.targetId ? (
                        <BoutonUi
                          className="military-awareness-target"
                          label={item.ariaLabel}
                          data-awareness-layer={item.layer}
                          data-awareness-id={item.targetId}
                          onClick={() =>
                            layer?.focusTarget(item.layer, item.targetId, user)
                          }
                        >
                          {item.label} <span>{item.distance}</span>
                        </BoutonUi>
                      ) : (
                        <span
                          className="military-awareness-target unavailable"
                          aria-label={item.ariaLabel}
                        >
                          {item.label} <span>{item.distance}</span>
                        </span>
                      )}
                      {item.names ? <AwarenessNames names={item.names} /> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
          <p
            className="military-awareness-note"
            tabIndex={-1}
            data-awareness-focus-continuation=""
          >
            {view.note}
          </p>
        </>
      ) : null}
    </aside>
  );
}
