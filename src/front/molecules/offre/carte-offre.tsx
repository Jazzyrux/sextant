import * as React from 'react';
import { t } from '../../../i18n/index.js';
import {
  LIMITES,
  courriel,
  ligneLimite,
  periode,
  prix,
  type PlanOffre,
} from '../../lib/offre.ts';

/**
 * One plan, in the front-end library's card.
 *
 * The card owns its frame, its header and its wrapping, so a plan never paints
 * outside the panel and reads the same in a 300px rail and in a 390px sheet.
 * The price sits in the header's meta slot, where the library card puts its
 * `precision`; the Vue panel passed it as `meta` and the card dropped it, so no
 * price was ever on screen.
 */
export function CarteOffre({ plan }: { plan: PlanOffre }) {
  const meta = `${prix(plan)}${periode(plan)}`;
  return (
    <article
      className="bib-carte bib-contrat"
      data-ton={plan.id === 'business' ? 'accent' : 'neutre'}
      data-plan-id={plan.id}
    >
      <header className="bib-carte__entete">
        <h4 className="bib-carte__titre">{plan.name}</h4>
        {meta ? <span className="bib-carte__meta">{meta}</span> : null}
      </header>
      <div className="bib-carte__corps">
        <p className="offer-plan-tagline">{plan.tagline}</p>
        <ul className="offer-plan-limits">
          {LIMITES.map((limite) => (
            <li key={limite[0]}>{ligneLimite(plan, limite)}</li>
          ))}
        </ul>
        <ul className="offer-plan-features">
          {(plan.features || []).map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        {plan.missing?.length ? (
          <p className="offer-plan-missing">
            {t('Sans :')} {plan.missing.join(', ')}
          </p>
        ) : null}
      </div>
      <footer className="bib-carte__actions bib-rangee">
        <a className="offer-plan-cta" href={courriel(plan)}>
          {plan.cta}
        </a>
      </footer>
    </article>
  );
}
