/**
 * La table unique des sources : une ligne par couche et par flux du catalogue.
 *
 * Elle porte ce que l'ancien panneau live disait ligne par ligne — source,
 * fraîcheur, état lisible et sa raison — et ouvre la fiche complète d'une
 * ligne. La table défile dans sa carte : la page ne déborde jamais.
 */
import { Button } from '@/components/ui/button';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ActionsGlobe } from '@/molecules/sources/actions-globe';
import { EtatSource } from '@/molecules/sources/etat-source';
import { TableScroll } from '@/molecules/statut/table-scroll';

export type LigneSource = {
  id: string;
  kind: string;
  nom: string;
  famille: string;
  fournisseur: string;
  licence: string;
  acces: string;
  source: string;
  etat: string;
  etatLabel: string;
  raison: string;
  fraicheur: string | null;
  jeton: string | null;
  lat: number | null;
  lon: number | null;
};

export function TableSources({
  lignes,
  choisie,
  onChoisir,
}: {
  lignes: LigneSource[];
  choisie: string | null;
  onChoisir: (ligne: LigneSource) => void;
}) {
  return (
    <TableScroll minWidth="44rem" className="table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[9rem]">Nom</TableHead>
          <TableHead className="w-[10rem]">État</TableHead>
          <TableHead className="w-[5rem]">Famille</TableHead>
          <TableHead className="w-[3.5rem]">Type</TableHead>
          <TableHead className="w-[5.5rem]">Fraîcheur</TableHead>
          <TableHead className="w-[5rem]">Source</TableHead>
          <TableHead className="w-[6rem]">Globe</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lignes.length ? (
          lignes.map((ligne) => (
            <TableRow
              key={ligne.id}
              data-etat={ligne.etat}
              className={choisie === ligne.id ? 'bg-muted/50' : undefined}
            >
              <TableCell className="whitespace-normal">
                <Button
                  type="button"
                  variant="link"
                  className="front-target h-auto min-h-11 justify-start px-0 py-1 text-left whitespace-normal"
                  aria-pressed={choisie === ligne.id}
                  onClick={() => onChoisir(ligne)}
                >
                  {ligne.nom}
                </Button>
              </TableCell>
              <TableCell className="whitespace-normal">
                <EtatSource etat={ligne.etat} label={ligne.etatLabel} />
                {ligne.raison ? (
                  <span
                    className="mt-1 line-clamp-2 block text-xs break-words text-muted-foreground"
                    title={ligne.raison}
                  >
                    {ligne.raison}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-normal break-words text-muted-foreground">
                {ligne.famille}
              </TableCell>
              <TableCell className="whitespace-normal text-muted-foreground">
                {ligne.kind}
              </TableCell>
              <TableCell className="whitespace-nowrap font-mono text-xs">
                {ligne.fraicheur || '—'}
              </TableCell>
              <TableCell className="truncate text-muted-foreground">
                {ligne.fournisseur || '—'}
              </TableCell>
              <TableCell>
                <ActionsGlobe
                  token={ligne.jeton}
                  lat={ligne.lat}
                  lon={ligne.lon}
                  compact
                />
              </TableCell>
            </TableRow>
          ))
        ) : (
          <TableRow>
            <TableCell colSpan={7}>Aucune entrée pour ces filtres.</TableCell>
          </TableRow>
        )}
      </TableBody>
    </TableScroll>
  );
}
