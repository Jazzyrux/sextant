import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { useContextStore } from '../../../../ui/stores/context.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { useMagasin } from '../../../lib/pont.ts';
import { BoutonUi } from '../../../molecules/bouton-ui.tsx';
import { CurseurUi } from '../../../molecules/curseur-ui.tsx';

// A layout effect runs on the client only; the server render has no DOM.
const useIsoLayoutEffect =
  typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;

/** The scroller a newly selected mission returns to the top. */
const SCROLLER =
  ":root[data-ui-theme='cyber'] .cyber-panel-body, .global-context-panel-inner";

/**
 * The selected Space Mission inside Context, as `MissionDetail.vue` draws it.
 * The launches layer presents it and hides the panel while none is selected.
 * Every button calls the layer's own command through the store.
 */
export function DetailMissions({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ?? applicationPinia()) as ReturnType<
    typeof applicationPinia
  >;
  const contexte = useMagasin(useContextStore(magasin));
  const m = contexte.mission as any;
  const layer = contexte.missionsLayer as any;
  const rootRef = React.useRef<HTMLElement>(null);
  const speedBoxRef = React.useRef<HTMLDivElement>(null);
  const lastScrollRequest = React.useRef<unknown>(undefined);

  // Each newly presented selection returns the Context panel to the top.
  React.useEffect(() => {
    const request = m?.scrollRequest;
    if (request === undefined || request === lastScrollRequest.current) return;
    lastScrollRequest.current = request;
    const scroller = rootRef.current?.closest(SCROLLER);
    if (scroller) scroller.scrollTop = 0;
  }, [m?.scrollRequest]);

  // The slider's own events are read on its box: a range `input` event is not
  // guaranteed to bubble (a test dispatches a plain one), and the layer must
  // hear every move exactly once.
  useIsoLayoutEffect(() => {
    const box = speedBoxRef.current;
    if (!box) return;
    const onInput = (event: Event) => {
      const input = event.target as HTMLInputElement | null;
      if (input?.id !== 'space-mission-replay-speed') return;
      layer?.setReplaySpeed(Number(input.value));
    };
    box.addEventListener('input', onInput, true);
    return () => box.removeEventListener('input', onInput, true);
  }, [layer]);

  const replay = m?.replay;
  // A row is hidden while a mission is shown and lacks that field; with no
  // mission the whole panel is hidden, so the rows stand as rendered.
  const sansChamp = (value: unknown) => Boolean(m && !value);

  return (
    <aside
      id="space-mission-panel"
      ref={rootRef}
      className="context-space-mission-detail"
      aria-label={t('Selected Space Mission')}
      hidden={!m}
    >
      <div className="space-mission-view-header">
        <span>{t('SELECTED SPACE MISSION')}</span>
        <button
          type="button"
          data-mission-close=""
          title={t('Show all missions')}
          aria-label={t('Deselect mission')}
          onClick={() => layer?.deselectMission()}
        >
          ×
        </button>
      </div>
      <div className="space-mission-detail">
        <strong data-mission-title="">{m ? m.title : t('MISSION')}</strong>
        <span
          data-mission-field=""
          data-mission-provider=""
          hidden={sansChamp(m?.provider)}
        >
          {m?.provider}
        </span>
        <span data-mission-field="" hidden={sansChamp(m?.status)}>
          {t('STATUS · ')}
          <b data-mission-status="">{m?.status}</b>
        </span>
        <span data-mission-field="" hidden={sansChamp(m?.site)}>
          {t('LAUNCH SITE · ')}
          <b data-mission-site="">{m?.site}</b>
        </span>
        <span data-mission-field="" hidden={sansChamp(m?.time)}>
          {t('LAUNCH TIME · ')}
          <b data-mission-time="">{m?.time}</b>
        </span>
        <span data-mission-field="" hidden={sansChamp(m?.orbit)}>
          {t('ORBIT · ')}
          <b data-mission-orbit="">{m?.orbit}</b>
        </span>
        <span>
          {t('ASCENT PATH · ')}
          <b data-mission-ascent-source="">{m?.ascent}</b>
        </span>
        <span data-mission-field="" hidden={sansChamp(m?.distance)}>
          {t('CURRENT DISTANCE FROM EARTH · ')}
          <b data-mission-distance="">{m?.distance}</b>
        </span>
        <span data-mission-field="" hidden={sansChamp(m?.speed)}>
          {t('SATELLITE SPEED · ')}
          <b data-mission-speed="" title={m?.speedTitle}>
            {m?.speed}
          </b>
        </span>
      </div>
      <section className="mission-data-section">
        <h4>{t('PAYLOAD')}</h4>
        <div className="mission-table-scroll ui-scroll">
          <table className="mission-data-table">
            <thead>
              <tr>
                <th>{t('NAME')}</th>
                <th>{t('TYPE')}</th>
                <th>{t('DESTINATION')}</th>
              </tr>
            </thead>
            <tbody data-mission-payloads="">
              {m ? (
                <>
                  {!m.payloads.length ? (
                    <tr>
                      <td colSpan={3} className="mission-table-empty">
                        {t('PAYLOAD DATA UNAVAILABLE')}
                      </td>
                    </tr>
                  ) : null}
                  {m.payloads.map((payload: any, index: number) => (
                    <tr key={index}>
                      <td>
                        {payload.name}
                        {payload.detail ? <small>{payload.detail}</small> : null}
                      </td>
                      <td>{payload.type}</td>
                      <td>{payload.destination}</td>
                    </tr>
                  ))}
                  {m.payloadsMore ? (
                    <tr>
                      <td colSpan={3} className="mission-table-empty">
                        {m.payloadsMore}
                      </td>
                    </tr>
                  ) : null}
                </>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      <section
        className="mission-data-section"
        data-mission-stages-section=""
        hidden={Boolean(m && !m.stages.length)}
      >
        <h4>{t('STAGE / RE-ENTRY / RECOVERY')}</h4>
        <div className="mission-table-scroll ui-scroll">
          <table className="mission-data-table">
            <thead>
              <tr>
                <th>{t('STAGE')}</th>
                <th>{t('STATUS')}</th>
                <th>{t('FINAL POSITION')}</th>
              </tr>
            </thead>
            <tbody data-mission-stages="">
              {m ? (
                <>
                  {!m.stages.length ? (
                    <tr>
                      <td colSpan={3} className="mission-table-empty">
                        {t('NO STAGE RE-ENTRY / RECOVERY DATA')}
                      </td>
                    </tr>
                  ) : null}
                  {m.stages.map((stage: any, index: number) => (
                    <tr key={index}>
                      <td>
                        {stage.name}
                        {stage.detail ? <small>{stage.detail}</small> : null}
                      </td>
                      <td>{stage.status}</td>
                      <td>
                        {stage.destination}
                        <small>{stage.position}</small>
                      </td>
                    </tr>
                  ))}
                </>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      <div
        ref={speedBoxRef}
        className="mission-replay-speed-control"
        hidden={Boolean(m && !replay?.available)}
      >
        <div className="mission-replay-speed-header">
          <label htmlFor="space-mission-replay-speed">
            {t('REPLAY SPEED')}
          </label>
          <output
            className="gev-slider-value"
            htmlFor="space-mission-replay-speed"
            data-mission-replay-speed-output=""
          >
            {m ? replay.speedText : '1×'}
          </output>
        </div>
        <CurseurUi
          id="space-mission-replay-speed"
          hold
          min={0.25}
          max={4}
          step={0.25}
          data-mission-replay-speed=""
          aria-label={t('Replay speed multiplier')}
          value={m ? replay.speed : 1}
          style={
            m
              ? ({
                  '--replay-speed-progress': replay.speedProgress,
                } as React.CSSProperties)
              : undefined
          }
        />
        <div className="mission-replay-speed-scale" aria-hidden="true">
          <span>0.25×</span>
          <span>1×</span>
          <span>4×</span>
        </div>
      </div>
      <div className="mission-action-row">
        <button
          type="button"
          className="mission-focus-button"
          data-mission-focus=""
          onClick={() => layer?.focusSelectedLaunchSite()}
        >
          {t('FOCUS')}
        </button>
        <BoutonUi
          className="mission-replay-button"
          data-mission-replay=""
          pressed={Boolean(replay?.active)}
          title={t('Replay the estimated ascent with a following camera')}
          hidden={Boolean(m && (replay.active || !replay.available))}
          disabled={Boolean(m && !replay.available)}
          onClick={() => layer?.startSelectedReplay()}
        >
          {t('REPLAY ASCENT')}
        </BoutonUi>
        <div
          className={`mission-replay-transport${replay?.paused ? ' is-paused' : ''}`}
          data-mission-replay-transport=""
          hidden={!replay?.active}
          aria-label={replay?.transportLabel}
        >
          <button
            type="button"
            data-mission-replay-toggle=""
            title={m ? replay.toggleLabel : t('Pause replay')}
            aria-label={m ? replay.toggleLabel : t('Pause replay')}
            disabled={Boolean(m && !replay.active)}
            onClick={() => layer?.toggleReplayPause()}
          >
            {m ? replay.toggleText : 'Ⅱ'}
          </button>
          <button
            type="button"
            className="cancel"
            data-mission-replay-cancel=""
            title={t('Cancel replay')}
            aria-label={t('Cancel replay')}
            onClick={() => layer?.cancelReplay()}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </div>
      <div className="space-mission-nav">
        <button
          type="button"
          className="mission-nav-button"
          data-mission-prev=""
          title={t('Previous mission')}
          disabled={m?.previousDisabled}
          onClick={() => layer?.selectPreviousMission()}
        >
          <span aria-hidden="true">‹</span> {t('PREV')}
        </button>
        <span className="mission-nav-index" data-mission-index="">
          {m ? m.index : '—'}
        </span>
        <button
          type="button"
          className="mission-nav-button"
          data-mission-next=""
          title={t('Next mission')}
          disabled={m?.nextDisabled}
          onClick={() => layer?.selectNextMission()}
        >
          {t('NEXT')} <span aria-hidden="true">›</span>
        </button>
      </div>
      <button
        type="button"
        className="panel-layer-toggle"
        data-mission-show-all=""
        onClick={() => layer?.deselectMission()}
      >
        {t('SHOW ALL / DESELECT')}
      </button>
    </aside>
  );
}
