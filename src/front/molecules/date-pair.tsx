/**
 * Molécule : les deux dates, séparées. La donnée et la réponse ne partagent
 * jamais un badge, et une correction datée est annoncée à part.
 */
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/mechanics/format.mjs';

function DateBadge({
  kind,
  label,
  value,
}: {
  kind: 'data' | 'answer';
  label: string;
  value?: string | null;
}) {
  const formatted = formatDate(value);
  return (
    <Badge
      variant="outline"
      data-date-kind={kind}
      className="flex min-h-11 w-full flex-col items-start gap-0 rounded-lg px-3 py-2 text-left text-sm font-normal whitespace-normal text-card-foreground"
    >
      <span className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span className="block break-words font-medium">{formatted ?? 'date inconnue'}</span>
    </Badge>
  );
}

export function DatePair({ result }: { result: any }) {
  const corrections = Array.isArray(result.corrections) ? result.corrections : [];
  return (
    <div className="mt-4">
      <div className="grid gap-2 sm:grid-cols-2" aria-label="Dates de la donnée et de la réponse">
        <DateBadge kind="data" label="Donnée" value={result.dataDate} />
        <DateBadge kind="answer" label="Réponse" value={result.answerDate} />
      </div>
      {corrections.length ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Cette réponse reprend une correction datée. La date de l’extrait ci-dessus n’est pas la
          date de la correction : chaque valeur corrigée porte sa propre date sous « Corrections de
          registre ».
        </p>
      ) : null}
    </div>
  );
}
