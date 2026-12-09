/**
 * Une section de l'écran de contrôle : un filet, un titre, son contenu.
 * L'identifiant reste celui de la page statique d'origine.
 */
import * as React from 'react';
import { Separator } from '@/components/ui/separator';

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-titre`} className="mt-10 first:mt-0">
      <Separator className="mb-6" />
      <h2 id={`${id}-titre`} className="text-xl font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}
