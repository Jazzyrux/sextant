/**
 * Molécule : la barre des vues. Chaque vue est un lien, rendu par le bouton
 * shadcn, et la vue courante porte `aria-current="page"`.
 */
import { Button } from '@/components/ui/button';

export function ViewNav<T extends string>({
  views,
  labels,
  current,
}: {
  views: readonly T[];
  labels: Record<T, string>;
  current: T;
}) {
  return (
    <nav aria-label="Vues du parcours" className="mt-4 flex flex-wrap gap-1">
      {views.map((name) => (
        <Button
          key={name}
          asChild
          variant={current === name ? 'default' : 'ghost'}
          className="front-target px-3"
        >
          <a href={`#${name}`} aria-current={current === name ? 'page' : undefined}>
            {labels[name]}
          </a>
        </Button>
      ))}
    </nav>
  );
}
