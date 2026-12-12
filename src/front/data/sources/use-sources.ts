import * as React from 'react';
import { readWorldCatalogue } from '../../../worldFeeds/readSource.js';
import {
  LIVE_SOURCES,
  LIVE_SOURCE_AUDIT_DATE,
} from '../../../live/registry.mjs';
import { LAYER_STATE_REGISTRY } from '../../../data/layerState.js';
import { lignesDe } from '@/mechanics/sources/lignes.mjs';

/** Le jeton d'une couche du globe, par son identifiant : le lien le porte. */
const JETONS = new Map<string, string>(
  (LAYER_STATE_REGISTRY as Array<{ id: string; token: string }>).map((e) => [
    e.id,
    e.token,
  ]),
);

/** La couche du globe que porte une entrée : son groupe, sinon son identifiant. */
const coucheDe = (entry: Any): string => String(entry?.group || entry?.id || '');

type Any = Record<string, any>;

/**
 * Le catalogue des couches et des flux, lu par le lecteur unique
 * (`/api/world/catalogue`, ou `data/catalogue.json` sur un site statique).
 *
 * La page ne garde que la charge brute et les lignes calculées : l'état de
 * chaque source vient de `mechanics/sources/lignes.mjs`, pas d'ici.
 */
export function useSources() {
  const [chargement, setChargement] = React.useState(true);
  const [erreur, setErreur] = React.useState<string | null>(null);
  const [catalogue, setCatalogue] = React.useState<Any | null>(null);

  const charger = React.useCallback(async (signal?: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const payload = (await readWorldCatalogue({
        ...(signal ? { signal } : {}),
      })) as Any;
      if (payload?.ok === false)
        throw new Error(payload.reason || 'catalogue indisponible');
      setCatalogue(payload);
    } catch (error: Any) {
      if (error?.name === 'AbortError') return;
      console.warn('catalogue des sources :', error?.message);
      setErreur(
        'Le catalogue ne répond pas pour le moment. Réessayez dans un instant.',
      );
    } finally {
      setChargement(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void charger(controller.signal);
    return () => controller.abort();
  }, [charger]);

  // Une seule liste : le catalogue fait autorité, les sources du registre live
  // y entrent comme les autres — jamais dans un second onglet.
  const lignes = React.useMemo(
    () =>
      lignesDe(catalogue || {}, LIVE_SOURCES, LIVE_SOURCE_AUDIT_DATE).map((ligne) => ({
        ...ligne,
        // Les deux actions du panneau live : le jeton de la couche, et son
        // point publié quand il y en a un.
        jeton: JETONS.get(coucheDe(ligne.entry)) || null,
        lat: Number.isFinite(ligne.entry?.lat) ? ligne.entry.lat : null,
        lon: Number.isFinite(ligne.entry?.lon) ? ligne.entry.lon : null,
      })),
    [catalogue],
  );
  return { catalogue, lignes, chargement, erreur, charger };
}
