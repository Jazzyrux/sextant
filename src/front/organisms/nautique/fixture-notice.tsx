/**
 * Organisme : l'avis « Fixtures visibles ». Une zone complète, autonome, qui
 * dit ce qui est réel et ce qui ne l'est pas.
 */
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export function FixtureNotice() {
  return (
    <Alert role="note" className="mt-4">
      <AlertTitle>Fixtures visibles.</AlertTitle>
      <AlertDescription>
        Les données de registre affichées sont des fixtures. Une fixture prouve un comportement,
        jamais une performance réelle. Le dossier <code>chain/AU</code> documente le registre ASIC,
        mais le jeu de données n’est pas installé dans cette instance.
      </AlertDescription>
    </Alert>
  );
}
