/**
 * Les pays servis et leurs plafonds : un seul panneau, une seule table.
 *
 * L'onglet « Pays servis » de la section API et l'onglet « Plafonds par pays »
 * de la section Sources montraient la même liste de pays, avec une colonne
 * différente chacun. Ils sont fusionnés ici : la table porte les deux colonnes,
 * et la page ne monte qu'une fois cette logique (famille D de
 * `docs/PANNEAUX-DOUBLONS.md`).
 */
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TableScroll } from '@/molecules/statut/table-scroll';

export type Pays = {
  iso2?: string;
  nom?: string;
  atteint?: string | null;
  autorite?: string | null;
  plafond?: string;
};

export function PaysSection({ pays }: { pays?: Pays[] }) {
  const list = pays || [];
  return (
    <>
      <TableScroll minWidth="34rem">
        <TableHeader>
          <TableRow>
            <TableHead>ISO</TableHead>
            <TableHead>Pays</TableHead>
            <TableHead>Autorité</TableHead>
            <TableHead>État atteint</TableHead>
            <TableHead>Plafond</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.length ? (
            list.map((p) => (
              <TableRow key={p.iso2}>
                <TableCell className="font-mono">{p.iso2 || 'inconnu'}</TableCell>
                <TableCell>{p.nom || 'inconnu'}</TableCell>
                <TableCell>{p.autorite || '—'}</TableCell>
                <TableCell>
                  {p.atteint ? p.atteint : <em>aucun état atteint</em>}
                </TableCell>
                <TableCell>{p.plafond || 'non tranché'}</TableCell>
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={5}>Aucun pays servi déclaré.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </TableScroll>
      <p className="mt-2 text-sm text-muted-foreground">
        L’état atteint est celui des données. Un plafond n’est jamais dépassé, même si une
        source le laisse croire.
      </p>
    </>
  );
}
