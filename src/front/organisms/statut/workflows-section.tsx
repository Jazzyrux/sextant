/**
 * Les workflows GitHub Actions : leur dernier état, leur lien, leur date.
 * Le lien mène au dernier passage sur `main`, jamais à une autre branche.
 */
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Workflow } from '@/data/statut/etat';
import { StatutBadge } from '@/molecules/statut/statut-badge';
import { LienExterne } from '@/molecules/statut/lien-externe';
import { TableScroll } from '@/molecules/statut/table-scroll';
import { quand } from '@/mechanics/statut/format.mjs';
import { ZoneIndisponible } from './donnees-indisponibles';

export function WorkflowsSection({ workflows }: { workflows?: Workflow[] }) {
  if (!workflows || !workflows.length) {
    return (
      <ZoneIndisponible raison="L’état des workflows n’a pas pu être lu : /api/* répond 404 sur ce domaine." />
    );
  }
  return (
    <>
      <TableScroll minWidth="38rem">
        <TableHeader>
          <TableRow>
            <TableHead>Workflow</TableHead>
            <TableHead>État</TableHead>
            <TableHead>Lien</TableHead>
            <TableHead>Passage</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {workflows.map((w) => (
            <TableRow key={`${w.nom}-${w.date || ''}`}>
              <TableCell>{w.nom || 'inconnu'}</TableCell>
              <TableCell>
                <StatutBadge valeur={w.conclusion} />
              </TableCell>
              <TableCell>
                {w.lien ? <LienExterne href={w.lien}>dernier passage</LienExterne> : '—'}
              </TableCell>
              <TableCell>{quand(w.date)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </TableScroll>
      <p className="text-sm text-muted-foreground">
        Le lien mène au dernier passage sur <code>main</code>. Le dépôt est privé : le lien
        s’ouvre pour les membres.
      </p>
    </>
  );
}
