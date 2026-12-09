/**
 * Une pastille d'état : le verdict d'un workflow, d'un maillon ou d'une chaîne.
 * Le vocabulaire vient de `format.mjs`, jamais d'ici.
 */
import { Badge } from '@/components/ui/badge';
import { pastille } from '@/mechanics/statut/format.mjs';

export function StatutBadge({ valeur }: { valeur?: string }) {
  const p = pastille(valeur);
  return <Badge variant={p.variant}>{p.label}</Badge>;
}
