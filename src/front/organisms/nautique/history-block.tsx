/**
 * Organisme : deux versions datées de la même origine. Ce ne sont pas des
 * corrections ; chaque différence porte ses deux dates et ses deux sources.
 */
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@/mechanics/format.mjs';

export function HistoryBlock({ history }: { history: any }) {
  if (!history) return null;
  const versions = Array.isArray(history.versions) ? history.versions : [];
  const same = Array.isArray(history.same) ? history.same : [];
  const changed = Array.isArray(history.changed) ? history.changed : [];
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Deux versions datées de la même origine</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Ces deux versions sont datées et marquées. Ce ne sont pas des corrections : c’est la même
          origine Wikidata, relevée deux fois.
        </p>
        {versions.length ? (
          <ScrollArea className="w-full rounded-md border">
            <div className="overflow-x-auto">
              <div className="min-w-[34rem]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Version</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Route</TableHead>
                      <TableHead>Enregistrements</TableHead>
                      <TableHead>Origine</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {versions.map((version: any) => (
                      <TableRow key={version.id || version.label}>
                        <TableCell>{version.label || version.id || 'version'}</TableCell>
                        <TableCell>
                          {formatDate(version.date) ?? version.date ?? 'date inconnue'}
                        </TableCell>
                        <TableCell>{version.route || 'inconnue'}</TableCell>
                        <TableCell>
                          {Number.isFinite(version.records) ? String(version.records) : 'inconnu'}
                        </TableCell>
                        <TableCell>{version.originId || 'inconnue'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </ScrollArea>
        ) : null}
        {same.length ? (
          <div>
            <h4 className="font-medium">Ce qui ne change pas</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {same.map((field: any, index: number) => (
                <li key={`${field.field}-${index}`} className="break-words">
                  {field.field} : {field.value} (identique dans les deux versions)
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {changed.length ? (
          <div>
            <h4 className="font-medium">Ce qui change, avec les deux dates et les deux sources</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {changed.map((change: any, index: number) => (
                <li key={`${change.field}-${index}`} className="break-words">
                  <strong>{change.field || 'champ sans nom'}</strong> :{' '}
                  {`« ${change.before ?? 'inconnu'} » (${formatDate(change.beforeDate) ?? change.beforeDate ?? 'date inconnue'} · ${change.beforeSource || 'source inconnue'})`}{' '}
                  →{' '}
                  {`« ${change.after ?? 'inconnu'} » (${formatDate(change.afterDate) ?? change.afterDate ?? 'date inconnue'} · ${change.afterSource || 'source inconnue'})`}
                  {change.why ? (
                    <span className="text-muted-foreground"> Pourquoi : {change.why}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {history.note ? <p className="text-muted-foreground">{history.note}</p> : null}
      </CardContent>
    </Card>
  );
}
