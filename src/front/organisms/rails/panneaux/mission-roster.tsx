import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { useContextStore } from '../../../../ui/stores/context.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';
import { VideUi } from '../../../molecules/vide-ui.tsx';

const CONTINUATION = '[data-mission-roster-focus-continuation]';
// A layout effect runs on the client only; the server render has no DOM.
const useIsoLayoutEffect =
  typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

/**
 * The Space Missions roster, as `MissionRoster.vue` draws it. The launches
 * layer presents it; until it does, the list shows its loading line. Hover,
 * pointer movement, keyboard focus and clicks reach the layer through the
 * store.
 *
 * Vue attached `mouseenter`, `mousemove`, `mouseleave`, `focus` and `blur` to
 * each row. `mouseenter` and `blur` do not bubble, and a test dispatches them
 * on a row, so the same listeners are attached here in the capture phase on
 * the list: they see the row's own events whatever dispatched them.
 */
export function RosterMissions({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<
    typeof applicationPinia
  >;
  const contexte = useMagasin(useContextStore(magasin));
  const roster = contexte.missionRoster as any;
  const layer = contexte.missionsLayer as any;

  const rootRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  // A changed roster resets the layer's preview; the row under the pointer
  // takes it back on its next movement.
  const pointerStale = React.useRef(false);
  // The row that had the keyboard when the roster last changed.
  const focusedId = React.useRef<string | null>(null);
  const forgetTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const rosterIndex = (element: Element | null) => {
    const row = element?.closest?.('[data-mission-roster-index]') as
      | HTMLElement
      | null;
    if (!row || !rootRef.current?.contains(row)) return null;
    return Number(row.dataset.missionRosterIndex);
  };

  const remember = (id: string) => {
    focusedId.current = id;
    if (forgetTimer.current) clearTimeout(forgetTimer.current);
    forgetTimer.current = null;
  };

  // Focus that left the rows (a user tabbed away, a row was removed) stops
  // being restored; a commit's own effect runs before this timer.
  const forgetSoon = () => {
    if (forgetTimer.current) clearTimeout(forgetTimer.current);
    forgetTimer.current = setTimeout(() => {
      forgetTimer.current = null;
      const root = rootRef.current;
      if (!root || !root.contains(document.activeElement)) focusedId.current = null;
    }, 0);
  };

  React.useEffect(
    () => () => {
      if (forgetTimer.current) clearTimeout(forgetTimer.current);
    },
    [],
  );

  // Vue read the focused row before its update. A render still sees the old
  // DOM, so the row under the keyboard is remembered here, before the commit
  // that may move or remove it.
  if (typeof document !== 'undefined') {
    const root = rootRef.current;
    const active = document.activeElement;
    if (root && active && root.contains(active)) {
      const row = (active as HTMLElement).closest?.(
        '[data-mission-roster-id]',
      ) as HTMLElement | null;
      if (row?.dataset.missionRosterId)
        focusedId.current = row.dataset.missionRosterId;
    }
  }

  useIsoLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const rowOf = (target: EventTarget | null) =>
      (target as HTMLElement | null)?.closest?.(
        '[data-mission-roster-id]',
      ) as HTMLElement | null;

    const enter = (event: Event) => {
      const row = rowOf(event.target);
      if (!row) return;
      pointerStale.current = false;
      layer?.rosterPointerEnter(Number(row.dataset.missionRosterIndex));
    };
    const move = (event: Event) => {
      const row = rowOf(event.target);
      if (!row || !pointerStale.current) return;
      pointerStale.current = false;
      layer?.rosterPointerEnter(Number(row.dataset.missionRosterIndex));
    };
    const leave = (event: Event) => {
      if (!rowOf(event.target)) return;
      layer?.rosterPointerLeave();
    };
    const focus = (event: Event) => {
      const row = rowOf(event.target);
      if (!row) return;
      remember(row.dataset.missionRosterId ?? '');
      layer?.rosterFocus(Number(row.dataset.missionRosterIndex));
    };
    const blur = (event: Event) => {
      const row = rowOf(event.target);
      if (!row) return;
      layer?.rosterBlur(rosterIndex((event as FocusEvent).relatedTarget as Element | null));
      forgetSoon();
    };

    list.addEventListener('mouseenter', enter, true);
    list.addEventListener('mousemove', move, true);
    list.addEventListener('mouseleave', leave, true);
    list.addEventListener('focus', focus, true);
    list.addEventListener('blur', blur, true);
    return () => {
      list.removeEventListener('mouseenter', enter, true);
      list.removeEventListener('mousemove', move, true);
      list.removeEventListener('mouseleave', leave, true);
      list.removeEventListener('focus', focus, true);
      list.removeEventListener('blur', blur, true);
    };
  }, [layer]);

  // A refresh keeps keyboard focus on the same mission by identity: a browser
  // drops focus from a row it moves, so the row is found again by id, or
  // focus continues beyond the list when the mission departed. A changed
  // roster also resets the layer's preview.
  useIsoLayoutEffect(() => {
    pointerStale.current = true;
    const root = rootRef.current;
    const id = focusedId.current;
    if (!root || !id) return;
    if (!root.contains(document.activeElement)) {
      const retained = [...root.querySelectorAll('[data-mission-roster-id]')].find(
        (row) => (row as HTMLElement).dataset.missionRosterId === id,
      );
      (retained ?? root.querySelector(CONTINUATION))?.focus?.({
        preventScroll: true,
      });
    }
    const index = rosterIndex(document.activeElement);
    if (index !== null) layer?.rosterFocus(index);
  });

  return (
    <div
      id="space-mission-roster"
      ref={rootRef}
      className="space-mission-roster"
      aria-label={t('Available Space Missions')}
    >
      <div className="space-mission-roster-header">
        <div>
          <strong>{t('AVAILABLE MISSIONS')}</strong>
          <span>{t('SELECT A MISSION TO INSPECT')}</span>
        </div>
        <output data-mission-roster-count>
          {roster ? roster.count : '—'}
        </output>
      </div>
      <div
        ref={listRef}
        className="space-mission-roster-list ui-scroll"
        data-mission-roster-list=""
      >
        {!roster ? (
          <VideUi
            className="space-mission-roster-empty"
            titre={t('LOADING 30-DAY MISSION INDEX')}
          />
        ) : !roster.entries.length ? (
          <VideUi className="space-mission-roster-empty" titre={roster.empty} />
        ) : (
          roster.entries.map((entry: any) => (
            <button
              key={entry.id}
              type="button"
              className="space-mission-roster-item"
              data-mission-roster-index={entry.index}
              data-mission-roster-id={entry.id}
              aria-label={entry.ariaLabel}
              onClick={() => layer?.selectMissionAt(entry.index)}
            >
              <span
                className="space-mission-roster-marker"
                style={
                  {
                    '--mission-roster-color': entry.color,
                  } as React.CSSProperties
                }
                aria-hidden="true"
              ></span>
              <span className="space-mission-roster-copy">
                <strong>{entry.label}</strong>
                <small>
                  {entry.provider} · {entry.date}
                </small>
              </span>
              <span className="space-mission-roster-chevron" aria-hidden="true">
                ›
              </span>
            </button>
          ))
        )}
      </div>
      <p
        className="space-mission-roster-focus-continuation"
        tabIndex={-1}
        data-mission-roster-focus-continuation=""
      >
        {t('TAB PREVIEWS · ENTER / SPACE SELECTS')}
      </p>
    </div>
  );
}
