import * as React from 'react';

type Any = Record<string, any>;

/**
 * La même réponse sert les deux données : `/api/wind` avec `overlay=clouds`
 * porte le vent (u, v) et la couverture nuageuse (TCDC, %) sur la même grille
 * et le même cycle. On lit une fois, on garde le manifeste et la grille.
 */
export function useRendus() {
  const [chargement, setChargement] = React.useState(true);
  const [erreur, setErreur] = React.useState<string | null>(null);
  const [manifeste, setManifeste] = React.useState<Any | null>(null);
  const [grille, setGrille] = React.useState<Any | null>(null);

  const charger = React.useCallback(async () => {
    setChargement(true);
    setErreur(null);
    try {
      const query = 'model=gfs&overlay=clouds';
      const reponse = await fetch(`/api/wind/manifest?${query}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!reponse.ok) throw new Error(`météo HTTP ${reponse.status}`);
      const manifeste = (await reponse.json()) as Any;
      if (manifeste?.unavailable) throw new Error(manifeste.reason || 'flux indisponible');
      if (!manifeste?.scalar || manifeste.scalar.kind !== 'clouds')
        throw new Error('le champ nuageux manque dans cette réponse');
      const binaire = await fetch(manifeste.gridUrl, { cache: 'no-store' });
      if (!binaire.ok) throw new Error(`grille HTTP ${binaire.status}`);
      const { lireGrille } = await import('@/mechanics/rendus/grille.mjs');
      const decode = lireGrille(await binaire.arrayBuffer(), manifeste);
      setManifeste(manifeste);
      setGrille(decode);
    } catch (error: Any) {
      console.warn('rendus météo :', error?.message);
      setErreur(
        'La météo ne répond pas pour le moment. Le vent et les nuages reviennent au prochain relevé.',
      );
    } finally {
      setChargement(false);
    }
  }, []);

  React.useEffect(() => {
    void charger();
  }, [charger]);

  return { manifeste, grille, chargement, erreur, charger };
}
