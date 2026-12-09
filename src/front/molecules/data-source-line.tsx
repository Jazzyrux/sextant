/**
 * Molécule : la ligne qui dit d'où viennent les données. Elle affiche un texte
 * déjà composé par la couche calcul ; elle ne décide rien.
 */
export function DataSourceLine({ line }: { line: string }) {
  return (
    <p className="mt-4 text-sm text-muted-foreground" id="data-source" aria-live="polite">
      {line}
    </p>
  );
}
