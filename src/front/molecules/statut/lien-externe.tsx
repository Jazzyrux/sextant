/** Un lien sortant, avec sa cible tactile de 44 px et son icône. */
import * as React from 'react';
import { ExternalLinkIcon } from 'lucide-react';

export function LienExterne({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="front-target inline-flex items-center gap-1 rounded-md px-2 font-medium underline underline-offset-4"
    >
      {children}
      <ExternalLinkIcon className="size-4" aria-hidden="true" />
    </a>
  );
}
