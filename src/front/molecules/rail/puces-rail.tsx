import * as React from 'react';
import { BoutonUi } from '../bouton-ui.tsx';

type Any = Record<string, any>;

const chipClass = (chip: Any) =>
  `data-toggle-chip chip-${chip.state || (chip.active ? 'active' : 'idle')}`;

/**
 * Keyed chips shared by rail cards, as `RailChips.vue` renders them: the kit's
 * button, `data-toggle-chip` plus the state class, the pressed class, and the
 * provider's colour through `--chip-color`. The owner decides what a click
 * does, by binding the buttons where it did before.
 */
export function PucesRail({ chips }: { chips: Any[] }) {
  return (
    <>
      {chips.map((chip) => (
        <BoutonUi
          key={chip.id}
          data-chip-id={chip.id}
          className={chipClass(chip)}
          pressed={Boolean(chip.active)}
          pressedClass="active"
          style={
            chip.color
              ? ({ '--chip-color': chip.color } as React.CSSProperties)
              : undefined
          }
          data-chip-color={chip.color || undefined}
          title={chip.title || undefined}
          disabled={Boolean(chip.disabled)}
          aria-busy={String(Boolean(chip.busy))}
        >
          {chip.label}
        </BoutonUi>
      ))}
    </>
  );
}
