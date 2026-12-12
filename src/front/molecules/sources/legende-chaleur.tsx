/**
 * La légende de chaleur du panneau live, telle quelle.
 *
 * Elle ne calculait rien : elle disait comment lire une couche live. Son
 * information vit ici, à côté de la colonne « Type », et dans la fiche de
 * chaque ligne (« Rendu »).
 */
import { Badge } from '@/components/ui/badge';

const ENTREES = [
  {
    id: 'points',
    label: 'points',
    texte: 'un point par objet relevé ; le nombre vient du dernier relevé mesuré.',
  },
  {
    id: 'densité',
    label: 'densité',
    texte:
      'une tache par zone : plus la tache est dense, plus il y a d’objets relevés dans la zone.',
  },
];

export function LegendeChaleur() {
  return (
    <section aria-label="Légende de chaleur" className="mt-6 rounded-md border p-4">
      <h2 className="text-sm font-semibold">Légende de chaleur</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Le globe dessine chaque couche dans sa représentation courante. La
        colonne « Rendu » de la fiche dit laquelle, et la couche garde la sienne
        quand on la bascule.
      </p>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        {ENTREES.map((entree) => (
          <div key={entree.id} className="flex items-start gap-2">
            <Badge variant="outline" className="mt-0.5 shrink-0">
              {entree.label}
            </Badge>
            <dd className="text-sm text-muted-foreground">{entree.texte}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
