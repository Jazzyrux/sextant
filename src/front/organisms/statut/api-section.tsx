/**
 * L'API des registres : ses endpoints, rien d'autre.
 *
 * Le tableau des pays servis vivait ici en second onglet, en double de
 * « Plafonds par pays » dans la section Sources. Il est maintenant dans
 * `pays-section` : une seule table, montée une seule fois.
 */
import type { Etat } from '@/data/statut/etat';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TableScroll } from '@/molecules/statut/table-scroll';
import { ZoneIndisponible } from './donnees-indisponibles';

export function ApiSection({ api }: { api?: Etat['api'] }) {
  if (!api || !api.nombre) {
    return (
      <ZoneIndisponible raison="Le contrat OpenAPI n’a pas pu être lu : /api/* répond 404 sur ce domaine." />
    );
  }
  const endpoints = api.endpoints || [];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {api.titre || 'API'} {api.version ? `· version ${api.version}` : ''} ·{' '}
        <strong className="text-foreground">{api.nombre} endpoints</strong> · lus dans{' '}
        <code className="break-all">{api.lecture || 'inconnu'}</code>
      </p>
      <TableScroll minWidth="38rem">
        <TableHeader>
          <TableRow>
            <TableHead>Méthode</TableHead>
            <TableHead>Chemin</TableHead>
            <TableHead>Opération</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {endpoints.length ? (
            endpoints.map((e, index) => (
              <TableRow key={`${e.methode}-${e.chemin}-${index}`}>
                <TableCell className="font-mono">{e.methode || 'inconnu'}</TableCell>
                <TableCell className="break-all font-mono">{e.chemin || 'inconnu'}</TableCell>
                <TableCell>{e.resume || 'inconnu'}</TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={3}>Aucun endpoint déclaré.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </TableScroll>
    </>
  );
}
