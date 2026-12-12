import * as React from 'react';
import { t } from '../../../../i18n/index.js';
import { chargerOffre, type PlanOffre } from '../../../lib/offre.ts';
import { CarteOffre } from '../../../molecules/offre/carte-offre.tsx';

/**
 * The commercial offer, inside the app rather than on a separate site.
 *
 * The body reads the build's static snapshot (`public/data/offre.json`) and
 * draws one card per plan: the published site has no API. The panel's frame,
 * header and hint belong to the Vue shell around it.
 */
export function PanneauOffre() {
  const [plans, setPlans] = React.useState<PlanOffre[]>([]);
  const [erreur, setErreur] = React.useState<string | null>(null);
  const [chargement, setChargement] = React.useState(true);

  React.useEffect(() => {
    let vivant = true;
    chargerOffre()
      .then((lue) => {
        if (!vivant) return;
        setPlans(lue);
        setErreur(null);
      })
      .catch((failure: Error) => {
        if (!vivant) return;
        setErreur(failure.message);
        setPlans([]);
      })
      .finally(() => {
        if (vivant) setChargement(false);
      });
    return () => {
      vivant = false;
    };
  }, []);

  return (
    <>
      <p className="offer-note">
        {t('Les plans, quotas et fonctions ci-dessous sont lus au build depuis')}{' '}
        <code>server/billing/plans.js</code>
        {t(
          ", la table que le produit applique. Aucun chiffre n'est recopié à la main.",
        )}
      </p>
      {chargement ? (
        <p className="offer-status">{t("Chargement de l'offre…")}</p>
      ) : null}
      {!chargement && erreur ? (
        <p className="offer-status offer-status--error">
          {t('Offre indisponible :')} {erreur}
        </p>
      ) : null}
      {!chargement && !erreur
        ? plans.map((plan) => <CarteOffre key={plan.id} plan={plan} />)
        : null}
    </>
  );
}
