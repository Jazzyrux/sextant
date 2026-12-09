/**
 * Page : la donnée branchée sur le template. Elle appelle les cas d'usage
 * (données, question, historique) et rien d'autre. Aucun calcul ici.
 */
import * as React from 'react';
import { CAPABILITIES } from '../../nautique/catalogue';
import { QUESTIONS } from '../../nautique/questions';
import { DOMAIN } from '../../nautique/states';
import { EXTRACT_META } from '@/data/nautique/extract';
import { dataSourceLine, extractMetaLine } from '@/mechanics/nautique/describe.mjs';
import { useAsk } from '@/mechanics/nautique/use-ask';
import { useNautiqueData } from '@/mechanics/nautique/use-data';
import { useView } from '@/mechanics/use-view';
import { LegendCard } from '@/molecules/legend-card';
import { AskPanel } from '@/organisms/nautique/ask-panel';
import { CatalogueView } from '@/organisms/nautique/catalogue-view';
import { FixtureNotice } from '@/organisms/nautique/fixture-notice';
import { HistoryView } from '@/organisms/nautique/history-view';
import { PerimeterStrip } from '@/organisms/nautique/perimeter-strip';
import { PerimeterView } from '@/organisms/nautique/perimeter-view';
import { QuestionsView } from '@/organisms/nautique/questions-view';
import { SourcesFooter } from '@/organisms/nautique/sources-footer';
import { NautiqueTemplate } from '@/templates/nautique-template';

const VIEWS = ['parcours', 'historique', 'perimetre', 'catalogue', 'questions'] as const;
type ViewName = (typeof VIEWS)[number];

const VIEW_LABELS: Record<ViewName, string> = {
  parcours: 'Parcours',
  historique: 'Historique',
  perimetre: 'Périmètre',
  catalogue: 'Catalogue',
  questions: 'Questions',
};

export function App() {
  const view = useView<ViewName>(VIEWS, 'parcours');
  const { records, dataState, liveError, liveLoading } = useNautiqueData();
  const { question, setQuestion, hint, result, error, pending, ask, reask, inputRef } = useAsk({
    records,
    dataState,
  });

  // Une question déjà posée est rejouée quand les données live arrivent.
  const replayed = React.useRef(false);
  React.useEffect(() => {
    if (liveLoading || replayed.current) return;
    replayed.current = true;
    reask();
  }, [liveLoading, reask]);

  const dataSource = dataSourceLine({
    mode: dataState.mode,
    fetchedAt: dataState.fetchedAt,
    count: records.length,
    license: EXTRACT_META.license,
    loading: liveLoading,
    error: liveError,
  });

  return (
    <NautiqueTemplate
      views={VIEWS}
      labels={VIEW_LABELS}
      view={view}
      banner={<FixtureNotice />}
      strip={<PerimeterStrip domain={DOMAIN} />}
      footer={<SourcesFooter extractMeta={extractMetaLine(EXTRACT_META)} />}
    >
      {view === 'parcours' ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <AskPanel
            question={question}
            onQuestion={setQuestion}
            onAsk={ask}
            hint={hint}
            dataSource={dataSource}
            pending={pending}
            result={result}
            error={error}
            inputRef={inputRef}
          />
          <aside aria-labelledby="aside-title" className="space-y-3">
            <LegendCard />
          </aside>
        </div>
      ) : null}
      {view === 'historique' ? <HistoryView records={records} dataState={dataState} /> : null}
      {view === 'perimetre' ? <PerimeterView domain={DOMAIN} /> : null}
      {view === 'catalogue' ? <CatalogueView capabilities={CAPABILITIES} /> : null}
      {view === 'questions' ? <QuestionsView questions={QUESTIONS} /> : null}
    </NautiqueTemplate>
  );
}
