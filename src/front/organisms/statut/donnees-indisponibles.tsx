/**
 * Le seul état d'erreur de la page : les données ne sont pas joignables.
 * Il nomme la cause et propose de réessayer ; il ne remplace pas les données.
 */
import { AlertCircleIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export function DonneesIndisponibles({
  erreur,
  onCharger,
}: {
  erreur: string;
  onCharger: () => void;
}) {
  return (
    <Alert variant="destructive" className="mt-6">
      <AlertCircleIcon aria-hidden="true" />
      <AlertTitle>Données indisponibles</AlertTitle>
      <AlertDescription>
        <p>{erreur}</p>
        <Button type="button" variant="outline" className="front-target mt-3" onClick={onCharger}>
          Réessayer
        </Button>
      </AlertDescription>
    </Alert>
  );
}
