import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { BarreQuestion } from '../../molecules/chat/barre-question.tsx';
import { MessageChat } from '../../molecules/chat/message-chat.tsx';
import { BandeauAgents } from '../../molecules/chat/bandeau-agents.tsx';
import { ConsolePlateforme } from './console-plateforme.tsx';
import { ConsoleIntel } from './console-intel.tsx';
import { PHRASE_SANS_SERVEUR, phraseErreur, serveurAbsent } from '../../lib/releve.ts';

type Any = Record<string, any>;

// Cesium belongs to the map modules, not to a view: the camera is reached
// through the standalone debugging handle the application publishes, and the
// ellipsoid the viewer already holds does the cartographic conversion.
const RADIANS = Math.PI / 180;

const EXAMPLES = [
  'je cherche les chocolatiers de ma ville',
  'je suis une entreprise qui vend du chocolat, qui sont mes cibles ?',
  'combien d’entreprises par secteur à Lyon ?',
];

/** Read the camera from the debugging handle the application publishes. */
function cameraPoint() {
  const viewer = (globalThis as Any).window?.__godsEyeView?.viewer;
  const cartographic = viewer?.camera?.positionCartographic;
  if (!cartographic) return null;
  return {
    lat: cartographic.latitude / RADIANS,
    lon: cartographic.longitude / RADIANS,
  };
}

function flyTo(view: Any) {
  const viewer = (globalThis as Any).window?.__godsEyeView?.viewer;
  const ellipsoid = viewer?.scene?.globe?.ellipsoid;
  if (!viewer || !ellipsoid || !view) return;
  viewer.camera.flyTo({
    destination: ellipsoid.cartographicToCartesian({
      longitude: view.lon * RADIANS,
      latitude: view.lat * RADIANS,
      height: view.height || 20000,
    }),
    duration: 1.6,
  });
}

/**
 * The business intelligence chat.
 *
 * It starts as one line across the top of the globe and docks to the right as
 * soon as a conversation begins, so the map stays visible while the answers,
 * the company cards and the agent counters take their place beside it.
 *
 * Everything it shows comes from `/api/businesses/*`: the agents' book, their
 * status and the chat engine's structured answer. No answer is invented here,
 * and every call is the one this view made before.
 */
export function BarreChat() {
  const [open, setOpen] = React.useState(false);
  const [extensions, setExtensions] = React.useState(false);
  const [intelOpen, setIntelOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [messages, setMessages] = React.useState<Any[]>([]);
  const [dossiers, setDossiers] = React.useState<Record<string, Any>>({});
  const [status, setStatus] = React.useState<Any | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [registers, setRegisters] = React.useState<Any | null>(null);
  const [collapsed, setCollapsed] = React.useState(false);
  // A published site has no server: the bar must say so, not claim the agents
  // are offline, and must not poll a host that answers with its own page.
  const [sansServeur, setSansServeur] = React.useState(false);

  const barEl = React.useRef<HTMLFormElement>(null);
  const thread = React.useRef<HTMLDivElement>(null);

  const book = status?.book || null;
  const agentsRunning = Boolean(status?.running);

  const registersLine = React.useMemo(() => {
    const coverage = registers?.coverage;
    if (!coverage) return t('World registers');
    return t('{count} countries · {open} readable', {
      count: coverage.directory,
      open: coverage.machineReadable,
    });
  }, [registers]);

  const swarmLine = React.useMemo(() => {
    const swarm = registers?.swarm;
    if (!swarm) return t('Swarm');
    return t('{lanes} lanes · {processed} done', {
      lanes: swarm.lanes,
      processed: swarm.stats?.processed ?? 0,
    });
  }, [registers]);

  const swarmRunning = Boolean(registers?.swarm?.running);
  const agentLine = book
    ? t('{count} companies · {pending} queued', {
        count: book.total,
        pending: book.pending,
      })
    : sansServeur
      ? t('Agents hors ligne : ce site est publié sans serveur')
      : t('Agents offline');

  const loadStatus = React.useCallback(async () => {
    try {
      const response = await fetch('/api/businesses/status', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setStatus(await response.json());
      setError(null);
    } catch (failure) {
      setStatus(null);
      if (sansServeur) setError(phraseErreur(failure));
    }
  }, [sansServeur]);

  const loadRegisters = React.useCallback(async () => {
    try {
      const response = await fetch('/api/businesses/registers', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setRegisters(await response.json());
    } catch {
      setRegisters(null);
    }
  }, []);

  const toggleSwarm = async () => {
    try {
      await fetch('/api/businesses/swarm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: swarmRunning ? 'stop' : 'start' }),
      });
      await loadRegisters();
    } catch (failure) {
      setError(sansServeur ? PHRASE_SANS_SERVEUR : phraseErreur(failure));
    }
  };

  const toggleAgents = async () => {
    const action = agentsRunning ? 'stop' : 'start';
    try {
      await fetch('/api/businesses/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      await loadStatus();
    } catch (failure) {
      setError(sansServeur ? PHRASE_SANS_SERVEUR : phraseErreur(failure));
    }
  };

  const runOnce = async (which: string) => {
    try {
      await fetch('/api/businesses/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: which }),
      });
    } catch (failure) {
      setError(sansServeur ? PHRASE_SANS_SERVEUR : phraseErreur(failure));
    }
    await loadStatus();
  };

  const ask = async (text?: string) => {
    const message = String(text ?? draft).trim();
    if (!message || busy) return;
    setOpen(true);
    setCollapsed(false);
    setDraft('');
    setMessages((previous) => [
      ...previous,
      { role: 'user', text: message },
    ]);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/businesses/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, at: cameraPoint() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(payload.error || `HTTP ${response.status}`);
      setMessages((previous) => [
        ...previous,
        { role: 'assistant', text: payload.answer || '', response: payload },
      ]);
      if (payload.view) flyTo(payload.view);
    } catch (failure) {
      setMessages((previous) => [
        ...previous,
        {
          role: 'assistant',
          text: t('The business agents answered with an error: {message}', {
            message: (failure as Error).message,
          }),
          response: null,
        },
      ]);
    } finally {
      setBusy(false);
      void loadStatus();
    }
  };

  const setDossierEntry = (id: string, value: Any) =>
    setDossiers((previous) => ({ ...previous, [id]: value }));

  /**
   * The enrichment agent stores a dossier on the row it worked on; when there
   * is none yet, the research route reads the registry, the legal notice and
   * the platform pages now. Either way every value shown is one the fiche
   * holds.
   */
  const openDossier = async (company: Any) => {
    if (!company?.id) return;
    if (dossiers[company.id]) {
      setDossiers((previous) => {
        const next = { ...previous };
        delete next[company.id];
        return next;
      });
      return;
    }
    setDossierEntry(company.id, { loading: true });
    try {
      const stored = await fetch(
        `/api/businesses/company?id=${encodeURIComponent(company.id)}`,
        { cache: 'no-store' },
      );
      let payload: Any = stored.ok ? await stored.json() : {};
      if (!payload.dossier) {
        const response = await fetch('/api/businesses/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: company.id }),
        });
        payload = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(payload.error || `HTTP ${response.status}`);
      }
      if (!payload.dossier)
        throw new Error(
          'Le dossier n’a rien pu établir pour cette entreprise.',
        );
      setDossierEntry(company.id, { dossier: payload.dossier });
      if (payload.company) Object.assign(company, payload.company);
    } catch (failure) {
      setDossierEntry(company.id, { error: phraseErreur(failure) });
    }
  };

  // The bar publishes its own bottom edge so the chrome under it (the globe
  // actions row) can hang beneath it: with a fixed offset the actions sat on
  // the bar's command sub-row as soon as the bar grew a second line.
  const publishBarBottom = React.useCallback(() => {
    const node = barEl.current;
    if (!node) return;
    document.documentElement.style.setProperty(
      '--bc-bar-bottom',
      `${Math.round(node.getBoundingClientRect().bottom)}px`,
    );
  }, []);

  React.useEffect(() => {
    let poll: ReturnType<typeof setInterval> | null = null;
    let observer: ResizeObserver | null = null;
    publishBarBottom();
    if (typeof ResizeObserver === 'function' && barEl.current) {
      observer = new ResizeObserver(publishBarBottom);
      observer.observe(barEl.current);
    }
    // One probe decides: with a server the bar reads and polls as before; on a
    // published site it reads nothing and says why. The chain is abortable, so
    // an unmount leaves no pending promise behind.
    const abort = new AbortController();
    let alive = true;
    void (async () => {
      const absent = await serveurAbsent(abort.signal);
      if (!alive) return;
      if (absent) {
        setSansServeur(true);
        return;
      }
      await loadStatus();
      if (!alive) return;
      await loadRegisters();
      if (!alive) return;
      poll = setInterval(() => {
        void loadStatus();
        void loadRegisters();
      }, 20_000);
    })();
    return () => {
      alive = false;
      abort.abort();
      if (poll) clearInterval(poll);
      observer?.disconnect();
      document.documentElement.style.removeProperty('--bc-bar-bottom');
    };
  }, [loadStatus, loadRegisters, publishBarBottom]);

  // The thread follows the last message, as it did after every send.
  React.useEffect(() => {
    const node = thread.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy]);

  const close = () => {
    setOpen(false);
    setCollapsed(false);
  };

  const className = [
    'business-chat',
    open ? 'business-chat--open' : '',
    collapsed ? 'business-chat--collapsed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <section
      id="business-chat"
      className={className}
      aria-label={t('Business intelligence chat')}
    >
      <BarreQuestion
        barRef={barEl}
        draft={draft}
        onDraft={setDraft}
        onAsk={() => void ask()}
        busy={busy}
        open={open}
        collapsed={collapsed}
        onCollapse={() => setCollapsed((value) => !value)}
        onClose={close}
        agentLine={agentLine}
        agentsRunning={agentsRunning}
        onToggleAgents={() => void toggleAgents()}
        intelOpen={intelOpen}
        onIntel={() => {
          setIntelOpen((value) => !value);
          setExtensions(false);
          setOpen(true);
        }}
        extensions={extensions}
        onExtensions={() => {
          setExtensions((value) => !value);
          setIntelOpen(false);
          setOpen(true);
        }}
      />

      {open ? (
        <div className="bc-panel" hidden={collapsed}>
          {extensions ? (
            <ConsolePlateforme />
          ) : intelOpen ? (
            <ConsoleIntel />
          ) : (
            <div
              className="bc-thread ui-scroll"
              ref={thread}
              role="log"
              aria-live="polite"
            >
              {!messages.length ? (
                <>
                  <p className="bc-intro">
                    {t(
                      'Two question shapes: a sector and a place, or your company and who buys from it.',
                    )}
                  </p>
                  {EXAMPLES.map((example) => (
                    <button
                      key={example}
                      className="bc-example"
                      type="button"
                      onClick={() => void ask(example)}
                    >
                      {example}
                    </button>
                  ))}
                </>
              ) : null}

              {messages.map((message, index) => (
                <MessageChat
                  key={index}
                  message={message}
                  dossiers={dossiers}
                  onToggleDossier={(company) => void openDossier(company)}
                  onFly={flyTo}
                />
              ))}

              {busy ? (
                <p className="bc-busy">{t('Cross-checking the book…')}</p>
              ) : null}
            </div>
          )}

          {!extensions && !intelOpen ? (
            <BandeauAgents
              status={status}
              registersLine={registersLine}
              swarmLine={swarmLine}
              swarmRunning={swarmRunning}
              onRunOnce={(which) => void runOnce(which)}
              onToggleSwarm={() => void toggleSwarm()}
            />
          ) : null}
        </div>
      ) : null}

      {error ? <p className="bc-error">{error}</p> : null}
    </section>
  );
}
