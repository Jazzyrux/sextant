import { t } from '../../../i18n/index.js';

type Any = Record<string, any>;

/** The two agent strips under the thread, and the search-provider foot line. */
export function BandeauAgents({
  status,
  registersLine,
  swarmLine,
  swarmRunning,
  onRunOnce,
  onToggleSwarm,
}: {
  status: Any | null;
  registersLine: string;
  swarmLine: string;
  swarmRunning: boolean;
  onRunOnce: (which: string) => void;
  onToggleSwarm: () => void;
}) {
  return (
    <>
      <div className="bc-agent-strip">
        <span>
          {t('Agent 1 · registries')}{' '}
          <b>{status?.agents?.harvest?.cycles ?? 0}</b>
        </span>
        <span>
          {t('Agent 2 · enrichment')}{' '}
          <b>{status?.agents?.enrich?.cycles ?? 0}</b>
        </span>
        <button type="button" className="bc-mini" onClick={() => onRunOnce('harvest')}>
          {t('Harvest now')}
        </button>
        <button type="button" className="bc-mini" onClick={() => onRunOnce('enrich')}>
          {t('Enrich now')}
        </button>
      </div>
      <div
        className="bc-agent-strip bc-registers"
        title={t('Register directory and swarm control')}
      >
        <span>◉ {registersLine}</span>
        <span className={swarmRunning ? 'is-live' : undefined}>⇢ {swarmLine}</span>
        {status?.discovery ? (
          <span>
            ◎ {status.discovery.candidates} {t('sources watched')}
          </span>
        ) : null}
        <button type="button" className="bc-mini" onClick={onToggleSwarm}>
          {swarmRunning ? t('Stop the swarm') : t('Start the swarm')}
        </button>
      </div>
      {status?.searchProvider ? (
        <p className="bc-foot">
          {t('Search provider: {provider}', { provider: status.searchProvider })}
        </p>
      ) : (
        <p className="bc-foot">
          {t(
            'No search provider configured: enrichment stays on the company’s own public pages.',
          )}
        </p>
      )}
    </>
  );
}
