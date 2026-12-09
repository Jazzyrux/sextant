/**
 * Molécule : la carte « Comment lire la réponse » de la colonne latérale.
 * Elle explique le vocabulaire ; elle n'affiche aucune donnée de registre.
 */
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { STATES } from '../../nautique/states';

export function LegendCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle id="aside-title" className="text-base">
          Comment lire la réponse
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div>
          <p className="font-medium">États</p>
          <p className="text-muted-foreground" id="states-legend">
            {STATES.join(' · ')}
          </p>
        </div>
        <Separator />
        <div>
          <p className="font-medium">Droits</p>
          <p className="text-muted-foreground">
            Accès public, redistribution et apprentissage sont trois questions séparées. Une valeur
            dont la redistribution n’est pas établie est masquée ; sa provenance reste visible.
          </p>
        </div>
        <Separator />
        <div>
          <p className="font-medium">Inconnu</p>
          <p className="text-muted-foreground">
            « inconnu » est une réponse. Elle dit ce qu’il faudrait pour connaître la valeur.
          </p>
        </div>
        <Separator />
        <div>
          <p className="font-medium">Fixture</p>
          <p className="text-muted-foreground">
            Une fixture prouve un comportement, jamais une performance réelle. Les ACN affichés sont
            fictifs, même si leur contrôle mod 10 est réel.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
