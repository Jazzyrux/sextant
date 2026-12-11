import * as React from 'react';
import { useClasses } from '../../lib/pont.ts';

/**
 * A visual preset button.
 *
 * The `active` class is toggled on the element instead of being written with
 * the rest of `class`, so a marker other code adds to the button (the voice
 * highlight) survives a style change — what `v-class-toggle` did.
 */
export function BoutonStyle({
  id,
  icon,
  label,
  keyName,
  title,
  active,
  onPick,
}: {
  id: string;
  icon: string;
  label: string;
  keyName: string;
  title: string;
  active: boolean;
  onPick: () => void;
}) {
  const ref = React.useRef<HTMLButtonElement>(null);
  useClasses(ref, { active });
  return (
    <button
      ref={ref}
      className="style-btn"
      data-style={id}
      onClick={onPick}
      title={title}
    >
      <span className="btn-icon">{icon}</span>
      <span className="btn-label">{label}</span>
      <span className="btn-key">{keyName}</span>
    </button>
  );
}
