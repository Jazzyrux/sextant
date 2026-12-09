/**
 * L'en-tête de `/statut/` : le mode de connexion, la version publiée, le
 * bouton de relecture, le thème et l'heure du dernier succès.
 */
import { RefreshCwIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/theme-toggle';
import { heure } from '@/mechanics/statut/format.mjs';

export type Pastille = { variant: 'default' | 'secondary' | 'destructive'; label: string };

export function StatutHeader({
  texte,
  pastille,
  versionCourt,
  dernierSucces,
  chargement,
  onCharger,
}: {
  texte: string;
  pastille: Pastille;
  versionCourt?: string;
  dernierSucces: Date | null;
  chargement: boolean;
  onCharger: () => void;
}) {
  return (
    <header>
      <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        ATLAS / Sextant
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
        État réel du projet
      </h1>
      <p className="mt-1 text-muted-foreground">
        Ce qui est déployé aujourd’hui, et rien de plus. Lecture seule.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Badge
          role="status"
          aria-live="polite"
          variant={pastille.variant}
          className="front-target px-3 py-1 text-sm"
        >
          {texte}
        </Badge>
        {versionCourt ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="front-target inline-flex items-center rounded-md border px-3 text-sm text-muted-foreground">
                version publiée : <code className="ml-1 font-mono">{versionCourt}</code>
              </span>
            </TooltipTrigger>
            <TooltipContent>Commit dont les données sont affichées.</TooltipContent>
          </Tooltip>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="front-target"
                aria-label="Relire l’état publié"
                disabled={chargement}
                onClick={onCharger}
              >
                <RefreshCwIcon aria-hidden="true" className={chargement ? 'animate-spin' : ''} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Relire l’état publié maintenant.</TooltipContent>
          </Tooltip>
          <ThemeToggle />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Dernier succès : {dernierSucces ? heure(dernierSucces) : 'inconnu'}
      </p>
    </header>
  );
}
