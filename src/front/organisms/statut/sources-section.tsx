/**
 * Les sources mondiales retenues : les couches gardées et les couches écartées.
 *
 * Les plafonds par pays vivaient ici en second onglet, en double de « Pays
 * servis » dans la section API. Ils sont maintenant dans `pays-section` : une
 * seule table, montée une seule fois.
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
import { quand } from '@/mechanics/statut/format.mjs';
import { ZoneIndisponible } from './donnees-indisponibles';

export function SourcesSection({ sources }: { sources?: Etat['sources'] }) {
  if (!sources) {
    return (
      <ZoneIndisponible raison="La liste des sources n’a pas pu être lue : /api/* répond 404 sur ce domaine." />
    );
  }
  const retenues = sources.retenues || [];
  const ecartees = sources.ecartees || [];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">{retenues.length} couches retenues</strong>,{' '}
        {ecartees.length} écartées · lues dans <code>data/sources/layers.json</code>
        {sources.verifie_le ? ` · vérifiées le ${quand(sources.verifie_le)}` : ''}
      </p>
      <TableScroll minWidth="44rem">
            <TableHeader>
              <TableRow>
                <TableHead>Id</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Licence</TableHead>
                <TableHead>Couverture</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {retenues.length ? (
                retenues.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-mono">{l.id || 'inconnu'}</TableCell>
                    <TableCell>{l.nom || 'inconnu'}</TableCell>
                    <TableCell>{l.type || 'inconnu'}</TableCell>
                    <TableCell>{l.licence || 'inconnu'}</TableCell>
                    <TableCell>{l.couverture || 'inconnu'}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={5}>Aucune couche retenue.</TableCell>
                </TableRow>
              )}
            </TableBody>
      </TableScroll>
    </>
  );
}
