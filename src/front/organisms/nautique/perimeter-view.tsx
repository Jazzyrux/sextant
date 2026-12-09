/**
 * Organisme : la vue périmètre. Les listes viennent de `states.js` et sont
 * passées en props ; ce fichier ne calcule rien.
 */
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function PerimeterView({ domain }: { domain: any }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Périmètre du domaine</h2>
      <p className="text-muted-foreground">
        Le domaine est borné. Une question hors de ce périmètre reçoit un refus explicite, jamais une
        réponse présentée comme validée.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ce que le domaine traite</CardTitle>
          </CardHeader>
          <CardContent>
            <ul id="handles-full" className="list-disc space-y-2 pl-5 text-sm">
              {(domain.handles || []).map((item: string) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ce qu’il ne traite pas</CardTitle>
          </CardHeader>
          <CardContent>
            <ul id="rejects-full" className="list-disc space-y-2 pl-5 text-sm">
              {(domain.rejects || []).map((item: string) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Limites connues du moteur</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul id="perimeter-limits" className="list-disc space-y-2 pl-5 text-sm">
            {(domain.limits || []).map((item: string) => (
              <li key={item} className="break-words">
                {item}
              </li>
            ))}
          </ul>
          <p id="perimeter-limit" className="text-sm text-muted-foreground">
            Le dossier chain/AU documente le registre ASIC, mais le jeu de données n’est pas installé.
            Le domaine dit « inconnu » pour tout lien non prouvé, et ne transforme jamais une fixture
            en donnée réelle.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
