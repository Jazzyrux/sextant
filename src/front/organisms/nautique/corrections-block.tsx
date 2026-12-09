/**
 * Organisme : les corrections de registre. Chaque correction garde
 * l'affirmation originale et sa date à côté de la correction datée.
 */
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate } from '@/mechanics/format.mjs';

export function CorrectionsBlock({ corrections }: { corrections: any[] }) {
  if (!Array.isArray(corrections) || !corrections.length) return null;
  return (
    <section className="mt-4 space-y-3" aria-label="Corrections de registre">
      <h3 className="text-base font-semibold">Corrections de registre</h3>
      {corrections.map((correction) => {
        const old = correction.old || {};
        const fresh = correction.new || {};
        return (
          <Card key={correction.id}>
            <CardHeader>
              <CardTitle className="text-sm">
                {correction.taskLabel || correction.taskId || 'tâche non nommée'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Affirmation originale
                </p>
                <p className="break-words">
                  {formatDate(old.date) ?? old.date ?? 'date inconnue'}
                  {` · ${old.reading || 'affirmation originale'} · ${old.value ?? 'valeur inconnue'} · source : ${old.source || 'inconnue'}`}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Correction datée
                </p>
                <p className="break-words">
                  {formatDate(fresh.date) ?? fresh.date ?? 'date inconnue'}
                  {` · ${fresh.reading || 'correction datée'} · ${fresh.value ?? 'valeur inconnue'} · source : ${fresh.source || 'inconnue'}`}
                  {fresh.sha ? ` · sha ${fresh.sha}` : ''}
                </p>
              </div>
              {correction.why ? <p className="break-words">Pourquoi : {correction.why}</p> : null}
              {correction.origin ? (
                <p className="break-words">Correction enregistrée par : {correction.origin}</p>
              ) : null}
              <p className="font-medium">L’affirmation originale reste visible.</p>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
