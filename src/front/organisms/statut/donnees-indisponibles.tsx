/**
 * Les deux états sans données de la page : l'alerte de tête, qui garde le reste
 * de l'écran, et la zone d'une section, qui dit pourquoi cette section est
 * vide. Une section ne reste jamais blanche.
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

/** Une section dont la source est absente : le titre commun et la raison. */
export function ZoneIndisponible({ raison }: { raison: string }) {
  return (
    <div role="status" className="rounded-lg border border-dashed p-4">
      <p className="text-sm font-medium">Données indisponibles</p>
      <p className="mt-1 text-sm text-muted-foreground">{raison}</p>
    </div>
  );
}
