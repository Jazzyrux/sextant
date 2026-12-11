import { t } from '../../../i18n/index.js';
import { money } from '../../lib/argent.ts';

/* The fiche's payloads come from `/api/businesses/*`; the view reads them, it
 * never invents a field. */
type Any = Record<string, any>;

/**
 * The full dossier of one company: the ladder that says how deep the fiche
 * went, the identity rows, the people, the links and what is still missing.
 * Every value shown is one the dossier holds.
 */
export function FicheEntreprise({ dossier }: { dossier: Any }) {
  const d = dossier;
  return (
    <div className="bc-dossier-body" key={d.builtAt}>
      {d.activity.summary ? (
        <p className="bc-dossier-summary">{d.activity.summary}</p>
      ) : null}
      {/* The ladder is the answer to "how deep is this fiche": identity from a
          learned register, notices from the site, footprint from search. Each
          rung says what it filled. */}
      {d.levels?.levels?.length ? (
        <div className="bc-levels">
          <p className="bc-dossier-title">
            {t('Niveaux {depth}/{total} · {agents} agents · puissance {power}', {
              depth: d.levels.depth,
              total: d.levels.levels.length,
              agents: d.levels.agents,
              power: d.levels.power,
            })}
          </p>
          <ol>
            {d.levels.levels.map((level: Any) => (
              <li key={level.id} className={`is-${level.status}`}>
                <span className="bc-level-dot" aria-hidden="true"></span>
                <span
                  className="bc-level-label"
                  title={(level.roles || [])
                    .map((role: Any) => role.label)
                    .join(' · ')}
                >
                  N{level.level} · {level.label}
                </span>
                <span className="bc-level-state">
                  {level.status === 'ok'
                    ? 'complet'
                    : level.status === 'partial'
                      ? `${level.found.length} champ(s)`
                      : 'absent'}
                </span>
                {level.connector?.source ? (
                  <em translate="no">{level.connector.source}</em>
                ) : level.missing?.length ? (
                  <em className="bc-muted">
                    {level.missing.slice(0, 3).join(' · ')}
                  </em>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <ul className="bc-dossier-list">
        {d.identity.legalForm ? (
          <li>
            <span>{t('Forme juridique')}</span>
            <strong>
              {d.identity.legalForm.label ||
                `code ${d.identity.legalForm.code}`}
            </strong>
          </li>
        ) : null}
        {d.identity.capital ? (
          <li>
            <span>{t('Capital social')}</span>
            <strong>
              {money(d.identity.capital.value, d.identity.capital.currency)}
            </strong>
          </li>
        ) : null}
        {d.identity.registration ? (
          <li>
            <span>{t('Identifiant')}</span>
            <strong translate="no">
              {d.identity.registration}
              {d.identity.registrationKind ? (
                <> · {d.identity.registrationKind}</>
              ) : null}
            </strong>
          </li>
        ) : null}
        {d.identity.siren ? (
          <li>
            <span>{t('Identifiant')}</span>
            <strong translate="no">
              {d.identity.siren}
              {d.identity.siret ? <> · {d.identity.siret}</> : null}
              {d.identity.vat ? <> · TVA {d.identity.vat}</> : null}
            </strong>
          </li>
        ) : null}
        {d.identity.naf ? (
          <li>
            <span>{t('Activité (NAF)')}</span>
            <strong translate="no">
              {d.identity.naf.code}
              {d.activity.section ? <> · {d.activity.section}</> : null}
            </strong>
          </li>
        ) : null}
        {d.identity.staff ? (
          <li>
            <span>{t('Effectif')}</span>
            <strong>
              {d.identity.staff.label}
              {d.identity.staffYear ? <> ({d.identity.staffYear})</> : null}
            </strong>
          </li>
        ) : null}
        {d.identity.category ? (
          <li>
            <span>{t('Catégorie')}</span>
            <strong>{d.identity.category.label}</strong>
          </li>
        ) : null}
        {d.identity.establishments ? (
          <li>
            <span>{t('Établissements')}</span>
            <strong>
              {d.identity.establishments.open ?? '?'} {t('ouverts')} /{' '}
              {d.identity.establishments.total ?? '?'}
            </strong>
          </li>
        ) : null}
        {d.identity.founded ? (
          <li>
            <span>{t('Créée en')}</span>
            <strong>{d.identity.founded}</strong>
          </li>
        ) : null}
        {d.identity.status ? (
          <li>
            <span>{t('État')}</span>
            <strong>{d.identity.status}</strong>
          </li>
        ) : null}
        {d.finance.revenue ? (
          <li>
            <span>{t('Chiffre d’affaires')}</span>
            <strong>
              {money(d.finance.revenue, d.finance.currency)}
              {d.finance.year ? <em> {d.finance.year}</em> : null}
            </strong>
          </li>
        ) : null}
        {d.identity.address ? (
          <li>
            <span>{t('Siège')}</span>
            <strong>{d.identity.address}</strong>
          </li>
        ) : null}
      </ul>

      {d.people.length ? (
        <div className="bc-dossier-block">
          <p className="bc-dossier-title">{t('Qui dirige')}</p>
          <ul className="bc-people">
            {d.people.slice(0, 6).map((person: Any) => (
              <li key={`${person.name}-${person.role}`}>
                <strong>{person.name}</strong>
                {person.role ? <span>{person.role}</span> : null}
                {person.birthYear ? (
                  <span className="bc-muted">
                    {t('né en')} {person.birthYear}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="bc-dossier-links">
        {d.contact.website ? (
          <a href={d.contact.website} target="_blank" rel="noopener" translate="no">
            site
          </a>
        ) : null}
        <a href={d.links.googleMaps.url} target="_blank" rel="noopener">
          <span translate="no">google maps</span>
          {d.links.googleMaps.kind === 'search' ? (
            <em> · {t('recherche')}</em>
          ) : null}
        </a>
        <a href={d.links.tripadvisor.url} target="_blank" rel="noopener">
          <span translate="no">tripadvisor</span>
          {d.links.tripadvisor.kind === 'search' ? (
            <em> · {t('recherche')}</em>
          ) : null}
        </a>
        {d.contact.socials.linkedin ? (
          <a
            href={d.contact.socials.linkedin}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            linkedin
          </a>
        ) : null}
        <a href={d.links.linkedinPeople.url} target="_blank" rel="noopener">
          {t('salariés sur linkedin')}
          <em> · {t('recherche')}</em>
        </a>
        {d.contact.socials.youtube ? (
          <a
            href={d.contact.socials.youtube}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            youtube
          </a>
        ) : null}
        {d.contact.socials.instagram ? (
          <a
            href={d.contact.socials.instagram}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            instagram
          </a>
        ) : null}
        {d.contact.socials.facebook ? (
          <a
            href={d.contact.socials.facebook}
            target="_blank"
            rel="noopener"
            translate="no"
          >
            facebook
          </a>
        ) : null}
        {d.links.registry ? (
          <a href={d.links.registry.url} target="_blank" rel="noopener">
            {t('fiche officielle')}
          </a>
        ) : null}
      </div>

      {d.missing.length ? (
        <p className="bc-missing">
          {t('Manque :')} {d.missing.map((entry: Any) => entry.field).join(' · ')}
        </p>
      ) : null}
      {d.notes.length ? <p className="bc-muted">{d.notes.join(' · ')}</p> : null}
      <p className="bc-dossier-score">
        {t('Dossier {score}% · {sources} source(s) · {depth}/{total} niveaux renseignés', {
          score: d.score,
          sources: d.sources.length,
          depth: d.levels?.depth ?? 0,
          total: d.levels?.levels?.length ?? 0,
        })}
      </p>
    </div>
  );
}
