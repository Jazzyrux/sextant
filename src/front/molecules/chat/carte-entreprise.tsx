import { t } from '../../../i18n/index.js';
import { money } from '../../lib/argent.ts';
import { FicheEntreprise } from './fiche-entreprise.tsx';

type Any = Record<string, any>;

/**
 * One company of an answer: what the book knows, then the fiche on demand.
 * A demo row keeps its marker; the completeness score stays visible.
 */
export function CarteEntreprise({
  company,
  dossier,
  onToggle,
}: {
  company: Any;
  dossier: Any;
  onToggle: (company: Any) => void;
}) {
  return (
    <div className={`bc-card${company.demo ? ' bc-card--demo' : ''}`}>
      <header>
        <strong>{company.name}</strong>
        <span className="bc-sector">{company.sectorLabel}</span>
      </header>
      <p className="bc-meta">
        {company.city ? <span>{company.city}</span> : null}
        {company.country ? <span>{company.country}</span> : null}
        {company.distanceKm != null ? (
          <span translate="no">{company.distanceKm} km</span>
        ) : null}
        {company.score != null ? (
          <span className="bc-score">{company.score}/100</span>
        ) : null}
      </p>
      <p className="bc-facts">
        {company.phone ? <span>☎ {company.phone}</span> : null}
        {company.email ? <span>✉ {company.email}</span> : null}
        {company.employeesBand ? (
          <span>👥 {company.employeesBand}</span>
        ) : company.employees != null ? (
          <span>
            {company.employees} {t('staff')}
          </span>
        ) : null}
        {company.legalForm ? <span>⚖ {company.legalForm}</span> : null}
        {company.legalCapital ? (
          <span>
            {t('capital')}{' '}
            {money(company.legalCapital, company.legalCapitalCurrency)}
          </span>
        ) : null}
        {company.naf ? (
          <span translate="no">NAF {company.naf}</span>
        ) : null}
        {company.founded ? (
          <span>
            {t('depuis')} {company.founded}
          </span>
        ) : null}
        {money(company.revenue, null) ? (
          <span>
            {money(company.revenue, null)}{' '}
            <em>
              {company.revenueBasis === 'reported'
                ? t('published')
                : t('estimated')}
            </em>
          </span>
        ) : null}
      </p>
      {company.director ? (
        <p className="bc-facts bc-officers">⚑ {company.director}</p>
      ) : null}
      {company.reasons?.length ? (
        <p className="bc-reasons">{company.reasons.join(' · ')}</p>
      ) : null}
      <footer>
        {company.website ? (
          <a href={company.website} target="_blank" rel="noopener" translate="no">
            site
          </a>
        ) : null}
        {company.linkedin ? (
          <a
            href={company.linkedin}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            linkedin
          </a>
        ) : null}
        {company.instagram ? (
          <a
            href={company.instagram}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            instagram
          </a>
        ) : null}
        {company.facebook ? (
          <a
            href={company.facebook}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            facebook
          </a>
        ) : null}
        <button className="bc-mini" type="button" onClick={() => onToggle(company)}>
          {dossier ? 'fermer la fiche' : 'fiche complète'}
        </button>
        <span className="bc-complete">{company.completeness}%</span>
      </footer>

      {dossier ? (
        <div className="bc-dossier">
          {dossier.loading ? (
            <p className="bc-busy">
              {t('Registre, mentions légales et pages publiques…')}
            </p>
          ) : dossier.error ? (
            <p className="bc-error">{dossier.error}</p>
          ) : (
            <FicheEntreprise dossier={dossier.dossier} />
          )}
        </div>
      ) : null}
    </div>
  );
}
