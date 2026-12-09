/**
 * Organisme : le rappel de périmètre, visible sur toutes les vues. Il dit ce
 * que le domaine traite et ce qu'il ne traite pas, en deux lignes.
 */
import { stripItems } from '@/mechanics/nautique/perimeter.mjs';

export function PerimeterStrip({ domain }: { domain: any }) {
  const items = stripItems(domain);
  return (
    <section
      aria-labelledby="perimeter-strip-title"
      className="mt-6 rounded-lg border bg-card p-4 text-card-foreground"
    >
      <h2 id="perimeter-strip-title" className="text-base font-semibold">
        Périmètre, en permanence
      </h2>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-medium">Ce que le domaine traite</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
            {items.handles.map((item: string) => (
              <li key={item} className="break-words">
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-medium">Ce qu’il ne traite pas</h3>
          <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
            {items.rejects.map((item: string) => (
              <li key={item} className="break-words">
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
