import * as React from 'react';
import { t } from '../../../i18n/index.js';
import { createFieldSurface } from '../../../app/fieldSurface.js';
import { gestionnaire } from '../../../ui/bibliotheque/etat/contexte.js';
import './surface-champ.css';

type Any = Record<string, any>;

const NOMBRE = new Intl.NumberFormat('fr-FR');

function heure(iso?: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * La surface d'un champ : variable, rendus, intervalle, échelle, provenance et
 * la ligne de ce que le rendu trahit. Elle lit la couche, elle n'a pas de
 * logique à elle : le contrôleur `createFieldSurface` décide et mesure.
 */
export function SurfaceChamp({
  layerId,
  licence,
  rendus,
  onFermer,
}: {
  layerId: string;
  licence?: string | null;
  rendus?: Any[];
  onFermer: () => void;
}) {
  const controle = React.useRef<Any>(null);
  const [etat, setEtat] = React.useState<Any>(null);

  React.useEffect(() => {
    const manager = gestionnaire() as Any;
    const record = manager?.layers?.get?.(layerId);
    const module = record?.module || record;
    if (!module) {
      setEtat({
        variables: [],
        message: t('Cette couche n’a pas de champ lisible dans cette page.'),
      });
      return;
    }
    controle.current = createFieldSurface({ layer: module, licence, rendus });
    setEtat(controle.current.open());
  }, [layerId, licence, rendus]);

  const appliquer = (methode: string, valeur?: any) => {
    const next = controle.current?.[methode]?.(valeur);
    if (next) setEtat(next);
  };

  if (!etat) return null;

  const mesure = etat.measure;
  const intervalleVisible =
    etat.render === 'isolignes' || etat.render === 'aires';

  return (
    <aside
      className="sc-surface"
      data-slot="field-surface"
      aria-label={t('Surface du champ')}
    >
      <header className="sc-tete">
        <h2 className="sc-titre">{t('Surface du champ')}</h2>
        <button type="button" className="sc-fermer" onClick={onFermer}>
          ✕
        </button>
      </header>

      {etat.variables.length > 1 ? (
        <div className="sc-variables" role="group" aria-label={t('Variables du champ')}>
          {etat.variables.map((entry: Any) => (
            <button
              key={entry.id}
              type="button"
              className="sc-variable"
              aria-pressed={etat.variable === entry.id}
              data-variable={entry.id}
              onClick={() => appliquer('setVariable', entry.id)}
            >
              {t(entry.label)}
            </button>
          ))}
        </div>
      ) : null}

      {etat.renders.length ? (
        <div className="sc-rendus" role="group" aria-label={t('Rendus possibles')}>
          {etat.renders.map((kind: string) => (
            <button
              key={kind}
              type="button"
              className="sc-rendu"
              aria-pressed={etat.render === kind}
              data-render-kind={kind}
              onClick={() => appliquer('setRender', kind)}
            >
              {t(
                {
                  fleches: 'Flèches',
                  particules: 'Particules',
                  isolignes: 'Isolignes',
                  aires: 'Aires pleines',
                  points: 'Points',
                  taille: 'Taille selon une valeur',
                  maille: 'Maille',
                  chaleur: 'Chaleur de densité',
                }[kind as string] || kind,
              )}
            </button>
          ))}
        </div>
      ) : null}

      {intervalleVisible ? (
        <label className="sc-intervalle">
          {t('Intervalle')}
          <input
            type="number"
            className="sc-intervalle-saisie"
            min="0.1"
            step="0.5"
            value={etat.interval ?? ''}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isFinite(value) && value > 0)
                appliquer('setInterval', value);
            }}
          />
          <span className="sc-unite">{etat.unit || ''}</span>
        </label>
      ) : null}

      {etat.scale ? (
        <figure className="sc-echelle">
          <div className="sc-degrade" aria-hidden="true" />
          <figcaption>
            {Number(etat.scale.min).toFixed(1)} – {Number(etat.scale.max).toFixed(1)}{' '}
            {etat.unit || ''}
          </figcaption>
        </figure>
      ) : null}

      <p className="sc-mesure" role="status">
        {mesure ? (
          <>
            <strong>{NOMBRE.format(mesure.primitives)}</strong>{' '}
            {t('primitives')} · <strong>{NOMBRE.format(mesure.ms)}</strong> ms
            {mesure.scale
              ? ` · ${t('échelle')} ${Number(mesure.scale.min).toFixed(1)} – ${Number(
                  mesure.scale.max,
                ).toFixed(1)} ${etat.unit || ''}`
              : ''}
          </>
        ) : (
          etat.message || t('Rien à dessiner pour ce réglage.')
        )}
      </p>

      {etat.trahit ? <p className="sc-trahit">{etat.trahit}</p> : null}

      <dl className="sc-provenance">
        <dt>{t('Source')}</dt>
        <dd>{etat.provenance?.source || t('non publiée')}</dd>
        <dt>{t('Résolution')}</dt>
        <dd>{etat.provenance?.resolution || t('non publiée')}</dd>
        <dt>{t('Cycle')}</dt>
        <dd>{heure(etat.provenance?.cycle) || t('non publié')}</dd>
        <dt>{t('Validité')}</dt>
        <dd>{heure(etat.provenance?.validTime) || t('non publiée')}</dd>
        <dt>{t('Licence')}</dt>
        <dd>{etat.provenance?.licence || t('non publiée')}</dd>
      </dl>
    </aside>
  );
}
