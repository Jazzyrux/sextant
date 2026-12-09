/**
 * Organisme : la vue catalogue. Chaque capacité garde son statut réel ; un
 * statut ne monte que sur une preuve.
 */
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { stateVariant } from '@/mechanics/format.mjs';

export function CatalogueView({ capabilities }: { capabilities: any[] }) {
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold tracking-tight">Catalogue du premier domaine</h2>
      <p className="text-muted-foreground">
        Chaque capacité garde son statut réel. Un statut ne monte que sur une preuve, jamais sur une
        intention.
      </p>
      {capabilities.length ? (
        <div id="catalogue-list" className="grid gap-4 md:grid-cols-2">
          {capabilities.map((capability) => (
            <Card key={capability.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <CardTitle className="text-base">
                    {capability.label || capability.id || 'Capacité'}
                  </CardTitle>
                  <Badge variant={stateVariant(capability.status)}>
                    {capability.status || 'inconnu'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {capability.limits ? (
                  <p className="break-words">Limites : {capability.limits}</p>
                ) : null}
                {capability.proof ? (
                  <p className="break-words text-muted-foreground">Preuve : {capability.proof}</p>
                ) : null}
                {capability.preuveManquante ? (
                  <p className="break-words text-muted-foreground">
                    Preuve manquante : {capability.preuveManquante}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Le catalogue n’est pas encore écrit.</p>
      )}
    </section>
  );
}
