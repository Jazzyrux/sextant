import * as React from 'react';
import { t } from '../../../i18n/index.js';

// The platform's console: what the deployment can do (layers, agents,
// connectors, skills, use cases), whether each connector answers right now, and
// the queue of "demandes d'ajouts" that decides what comes next.
//
// Nothing here is hard-coded: the lists and the request kinds come from
// /api/platform/catalog and /api/platform/requests, so a drop-in plugin appears
// in this panel without a frontend change.
//
// Port of `src/ui/views/panels/PlatformPanel.vue`. The classes are the ones
// `src/ui/styles/business-chat.css` styles; the four rules the SFC carried in
// its scoped block are inline here, so the layout is the one the page shipped
// without touching a stylesheet.

type Entry = {
  id: string;
  kind: string;
  label: string;
  requires?: string[];
  status: string;
  description?: string;
  input?: Record<string, unknown>;
};

type Catalog = {
  kinds?: { id: string; label: string }[];
  entries?: Entry[];
};

type PlatformRequest = {
  id: string;
  kind: string;
  title: string;
  status: string;
  votes: number;
  detail?: string;
};

type Form = { kind: string; title: string; detail: string; requester: string };

const GROUPS = ['layer', 'agent', 'connector', 'skill', 'use-case'];

const fullWidth: React.CSSProperties = {
  width: '100%',
  maxWidth: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
};

export function ConsolePlateforme() {
  const [catalog, setCatalog] = React.useState<Catalog | null>(null);
  const [connectors, setConnectors] = React.useState<
    { id: string; health?: { ok: boolean; detail?: string } }[]
  >([]);
  const [requests, setRequests] = React.useState<PlatformRequest[]>([]);
  const [requestMeta, setRequestMeta] = React.useState<{
    kinds: string[];
    statuses: string[];
  }>({ kinds: [], statuses: [] });
  const [ai, setAi] = React.useState<Record<string, any> | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState<Form>({
    kind: 'connector',
    title: '',
    detail: '',
    requester: '',
  });
  const [showForm, setShowForm] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [catalogResponse, requestResponse, aiResponse] = await Promise.all([
        fetch('/api/platform/catalog', { cache: 'no-store' }),
        fetch('/api/platform/requests?limit=30', { cache: 'no-store' }),
        fetch('/api/ai/status', { cache: 'no-store' }),
      ]);
      if (catalogResponse.ok) setCatalog(await catalogResponse.json());
      if (requestResponse.ok) {
        const payload = await requestResponse.json();
        setRequests(payload.requests || []);
        setRequestMeta({
          kinds: payload.kinds || [],
          statuses: payload.statuses || [],
        });
      }
      if (aiResponse.ok) setAi(await aiResponse.json());
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  const loadConnectors = React.useCallback(async () => {
    try {
      const response = await fetch('/api/platform/connectors', {
        cache: 'no-store',
      });
      if (response.ok)
        setConnectors((await response.json()).connectors || []);
    } catch {
      // Health is an indicator; a failed probe must not blank the catalog.
    }
  }, []);

  React.useEffect(() => {
    void load();
    void loadConnectors();
    const poll = setInterval(() => void loadConnectors(), 60_000);
    return () => clearInterval(poll);
  }, [load, loadConnectors]);

  const healthOf = (id: string) =>
    connectors.find((entry) => entry.id === id)?.health || null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.title.trim() || busy) return;
    setBusy(true);
    try {
      const response = await fetch('/api/platform/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setForm({ kind: form.kind, title: '', detail: '', requester: '' });
      setShowForm(false);
      await load();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const vote = async (request: PlatformRequest) => {
    try {
      await fetch(`/api/platform/requests/${request.id}/vote`, {
        method: 'POST',
      });
      await load();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  const statusClass = (status: string) => `pp-status pp-status--${status}`;

  const groups = GROUPS.map((kind) => {
    const entries = catalog?.entries || [];
    return {
      kind,
      label: catalog?.kinds?.find((entry) => entry.id === kind)?.label || kind,
      entries: entries.filter((entry) => entry.kind === kind),
    };
  });

  return (
    <div className="pp-root ui-scroll bib-contrat" style={fullWidth}>
      {error ? <p className="pp-error">{error}</p> : null}

      {ai ? (
        <section className={`pp-ai${ai.reachable ? '' : ' is-down'}`}>
          <p className="pp-title">
            {t('AI model')}
            <span className="pp-badge">
              {ai.free ? t('Local · free') : t('Hosted')}
            </span>
          </p>
          <p className="pp-ai-line">
            <span translate="no">{ai.model}</span>
            {' · '}
            {ai.reachable ? t('Ready') : t('Not running')}
          </p>
          <p className="pp-ai-line">
            {t('Calls this period: {used}/{limit}', {
              used: ai.quota?.used ?? 0,
              limit: ai.quota?.limit ?? '—',
            })}
          </p>
          {ai.hint ? (
            <p className="pp-ai-hint" translate="no">
              {ai.hint}
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="pp-head" style={{ flexWrap: 'wrap', minWidth: 0 }}>
        <p className="pp-title">{t('Platform capabilities')}</p>
        <button className="pp-mini" type="button" onClick={() => loadConnectors()}>
          {t('Test connectors')}
        </button>
      </div>

      {groups.map((group) => (
        <section key={group.kind} className="pp-group">
          <h4>
            {group.label}
            <span className="pp-count">{group.entries.length}</span>
          </h4>
          <ul className="pp-list">
            {group.entries.map((entry) => {
              const health = healthOf(entry.id);
              return (
                <li
                  key={entry.id}
                  className={`pp-entry pp-entry--${entry.status}`}
                  style={{
                    gridTemplateColumns: 'minmax(0, 1fr) auto',
                    alignItems: 'baseline',
                  }}
                >
                  <span className="pp-name">{entry.label}</span>
                  <span className="pp-id" translate="no">
                    {entry.id}
                  </span>
                  {entry.requires?.length ? (
                    <span className="pp-req" translate="no">
                      {entry.requires.join(' · ')}
                    </span>
                  ) : null}
                  {entry.kind === 'connector' ? (
                    <span
                      className={`pp-dot ${
                        health?.ok ? 'is-up' : health ? 'is-down' : ''
                      }`}
                      title={health?.detail || t('Not probed yet')}
                    />
                  ) : (
                    <span
                      className={`pp-dot ${
                        entry.status === 'available' ? 'is-up' : ''
                      }`}
                    />
                  )}
                  {entry.description ? (
                    <p className="pp-desc" style={{ gridColumn: '1 / -1' }}>
                      {entry.description}
                    </p>
                  ) : null}
                  {entry.input ? (
                    <p className="pp-input" translate="no" style={{ gridColumn: '1 / -1' }}>
                      {Object.keys(entry.input).join(', ') || '—'}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <div className="pp-head" style={{ flexWrap: 'wrap', minWidth: 0 }}>
        <p className="pp-title">{t('Requests for additions')}</p>
        <button
          className="pp-mini"
          type="button"
          onClick={() => setShowForm(!showForm)}
        >
          {showForm ? t('Cancel') : t('New request')}
        </button>
      </div>

      {showForm ? (
        <form className="pp-form" onSubmit={submit}>
          <select
            className="pp-select"
            style={fullWidth}
            aria-label={t('Request kind')}
            value={form.kind}
            onChange={(event) => setForm({ ...form, kind: event.target.value })}
          >
            {requestMeta.kinds.map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
          <input
            className="pp-field"
            style={fullWidth}
            maxLength={200}
            placeholder={t('What should be added?')}
            aria-label={t('What should be added?')}
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
          />
          <textarea
            className="pp-field"
            style={fullWidth}
            rows={2}
            maxLength={4000}
            placeholder={t('Source, territory, expected outcome…')}
            aria-label={t('Details')}
            value={form.detail}
            onChange={(event) => setForm({ ...form, detail: event.target.value })}
          />
          <input
            className="pp-field"
            style={fullWidth}
            maxLength={120}
            placeholder={t('Who is asking?')}
            aria-label={t('Who is asking?')}
            value={form.requester}
            onChange={(event) =>
              setForm({ ...form, requester: event.target.value })
            }
          />
          <button
            className="pp-submit"
            style={fullWidth}
            type="submit"
            disabled={busy || !form.title.trim()}
          >
            {t('Queue the request')}
          </button>
        </form>
      ) : null}

      <ul className="pp-requests">
        {requests.map((request) => (
          <li key={request.id} className="pp-request">
            <div
              className="pp-request-top"
              style={{ flexWrap: 'wrap', minWidth: 0 }}
            >
              <span className={statusClass(request.status)} translate="no">
                {request.status}
              </span>
              <span className="pp-kind" translate="no">
                {request.kind}
              </span>
              <button
                className="pp-vote"
                type="button"
                aria-label={t('Vote for this request')}
                onClick={() => vote(request)}
              >
                {`▲ ${request.votes}`}
              </button>
            </div>
            <strong>{request.title}</strong>
            {request.detail ? (
              <p className="pp-desc">{request.detail}</p>
            ) : null}
          </li>
        ))}
        {!requests.length ? (
          <li className="pp-empty">{t('No requests yet.')}</li>
        ) : null}
      </ul>
    </div>
  );
}
