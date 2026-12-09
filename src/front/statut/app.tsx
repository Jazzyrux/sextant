/**
 * L'entrée `/statut/` garde son chemin : la page est dans `pages/statut-page`.
 *
 * Les couches, de haut en bas : `pages` branche l'état sur `templates`, qui
 * dispose des `organisms`, qui assemblent `molecules`, faites d'atomes shadcn.
 * La mécanique vit dans `mechanics/statut` (état) et `data/statut` (accès).
 */
export { App } from '@/pages/statut-page';
