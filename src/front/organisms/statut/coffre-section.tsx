/**
 * Le coffre Obsidian : volumes, notes et tâches globales. Une ligne par volume,
 * puis trois compteurs. Aucune valeur n'est estimée ici.
 */
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Etat } from '@/data/statut/etat';
import { TableScroll } from '@/molecules/statut/table-scroll';
import { ZoneIndisponible } from './donnees-indisponibles';

export function CoffreSection({ coffre }: { coffre?: Etat['coffre'] }) {
  if (!coffre) {
    return (
      <ZoneIndisponible raison="Le coffre Obsidian n’a pas pu être lu : /api/* répond 404 sur ce domaine." />
    );
  }
  const volumes = coffre.volumes || [];
  const taches = coffre.taches || {};
  return (
    <>
      <TableScroll minWidth="30rem">
        <TableHeader>
          <TableRow>
            <TableHead>Vol.</TableHead>
            <TableHead>Titre</TableHead>
            <TableHead>Notes</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {volumes.length ? (
            volumes.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono">{v.id || 'inconnu'}</TableCell>
                <TableCell>{v.titre || 'inconnu'}</TableCell>
                <TableCell>{Number.isFinite(v.notes) ? v.notes : 'inconnu'}</TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={3}>Aucun volume lisible.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </TableScroll>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-foreground">notes</dt>
        <dd className="m-0 break-words">
          <strong>{coffre.notes_total ?? 'inconnu'}</strong> dans les volumes
          {coffre.notes_racine ? ` · ${coffre.notes_racine} à la racine du coffre` : ''}
        </dd>
        <dt className="text-muted-foreground">tâches</dt>
        <dd className="m-0 break-words">
          <strong>{taches.total ?? 'inconnu'}</strong> tâches globales
          {taches.faites != null ? ` · ${taches.faites} cochées` : ''}
        </dd>
        <dt className="text-muted-foreground">apprent.</dt>
        <dd className="m-0 break-words">
          <strong>{coffre.apprentissages ?? 'inconnu'}</strong> entrées d’apprentissage
        </dd>
      </dl>
    </>
  );
}
