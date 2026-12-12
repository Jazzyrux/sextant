import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { gestionnaire } from '../../../../ui/bibliotheque/etat/contexte.js';
import { useWorldFeedsStore } from '../../../../ui/stores/worldFeeds.js';
import { applicationPinia } from '../../../../ui/vueRuntime.js';
import { isRefused } from '../../../../worldFeeds/registry.mjs';
import {
  readWorldCatalogue,
  readWorldEntry,
} from '../../../../worldFeeds/readSource.js';

type Any = Record<string, any>;

const LAYER_ID = 'world-feeds';

const formatTime = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const probeLabel = (entry: Any) => {
  if (!entry.probe) return '';
  return entry.probe.http ? `HTTP ${entry.probe.http}` : t('injoignable');
};

/**
 * The World Feeds panel body, as `WorldFeedsPanel.vue` drew it: the counts,
 * the Couches / Flux tabs, the search, the selected entry's detail and the
 * list. Choosing a readable layer draws it on the globe through the data
 * manager; choosing a readable entry reads it once through the one reader
 * (`/api/world/read`, or the published snapshot on a static site), so the
 * panel and the layer show the same count and the same read time.
 */
export function PanneauWorldFeeds({ pinia }: { pinia?: unknown }) {
  const magasin = (pinia ??
    applicationPinia()) as ReturnType<typeof applicationPinia>;
  // The header lives in the Vue shell: it learns the counts from this store.
  const feedsStore = useWorldFeedsStore(magasin);

  const [catalogue, setCatalogue] = React.useState<Any | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<'layers' | 'feeds'>('layers');
  const [query, setQuery] = React.useState('');
  const [selected, setSelected] = React.useState<Any | null>(null);
  const [readout, setReadout] = React.useState<Any | null>(null);
  const [reading, setReading] = React.useState(false);
  const lifetime = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    (async () => {
      try {
        // The one reader: the route when it answers JSON, the published
        // `data/catalogue.json` on a static site. Never the host's HTML page.
        const payload = await readWorldCatalogue({ signal: controller.signal });
        if (payload?.ok === false)
          throw new Error(payload.reason || 'catalogue indisponible');
        setCatalogue(payload);
      } catch (loadError: Any) {
        // A page shows a sentence, not a parser error: the technical reason
        // stays in the console for whoever debugs it.
        if (loadError?.name !== 'AbortError') {
          console.warn('catalogue monde en direct :', loadError?.message);
          setError(t('Le catalogue ne répond pas pour le moment.'));
        }
      }
    })();
    return () => {
      controller.abort();
      lifetime.current = null;
    };
  }, []);

  const summary = (catalogue?.summary || null) as Any | null;
  const hint = summary
    ? `${summary.layers} ${t('couches')} · ${summary.feeds} ${t('flux')}`
    : null;
  React.useEffect(() => {
    feedsStore.publishHint(hint);
  }, [feedsStore, hint]);

  const rows = React.useMemo(() => {
    if (!catalogue) return [] as Any[];
    const source = (tab === 'layers' ? catalogue.layers : catalogue.feeds) as Any[];
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? source.filter((entry) =>
          [entry.label, entry.provider, entry.category]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(needle)),
        )
      : source;
    // The entries this page can actually read come first; a key-gated source or
    // one without a public feed stays in the list, under the readable ones.
    const rank: Record<string, number> = { live: 0, key: 1, unavailable: 2 };
    return filtered
      .slice()
      .sort(
        (left, right) =>
          (rank[left.access] ?? 3) - (rank[right.access] ?? 3) ||
          String(left.label).localeCompare(String(right.label)),
      );
  }, [catalogue, tab, query]);

  async function readEntry(entry: Any) {
    setReading(true);
    try {
      setReadout(
        await readWorldEntry(entry.id, {
          ...(lifetime.current ? { signal: lifetime.current.signal } : {}),
        }),
      );
    } catch (readError: Any) {
      setReadout({
        ok: false,
        reason: readError?.message || 'lecture impossible',
      });
    } finally {
      setReading(false);
    }
  }

  function choose(entry: Any) {
    setSelected(entry);
    setReadout(null);
    if (entry.kind === 'layer' && entry.access === 'live') {
      const manager = gestionnaire() as Any;
      manager?.setLayerParams?.(LAYER_ID, { entry: entry.id }, { origin: 'user' });
      void manager?.setEnabled?.(LAYER_ID, true, { origin: 'user' });
    }
    // The route reads the source once and caches it: the panel and the layer
    // show the same count and the same read time, and no timer polls anything.
    if (entry.access === 'live') void readEntry(entry);
  }

  return (
    <>
      {error ? (
        <p className="ui-empty">{error}</p>
      ) : !catalogue ? (
        <p className="ui-empty">{t('Chargement du catalogue…')}</p>
      ) : (
        <>
          <div className="wf-counts">
            <span>
              {summary?.layers} {t('couches')}
            </span>
            <span>
              {summary?.feeds} {t('flux')}
            </span>
            <span>
              {summary?.liveLayers} {t('lisibles sans clé')}
            </span>
            <span>
              {summary?.keyLayers} {t('avec clé')}
            </span>
            <span>
              {summary?.unavailableLayers} {t('sans source')}
            </span>
            {summary?.refusedFeeds ? (
              <span>
                {summary.refusedFeeds} {t('flux en refus')}
              </span>
            ) : null}
          </div>

          <div className="wf-tabs">
            <button
              type="button"
              aria-pressed={tab === 'layers'}
              onClick={() => setTab('layers')}
            >
              {t('Couches')}
            </button>
            <button
              type="button"
              aria-pressed={tab === 'feeds'}
              onClick={() => setTab('feeds')}
            >
              {t('Flux')}
            </button>
          </div>

          <label className="wf-search">
            <span>{t('Filtrer')}</span>
            <input
              type="search"
              placeholder={t('nom, fournisseur, catégorie')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>

          {selected ? (
            <section className="wf-detail">
              <h3>{selected.label}</h3>
              <p>
                <span>{t('Source')}</span> {selected.sourceUrl || '—'}
              </p>
              <p>
                <span>{t('Fournisseur')}</span> {selected.provider || '—'}
              </p>
              <p>
                <span>{t('Licence')}</span> {selected.license || '—'}
              </p>
              <p>
                <span>{t('Attribution')}</span> {selected.attribution || '—'}
              </p>

              {selected.access !== 'live' ? (
                <>
                  <p className="wf-unavailable">
                    {selected.access === 'key'
                      ? t('Clé requise')
                      : t('Source indisponible')}{' '}
                    : {selected.reason}
                  </p>
                  {selected.probe?.http ? (
                    <p className="wf-meta">
                      {t('Relevé')} · {t('HTTP')} {selected.probe.http}
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  {/* A measured refusal is shown with its code and its date,
                      before the live read: a feed that refused is not a feed at
                      zero. */}
                  {selected.probe ? (
                    <p className="wf-unavailable">
                      {t('Relevé du')} {summary?.measuredAt} :{' '}
                      {probeLabel(selected)}
                    </p>
                  ) : null}
                  {reading ? <p>{t('Lecture en cours…')}</p> : null}
                  <p>
                    <span>{t('Dernière lecture')}</span>{' '}
                    {formatTime(readout?.readAt)}
                  </p>
                  {readout?.ok === false ? (
                    <p className="wf-unavailable">
                      {t('Indisponible')} : {readout.reason}
                    </p>
                  ) : readout ? (
                    /* No readout yet is not a count of zero: the line waits
                       for one. */
                    <p>
                      <span>{t('Chiffre réel')}</span> {readout.count}{' '}
                      {selected.unit ||
                        (selected.kind === 'feed' ? 'articles' : 'points')}
                    </p>
                  ) : null}
                  {selected.sample ? (
                    <p className="wf-meta">{selected.sample}</p>
                  ) : null}
                </>
              )}
            </section>
          ) : null}

          <ul className="wf-list">
            {rows.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className={
                    selected?.id === entry.id ? 'wf-row selected' : 'wf-row'
                  }
                  onClick={() => choose(entry)}
                >
                  <span className="wf-label">{entry.label}</span>
                  <span className="wf-meta">
                    {entry.category} · {entry.provider}
                  </span>
                  <span
                    className="wf-badge"
                    data-access={
                      isRefused(entry) ? 'refused' : entry.access
                    }
                  >
                    {entry.access === 'key'
                      ? t('clé requise')
                      : isRefused(entry)
                        ? `${t('relevé')} ${probeLabel(entry)}`
                        : entry.access === 'live'
                          ? t('sans clé')
                          : t('source indisponible')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
