import { t } from '../../../i18n/index.js';
import { CarteEntreprise } from './carte-entreprise.tsx';

type Any = Record<string, any>;

/** One turn of the conversation: the text, then the companies it returned. */
export function MessageChat({
  message,
  dossiers,
  onToggleDossier,
  onFly,
}: {
  message: Any;
  dossiers: Record<string, Any>;
  onToggleDossier: (company: Any) => void;
  onFly: (view: Any) => void;
}) {
  return (
    <article className={`bc-message bc-message--${message.role}`}>
      <p className="bc-text">{message.text}</p>

      {message.response?.companies?.length ? (
        <>
          <div className="bc-cards">
            {message.response.companies.map((company: Any) => (
              <CarteEntreprise
                key={company.id}
                company={company}
                dossier={dossiers[company.id]}
                onToggle={onToggleDossier}
              />
            ))}
          </div>
          {message.response.view ? (
            <button
              className="bc-action"
              type="button"
              onClick={() => onFly(message.response.view)}
            >
              {t('Recenter the globe')}
            </button>
          ) : null}
        </>
      ) : null}
    </article>
  );
}
