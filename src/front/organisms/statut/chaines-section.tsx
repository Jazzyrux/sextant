/**
 * Une carte par chaîne pays : maillons, fichiers présents, plafond déclaré.
 * Le contenu vient de l'état publié, jamais d'une valeur inventée.
 */
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Chaine } from '@/data/statut/etat';
import { tailleKo } from '@/mechanics/statut/format.mjs';
import { StatutBadge } from '@/molecules/statut/statut-badge';
import { TableScroll } from '@/molecules/statut/table-scroll';
import { ZoneIndisponible } from './donnees-indisponibles';

export function ChainesSection({ chaines }: { chaines?: (Chaine | null)[] }) {
  const list = (chaines || []).filter((c): c is Chaine => Boolean(c));
  if (!list.length) {
    return (
      <ZoneIndisponible raison="Aucune chaîne pays n’a pu être lue : /api/* répond 404 sur ce domaine." />
    );
  }
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {list.map((chaine) => {
        const maillons = chaine.maillons || [];
        const fichiers = chaine.fichiers || [];
        return (
          <Card key={chaine.iso || chaine.nom} className="min-w-0">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-sm">{chaine.iso || 'inconnu'}</span>
                <span>{chaine.nom || 'Pays sans nom'}</span>
                <StatutBadge valeur={chaine.atteint || 'aucun état atteint'} />
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {chaine.plafond_atteint ? (
                <p className="text-sm text-muted-foreground">
                  Plafond déclaré par le dossier : {chaine.plafond_atteint}
                </p>
              ) : null}
              {chaine.affirmations != null ? (
                <p className="text-sm text-muted-foreground">
                  {chaine.affirmations} affirmations dans le dossier.
                </p>
              ) : null}
              <TableScroll minWidth="26rem">
                <TableHeader>
                  <TableRow>
                    <TableHead>Maillon</TableHead>
                    <TableHead>État</TableHead>
                    <TableHead>Fichiers</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {maillons.length ? (
                    maillons.map((m) => (
                      <TableRow key={m.n}>
                        <TableCell className="font-mono">maillon {m.n ?? '?'}</TableCell>
                        <TableCell>
                          <StatutBadge
                            valeur={
                              !m.fait && !(m.fichiers || []).length
                                ? 'non commencé'
                                : m.fait
                                  ? 'fait'
                                  : 'en cours'
                            }
                          />
                        </TableCell>
                        <TableCell className="break-words">
                          {m.fichiers?.length
                            ? m.fichiers.map((f) => f.nom).join(', ')
                            : 'aucun fichier'}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3}>Aucun maillon déclaré.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </TableScroll>
              <div>
                <p className="text-sm text-muted-foreground">
                  Fichiers présents ({fichiers.length}) :
                </p>
                <ScrollArea className="mt-1 h-40 w-full rounded-md border p-2">
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {fichiers.length ? (
                      fichiers.map((f) => (
                        <li key={f.nom} className="break-words">
                          <code>{f.nom || 'fichier sans nom'}</code>
                          {tailleKo(f.taille)
                            ? ` · ${tailleKo(f.taille)}`
                            : ' · taille inconnue'}
                        </li>
                      ))
                    ) : (
                      <li>aucun fichier</li>
                    )}
                  </ul>
                </ScrollArea>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
