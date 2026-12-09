/**
 * L'état de `/statut/` : le chargement initial, le sondage toutes les 30 s, les
 * modes et les messages. Ce hook est la seule couche qui garde de l'état.
 *
 * Il appelle l'accès aux données (`data/statut`) et rend des valeurs prêtes à
 * afficher. Aucun calcul de vue ici : les pays servis viennent de
 * `mechanics/statut/parse-etat.mjs`.
 */
import * as React from 'react';
import { DEPOT, lireEtat, shaDeTete, type Etat } from '@/data/statut/etat';
import { heure } from '@/mechanics/statut/format.mjs';
import { paysServis } from './parse-etat.mjs';

export type Mode = 'attente' | 'ok' | 'neuf' | 'alerte';

const INTERVALLE = 30_000;

/** La pastille d'état de l'en-tête : une variante et un texte, rien de plus. */
export type Pastille = {
  variant: 'default' | 'secondary' | 'destructive';
  label: string;
};

/** Le mode de chargement, traduit une fois pour l'en-tête. */
export function pastilleDeMode(mode: Mode, texte: string): Pastille {
  if (mode === 'ok') return { variant: 'default', label: texte };
  if (mode === 'alerte') return { variant: 'destructive', label: texte };
  return { variant: 'secondary', label: texte };
}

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
  const [texte, setTexte] = React.useState('connexion…');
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
      setTexte(`à jour · ${heure(maintenant)}`);
    } catch (e) {
      // On garde les dernières données affichées, jamais de page blanche.
      if (!etatRef.current) {
        const message = e instanceof Error ? e.message : String(e);
        setErreur(
          `Les données ne sont pas joignables (${message}). La page réessaie seule toutes les 30 s.`,
        );
        setMode('alerte');
        setTexte('connexion impossible');
      } else {
        setMode('alerte');
        setTexte(`hors ligne · dernier succès ${heure(succesRef.current || new Date())}`);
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
      setTexte(`hors ligne · dernier succès ${heure(succesRef.current || new Date())}`);
      return;
    }
    if (sha.current && tete !== sha.current) {
      setMode('neuf');
      setTexte(`nouvelle version · ${heure(new Date())}`);
      await charger();
    } else if (!sha.current) {
      await charger();
    } else {
      const maintenant = new Date();
      succesRef.current = maintenant;
      setDernierSucces(maintenant);
      setMode('ok');
      setTexte(`à jour · ${heure(maintenant)}`);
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
    pastille: pastilleDeMode(mode, texte),
    pays,
    depot: DEPOT,
    dernierSucces,
    erreur,
    chargement,
    charger,
  };
}
