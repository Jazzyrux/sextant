import * as React from 'react';
import { readWorldCatalogue } from '../../../worldFeeds/readSource.js';
import { LAYER_STATE_REGISTRY } from '../../../data/layerState.js';
import { lireReleveChemin } from '@/lib/releve';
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

/** L'index du relevé des flux : `scripts/export-live-sources.mjs` l'écrit. */
type IndexFlux = {
  auditDate: string;
  count: number;
  shards: Array<{ nom: string; entrees: number }>;
};

/** Les paquets lus en parallèle : assez pour aller vite, assez peu pour rester poli. */
const PAQUETS_EN_PARALLELE = 8;

/**
 * Lit le registre des flux par son index puis ses paquets, chacun sous 600 ko.
 *
 * Le registre n'est plus un import : ses données ne partent pas dans le paquet
 * JavaScript de la page. Chaque paquet porte ses entrées entières ; l'ordre de
 * l'index est celui du registre, donc la liste garde chaque source et chaque
 * identifiant.
 */
async function lireRegistre(
  signal?: AbortSignal,
): Promise<{ auditDate: string; sources: Any[] }> {
  const options = signal ? { signal } : {};
  const index = await lireReleveChemin<IndexFlux>('live-sources/index', options);
  const paquets = Array.isArray(index?.shards) ? index.shards : [];
  const sources: Any[] = [];
  for (let debut = 0; debut < paquets.length; debut += PAQUETS_EN_PARALLELE) {
    const lot = paquets.slice(debut, debut + PAQUETS_EN_PARALLELE);
    const charges = await Promise.all(
      lot.map((paquet) =>
        lireReleveChemin<{ sources: Any[] }>(paquet.nom, options),
      ),
    );
    for (const charge of charges)
      if (Array.isArray(charge?.sources)) sources.push(...charge.sources);
  }
  return { auditDate: index.auditDate || '', sources };
}

/**
 * Le catalogue des couches et des flux, lu par le lecteur unique
 * (`/api/world/catalogue`, ou `data/catalogue.json` sur un site statique), et
 * le registre des flux vivants, lu à la demande par paquets.
 *
 * La page ne garde que les charges brutes et les lignes calculées : l'état de
 * chaque source vient de `mechanics/sources/lignes.mjs`, pas d'ici.
 */
export function useSources() {
  const [chargement, setChargement] = React.useState(true);
  const [erreur, setErreur] = React.useState<string | null>(null);
  const [catalogue, setCatalogue] = React.useState<Any | null>(null);
  const [registre, setRegistre] = React.useState<{
    auditDate: string;
    sources: Any[];
  } | null>(null);

  const charger = React.useCallback(async (signal?: AbortSignal) => {
    setChargement(true);
    setErreur(null);
    try {
      const [payload, flux] = await Promise.all([
        readWorldCatalogue({
          ...(signal ? { signal } : {}),
        }) as Promise<Any>,
        lireRegistre(signal),
      ]);
      if (payload?.ok === false)
        throw new Error(payload.reason || 'catalogue indisponible');
      setCatalogue(payload);
      setRegistre(flux);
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
      lignesDe(
        catalogue || {},
        registre?.sources || [],
        registre?.auditDate || '',
      ).map((ligne) => ({
        ...ligne,
        // Les deux actions du panneau live : le jeton de la couche, et son
        // point publié quand il y en a un.
        jeton: JETONS.get(coucheDe(ligne.entry)) || null,
        lat: Number.isFinite(ligne.entry?.lat) ? ligne.entry.lat : null,
        lon: Number.isFinite(ligne.entry?.lon) ? ligne.entry.lon : null,
      })),
    [catalogue, registre],
  );
  return { catalogue, lignes, chargement, erreur, charger };
}
