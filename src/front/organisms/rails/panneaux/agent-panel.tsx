import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { createAgentPanel } from '../../../../ui/views/panels/agentPanelLogic.js';
import './agent-panel.css';

// The agents console, rendered from `agentPanelLogic.js`: the same state, the
// same eleven calls, the same markup, classes and texts as `AgentPanel.vue`.
// The logic module hands back Vue refs; this component re-renders after each
// action so the screen follows them.

type Any = Record<string, any>;

export function AgentPanel() {
  const [logic] = React.useState(() => createAgentPanel() as Any);
  const [tick, bump] = React.useReducer((n: number) => n + 1, 0);

  React.useEffect(() => {
    void Promise.resolve(logic.load()).then(bump);
  }, [logic]);

  const run = (action: () => unknown) => {
    void Promise.resolve(action()).then(bump);
  };

  const consoleData = logic.consoleData.value as Any | null;
  const form = logic.form.value as Any;
  const setForm = (patch: Any) => {
    logic.form.value = { ...form, ...patch };
    bump();
  };
  const busy = Boolean(logic.busy.value);
  const statuses = logic.statuses as string[];
  const sectors = (logic.sectors.value || []) as Any[];

  return (
    <div className="pi-agent-console bib-contrat" data-agent-panel-tick={tick}>
      {logic.error.value ? <p className="pi-error">{logic.error.value}</p> : null}

      {consoleData?.platform ? (
        <section className="pi-block">
          <p className="pi-sub">{t('Level 1 · platform')}</p>
          <ul className="pi-metrics">
            <li>
              <span>{t('Census')}</span>
              <strong>{consoleData.platform.book?.total ?? 0}</strong>
            </li>
            <li>
              <span>{t('Harvest now')}</span>
              <strong>{consoleData.platform.agents?.harvest?.cycles ?? 0}</strong>
            </li>
            <li>
              <span>{t('Agent 2 · enrichment')}</span>
              <strong>{consoleData.platform.agents?.enrich?.cycles ?? 0}</strong>
            </li>
            <li>
              <span>{t('Source watch')}</span>
              <strong>
                {consoleData.platform.sourceWatch?.candidates ?? 0} ·{' '}
                {consoleData.platform.visual?.queued ?? 0}/{consoleData.platform.visual?.total ?? 0}
              </strong>
            </li>
            <li>
              <span>{t('Sources')}</span>
              <strong>
                {consoleData.platform.sources?.counts?.total ?? 0} ·{' '}
                {consoleData.platform.sources?.counts?.actionable ?? 0} {t('Ready')}
              </strong>
            </li>
          </ul>
          <div className="pi-actions">
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.platformAction('start'))}>
              {t('Start both agents')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.platformAction('harvest'))}>
              {t('Harvest now')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.platformAction('enrich'))}>
              {t('Agent 2 · enrichment')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.platformAction('scout'))}>
              {t('Source watch')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.visualAction())}>
              {t('Run the watch again')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.platformAction('stop'))}>
              {t('Stop both agents')}
            </button>
          </div>
        </section>
      ) : null}

      {consoleData?.platform?.army ? (
        <section className="pi-block">
          <p className="pi-sub">
            {t('Country army')}{' '}
            <span className="pi-chip">{consoleData.platform.army.running ? '24/7' : 'off'}</span>
          </p>
          <ul className="pi-metrics">
            <li>
              <span>{t('Units')}</span>
              <strong>
                {consoleData.platform.army.units ?? 0} ·{' '}
                {consoleData.platform.army.visited ?? 0} {t('Visited')}
              </strong>
            </li>
            <li>
              <span>{t('Census')}</span>
              <strong>{consoleData.platform.army.withBook ?? 0}</strong>
            </li>
            <li>
              <span>{t('Quantitative')}</span>
              <strong>{consoleData.platform.army.withQuantitative ?? 0}</strong>
            </li>
            <li>
              <span>{t('Qualitative')}</span>
              <strong>{consoleData.platform.army.withQualitative ?? 0}</strong>
            </li>
            <li>
              <span>{t('Sources')}</span>
              <strong>{consoleData.platform.army.withSourceRole ?? 0}</strong>
            </li>
          </ul>
          <p className="pi-muted">
            {consoleData.platform.army.runs ?? 0} {t('Army cycle')} ·{' '}
            {consoleData.platform.army.lastRunAt || '—'}
          </p>
          <div className="pi-actions">
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.armyAction('start'))}>
              {t('Start both agents')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.armyAction('cycle'))}>
              {t('Run an army cycle')}
            </button>
            <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.armyAction('stop'))}>
              {t('Stop both agents')}
            </button>
          </div>
          <ul className="pi-list">
            {((consoleData.platform.army.topUnits || []) as Any[]).slice(0, 8).map((unit) => (
              <li key={unit.country}>
                <strong>
                  {unit.country} · {unit.name}
                </strong>
                <span className="pi-muted">
                  {t('Census')} {unit.book ?? 0} · {t('Quantitative')} {unit.quantitative ?? 0} ·{' '}
                  {t('Qualitative')} {unit.qualitative ?? 0}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="pi-block">
        <p className="pi-sub">{t('Level 2 · my micro agents')}</p>
        <p className="pi-muted">
          {consoleData?.account || '—'} · {consoleData?.plan || '—'} ·{' '}
          {consoleData?.agents?.length ?? 0}/{consoleData?.limits?.agents ?? '∞'}
        </p>

        <div className="pi-form">
          <input
            className="pi-field"
            value={form.name}
            placeholder={t('Agent name')}
            aria-label={t('Agent name')}
            onChange={(event) => setForm({ name: event.target.value })}
          />
          <select
            className="pi-select"
            aria-label={t('Sector')}
            value={form.sector}
            onChange={(event) => setForm({ sector: event.target.value })}
          >
            <option value="">{t('All sectors')}</option>
            {sectors.map((sector) => (
              <option key={sector.id} value={sector.id}>
                {sector.label}
              </option>
            ))}
          </select>
          <input
            className="pi-field"
            value={form.city}
            placeholder={t('City')}
            aria-label={t('City')}
            onChange={(event) => setForm({ city: event.target.value })}
          />
          <input
            className="pi-field"
            maxLength={2}
            value={form.country}
            placeholder={t('Country')}
            aria-label={t('Country')}
            onChange={(event) => setForm({ country: event.target.value })}
          />
          <input
            className="pi-field"
            value={form.query}
            placeholder={t('Keyword')}
            aria-label={t('Keyword')}
            onChange={(event) => setForm({ query: event.target.value })}
          />
          <input
            className="pi-field"
            type="number"
            min={0}
            value={form.minEmployees}
            placeholder={t('Min employees')}
            aria-label={t('Min employees')}
            onChange={(event) => setForm({ minEmployees: event.target.value })}
          />
          <label className="pi-check">
            <input
              type="checkbox"
              checked={Boolean(form.requireContact)}
              onChange={(event) => setForm({ requireContact: event.target.checked })}
            />
            {t('Public contact')}
          </label>
          <label className="pi-check">
            <input
              type="checkbox"
              checked={Boolean(form.requireWebsite)}
              onChange={(event) => setForm({ requireWebsite: event.target.checked })}
            />
            {t('Website')}
          </label>
          <input
            className="pi-field"
            type="number"
            min={15}
            max={1440}
            aria-label={t('Every (minutes)')}
            value={form.intervalMinutes}
            onChange={(event) => setForm({ intervalMinutes: Number(event.target.value) })}
          />
          <input
            className="pi-field"
            type="number"
            min={1}
            max={100}
            aria-label={t('Max findings')}
            value={form.limit}
            onChange={(event) => setForm({ limit: Number(event.target.value) })}
          />
          <button className="pi-button" type="button" disabled={busy} onClick={() => run(() => logic.createAgent())}>
            {t('Create')}
          </button>
        </div>

        <ul className="pi-list">
          {((consoleData?.agents || []) as Any[]).map((agent) => (
            <li key={agent.id}>
              <strong>{agent.name}</strong>
              <span className="pi-chip">{agent.status}</span>
              <span className="pi-muted">
                {[agent.brief.sector, agent.brief.city, agent.brief.country].filter(Boolean).join(' · ')}
              </span>
              <span className="pi-muted">
                {agent.intervalMinutes} {t('Minutes')}
              </span>
              <button className="pi-mini" type="button" disabled={busy} onClick={() => run(() => logic.runAgent(agent.id))}>
                {t('Run')}
              </button>
              <button className="pi-link" type="button" disabled={busy} onClick={() => run(() => logic.toggleAgent(agent))}>
                {agent.status === 'paused' ? t('Resume') : t('Pause')}
              </button>
              <button className="pi-link" type="button" disabled={busy} onClick={() => run(() => logic.removeAgent(agent.id))}>
                {t('Delete')}
              </button>
            </li>
          ))}
          {!(consoleData?.agents || []).length ? (
            <li className="pi-muted">{t('No agents yet.')}</li>
          ) : null}
        </ul>
      </section>

      <section className="pi-block">
        <p className="pi-sub">{t('Findings')}</p>
        {((consoleData?.findings || []) as Any[]).map((finding) => (
          <article key={finding.id} className="pi-intel-card">
            <header>
              <strong>{finding.name}</strong>
              <span className="pi-score">{finding.score}</span>
            </header>
            <p className="pi-muted">{finding.reason}</p>
            <p className="pi-muted">
              {[finding.sector, finding.city, finding.country].filter(Boolean).join(' · ')}
            </p>
            <select
              className="pi-select"
              value={finding.status}
              onChange={(event) => run(() => logic.setFindingStatus(finding, event.target.value))}
            >
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </article>
        ))}
        {!(consoleData?.findings || []).length ? (
          <p className="pi-muted">{t('No findings yet.')}</p>
        ) : null}
      </section>
    </div>
  );
}
