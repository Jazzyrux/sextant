/** Le pied de `/statut/` : d'où viennent les données, et quand elles ont été assemblées. */
import { DEPOT } from '@/data/statut/etat';
import { quand } from '@/mechanics/statut/format.mjs';

export function StatutFooter({
  genereLe,
  commitCourt,
}: {
  genereLe?: string;
  commitCourt?: string;
}) {
  return (
    <footer className="mt-12 border-t pt-4 text-xs text-muted-foreground">
      <p>
        Page statique + une petite fonction serveur. Aucun jeton dans cette page. Les données
        viennent du dépôt <code>{DEPOT}</code>, branche <code>main</code>.
      </p>
      {genereLe ? (
        <p className="mt-1">
          Données assemblées le {quand(genereLe)} · commit {commitCourt || '?'}.
        </p>
      ) : null}
    </footer>
  );
}
