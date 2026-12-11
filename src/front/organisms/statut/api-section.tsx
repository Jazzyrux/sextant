/**
 * L'API des registres : ses endpoints et les pays qu'elle sert. Deux onglets,
 * deux tables, aucune donnée déduite ici.
 */
import type { Etat } from '@/data/statut/etat';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableScroll } from '@/molecules/statut/table-scroll';
import { ZoneIndisponible } from './donnees-indisponibles';

export type PaysServi = { iso2: string; nom: string; atteint?: string | null; plafond: string };

export function ApiSection({ api, pays }: { api?: Etat['api']; pays: PaysServi[] }) {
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
      <Tabs defaultValue="endpoints" className="w-full">
        <TabsList className="h-auto min-h-11 w-full flex-wrap justify-start">
          <TabsTrigger value="endpoints" className="front-target min-h-11 px-4">
            Endpoints
          </TabsTrigger>
          <TabsTrigger value="pays" className="front-target min-h-11 px-4">
            Pays servis
          </TabsTrigger>
        </TabsList>
        <TabsContent value="endpoints">
          <TableScroll minWidth="38rem">
            <TableHeader>
              <TableRow>
                <TableHead>Méthode</TableHead>
                <TableHead>Chemin</TableHead>
                <TableHead>Opération</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {endpoints.map((e, index) => (
                <TableRow key={`${e.methode}-${e.chemin}-${index}`}>
                  <TableCell className="font-mono">{e.methode || 'inconnu'}</TableCell>
                  <TableCell className="break-all font-mono">{e.chemin || 'inconnu'}</TableCell>
                  <TableCell>{e.resume || 'inconnu'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableScroll>
        </TabsContent>
        <TabsContent value="pays">
          <TableScroll minWidth="34rem">
            <TableHeader>
              <TableRow>
                <TableHead>ISO</TableHead>
                <TableHead>Pays</TableHead>
                <TableHead>État atteint</TableHead>
                <TableHead>Plafond</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pays.length ? (
                pays.map((p) => (
                  <TableRow key={p.iso2}>
                    <TableCell className="font-mono">{p.iso2 || 'inconnu'}</TableCell>
                    <TableCell>{p.nom || 'inconnu'}</TableCell>
                    <TableCell>{p.atteint ? p.atteint : <em>aucun état atteint</em>}</TableCell>
                    <TableCell>{p.plafond || 'non tranché'}</TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={4}>Aucun pays servi dans les chaînes.</TableCell>
                </TableRow>
              )}
            </TableBody>
          </TableScroll>
          <p className="mt-2 text-sm text-muted-foreground">
            L’état atteint est celui des données. Un plafond n’est jamais dépassé, même si une
            source le laisse croire.
          </p>
        </TabsContent>
      </Tabs>
    </>
  );
}
