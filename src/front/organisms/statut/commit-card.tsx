/** Le dernier commit de `main` : sha, message, date, auteur. Rien de calculé. */
import * as React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import type { Etat } from '@/data/statut/etat';
import { quand } from '@/mechanics/statut/format.mjs';
import { ZoneIndisponible } from './donnees-indisponibles';

export function CommitCard({ commit }: { commit: Etat['commit'] }) {
  if (!commit) {
    return (
      <ZoneIndisponible raison="Le dernier commit de main n’a pas pu être lu : /api/* répond 404 sur ce domaine." />
    );
  }
  const lignes: [string, React.ReactNode][] = [
    ['sha', <code className="break-all font-mono">{commit.court || 'inconnu'}</code>],
    ['message', commit.message || '(sans message)'],
    ['date', quand(commit.date)],
    ['auteur', commit.auteur || 'inconnu'],
  ];
  return (
    <Card>
      <CardContent className="pt-6">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[7rem_1fr]">
          {lignes.map(([label, valeur]) => (
            <React.Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="m-0 break-words">{valeur}</dd>
            </React.Fragment>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
