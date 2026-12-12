/**
 * La surface des rendus : une donnée, plusieurs lectures.
 *
 * On choisit la donnée (vent, nuages) puis le rendu. Le jeu de boutons est
 * celui que `mechanics/rendus` déclare disponible pour cette donnée : un rendu
 * qui n'existe pas n'apparaît pas. Les deux créneaux du globe allument la
 * couche de vent, avec ou sans le champ nuageux, par le lien que le globe lit.
 */
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { CanvasRendu } from '@/molecules/rendus/canvas-rendu';
import {
  DONNEES,
  donneeDe,
  primitives,
  rendusDisponibles,
} from '@/mechanics/rendus/rendus.mjs';

type Any = Record<string, any>;

const LIEN_VENT = '/#v=2&l=k';
const LIEN_NUAGES = '/#v=2&l=k&lo=k.o.c';
const CLASSE_LIEN = `${buttonVariants({ variant: 'outline' })} front-target min-h-11`;

export function SurfaceRendus({
  grille,
  manifeste,
  chargement,
  erreur,
  onRecharger,
}: {
  grille: Any | null;
  manifeste: Any | null;
  chargement: boolean;
  erreur: string | null;
  onRecharger: () => void;
}) {
  const [donnee, setDonnee] = React.useState('vent');
  const [rendu, setRendu] = React.useState('points');
  const disponibles = rendusDisponibles(donnee);
  const renduActif = disponibles.some((r) => r.id === rendu) ? rendu : disponibles[0]?.id;
  const spec = donneeDe(donnee);

  const prim = React.useMemo(() => {
    if (!grille || !renduActif) return null;
    return primitives(grille, donnee, renduActif);
  }, [grille, donnee, renduActif]);

  const grid = manifeste?.grid;
  const points = grid ? grid.nx * grid.ny : 0;

  return (
    <section className="min-w-0">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Rendus météo</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Le vent et les nuages viennent de la même réponse GFS, sur la même
          grille et le même cycle. Ici, seule la lecture change.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
          <Badge variant="outline">GFS · NOAA</Badge>
          <Badge variant="outline">{points.toLocaleString('fr-FR')} points</Badge>
          <Badge variant="outline">
            cycle {manifeste?.cycle?.runIso?.slice(0, 16)?.replace('T', ' ') || '—'} UTC
          </Badge>
          <Badge variant="outline">
            valide {manifeste?.cycle?.validIso?.slice(0, 16)?.replace('T', ' ') || '—'} UTC
          </Badge>
        </div>
      </header>

      {erreur ? (
        <div className="mb-4 rounded-md border border-destructive/40 p-4">
          <p className="text-sm text-destructive">{erreur}</p>
          <Button
            type="button"
            variant="outline"
            className="front-target mt-3 min-h-11"
            onClick={onRecharger}
          >
            Réessayer
          </Button>
        </div>
      ) : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-sm font-medium">Donnée</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Donnée">
            {DONNEES.map((d) => (
              <Button
                key={d.id}
                type="button"
                variant={donnee === d.id ? 'default' : 'outline'}
                aria-pressed={donnee === d.id}
                className="front-target min-h-11"
                onClick={() => setDonnee(d.id)}
              >
                {d.label} <span className="ml-1 text-xs opacity-70">({d.unite})</span>
              </Button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">Rendu</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Rendu">
            {disponibles.map((r) => (
              <Button
                key={r.id}
                type="button"
                variant={renduActif === r.id ? 'default' : 'outline'}
                aria-pressed={renduActif === r.id}
                className="front-target min-h-11"
                onClick={() => setRendu(r.id)}
              >
                {r.label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="min-w-0 rounded-md border p-2">
        {chargement && !grille ? (
          <p className="p-6 text-sm text-muted-foreground">Lecture de la grille météo…</p>
        ) : (
          <CanvasRendu
            prim={prim}
            min={spec?.min ?? 0}
            max={spec?.max ?? 1}
            label={`${spec?.label || donnee} en ${renduActif}`}
          />
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a className={CLASSE_LIEN} href={LIEN_VENT} target="_blank" rel="noopener noreferrer">
          Poser le vent sur le globe
        </a>
        <a className={CLASSE_LIEN} href={LIEN_NUAGES} target="_blank" rel="noopener noreferrer">
          Poser les nuages sur le globe
        </a>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Le globe reçoit la couche de vent avec, ou sans, le champ nuageux : sa
        caméra et ses autres couches ne bougent pas. {manifeste?.scalar?.units || '%'} ·
        lecture {new Date(manifeste?.fetchedAt || Date.now()).toLocaleString('fr-FR')}.
      </p>
    </section>
  );
}
