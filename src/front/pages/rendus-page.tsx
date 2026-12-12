/**
 * La page `/rendus/` : la surface dédiée aux rendus d'une même donnée.
 *
 * Les couches, de haut en bas : `pages` branche la lecture météo (`data`) sur
 * l'`organism` de la surface, qui assemble la `molecule` de toile. Les rendus
 * et les données sont dans `mechanics/rendus`, sans React.
 */
import { useRendus } from '@/data/rendus/use-rendus';
import { SurfaceRendus } from '@/organisms/rendus/surface-rendus';

export function App() {
  const { grille, manifeste, chargement, erreur, charger } = useRendus();
  return (
    <main
      id="main"
      className="box-border mx-auto w-full max-w-5xl min-w-0 px-4 py-8"
    >
      <SurfaceRendus
        grille={grille}
        manifeste={manifeste}
        chargement={chargement}
        erreur={erreur}
        onRecharger={() => void charger()}
      />
    </main>
  );
}
