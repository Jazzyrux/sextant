/**
 * La page `/sources/` : une seule liste, celle du registre des flux.
 *
 * Les deux anciens panneaux (SOURCES LIVE et le catalogue) sont réunis ici :
 * les couches et les flux du catalogue font une seule table, et l'état live
 * est une colonne calculée par `mechanics/sources/lignes.mjs`.
 */
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useSources } from '@/data/sources/use-sources';
import {
  compterParEtat,
  famillesDe,
  filtrer,
} from '@/mechanics/sources/lignes.mjs';
import { DetailSource } from '@/organisms/sources/detail-source';
import { LegendeChaleur } from '@/molecules/sources/legende-chaleur';
import { FiltresSources } from '@/organisms/sources/filtres-sources';
import { TableSources } from '@/organisms/sources/table-sources';

export function App() {
  const { lignes, chargement, erreur, charger } = useSources();
  const [choix, setChoix] = React.useState({
    etat: 'tous',
    famille: 'toutes',
    type: 'tous',
    q: '',
  });
  const [choisie, setChoisie] = React.useState<string | null>(null);
  // Le catalogue compte des milliers d'entrées : on en affiche 200, puis 200 de
  // plus à la demande. La liste reste entière, la page reste rapide.
  const [limite, setLimite] = React.useState(200);

  const familles = React.useMemo(() => famillesDe(lignes), [lignes]);
  const vues = React.useMemo(() => filtrer(lignes, choix), [lignes, choix]);
  const comptes = React.useMemo(() => compterParEtat(lignes), [lignes]);
  const visibles = React.useMemo(() => vues.slice(0, limite), [vues, limite]);
  const selection = vues.find((l) => l.id === choisie) || null;

  return (
    <main
      id="main"
      className="box-border mx-auto w-full max-w-6xl min-w-0 px-4 py-8"
    >
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Sources</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Le registre des flux fait autorité : une ligne par couche et par flux,
          avec la source, la fraîcheur de la dernière mesure et l'état live en
          colonne.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge variant="default">{comptes.live} live</Badge>
          <Badge variant="destructive">{comptes.muet} muettes</Badge>
          <Badge variant="secondary">{comptes['jamais-lu']} jamais lues</Badge>
          <Badge variant="outline">{comptes.fermee} fermées</Badge>
          <Badge variant="outline">{lignes.length} entrées</Badge>
        </div>
      </header>

      {erreur ? (
        <div className="mb-6 rounded-md border border-destructive/40 p-4">
          <p className="text-sm text-destructive">{erreur}</p>
          <Button
            type="button"
            variant="outline"
            className="front-target mt-3 min-h-11"
            onClick={() => void charger()}
          >
            Réessayer
          </Button>
        </div>
      ) : null}

      <section aria-label="Filtres" className="mb-6 rounded-md border p-4">
        <FiltresSources
          choix={choix}
          familles={familles}
          compte={vues.length}
          total={lignes.length}
          onChange={(next) => {
            setChoix((prev) => ({ ...prev, ...next }));
            setLimite(200);
          }}
        />
      </section>

      {chargement && !lignes.length ? (
        <p className="text-sm text-muted-foreground">Lecture du catalogue…</p>
      ) : (
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <TableSources
              lignes={visibles}
              choisie={choisie}
              onChoisir={(ligne) => setChoisie(ligne.id)}
            />
            {vues.length > visibles.length ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-muted-foreground">
                  {visibles.length} sur {vues.length} lignes affichées
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="front-target min-h-11"
                  onClick={() => setLimite((n) => n + 200)}
                >
                  Afficher 200 de plus
                </Button>
              </div>
            ) : null}
          </div>
          <aside className="min-w-0">
            {selection ? (
              <DetailSource ligneSource={selection} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Choisissez une ligne pour lire sa licence, son attribution, son
                relevé et sa raison.
              </p>
            )}
          </aside>
        </div>
      )}

      <LegendeChaleur />
    </main>
  );
}
