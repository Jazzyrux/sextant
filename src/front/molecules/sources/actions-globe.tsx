/**
 * Les deux actions du panneau live, sur une ligne ou dans sa fiche.
 *
 * « Voler vers » et « Basculer la couche » passent par le lien du globe : le
 * globe vole vers le point publié et allume la couche. Aucun appel interne, donc
 * aucun changement de son build ni de son style. Un lien s'ouvre dans un nouvel
 * onglet pour ne pas perdre la liste.
 */
import { buttonVariants } from '@/components/ui/button';
import { lienGlobe } from '@/mechanics/sources/globe.mjs';

const CLASSE = `${buttonVariants({ variant: 'outline', size: 'sm' })} front-target min-h-11 justify-center px-2 text-xs`;

/** Les deux liens d'une couche : voler vers son point, et l'allumer seule. */
export function ActionsGlobe({
  token,
  lat,
  lon,
  compact = false,
}: {
  token?: string | null;
  lat?: number | null;
  lon?: number | null;
  compact?: boolean;
}) {
  const voler = lienGlobe({ token, lat, lon });
  const allumer = lienGlobe({ token });
  if (!voler || !allumer) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  // En colonne, une seule action : celle qui fait les deux effets quand le
  // point est publié (voler + allumer). En fiche, les deux sont explicites.
  if (compact) {
    const principal = voler.effet === 'voler' ? voler : allumer;
    return (
      <a
        className={CLASSE}
        href={principal.href}
        target="_blank"
        rel="noopener noreferrer"
        title={
          principal.effet === 'voler'
            ? 'Voler vers le point publié, la couche allumée'
            : 'Allumer cette couche sur le globe'
        }
      >
        {principal.effet === 'voler' ? 'Voler vers' : 'Basculer'}
      </a>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {voler.effet === 'voler' ? (
        <a
          className={CLASSE}
          href={voler.href}
          target="_blank"
          rel="noopener noreferrer"
          title="Ouvrir le globe sur ce point, la couche allumée"
        >
          Voler vers
        </a>
      ) : null}
      <a
        className={CLASSE}
        href={allumer.href}
        target="_blank"
        rel="noopener noreferrer"
        title="Ouvrir le globe avec cette couche allumée"
      >
        Basculer la couche
      </a>
    </div>
  );
}
