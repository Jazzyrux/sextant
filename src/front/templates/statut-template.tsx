/**
 * La disposition de `/statut/` : une colonne, un en-tête, un slot d'alerte,
 * les sections, un pied. Ce fichier ne lit aucune donnée et ne décide rien.
 */
import * as React from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';

export function StatutTemplate({
  header,
  alert,
  children,
  footer,
}: {
  header: React.ReactNode;
  alert?: React.ReactNode;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <TooltipProvider delayDuration={200}>
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6 sm:px-6">
        {header}
        {alert}
        <main id="main" className="mt-8">
          {children}
        </main>
        {footer}
      </div>
    </TooltipProvider>
  );
}
