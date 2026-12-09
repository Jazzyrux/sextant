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
      {/* `grid-cols-1` est nécessaire : sans gabarit de colonnes, la colonne
          implicite se dimensionne au contenu et les cartes faisaient 472 px
          dans une fenêtre de 390 px (mesuré par `qa-front`). */}
      {capabilities.length ? (
        <div id="catalogue-list" className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {capabilities.map((capability) => (
            <Card key={capability.id} className="min-w-0">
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
                  <p className="break-words [overflow-wrap:anywhere]">
                    Limites : {capability.limits}
                  </p>
                ) : null}
                {capability.proof ? (
                  <p className="break-words text-muted-foreground [overflow-wrap:anywhere]">
                    Preuve : {capability.proof}
                  </p>
                ) : null}
                {capability.preuveManquante ? (
                  <p className="break-words text-muted-foreground [overflow-wrap:anywhere]">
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
