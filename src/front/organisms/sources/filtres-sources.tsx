/**
 * Les filtres de la table : état, famille, type et texte.
 *
 * Les filtres de l'ancien panneau live (par état, par famille) vivent ici. Ils
 * ne lisent rien : ils reçoivent la valeur et rendent le choix au parent.
 * Chaque contrôle fait au moins 44 px de haut.
 */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectUi } from '@/molecules/select-ui';
import { ETATS } from '@/mechanics/sources/lignes.mjs';

export type Choix = {
  etat: string;
  famille: string;
  type: string;
  q: string;
};

export function FiltresSources({
  choix,
  familles,
  compte,
  total,
  onChange,
}: {
  choix: Choix;
  familles: string[];
  compte: number;
  total: number;
  onChange: (next: Partial<Choix>) => void;
}) {
  const classSelect =
    'front-target h-11 w-full rounded-md border border-input bg-background px-3 text-sm';
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="min-w-0">
        <Label htmlFor="sources-q">Recherche</Label>
        <Input
          id="sources-q"
          type="search"
          className="front-target mt-1 h-11"
          placeholder="Nom, fournisseur, licence…"
          value={choix.q}
          onChange={(event) => onChange({ q: event.target.value })}
        />
      </div>
      <div className="min-w-0">
        <Label htmlFor="sources-etat">État</Label>
        <SelectUi
          id="sources-etat"
          className={`${classSelect} mt-1`}
          aria-label="Filtrer par état"
          value={choix.etat}
          onChange={(value) => onChange({ etat: value })}
          options={[
            { value: 'tous', label: 'Tous les états' },
            ...ETATS.map((e) => ({ value: e.id, label: e.label })),
          ]}
        />
      </div>
      <div className="min-w-0">
        <Label htmlFor="sources-famille">Famille</Label>
        <SelectUi
          id="sources-famille"
          className={`${classSelect} mt-1`}
          aria-label="Filtrer par famille"
          value={choix.famille}
          onChange={(value) => onChange({ famille: value })}
          options={[
            { value: 'toutes', label: 'Toutes les familles' },
            ...familles.map((f) => ({ value: f, label: f })),
          ]}
        />
      </div>
      <div className="min-w-0">
        <Label htmlFor="sources-type">Type</Label>
        <SelectUi
          id="sources-type"
          className={`${classSelect} mt-1`}
          aria-label="Filtrer par type"
          value={choix.type}
          onChange={(value) => onChange({ type: value })}
          options={[
            { value: 'tous', label: 'Toutes les entrées' },
            { value: 'couche', label: 'Couches' },
            { value: 'flux', label: 'Flux' },
            { value: 'source', label: 'Sources live' },
          ]}
        />
      </div>
      <p className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-4">
        <strong className="text-foreground">{compte}</strong> entrées pour ces
        filtres, {total} dans la liste · le registre des flux fait autorité,
        l'état live est une colonne.
      </p>
    </div>
  );
}
