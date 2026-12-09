/**
 * Molécule : les questions d'exemple. Un clic pose la question, il ne la
 * valide pas : la couche état décide de la réponse.
 */
import { Button } from '@/components/ui/button';

export const EXAMPLE_QUESTIONS = [
  'Le Batavia est-il lié à une société australienne enregistrée ?',
  'Que dit le registre sur l’épave du Dunbar ?',
  'Parle-moi de l’épave du HMAS Sydney.',
  'Quel temps fait-il à Sydney ?',
];

export function ExampleQuestions({
  examples = EXAMPLE_QUESTIONS,
  onPick,
}: {
  examples?: string[];
  onPick: (example: string) => void;
}) {
  return (
    <div className="mt-4 flex flex-wrap gap-2" aria-label="Questions d’exemple">
      {examples.map((example) => (
        <Button
          key={example}
          type="button"
          variant="outline"
          className="front-target h-auto min-h-11 w-full max-w-full shrink items-start justify-start whitespace-normal text-left sm:w-auto"
          onClick={() => onPick(example)}
        >
          {example}
        </Button>
      ))}
    </div>
  );
}
