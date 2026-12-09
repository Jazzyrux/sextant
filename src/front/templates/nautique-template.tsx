/**
 * Template : la disposition du parcours nautique. En-tête, avis, rappel de
 * périmètre, zone principale, pied de page. Il ne lit aucune donnée et ne
 * calcule rien : les zones arrivent déjà rendues.
 */
import type * as React from 'react';
import { CompassIcon } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ViewNav } from '@/molecules/view-nav';

export function NautiqueTemplate<T extends string>({
  views,
  labels,
  view,
  banner,
  strip,
  footer,
  children,
}: {
  views: readonly T[];
  labels: Record<T, string>;
  view: T;
  banner: React.ReactNode;
  strip: React.ReactNode;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-dvh bg-background text-foreground">
        <header className="border-b">
          <div className="mx-auto w-full max-w-5xl px-4 pb-4 pt-6 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Sextant · domaine pilote · pays #6
                </p>
                <h1 className="mt-1 flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                  <CompassIcon className="size-7 text-muted-foreground" aria-hidden="true" />
                  Nautique — Australie
                </h1>
              </div>
              <ThemeToggle />
            </div>
            <p className="mt-2 max-w-3xl text-muted-foreground">
              Posez une question bornée sur un navire des eaux australiennes. Vous recevez une
              réponse courte, puis la preuve de chaque affirmation décisive. Ce qui n’est pas prouvé
              est écrit « inconnu ».
            </p>
            <ViewNav views={views} labels={labels} current={view} />
          </div>
        </header>

        <div className="mx-auto w-full max-w-5xl px-4 sm:px-6">
          {banner}
          {strip}
        </div>

        <main id="main" className="mx-auto w-full max-w-5xl px-4 pb-16 pt-6 sm:px-6">
          {children}
        </main>

        {footer}
      </div>
    </TooltipProvider>
  );
}
