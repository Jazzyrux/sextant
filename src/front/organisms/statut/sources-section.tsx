/**
 * Les sources mondiales retenues : les couches gardées et les plafonds par pays.
 * Deux onglets, deux tables, aucune source ajoutée ici.
 */
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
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
  const pays = sources.pays || [];
  return (
    <>
      <p className="text-sm text-muted-foreground">
        <strong className="text-foreground">{retenues.length} couches retenues</strong>,{' '}
        {ecartees.length} écartées · lues dans <code>data/sources/layers.json</code>
        {sources.verifie_le ? ` · vérifiées le ${quand(sources.verifie_le)}` : ''}
      </p>
      <Tabs defaultValue="couches" className="w-full">
        <TabsList className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="couches" className="front-target min-h-11 px-4">
            Couches retenues
          </TabsTrigger>
          <TabsTrigger value="pays" className="front-target px-4">
            Plafonds par pays
          </TabsTrigger>
        </TabsList>
        <TabsContent value="couches">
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
        </TabsContent>
        <TabsContent value="pays">
          <TableScroll minWidth="34rem">
            <TableHeader>
              <TableRow>
                <TableHead>ISO</TableHead>
                <TableHead>Pays</TableHead>
                <TableHead>Autorité</TableHead>
                <TableHead>Plafond</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pays.length ? (
                pays.map((p) => (
                  <TableRow key={p.iso2}>
                    <TableCell className="font-mono">{p.iso2 || 'inconnu'}</TableCell>
                    <TableCell>{p.nom || 'inconnu'}</TableCell>
                    <TableCell>{p.autorite || '—'}</TableCell>
                    <TableCell>{p.plafond || 'non tranché'}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={4}>Aucun plafond par pays déclaré.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </TableScroll>
        </TabsContent>
      </Tabs>
    </>
  );
}
