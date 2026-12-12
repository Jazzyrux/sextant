import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { createLayerSearch } from '../../../app/layerSearch.js';
import { planLayerLaunch } from '../../../app/layerLaunch.js';
import { renderChoices } from '../../../app/renderModes.js';
import { gestionnaire } from '../../../ui/bibliotheque/etat/contexte.js';
import { SurfaceChamp } from './surface-champ.js';
import './recherche-couches.css';

type Any = Record<string, any>;

const POINTS = new Intl.NumberFormat('fr-FR');

/** La fraîcheur en clair : « lu le 12/12/2026 », jamais un horodatage brut. */
function fraicheurLabel(layer: Any) {
  const valeur = layer?.fraicheur?.valeur;
  if (!valeur) return t('fraîcheur non publiée');
  const date = new Date(valeur);
  if (Number.isNaN(date.getTime())) return String(valeur);
  const jour = date.toLocaleDateString('fr-FR');
  return layer.fraicheur.type === 'lu-le'
    ? `${t('lu le')} ${jour}`
    : `${t('source datée du')} ${jour}`;
}

function licenceLabel(layer: Any) {
  const licence = String(layer?.licence || '').split(/[,;(]/)[0].trim();
  return licence || t('licence non publiée');
}

/** Le champ de recherche des couches : un champ, les résultats, et rien d'autre. */
export function RechercheCouches({ index }: { index: Any | null }) {
  const [query, setQuery] = React.useState('');
  const [choix, setChoix] = React.useState<Any | null>(null);
  const [rendu, setRendu] = React.useState<Any | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  // Ouvert d'entrée : une recherche vide montre les couches disponibles.
  const [ouvert, setOuvert] = React.useState(true);
  const moteur = React.useMemo(
    () => (index ? createLayerSearch(index as any) : null),
    [index],
  );
  const resultats = React.useMemo(
    () => (moteur ? moteur.search(query, { limit: 12 }) : []),
    [moteur, query],
  );

  /** Ce que la couche dit d'elle-même : variables, échelle, intervalle. */
  const [stats, setStats] = React.useState<Any | null>(null);
  const [variableEtat, setVariableEtat] = React.useState<string | null>(null);
  const [intervalle, setIntervalle] = React.useState<number | null>(null);

  /** La surface du champ : ouverte depuis la couche active, jamais dans la barre. */
  const [surfaceOuverte, setSurfaceOuverte] = React.useState(false);

  /** Ce que la couche publie : un nombre de points, ou un champ sans points. */
  function donneesLabel(row: Any) {
    const points = Number(row?.donnees?.points || 0);
    if (points > 0)
      return `${POINTS.format(points)} ${row.donnees.unite || t('points')}`;
    return t('champ');
  }

  /** La couche qui porte le rendu : celle du plan, pas toujours `world-feeds`. */
  const [cible, setCible] = React.useState('world-feeds');

  /** L'état de la couche, lu sur la couche elle-même. */
  function statsNow(layerId: string = cible) {
    const manager = gestionnaire() as Any;
    const record = manager?.layers?.get?.(layerId);
    const module = record?.module || record;
    return module?.getRenderStats?.() || null;
  }

  /** La couche charge le champ à l'ouverture : on relit son état après. */
  function rafraichirStats(delays: number[] = [600], layerId: string = cible) {
    for (const delay of delays) {
      window.setTimeout(() => {
        const next = statsNow(layerId);
        if (!next || !next.nodes) return;
        setStats(next);
      }, delay);
    }
  }

  /** Les variables lues dans le champ : la barre n'en dessine aucune. */
  const variables = stats?.variables || [];

  function choisir(layer: Any) {
    setChoix(layer);
    setNote(null);
    setOuvert(false);
    const manager = gestionnaire() as Any;
    const knownLayers = manager?.layers ? [...manager.layers.keys()] : [];
    const plan = planLayerLaunch(layer, {
      knownLayers,
      // L'index porte l'indicateur : la recherche ne charge pas l'atlas.
      indicatorBySource: layer.indicateur
        ? { [layer.id]: layer.indicateur }
        : {},
    });
    if (plan.action === 'refuse' || plan.action === 'missing') {
      setRendu(null);
      setNote(plan.message);
      return;
    }
    const choices = renderChoices(layer.rendus || []);
    const premier = choices[0] || null;
    setRendu(premier);
    const ciblePlan = plan.layerId || 'world-feeds';
    setCible(ciblePlan);
    setStats(null);
    setSurfaceOuverte(false);
    rafraichirStats([800, 2200, 6000, 10000], ciblePlan);
    try {
      if (plan.action === 'world-feed') {
        manager?.setLayerParams?.(
          'world-feeds',
          {
            entry: layer.id,
            ...(premier ? { render: premier.kind, cellKm: premier.cellKm } : {}),
          },
          { origin: 'user' },
        );
      }
      void manager?.setEnabled?.(plan.layerId, true, { origin: 'user' });
      setNote(plan.message);
    } catch (error: Any) {
      setNote(
        `${t('La carte a refusé la couche')} : ${String(error?.message || error)}`,
      );
    }
  }

  if (!index) {
    return (
      <section className="recherche-couches" data-slot="layer-search">
        <p className="rc-etat">{t('L’index de recherche n’est pas encore chargé.')}</p>
      </section>
    );
  }

  return (
    <section
      className={`recherche-couches${ouvert ? ' rc-ouvert' : ''}`}
      data-slot="layer-search"
      aria-label={t('Rechercher une couche')}
    >
      <div className="rc-champ" role="search">
        <span className="rc-loupe" aria-hidden="true">
          ⌕
        </span>
        <input
          type="search"
          className="rc-saisie"
          placeholder={t('Rechercher une couche')}
          aria-label={t('Rechercher une couche')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setNote(null);
            setOuvert(true);
          }}
          onFocus={() => setOuvert(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOuvert(false);
            if (event.key === 'Enter' && resultats[0]) choisir(resultats[0]);
          }}
        />
        <span className="rc-compte" aria-hidden="true">
          {resultats.length}
        </span>
      </div>

      {note ? (
        <p className="rc-note" role="status">
          {note}
        </p>
      ) : null}

      {ouvert ? (
        <ul className="rc-resultats" role="listbox" aria-label={t('Couches trouvées')}>
          {resultats.map((layer: Any) => (
            <li key={layer.id} role="option" aria-selected={choix?.id === layer.id}>
              <button
                type="button"
                className="rc-resultat"
                data-layer-id={layer.id}
                data-disponible={layer.donnees?.disponible ? 'oui' : 'non'}
                onClick={() => choisir(layer)}
              >
                <span className="rc-ligne">
                  <span className="rc-nom">{layer.noms?.fr || layer.id}</span>
                  {layer.donnees?.disponible ? (
                    <span className="rc-points">{donneesLabel(layer)}</span>
                  ) : (
                    <span className="rc-sans-donnees">{t('sans données')}</span>
                  )}
                </span>
                <span className="rc-mesure">
                  {layer.mesure || t('Cette couche n’a pas de fiche : ce qu’elle mesure reste à écrire.')}
                </span>
                <span className="rc-meta">
                  {fraicheurLabel(layer)} · {licenceLabel(layer)}
                </span>
              </button>
            </li>
          ))}
          {!resultats.length ? (
            <li className="rc-vide">{t('Aucune couche ne correspond.')}</li>
          ) : null}
        </ul>
      ) : null}

      {choix && variables.length ? (
        <button
          type="button"
          className="rc-surface-bouton"
          data-slot="open-field-surface"
          onClick={() => setSurfaceOuverte(true)}
        >
          {t('Surface du champ')}
        </button>
      ) : null}

      {choix ? (
        <article className="rc-fiche" data-slot="layer-sheet">
          <header className="rc-fiche-tete">
            <h2 className="rc-fiche-nom">{choix.noms?.fr || choix.id}</h2>
            <button
              type="button"
              className="rc-fermer"
              aria-label={t('Fermer la fiche')}
              onClick={() => {
                setChoix(null);
                setOuvert(true);
              }}
            >
              ×
            </button>
          </header>
          <p className="rc-fiche-mesure">
            {choix.mesure || t('Fiche non écrite : la mesure de cette couche n’est pas qualifiée.')}
          </p>
          <dl className="rc-fiche-champs">
            <dt>{t('Couverture')}</dt>
            <dd>{choix.couverture || t('non publiée')}</dd>
            <dt>{t('Période')}</dt>
            <dd>{choix.periode || t('non publiée')}</dd>
            <dt>{t('Cadence')}</dt>
            <dd>{choix.cadence || t('non déclarée')}</dd>
            <dt>{t('Licence')}</dt>
            <dd>{choix.licence || t('non publiée')}</dd>
            <dt>{t('Fraîcheur')}</dt>
            <dd>{fraicheurLabel(choix)}</dd>
            <dt>{t('Données')}</dt>
            <dd>
              {choix.donnees?.disponible
                ? donneesLabel(choix)
                : t('aucune donnée publiée')}
            </dd>
          </dl>
          {choix.rendus?.length ? (
            <ol className="rc-rendus">
              {choix.rendus.map((rendu: Any, position: number) => (
                <li key={`${rendu.mode}-${position}`}>
                  <strong>{rendu.mode}</strong>
                  <span>{rendu.ajoute}</span>
                  <em>{rendu.trahit}</em>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rc-fiche-vide">{t('Aucun rendu qualifié pour cette couche.')}</p>
          )}
        </article>
      ) : null}

      {choix && surfaceOuverte ? (
        <SurfaceChamp
          layerId={cible}
          licence={choix.licence}
          rendus={choix.rendus}
          onFermer={() => setSurfaceOuverte(false)}
        />
      ) : null}
    </section>
  );
}
