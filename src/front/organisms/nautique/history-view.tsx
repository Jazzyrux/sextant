/**
 * Organisme : la vue historique d'une réponse. Il reçoit le résultat déjà
 * composé par la couche calcul ; il n'appelle ni le moteur ni un cas d'usage.
 */
import { Separator } from '@/components/ui/separator';
import { formatDate } from '@/mechanics/format.mjs';
import { CorrectionsBlock } from './corrections-block';
import { HistoryBlock } from './history-block';

export function HistoryView({
  result,
  corrections,
  error,
}: {
  result: any;
  corrections: any[];
  error: string | null;
}) {
  if (error) {
    return (
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Historique d’une réponse</h2>
        <p className="text-sm text-muted-foreground">Historique indisponible : {error}</p>
      </section>
    );
  }
  if (!result?.history) {
    return (
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Historique d’une réponse</h2>
        <p className="text-sm text-muted-foreground">
          Aucun historique daté n’est disponible pour cette question.
        </p>
      </section>
    );
  }
  return (
    <section id="history-content" className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Historique d’une réponse</h2>
      <p className="text-muted-foreground">
        Une réponse passée et une réponse actuelle peuvent différer. Cette vue montre les deux
        versions datées, puis les corrections de registre. Une copie de la même origine n’est jamais
        une confirmation indépendante.
      </p>
      <HistoryBlock history={result.history} />
      <p className="text-sm text-muted-foreground">
        La réponse actuelle du moteur date du {formatDate(result.answerDate) ?? 'inconnu'}. La donnée
        qu’elle utilise date du {formatDate(result.dataDate) ?? 'inconnu'}.
      </p>
      <Separator />
      <CorrectionsBlock corrections={corrections} />
      {corrections.length ? null : (
        <p className="text-sm text-muted-foreground">
          Aucune correction de registre n’est enregistrée.
        </p>
      )}
    </section>
  );
}
