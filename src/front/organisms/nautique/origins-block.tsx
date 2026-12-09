/**
 * Organisme : les origines qui soutiennent la conclusion. Une seule origine
 * n'imprime jamais un consensus ; une copie ne compte pas comme indépendante.
 */
import { InfoIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDate } from '@/mechanics/format.mjs';

export function OriginsBlock({ origins }: { origins: any }) {
  if (!origins || !Number.isFinite(origins.count)) return null;
  const groups = Array.isArray(origins.groups) ? origins.groups : [];
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Origines qui soutiennent la conclusion</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm font-medium break-words">{origins.label || 'inconnu'}</p>
        {origins.count <= 1 ? (
          <Alert>
            <InfoIcon aria-hidden="true" />
            <AlertDescription>Une seule origine : ce n’est pas un consensus.</AlertDescription>
          </Alert>
        ) : null}
        {groups.length ? (
          <ul className="space-y-1 text-sm">
            {groups.map((group: any) => {
              const date = formatDate(group.date) ?? group.date ?? 'date inconnue';
              return (
                <li key={group.id} className="break-words">
                  <strong>{group.label || group.id || 'origine sans nom'}</strong>
                  {` · ${group.kind || 'nature inconnue'} · ${date}`}
                  {group.copyOf
                    ? ` · copie de ${group.copyOf}, non indépendante`
                    : group.independent === false
                      ? ' · ne compte pas comme origine'
                      : ' · indépendante'}
                </li>
              );
            })}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}
