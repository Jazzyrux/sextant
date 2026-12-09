/**
 * Organisme : « Ce qui reste inconnu ». Chaque inconnu dit sa raison et ce
 * qu'il faudrait pour le connaître.
 */
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function UnknownsBlock({ unknowns }: { unknowns: any[] }) {
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-base">Ce qui reste inconnu</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2 text-sm">
          {unknowns.map((unknown, index) => {
            const needs = Array.isArray(unknown.needs) ? unknown.needs : [];
            return (
              <li key={index} className="break-words">
                <strong>{unknown.question || 'Question sans intitulé'}</strong>
                {` — ${unknown.reason || 'raison inconnue'}`}
                {needs.length ? ` Pour le savoir : ${needs.join(' ; ')}.` : ''}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
