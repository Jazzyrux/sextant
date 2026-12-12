/* L'index de recherche, chargé une seule fois pour toute la page. */
import * as React from 'react';

let charge = null;

/** Lit `data/layers-search.json` une fois, et rend la même promesse ensuite. */
export function loadLayerSearchIndex() {
  if (charge) return charge;
  charge = fetch('/data/layers-search.json', { cache: 'no-cache' })
    .then((response) => {
      if (!response.ok) throw new Error(`index ${response.status}`);
      return response.json();
    })
    .catch((error) => {
      charge = null;
      throw error;
    });
  return charge;
}

/**
 * L'index de la page, ou `null` tant qu'il n'est pas lu. Le champ de recherche
 * le reçoit déjà chargé : il ne demande rien lui-même.
 */
export function useIndexRecherche() {
  const [index, setIndex] = React.useState(null);
  const [erreur, setErreur] = React.useState(null);
  React.useEffect(() => {
    let vivant = true;
    loadLayerSearchIndex()
      .then((valeur) => {
        if (vivant) setIndex(valeur);
      })
      .catch((error) => {
        if (vivant) setErreur(String(error?.message || error));
      });
    return () => {
      vivant = false;
    };
  }, []);
  return { index, erreur };
}
