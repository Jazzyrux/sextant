/**
 * Organisme : le refus hors périmètre. Il cite la raison du moteur et dit que
 * la question n'est pas traitée.
 */
import { ShieldAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export function RefusalPanel({ result }: { result: any }) {
  const handles = Array.isArray(result.perimeter?.handles) ? result.perimeter.handles : [];
  return (
    <Alert variant="destructive" className="mt-4" aria-label="Refus">
      <ShieldAlertIcon aria-hidden="true" />
      <AlertTitle>Refus — hors périmètre</AlertTitle>
      <AlertDescription>
        <p>{result.refusal?.reason || 'Cette question sort du domaine.'}</p>
        <p>
          Cette question n’est pas traitée. Le système ne la présente pas comme une réponse validée.
        </p>
        {handles[0] ? <p>Ce que le domaine traite : {handles[0]}</p> : null}
      </AlertDescription>
    </Alert>
  );
}
