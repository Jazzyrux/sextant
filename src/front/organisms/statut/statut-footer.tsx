/**
 * Organisme : le pied de `/statut/`. Il dit d'où viennent les données et quand
 * elles ont été assemblées ; le nom du dépôt lui arrive en propriété.
 */
import { quand } from '@/mechanics/statut/format.mjs';

export function StatutFooter({
  depot,
  genereLe,
  commitCourt,
}: {
  depot: string;
  genereLe?: string;
  commitCourt?: string;
}) {
  return (
    <footer className="mt-12 border-t pt-4 text-xs text-muted-foreground">
      <p>
        Page statique + une petite fonction serveur. Aucun jeton dans cette page. Les données
        viennent du dépôt <code>{depot}</code>, branche <code>main</code>.
      </p>
      {genereLe ? (
        <p className="mt-1">
          Données assemblées le {quand(genereLe)} · commit {commitCourt || '?'}.
        </p>
      ) : null}
    </footer>
  );
}
