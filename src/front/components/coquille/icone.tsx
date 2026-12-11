import * as React from 'react';

/** A Material Symbols glyph. The subset is loaded by the page, not here. */
export function Icone({
  nom,
  className,
}: {
  nom: string;
  className?: string;
}) {
  return (
    <span className={className ?? 'material-symbols-outlined'} aria-hidden="true">
      {nom}
    </span>
  );
}
