/**
 * Page : la donnée branchée sur le template. Elle appelle les cas d'usage et
 * choisit la vue ; elle ne calcule rien et ne coordonne rien.
 */
import { CAPABILITIES } from '../../nautique/catalogue';
import { QUESTIONS } from '../../nautique/questions';
import { DOMAIN, STATES } from '../../nautique/states';
import { useHistory } from '@/mechanics/nautique/use-history';
import { useNautique } from '@/mechanics/nautique/use-nautique';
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
  const nautique = useNautique();
  const history = useHistory(nautique.records, nautique.dataState);

  return (
    <NautiqueTemplate
      views={VIEWS}
      labels={VIEW_LABELS}
      view={view}
      banner={<FixtureNotice />}
      strip={<PerimeterStrip domain={DOMAIN} />}
      footer={<SourcesFooter extractMeta={nautique.extractMeta} />}
    >
      {view === 'parcours' ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <AskPanel
            question={nautique.question}
            onQuestion={nautique.setQuestion}
            onAsk={nautique.ask}
            hint={nautique.hint}
            dataSource={nautique.dataSource}
            pending={nautique.pending}
            result={nautique.result}
            error={nautique.error}
            inputRef={nautique.inputRef}
          />
          <aside aria-labelledby="aside-title" className="space-y-3">
            <LegendCard states={STATES} />
          </aside>
        </div>
      ) : null}
      {view === 'historique' ? <HistoryView {...history} /> : null}
      {view === 'perimetre' ? <PerimeterView domain={DOMAIN} /> : null}
      {view === 'catalogue' ? <CatalogueView capabilities={CAPABILITIES} /> : null}
      {view === 'questions' ? <QuestionsView questions={QUESTIONS} /> : null}
    </NautiqueTemplate>
  );
}
