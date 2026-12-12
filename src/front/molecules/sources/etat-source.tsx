/**
 * La pastille d'état d'une source : live, muet, jamais lu, fermée.
 *
 * Le vocabulaire et les identifiants viennent de `mechanics/sources/lignes.mjs`.
 * Ici, seulement la couleur : un échec mesuré est rouge, une source fermée est
 * neutre, un état inconnu ne prend pas la couleur du succès.
 */
import { Badge } from '@/components/ui/badge';

const VARIANTES: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  live: 'default',
  muet: 'destructive',
  'jamais-lu': 'secondary',
  fermee: 'outline',
};

export function EtatSource({
  etat,
  label,
}: {
  etat?: string;
  label?: string;
}) {
  const id = String(etat || '');
  return (
    <Badge variant={VARIANTES[id] || 'outline'}>{label || id || 'inconnu'}</Badge>
  );
}
