/**
 * Organisme : « Pas de réponse ». Une erreur du moteur s'affiche, et rien
 * n'est présenté comme validé.
 */
import { AlertTriangleIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export function ErrorPanel({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="mt-4">
      <AlertTriangleIcon aria-hidden="true" />
      <AlertTitle>Pas de réponse</AlertTitle>
      <AlertDescription>
        <p>
          Le moteur n’a pas rendu de résultat. Aucune réponse n’est affichée et rien n’est présenté
          comme validé.
        </p>
        <p className="break-words">{message}</p>
      </AlertDescription>
    </Alert>
  );
}
