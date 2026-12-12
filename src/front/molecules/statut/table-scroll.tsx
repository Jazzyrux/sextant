/**
 * Table large : le défilement reste dans la carte, la page ne déborde pas.
 *
 * Le conteneur du composant Table porte déjà `overflow-x-auto`. On ne
 * l'imbrique pas dans une ScrollArea : deux zones de défilement imbriquées
 * élargissaient la page à 390 px. La ScrollArea sert plus bas aux listes de
 * fichiers, où le défilement est vertical.
 */
import * as React from 'react';
import { Table } from '@/components/ui/table';

export function TableScroll({
  children,
  minWidth = '44rem',
  className,
}: {
  children: React.ReactNode;
  minWidth?: string;
  /** Classes posées sur le `table` (largeurs de colonnes fixes, par exemple). */
  className?: string;
}) {
  return (
    <div className="w-full max-w-full min-w-0 overflow-x-auto rounded-md border">
      <Table className={className} style={{ minWidth }}>
        {children}
      </Table>
    </div>
  );
}
