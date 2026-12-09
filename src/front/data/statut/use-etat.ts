/**
 * L'état de `/statut/` : le chargement initial, le sondage toutes les 30 s, les
 * modes et les messages. Ce hook est la seule couche qui garde de l'état.
 *
 * Il appelle l'accès aux données (`data/statut`), les textes et la pastille
 * viennent de `mechanics/statut/etat-vue.mjs`, les pays servis de
 * `mechanics/statut/parse-etat.mjs`. Aucun calcul de vue ici.
 */
import * as React from 'react';
import { DEPOT, lireEtat, shaDeTete, type Etat } from './etat';
import {
  TEXTE_CONNEXION,
  TEXTE_INJOIGNABLE,
  messageIndisponible,
  pastilleDeMode,
  texteAjour,
  texteHorsLigne,
  texteNouvelleVersion,
} from '../../mechanics/statut/etat-vue.mjs';
import { paysServis } from '../../mechanics/statut/parse-etat.mjs';

export type Mode = 'attente' | 'ok' | 'neuf' | 'alerte';

const INTERVALLE = 30_000;

/** La pastille d'état de l'en-tête : une variante et un texte, rien de plus. */
export type Pastille = {
  variant: 'default' | 'secondary' | 'destructive';
  label: string;
};

const pastille = (mode: Mode, texte: string): Pastille =>
  pastilleDeMode(mode, texte) as Pastille;

export type EtatVue = {
  etat: Etat | null;
  mode: Mode;
  texte: string;
  pastille: Pastille;
  pays: any[];
  depot: string;
  dernierSucces: Date | null;
  erreur: string | null;
  chargement: boolean;
  charger: () => Promise<void>;
};

export function useEtat(): EtatVue {
  const [etat, setEtat] = React.useState<Etat | null>(null);
  const [mode, setMode] = React.useState<Mode>('attente');
  const [texte, setTexte] = React.useState(TEXTE_CONNEXION);
  const [dernierSucces, setDernierSucces] = React.useState<Date | null>(null);
  const [erreur, setErreur] = React.useState<string | null>(null);
  const [chargement, setChargement] = React.useState(false);
  const sha = React.useRef<string | null>(null);
  const etatRef = React.useRef<Etat | null>(null);
  const succesRef = React.useRef<Date | null>(null);

  const charger = React.useCallback(async () => {
    setChargement(true);
    try {
      const data = await lireEtat();
      setEtat(data);
      etatRef.current = data;
      sha.current = data.commit?.sha || null;
      const maintenant = new Date();
      setDernierSucces(maintenant);
      succesRef.current = maintenant;
      setErreur(null);
      setMode('ok');
      setTexte(texteAjour(maintenant));
    } catch (e) {
      // On garde les dernières données affichées, jamais de page blanche.
      if (!etatRef.current) {
        const message = e instanceof Error ? e.message : String(e);
        setErreur(messageIndisponible(message));
        setMode('alerte');
        setTexte(TEXTE_INJOIGNABLE);
      } else {
        setMode('alerte');
        setTexte(texteHorsLigne(succesRef.current || new Date()));
      }
    } finally {
      setChargement(false);
    }
  }, []);

  const sonder = React.useCallback(async () => {
    if (!etatRef.current) {
      await charger();
      return;
    }
    const tete = await shaDeTete();
    if (!tete) {
      setMode('alerte');
      setTexte(texteHorsLigne(succesRef.current || new Date()));
      return;
    }
    if (sha.current && tete !== sha.current) {
      setMode('neuf');
      setTexte(texteNouvelleVersion(new Date()));
      await charger();
    } else if (!sha.current) {
      await charger();
    } else {
      const maintenant = new Date();
      succesRef.current = maintenant;
      setDernierSucces(maintenant);
      setMode('ok');
      setTexte(texteAjour(maintenant));
    }
  }, [charger]);

  React.useEffect(() => {
    void charger();
    const timer = window.setInterval(() => {
      if (!document.hidden) void sonder();
    }, INTERVALLE);
    const onVisible = () => {
      if (!document.hidden) void sonder();
    };
    const onOnline = () => void sonder();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [charger, sonder]);

  const pays = React.useMemo(() => paysServis(etat), [etat]);

  return {
    etat,
    mode,
    texte,
    pastille: pastille(mode, texte),
    pays,
    depot: DEPOT,
    dernierSucces,
    erreur,
    chargement,
    charger,
  };
}
